-- Phase 4: admin operations.
--  * invoices carry a snapshot of supplier and buyer details taken at creation time,
--    so later edits to company/customer master data never change a printed invoice.
--  * dispatch_orders no longer re-dispatches failed deliveries (that re-used the invoice
--    and re-posted its debit); a failed order stays closed.
--  * sales figures count invoiced-or-later orders net of credit notes.
--  * company settings RPC, payment void RPC.

-- Invoice snapshot columns ----------------------------------------------------------
alter table public.invoices
  add column if not exists supplier_name text,
  add column if not exists supplier_gstin text,
  add column if not exists supplier_state_code char(2),
  add column if not exists supplier_address text,
  add column if not exists supplier_phone text,
  add column if not exists buyer_name text,
  add column if not exists buyer_gstin text,
  add column if not exists buyer_state_code char(2),
  add column if not exists buyer_address text,
  add column if not exists buyer_contact text,
  add column if not exists buyer_phone text;

-- Backfill from current master data (best available for invoices issued before this).
update public.invoices i set
  supplier_name = co.name, supplier_gstin = co.gstin, supplier_state_code = co.state_code,
  supplier_address = co.address, supplier_phone = co.phone
from public.company co
where co.id = 1 and i.supplier_name is null;

update public.invoices i set
  buyer_name = cu.shop_name, buyer_gstin = cu.gstin, buyer_state_code = cu.state_code,
  buyer_address = cu.address, buyer_contact = cu.contact_name, buyer_phone = cu.phone
from public.orders o join public.customers cu on cu.id = o.customer_id
where o.id = i.order_id and i.buyer_name is null;

-- Payment void columns --------------------------------------------------------------
alter table public.payments
  add column if not exists voided_at timestamptz,
  add column if not exists void_reason text,
  add column if not exists voided_by uuid references public.profiles (id);

-- Invoice: snapshot supplier/buyer at creation ------------------------------------
create or replace function public.create_invoice(p_order_id uuid, p_eway_bill_no text default null)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_order public.orders%rowtype;
  v_prefix text;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_start int;
  v_fy text;
  v_seq int;
  v_no text;
  v_eway text := nullif(trim(p_eway_bill_no), '');
  v_invoice_id uuid;
  r record;
begin
  perform public._assert_admin();
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'order not found'; end if;
  if v_order.status <> 'packed' then raise exception 'only packed orders can be invoiced (status %)', v_order.status; end if;

  if v_eway is not null and v_eway !~ '^[0-9]{12}$' then raise exception 'e-way bill number must be 12 digits'; end if;
  if v_order.grand_total > 50000 and v_eway is null then
    raise exception 'e-way bill number is required for consignments above ₹50,000';
  end if;

  select invoice_prefix into v_prefix from public.company where id = 1;
  if v_prefix is null then raise exception 'company not configured'; end if;

  v_start := extract(year from v_today)::int - case when extract(month from v_today) < 4 then 1 else 0 end;
  v_fy := to_char(v_start % 100, 'FM00') || '-' || to_char((v_start + 1) % 100, 'FM00');

  insert into public.invoice_counters (fy, last_seq) values (v_fy, 0) on conflict (fy) do nothing;
  select last_seq + 1 into v_seq from public.invoice_counters where fy = v_fy for update;
  update public.invoice_counters set last_seq = v_seq where fy = v_fy;
  v_no := v_prefix || '/' || v_fy || '/' || lpad(v_seq::text, 5, '0');

  insert into public.invoices (invoice_no, fy, seq, order_id, eway_bill_no,
    supplier_name, supplier_gstin, supplier_state_code, supplier_address, supplier_phone,
    buyer_name, buyer_gstin, buyer_state_code, buyer_address, buyer_contact, buyer_phone)
  select v_no, v_fy, v_seq, p_order_id, v_eway,
    co.name, co.gstin, co.state_code, co.address, co.phone,
    cu.shop_name, cu.gstin, cu.state_code, cu.address, cu.contact_name, cu.phone
  from public.company co, public.customers cu
  where co.id = 1 and cu.id = v_order.customer_id
  returning id into v_invoice_id;
  if v_invoice_id is null then raise exception 'customer not found'; end if;

  perform 1 from public.stock s
  where s.product_id in (select product_id from public.order_items where order_id = p_order_id)
  order by s.product_id for update;

  for r in select product_id, sum(qty)::int as qty from public.order_items where order_id = p_order_id
           group by product_id order by product_id loop
    update public.stock set on_hand = on_hand - r.qty, reserved = greatest(reserved - r.qty, 0), updated_at = now()
    where product_id = r.product_id;
    insert into public.stock_movements (product_id, type, qty, ref_type, ref_id, created_by)
    values (r.product_id, 'dispatch', r.qty, 'invoice', v_invoice_id, auth.uid());
  end loop;

  insert into public.customer_ledger (customer_id, type, debit, ref_id, note, created_by)
  values (v_order.customer_id, 'invoice', v_order.grand_total, v_invoice_id, 'Invoice ' || v_no, auth.uid());

  update public.orders set status = 'invoiced', updated_at = now() where id = p_order_id;
  perform public._order_event(p_order_id, 'packed', 'invoiced', 'Invoice ' || v_no || coalesce(' · e-way bill ' || v_eway, ''));
  return v_no;
