-- Field collections + payment status.
--  * payments.status: pending_verification | cleared | bounced | voided. Existing rows are cleared.
--  * The ledger credit is posted only when a payment becomes cleared (credited_at records it):
--    admin cash/upi/bank/other inserts clear immediately; cheques and salesman collections
--    start pending_verification until verify_payment (or cheque_bounced).
--  * record_collection: salesman-only, idempotent on client_id.
--  * Dashboards/registers count only cleared payments.
--  * void_reason also holds the bounce reason for bounced cheques.

alter table public.payments
  add column if not exists status text not null default 'cleared'
    check (status in ('pending_verification', 'cleared', 'bounced', 'voided')),
  add column if not exists receipt_no bigint generated always as identity,
  add column if not exists client_id uuid,
  add column if not exists cheque_date date,
  add column if not exists credited_at timestamptz,
  add column if not exists verified_at timestamptz,
  add column if not exists verified_by uuid references public.profiles (id);

update public.payments set status = 'voided' where voided_at is not null and status <> 'voided';
update public.payments set credited_at = received_at where credited_at is null;

create unique index if not exists payments_receipt_no_key on public.payments (receipt_no);
create unique index if not exists payments_client_id_key on public.payments (received_by, client_id) where client_id is not null;
create index if not exists payments_pending_idx on public.payments (received_at) where status = 'pending_verification';

-- Ledger credit only for cleared inserts; cheques always start pending.
drop trigger if exists payments_ledger on public.payments;
create or replace function public.payments_to_ledger() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.mode = 'cheque' and new.status = 'cleared' then new.status := 'pending_verification'; end if;
  if new.status = 'cleared' then
    insert into public.customer_ledger (customer_id, type, credit, ref_id, note, created_by)
    values (new.customer_id, 'payment', new.amount, new.id, new.mode || coalesce(' ' || new.reference, ''), new.received_by);
    new.credited_at := now();
  else
    new.credited_at := null;
  end if;
  return new;
end $$;
create trigger payments_ledger before insert on public.payments for each row execute function public.payments_to_ledger();
revoke execute on function public.payments_to_ledger() from public, anon, authenticated;

-- Direct inserts: admin only, never pre-bounced/voided. Salesmen use record_collection.
drop policy if exists payments_insert on public.payments;
create policy payments_insert on public.payments for insert to authenticated
  with check (received_by = auth.uid() and current_role_is('admin')
    and status in ('cleared', 'pending_verification') and voided_at is null);

-- Salesman field collection ---------------------------------------------------------
create or replace function public.record_collection(p_customer uuid, p_amount numeric, p_mode text, p_ref text,
  p_cheque_date date, p_client_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_ref text := nullif(trim(coalesce(p_ref, '')), '');
  v_pay public.payments%rowtype;
begin
  if not current_role_is('salesman') then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_client_id is null then raise exception 'client id is required'; end if;

  select * into v_pay from public.payments where received_by = v_uid and client_id = p_client_id;
  if found then
    return jsonb_build_object('id', v_pay.id, 'receipt_no', v_pay.receipt_no, 'status', v_pay.status, 'duplicate', true);
  end if;

  if p_mode is null or p_mode not in ('cash', 'upi', 'cheque', 'bank') then raise exception 'invalid mode'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 1e10 or p_amount <> round(p_amount, 2) then raise exception 'invalid amount'; end if;
  if length(coalesce(v_ref, '')) > 100 then raise exception 'reference too long'; end if;
  if p_mode in ('cheque', 'upi', 'bank') and v_ref is null then raise exception 'reference is required for %', p_mode; end if;
  if p_mode = 'cheque' and p_cheque_date is null then raise exception 'cheque date is required'; end if;
  if p_mode <> 'cheque' and p_cheque_date is not null then raise exception 'cheque date only applies to cheques'; end if;
  perform 1 from public.customers where id = p_customer and salesman_id = v_uid and active;
  if not found then raise exception 'customer not found'; end if;

  insert into public.payments (customer_id, amount, mode, reference, received_by, status, client_id, cheque_date)
  values (p_customer, p_amount, p_mode::payment_mode, v_ref, v_uid, 'pending_verification', p_client_id, p_cheque_date)
  on conflict (received_by, client_id) where client_id is not null do nothing
  returning * into v_pay;
  if not found then
    select * into v_pay from public.payments where received_by = v_uid and client_id = p_client_id;
    return jsonb_build_object('id', v_pay.id, 'receipt_no', v_pay.receipt_no, 'status', v_pay.status, 'duplicate', true);
  end if;
  return jsonb_build_object('id', v_pay.id, 'receipt_no', v_pay.receipt_no, 'status', v_pay.status, 'duplicate', false);
end $$;

-- Admin: verify (cash/upi/bank) or clear (cheque) a pending payment ----------------
create or replace function public.verify_payment(p_payment uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_pay public.payments%rowtype;
begin
  perform public._assert_admin();
  select * into v_pay from public.payments where id = p_payment for update;
  if not found then raise exception 'payment not found'; end if;
  if v_pay.status <> 'pending_verification' then raise exception 'payment is not pending (status %)', v_pay.status; end if;

  insert into public.customer_ledger (customer_id, type, credit, ref_id, note, created_by)
  values (v_pay.customer_id, 'payment', v_pay.amount, v_pay.id, v_pay.mode || coalesce(' ' || v_pay.reference, ''), auth.uid());
  update public.payments set status = 'cleared', credited_at = now(), verified_at = now(), verified_by = auth.uid()
  where id = p_payment;
end $$;

-- Admin: cheque bounced; reverses the credit if it was already posted ---------------
create or replace function public.cheque_bounced(p_payment uuid, p_reason text)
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
  if v_pay.mode <> 'cheque' then raise exception 'only cheques can bounce'; end if;
  if v_pay.status not in ('pending_verification', 'cleared') then raise exception 'payment is already %', v_pay.status; end if;

  if v_pay.credited_at is not null then
    insert into public.customer_ledger (customer_id, type, debit, ref_id, note, created_by)
    values (v_pay.customer_id, 'adjust', v_pay.amount, v_pay.id, left('Cheque bounced' || coalesce(' ' || v_pay.reference, '') || ': ' || v_reason, 500), auth.uid());
  end if;
  update public.payments set status = 'bounced', void_reason = v_reason, credited_at = null where id = p_payment;
end $$;

-- Payment void: reversing debit only if credited; status kept in step ----------------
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
  if v_pay.voided_at is not null or v_pay.status = 'voided' then raise exception 'payment is already voided'; end if;
  if v_pay.status = 'bounced' then raise exception 'payment has bounced and cannot be voided'; end if;

  if v_pay.credited_at is not null then
    insert into public.customer_ledger (customer_id, type, debit, ref_id, note, created_by)
    values (v_pay.customer_id, 'adjust', v_pay.amount, v_pay.id, left('Void payment (' || v_pay.mode || '): ' || v_reason, 500), auth.uid());
  end if;
  update public.payments set voided_at = now(), void_reason = v_reason, voided_by = auth.uid(), status = 'voided', credited_at = null
  where id = p_payment;
end $$;

-- Admin: payments awaiting verification (any date) ---------------------------------
create or replace function public.admin_pending_payments()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not current_role_is('admin') then raise exception 'not allowed'; end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'received_at', p.received_at, 'amount', p.amount, 'mode', p.mode,
           'reference', p.reference, 'status', p.status, 'receipt_no', p.receipt_no, 'cheque_date', p.cheque_date,
           'customer_id', c.id, 'shop', c.shop_name, 'received_by', pr.full_name) order by p.received_at), '[]'::jsonb)
    from public.payments p join public.customers c on c.id = p.customer_id left join public.profiles pr on pr.id = p.received_by
    where p.status = 'pending_verification'
  );
