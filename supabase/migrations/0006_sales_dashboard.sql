-- Salesman dashboard: one round-trip summary scoped to the calling salesman.
-- Admins may pass p_salesman to view a specific salesman; everyone else is rejected.
-- All day/month boundaries are IST (Asia/Kolkata). Cancelled orders are excluded.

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
    select o.customer_id, o.grand_total, o.created_at
    from orders o
    where o.salesman_id = v_sid and o.status <> 'cancelled' and o.created_at >= v_prev_ts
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
    where c.salesman_id = v_sid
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
        'last_payment_at', (select max(p.received_at) from payments p where p.customer_id = c.id)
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

revoke execute on function salesman_overview(uuid) from public, anon;
grant execute on function salesman_overview(uuid) to authenticated;