end $$;

-- Dispatch: failed deliveries are closed (invoice fully credited); no re-dispatch ---
create or replace function public.dispatch_orders(p_order_ids uuid[], p_vehicle_no text, p_driver_name text)
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_vehicle text := upper(regexp_replace(coalesce(p_vehicle_no, ''), '\s+', '', 'g'));
  v_driver text := trim(coalesce(p_driver_name, ''));
  v_inv public.invoices%rowtype;
  v_order public.orders%rowtype;
  v_n int := 0;
begin
  perform public._assert_admin();
  if p_order_ids is null or cardinality(p_order_ids) = 0 then raise exception 'no orders selected'; end if;
  if cardinality(p_order_ids) > 200 then raise exception 'too many orders in one batch'; end if;
  if v_vehicle = '' or length(v_vehicle) > 15 then raise exception 'vehicle number is required'; end if;
  if v_driver = '' or length(v_driver) > 80 then raise exception 'driver name is required'; end if;

  for v_order in select * from public.orders where id = any (p_order_ids) order by id for update loop
    if v_order.status = 'delivery_failed' then
      raise exception 'order #% failed delivery and its invoice was fully credited — it cannot be re-dispatched; place a new order instead', v_order.order_no;
    end if;
    if v_order.status <> 'invoiced' then
      raise exception 'order #% is % — only invoiced orders can be dispatched', v_order.order_no, v_order.status;
    end if;
    select * into v_inv from public.invoices where order_id = v_order.id;
    if not found then raise exception 'order #% has no invoice', v_order.order_no; end if;

    update public.invoices set vehicle_no = v_vehicle where id = v_inv.id;
    update public.orders set status = 'dispatched', vehicle_no = v_vehicle, driver_name = v_driver,
      dispatched_at = now(), delivered_at = null, delivery_note = null, updated_at = now()
    where id = v_order.id;
    perform public._order_event(v_order.id, v_order.status, 'dispatched', v_vehicle || ' · ' || v_driver);
    v_n := v_n + 1;
  end loop;
  if v_n <> cardinality(array(select distinct unnest(p_order_ids))) then raise exception 'order not found'; end if;
  return v_n;
end $$;

-- Dashboards: sold = invoiced or later (excl. failed), net of credit notes; voided payments excluded
create or replace function admin_dashboard(p_from date, p_to date, p_prev_from date, p_prev_to date, p_trend_from date, p_trend_to date)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_today date := ist_date(now());
  v_out jsonb;