end $$;

revoke execute on function public.record_collection(uuid, numeric, text, text, date, uuid), public.verify_payment(uuid),
  public.cheque_bounced(uuid, text), public.void_payment(uuid, text), public.admin_pending_payments() from public, anon;
grant execute on function public.record_collection(uuid, numeric, text, text, date, uuid), public.verify_payment(uuid),
  public.cheque_bounced(uuid, text), public.void_payment(uuid, text), public.admin_pending_payments() to authenticated;

-- Dashboards and registers: only cleared payments count (bodies from 0011) ----------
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
    select p.*, ist_date(p.received_at) as d from payments p where p.status = 'cleared'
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
        where p.status = 'cleared'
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
    select p.amount, ist_date(p.received_at) as d from payments p where p.received_by = p_id and p.status = 'cleared'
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
      select p.id, p.received_at, p.amount, p.mode, p.reference, p.voided_at, p.void_reason, p.status, p.receipt_no, p.cheque_date, c.id as customer_id, c.shop_name, pr.id as by_id, pr.full_name as by_name
      from payments p join customers c on c.id = p.customer_id left join profiles pr on pr.id = p.received_by
      where ist_date(p.received_at) between p_from and p_to
        and (p_mode is null or p.mode = p_mode)
        and (p_salesman is null or p.received_by = p_salesman)
        and (v_q is null or c.shop_name ilike v_q or c.phone ilike v_q or p.reference ilike v_q)
    )
    select jsonb_build_object(
      'total', (select coalesce(sum(amount), 0) from f where status = 'cleared'),
      'count', (select count(*) from f where status = 'cleared'),
      'pending_count', (select count(*) from f where status = 'pending_verification'),
      'pending_total', (select coalesce(sum(amount), 0) from f where status = 'pending_verification'),
      'voided_count', (select count(*) from f where voided_at is not null),
      'by_mode', (select coalesce(jsonb_object_agg(mode, t), '{}'::jsonb) from (select mode::text, sum(amount) as t from f where status = 'cleared' group by mode) m),
      'rows', (
        select coalesce(jsonb_agg(jsonb_build_object('id', id, 'received_at', received_at, 'amount', amount, 'mode', mode,
               'reference', reference, 'voided_at', voided_at, 'void_reason', void_reason, 'status', status, 'receipt_no', receipt_no, 'cheque_date', cheque_date, 'customer_id', customer_id, 'shop', shop_name, 'received_by', by_name) order by received_at desc), '[]'::jsonb)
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
    where c.salesman_id = v_sid and p.status = 'cleared'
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
        'last_payment_at', (select max(p.received_at) from payments p where p.customer_id = c.id and p.status = 'cleared')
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
