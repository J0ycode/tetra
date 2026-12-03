-- Phase 3: admin dashboard read models. All dates are IST calendar dates (Asia/Kolkata), inclusive.
-- Sales exclude cancelled (and draft) orders. Each function checks the caller's role itself.

create function ist_date(t timestamptz) returns date
language sql immutable set search_path = public, pg_temp as $$
  select (t at time zone 'Asia/Kolkata')::date
$$;

-- Unpaid portion of each customer ledger debit, allocating credits FIFO to the oldest debits.
-- Until invoices are posted, debits are opening balances and adjustments.
create function ledger_unpaid_debits()
returns table (customer_id uuid, debit_at timestamptz, unpaid numeric)
language sql stable security definer set search_path = public, pg_temp as $$
  with d as (
    select l.customer_id, l.created_at, l.debit,
           sum(l.debit) over (partition by l.customer_id order by l.created_at, l.id) as run
    from customer_ledger l where l.debit > 0
  ), c as (
    select l.customer_id, sum(l.credit) as paid from customer_ledger l group by l.customer_id
  )
  select d.customer_id, d.created_at,
         greatest(0, least(d.debit, d.run - coalesce(c.paid, 0)))
  from d left join c on c.customer_id = d.customer_id
  where d.run - coalesce(c.paid, 0) > 0
$$;

create function admin_dashboard(p_from date, p_to date, p_prev_from date, p_prev_to date, p_trend_from date, p_trend_to date)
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
    select o.*, ist_date(o.created_at) as d from orders o where o.status not in ('cancelled', 'draft')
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
    select p.*, ist_date(p.received_at) as d from payments p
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
        select jsonb_build_object('id', pr.id, 'name', pr.name, 'unit', pr.unit, 'qty', sum(i.qty), 'value', sum(i.taxable)) as x
        from order_items i join sold o on o.id = i.order_id join products pr on pr.id = i.product_id
        where o.d between p_from and p_to group by pr.id order by sum(i.taxable) desc limit 5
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

create function admin_salesman(p_id uuid, p_from date, p_to date, p_prev_from date, p_prev_to date)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_today date := ist_date(now());
  v_out jsonb;
begin
  if not current_role_is('admin') then raise exception 'not allowed'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 400 then raise exception 'invalid range'; end if;

  with sold as (
    select o.*, ist_date(o.created_at) as d from orders o
    where o.salesman_id = p_id and o.status not in ('cancelled', 'draft')
  ), pay as (
    select p.amount, ist_date(p.received_at) as d from payments p where p.received_by = p_id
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

-- Orders for one salesman (admin only), optional status and IST date range filters.
create function admin_salesman_orders(p_id uuid, p_from date, p_to date, p_status order_status, p_limit int default 200)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not current_role_is('admin') then raise exception 'not allowed'; end if;
  if p_from is null or p_to is null or p_from > p_to then raise exception 'invalid range'; end if;
  return (
    select coalesce(jsonb_agg(x order by x->>'created_at' desc), '[]'::jsonb) from (
      select jsonb_build_object('id', o.id, 'order_no', o.order_no, 'created_at', o.created_at, 'shop', c.shop_name,
                                'status', o.status, 'items', (select count(*) from order_items i where i.order_id = o.id),
                                'total', o.grand_total) as x
      from orders o join customers c on c.id = o.customer_id
      where o.salesman_id = p_id and ist_date(o.created_at) between p_from and p_to
        and (p_status is null or o.status = p_status)
      order by o.created_at desc limit least(greatest(coalesce(p_limit, 200), 1), 5000)
    ) s
  );
end;
$$;

-- Payments register (admin only) with filters, plus totals by mode for the filtered set.
create function admin_payments(p_from date, p_to date, p_mode payment_mode, p_salesman uuid, p_q text, p_limit int default 500)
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
      select p.id, p.received_at, p.amount, p.mode, p.reference, c.id as customer_id, c.shop_name, pr.id as by_id, pr.full_name as by_name
      from payments p join customers c on c.id = p.customer_id left join profiles pr on pr.id = p.received_by
      where ist_date(p.received_at) between p_from and p_to
        and (p_mode is null or p.mode = p_mode)
        and (p_salesman is null or p.received_by = p_salesman)
        and (v_q is null or c.shop_name ilike v_q or c.phone ilike v_q or p.reference ilike v_q)
    )
    select jsonb_build_object(
      'total', (select coalesce(sum(amount), 0) from f),
      'count', (select count(*) from f),
      'by_mode', (select coalesce(jsonb_object_agg(mode, t), '{}'::jsonb) from (select mode::text, sum(amount) as t from f group by mode) m),
      'rows', (
        select coalesce(jsonb_agg(jsonb_build_object('id', id, 'received_at', received_at, 'amount', amount, 'mode', mode,
               'reference', reference, 'customer_id', customer_id, 'shop', shop_name, 'received_by', by_name) order by received_at desc), '[]'::jsonb)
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

revoke execute on function ist_date(timestamptz) from public, anon;
grant execute on function ist_date(timestamptz) to authenticated;
revoke execute on function ledger_unpaid_debits() from public, anon, authenticated;
revoke execute on function admin_dashboard(date, date, date, date, date, date), admin_salesman(uuid, date, date, date, date),
  admin_salesman_orders(uuid, date, date, order_status, int), admin_payments(date, date, payment_mode, uuid, text, int) from public, anon;
grant execute on function admin_dashboard(date, date, date, date, date, date), admin_salesman(uuid, date, date, date, date),
  admin_salesman_orders(uuid, date, date, order_status, int), admin_payments(date, date, payment_mode, uuid, text, int) to authenticated;