begin
  if not current_role_is('admin') then raise exception 'not allowed'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 400
     or p_trend_from is null or p_trend_to is null or p_trend_to - p_trend_from > 100 then
    raise exception 'invalid range';
  end if;

  with
  sold as (
    select o.id, o.customer_id, o.salesman_id, o.status, o.created_at,
           o.grand_total - coalesce((select sum(l.credit) from customer_ledger l join invoices iv on iv.id = l.ref_id
                                     where iv.order_id = o.id and l.type = 'credit_note'), 0) as grand_total,
           ist_date(o.created_at) as d
    from orders o where o.status in ('invoiced', 'dispatched', 'delivered', 'partially_delivered')
  ),
  bal as (
    select b.customer_id, b.outstanding, b.credit_limit, b.available_credit from customer_balances b
  ),
  open_demand as (
    select i.product_id, sum(i.qty)::int as qty, count(distinct i.order_id)::int as orders
    from order_items i join orders o on o.id = i.order_id
    where o.status in ('placed', 'needs_review', 'confirmed', 'packing', 'packed')
    group by i.product_id
  ),
  unpaid as (
    select u.customer_id, u.unpaid, (v_today - ist_date(u.debit_at)) as days from ledger_unpaid_debits() u
  ),
  pay as (
    select p.*, ist_date(p.received_at) as d from payments p where p.voided_at is null
  )
  select jsonb_build_object(
    'kpis', (
      select jsonb_build_object(
        'sales', coalesce(sum(grand_total) filter (where d between p_from and p_to), 0),
        'sales_prev', coalesce(sum(grand_total) filter (where d between p_prev_from and p_prev_to), 0),
        'orders', count(*) filter (where d between p_from and p_to),
        'orders_prev', count(*) filter (where d between p_prev_from and p_prev_to),
        'sales_today', coalesce(sum(grand_total) filter (where d = v_today), 0),
        'orders_today', count(*) filter (where d = v_today),
        'needs_review', (select count(*) from orders where status = 'needs_review'),
        'receivables', (select coalesce(sum(outstanding), 0) from bal where outstanding > 0),
        'receivable_customers', (select count(*) from bal where outstanding > 0),
        'over_limit', (select count(*) from bal where outstanding > 0 and outstanding > credit_limit),
        'collections', (select coalesce(sum(amount), 0) from pay where d between p_from and p_to),
        'collections_prev', (select coalesce(sum(amount), 0) from pay where d between p_prev_from and p_prev_to)
      ) from sold
    ),
    'pipeline', (
      select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (
        select status::text, count(*) as n from orders
        where status in ('placed', 'needs_review', 'confirmed', 'packing', 'packed', 'invoiced', 'dispatched')
        group by status
      ) s
    ),
    'trend', (
      select coalesce(jsonb_agg(jsonb_build_object('date', g.d::date, 'sales', coalesce(t.v, 0), 'orders', coalesce(t.n, 0)) order by g.d), '[]'::jsonb)
      from generate_series(p_trend_from, p_trend_to, interval '1 day') as g(d)
      left join (select d, sum(grand_total) as v, count(*) as n from sold group by d) t on t.d = g.d::date
    ),
    'needs_review', (
      select coalesce(jsonb_agg(x order by x->>'created_at'), '[]'::jsonb) from (
        select jsonb_build_object('id', o.id, 'order_no', o.order_no, 'shop', c.shop_name, 'salesman', p.full_name,
                                  'total', o.grand_total, 'created_at', o.created_at) as x
        from orders o join customers c on c.id = o.customer_id left join profiles p on p.id = o.salesman_id
        where o.status = 'needs_review' order by o.created_at limit 10
      ) s
    ),
    'short_skus', (
      select coalesce(jsonb_agg(x order by (x->>'shortfall')::int desc), '[]'::jsonb) from (
        select jsonb_build_object('id', pr.id, 'name', pr.name, 'sku', pr.sku, 'on_hand', s.on_hand,
                                  'demand', od.qty, 'orders', od.orders, 'shortfall', od.qty - s.on_hand) as x
        from open_demand od join products pr on pr.id = od.product_id join stock s on s.product_id = pr.id
        where od.qty > s.on_hand order by od.qty - s.on_hand desc limit 10
      ) s
    ),
    'over_limit', (
      select coalesce(jsonb_agg(x order by (x->>'excess')::numeric desc), '[]'::jsonb) from (
        select jsonb_build_object('id', c.id, 'shop', c.shop_name, 'phone', c.phone, 'outstanding', b.outstanding,
                                  'credit_limit', b.credit_limit, 'excess', b.outstanding - b.credit_limit) as x
        from bal b join customers c on c.id = b.customer_id
        where b.outstanding > 0 and b.outstanding > b.credit_limit order by b.outstanding - b.credit_limit desc limit 10
      ) s
    ),
    'top_products', (
      select coalesce(jsonb_agg(x order by (x->>'value')::numeric desc), '[]'::jsonb) from (
        select jsonb_build_object('id', pr.id, 'name', pr.name, 'unit', pr.unit, 'qty', sum(i.qty - i.returned_qty),
                                  'value', sum(round(i.taxable * (i.qty - i.returned_qty) / nullif(i.qty, 0), 2))) as x
        from order_items i join sold o on o.id = i.order_id join products pr on pr.id = i.product_id
        where o.d between p_from and p_to group by pr.id
        order by sum(round(i.taxable * (i.qty - i.returned_qty) / nullif(i.qty, 0), 2)) desc limit 5
      ) s
    ),
    'top_customers', (
      select coalesce(jsonb_agg(x order by (x->>'value')::numeric desc), '[]'::jsonb) from (
        select jsonb_build_object('id', c.id, 'shop', c.shop_name, 'orders', count(*), 'value', sum(o.grand_total)) as x
        from sold o join customers c on c.id = o.customer_id
        where o.d between p_from and p_to group by c.id order by sum(o.grand_total) desc limit 5
      ) s
    ),
    'salesmen', (
      select coalesce(jsonb_agg(x order by (x->>'value')::numeric desc, x->>'name'), '[]'::jsonb) from (
        select jsonb_build_object(
          'id', p.id, 'name', p.full_name,
          'orders', (select count(*) from sold o where o.salesman_id = p.id and o.d between p_from and p_to),
          'value', (select coalesce(sum(grand_total), 0) from sold o where o.salesman_id = p.id and o.d between p_from and p_to),
          'orders_today', (select count(*) from sold o where o.salesman_id = p.id and o.d = v_today),
          'value_today', (select coalesce(sum(grand_total), 0) from sold o where o.salesman_id = p.id and o.d = v_today),
          'customers_ordered', (select count(distinct customer_id) from sold o where o.salesman_id = p.id and o.d between p_from and p_to),
          'customers_assigned', (select count(*) from customers c where c.salesman_id = p.id and c.active),
          'collections', (select coalesce(sum(amount), 0) from pay where pay.received_by = p.id and pay.d between p_from and p_to),
          'outstanding', (select coalesce(sum(b.outstanding), 0) from bal b join customers c on c.id = b.customer_id
                          where c.salesman_id = p.id and b.outstanding > 0),
          'needs_review', (select count(*) from orders o where o.salesman_id = p.id and o.status = 'needs_review')
        ) as x
        from profiles p where p.role = 'salesman' and p.active
      ) s
    ),
    'low_stock', (
      select coalesce(jsonb_agg(x order by (x->>'available')::int, x->>'name'), '[]'::jsonb) from (
        select jsonb_build_object('id', pr.id, 'name', pr.name, 'sku', pr.sku, 'available', s.on_hand - s.reserved,
                                  'reorder_level', s.reorder_level) as x
        from products pr join stock s on s.product_id = pr.id
        where pr.active and s.on_hand - s.reserved <= s.reorder_level
        order by s.on_hand - s.reserved limit 10
      ) s
    ),
    'ageing', (
      select jsonb_build_object(
        'd0_15', coalesce(sum(unpaid) filter (where days <= 15), 0),
        'd16_30', coalesce(sum(unpaid) filter (where days between 16 and 30), 0),
        'd31_60', coalesce(sum(unpaid) filter (where days between 31 and 60), 0),
        'd60_plus', coalesce(sum(unpaid) filter (where days > 60), 0)
      ) from unpaid
    ),
    'overdue', (
      select coalesce(jsonb_agg(x order by (x->>'overdue')::numeric desc), '[]'::jsonb) from (
        select jsonb_build_object('id', c.id, 'shop', c.shop_name, 'phone', c.phone, 'credit_days', c.credit_days,
                                  'overdue', sum(u.unpaid), 'oldest_days', max(u.days)) as x
        from unpaid u join customers c on c.id = u.customer_id
        where u.days > c.credit_days group by c.id order by sum(u.unpaid) desc limit 5
      ) s
    ),
    'payments', (
      select coalesce(jsonb_agg(x order by x->>'received_at' desc), '[]'::jsonb) from (
        select jsonb_build_object('id', p.id, 'received_at', p.received_at, 'shop', c.shop_name, 'customer_id', c.id,
                                  'amount', p.amount, 'mode', p.mode, 'reference', p.reference, 'received_by', pr.full_name) as x
        from payments p join customers c on c.id = p.customer_id left join profiles pr on pr.id = p.received_by
        where p.voided_at is null
        order by p.received_at desc limit 10
      ) s
    ),
    'payments_today', (
      select coalesce(jsonb_object_agg(mode, total), '{}'::jsonb) from (
        select mode::text, sum(amount) as total from pay where d = v_today group by mode
      ) s
    )
  ) into v_out;
  return v_out;
end;
$$;

create or replace function admin_salesman(p_id uuid, p_from date, p_to date, p_prev_from date, p_prev_to date)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_today date := ist_date(now());
  v_out jsonb;
begin
  if not current_role_is('admin') then raise exception 'not allowed'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 400 then raise exception 'invalid range'; end if;

  with sold as (
    select o.id, o.customer_id, o.salesman_id, o.status, o.created_at,
           o.grand_total - coalesce((select sum(l.credit) from customer_ledger l join invoices iv on iv.id = l.ref_id
                                     where iv.order_id = o.id and l.type = 'credit_note'), 0) as grand_total,
           ist_date(o.created_at) as d
    from orders o
    where o.salesman_id = p_id and o.status in ('invoiced', 'dispatched', 'delivered', 'partially_delivered')
  ), pay as (
    select p.amount, ist_date(p.received_at) as d from payments p where p.received_by = p_id and p.voided_at is null
  )
  select jsonb_build_object(
    'profile', (select jsonb_build_object('id', id, 'name', full_name, 'phone', phone, 'role', role, 'active', active)
                from profiles where id = p_id),
    'kpis', jsonb_build_object(
      'sales', (select coalesce(sum(grand_total), 0) from sold where d between p_from and p_to),
      'sales_prev', (select coalesce(sum(grand_total), 0) from sold where d between p_prev_from and p_prev_to),
      'orders', (select count(*) from sold where d between p_from and p_to),
      'orders_prev', (select count(*) from sold where d between p_prev_from and p_prev_to),
      'sales_today', (select coalesce(sum(grand_total), 0) from sold where d = v_today),
      'orders_today', (select count(*) from sold where d = v_today),
      'customers_ordered', (select count(distinct customer_id) from sold where d between p_from and p_to),
      'customers_assigned', (select count(*) from customers where salesman_id = p_id and active),
      'collections', (select coalesce(sum(amount), 0) from pay where d between p_from and p_to),
      'collections_prev', (select coalesce(sum(amount), 0) from pay where d between p_prev_from and p_prev_to),
      'outstanding', (select coalesce(sum(b.outstanding), 0) from customer_balances b join customers c on c.id = b.customer_id
                      where c.salesman_id = p_id and b.outstanding > 0),
      'needs_review', (select count(*) from orders where salesman_id = p_id and status = 'needs_review')
    ),
    'customers', (
      select coalesce(jsonb_agg(x order by (x->>'outstanding')::numeric desc, x->>'shop'), '[]'::jsonb) from (
        select jsonb_build_object('id', c.id, 'shop', c.shop_name, 'phone', c.phone, 'credit_limit', b.credit_limit,
                                  'outstanding', b.outstanding, 'available_credit', b.available_credit,
                                  'last_order', (select max(created_at) from orders o where o.customer_id = c.id and o.status <> 'cancelled')) as x
        from customers c join customer_balances b on b.customer_id = c.id
        where c.salesman_id = p_id and c.active
      ) s
    )
  ) into v_out;
  return v_out;
end;
$$;

create or replace function admin_payments(p_from date, p_to date, p_mode payment_mode, p_salesman uuid, p_q text, p_limit int default 500)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_q text := nullif(btrim(p_q), '');
begin
  if not current_role_is('admin') then raise exception 'not allowed'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 400 then raise exception 'invalid range'; end if;
  if v_q is not null then
    v_q := '%' || replace(replace(replace(left(v_q, 60), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  return (
    with f as (
      select p.id, p.received_at, p.amount, p.mode, p.reference, p.voided_at, p.void_reason, c.id as customer_id, c.shop_name, pr.id as by_id, pr.full_name as by_name
      from payments p join customers c on c.id = p.customer_id left join profiles pr on pr.id = p.received_by
      where ist_date(p.received_at) between p_from and p_to
        and (p_mode is null or p.mode = p_mode)
        and (p_salesman is null or p.received_by = p_salesman)
        and (v_q is null or c.shop_name ilike v_q or c.phone ilike v_q or p.reference ilike v_q)
    )
    select jsonb_build_object(
      'total', (select coalesce(sum(amount), 0) from f where voided_at is null),
      'count', (select count(*) from f where voided_at is null),
      'voided_count', (select count(*) from f where voided_at is not null),
      'by_mode', (select coalesce(jsonb_object_agg(mode, t), '{}'::jsonb) from (select mode::text, sum(amount) as t from f where voided_at is null group by mode) m),
      'rows', (
        select coalesce(jsonb_agg(jsonb_build_object('id', id, 'received_at', received_at, 'amount', amount, 'mode', mode,
               'reference', reference, 'voided_at', voided_at, 'void_reason', void_reason, 'customer_id', customer_id, 'shop', shop_name, 'received_by', by_name) order by received_at desc), '[]'::jsonb)
        from (select * from f order by received_at desc limit least(greatest(coalesce(p_limit, 500), 1), 10000)) r
      ),
      'salesmen', (
        select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', full_name) order by full_name), '[]'::jsonb)
        from profiles where role in ('salesman', 'admin') and active
      )
    )
  );
end;
$$;

create or replace function salesman_overview(p_salesman uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_role user_role;
  v_sid uuid;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_month date;
  v_prev date;
  v_prev_end date;
  v_today_ts timestamptz;
  v_month_ts timestamptz;
  v_prev_ts timestamptz;
  v_prev_end_ts timestamptz;
  v_result jsonb;
begin
  select role into v_role from profiles where id = v_uid and active;
  if v_role = 'salesman' then
    if p_salesman is not null and p_salesman <> v_uid then
      raise exception 'not allowed' using errcode = '42501';
    end if;
    v_sid := v_uid;
  elsif v_role = 'admin' then
    v_sid := coalesce(p_salesman, v_uid);
  else
    raise exception 'not allowed' using errcode = '42501';
  end if;

  v_month := date_trunc('month', v_today)::date;
  v_prev := (v_month - interval '1 month')::date;
  -- Same number of elapsed days last month, capped at the month end.
  v_prev_end := least(v_prev + (v_today - v_month + 1), v_month);
  v_today_ts := v_today::timestamp at time zone 'Asia/Kolkata';
  v_month_ts := v_month::timestamp at time zone 'Asia/Kolkata';
  v_prev_ts := v_prev::timestamp at time zone 'Asia/Kolkata';
  v_prev_end_ts := v_prev_end::timestamp at time zone 'Asia/Kolkata';

  with my_orders as (
    select o.customer_id, o.created_at,
           o.grand_total - coalesce((select sum(l.credit) from customer_ledger l join invoices iv on iv.id = l.ref_id
                                     where iv.order_id = o.id and l.type = 'credit_note'), 0) as grand_total
    from orders o
    where o.salesman_id = v_sid and o.status in ('invoiced', 'dispatched', 'delivered', 'partially_delivered') and o.created_at >= v_prev_ts
  ),
  my_customers as (
    select c.id, c.shop_name, c.contact_name, c.phone, c.state_code, c.credit_limit
    from customers c
    where c.salesman_id = v_sid and c.active
  ),
  my_payments as (
    select p.id, p.customer_id, p.amount, p.mode, p.reference, p.received_at
    from payments p
    join customers c on c.id = p.customer_id
    where c.salesman_id = v_sid and p.voided_at is null
  ),
  bal as (
    select l.customer_id, sum(l.debit - l.credit) as outstanding
    from customer_ledger l
    join my_customers c on c.id = l.customer_id
    group by l.customer_id
  )
  select jsonb_build_object(
    'salesman_id', v_sid,
    'today', v_today,
    'kpis', jsonb_build_object(
      'orders_today', (select count(*) from my_orders where created_at >= v_today_ts),
      'sales_today', (select coalesce(sum(grand_total), 0) from my_orders where created_at >= v_today_ts),
      'sales_mtd', (select coalesce(sum(grand_total), 0) from my_orders where created_at >= v_month_ts),
      'sales_prev_mtd', (select coalesce(sum(grand_total), 0) from my_orders where created_at >= v_prev_ts and created_at < v_prev_end_ts),
      'collections_today', (select coalesce(sum(amount), 0) from my_payments where received_at >= v_today_ts),
      'collections_mtd', (select coalesce(sum(amount), 0) from my_payments where received_at >= v_month_ts),
      'outstanding', (select coalesce(sum(outstanding), 0) from bal)
    ),
    'customers', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id,
        'shop_name', c.shop_name,
        'contact_name', c.contact_name,
        'phone', c.phone,
        'state_code', c.state_code,
        'credit_limit', c.credit_limit,
        'outstanding', coalesce(b.outstanding, 0),
        'last_order_at', (select max(o.created_at) from orders o where o.customer_id = c.id and o.status <> 'cancelled'),
        'last_payment_at', (select max(p.received_at) from payments p where p.customer_id = c.id and p.voided_at is null)
      ) order by coalesce(b.outstanding, 0) desc, c.shop_name)
      from my_customers c
      left join bal b on b.customer_id = c.id
    ), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(x order by x.received_at desc)
      from (
        select p.id, p.customer_id, c.shop_name, p.amount, p.mode, p.reference, p.received_at
        from my_payments p
        join customers c on c.id = p.customer_id
        order by p.received_at desc
        limit 15
      ) x
    ), '[]'::jsonb),
    'by_mode', coalesce((
      select jsonb_agg(jsonb_build_object(
        'mode', m.mode,
        'today', m.today,
        'mtd', m.mtd
      ) order by m.mtd desc)
      from (
        select mode,
               sum(amount) filter (where received_at >= v_today_ts) as today,
               sum(amount) as mtd
        from my_payments
        where received_at >= v_month_ts
        group by mode
      ) m
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

-- Company settings (admin only) -----------------------------------------------------
create or replace function public.admin_update_company(p_name text, p_gstin text, p_state_code text, p_address text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_name text := trim(coalesce(p_name, ''));
  v_gstin text := nullif(upper(trim(coalesce(p_gstin, ''))), '');
  v_state text := trim(coalesce(p_state_code, ''));
  v_addr text := nullif(trim(coalesce(p_address, '')), '');
begin
  perform public._assert_admin();
  if v_name = '' or length(v_name) > 200 then raise exception 'company name is required (max 200 characters)'; end if;
  if v_state !~ '^[0-9]{2}$' then raise exception 'state code must be 2 digits'; end if;
  if v_gstin is not null then
    if v_gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' then raise exception 'invalid GSTIN'; end if;
    if left(v_gstin, 2) <> v_state then raise exception 'GSTIN state code must match the selected state'; end if;
  end if;
  if length(coalesce(v_addr, '')) > 500 then raise exception 'address too long'; end if;

  insert into public.company (id, name, gstin, state_code, address, updated_at)
  values (1, v_name, v_gstin, v_state, v_addr, now())
  on conflict (id) do update set name = excluded.name, gstin = excluded.gstin, state_code = excluded.state_code,
    address = excluded.address, updated_at = now();
end $$;

-- Payment void (admin only): reversing ledger debit, payment kept for audit ---------
create or replace function public.void_payment(p_payment uuid, p_reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_pay public.payments%rowtype;
  v_reason text := trim(coalesce(p_reason, ''));
begin
  perform public._assert_admin();
  if v_reason = '' then raise exception 'a reason is required'; end if;
  if length(v_reason) > 200 then raise exception 'reason too long'; end if;
  select * into v_pay from public.payments where id = p_payment for update;
  if not found then raise exception 'payment not found'; end if;
  if v_pay.voided_at is not null then raise exception 'payment is already voided'; end if;

  insert into public.customer_ledger (customer_id, type, debit, ref_id, note, created_by)
  values (v_pay.customer_id, 'adjust', v_pay.amount, v_pay.id, left('Void payment (' || v_pay.mode || '): ' || v_reason, 500), auth.uid());
  update public.payments set voided_at = now(), void_reason = v_reason, voided_by = auth.uid() where id = p_payment;
end $$;

revoke execute on function public.admin_update_company(text, text, text, text), public.void_payment(uuid, text) from public, anon;
grant execute on function public.admin_update_company(text, text, text, text), public.void_payment(uuid, text) to authenticated;
