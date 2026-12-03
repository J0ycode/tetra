-- Security fixes from post-push review
-- 1. Deactivated salesmen must not keep read access to orders / order history.
-- 2. Credit control: credit_limit 0 = cash only; exposure includes open (uninvoiced) orders.

-- 1. Order read policies require an ACTIVE salesman for the ownership branch
drop policy if exists orders_read on public.orders;
create policy orders_read on public.orders for select to authenticated
  using (public.current_role_is('admin') or public.current_role_is('inventory')
    or (public.current_role_is('salesman') and salesman_id = auth.uid()));

drop policy if exists order_events_read on public.order_events;
create policy order_events_read on public.order_events for select to authenticated
  using (public.current_role_is('admin')
    or (public.current_role_is('salesman')
      and exists (select 1 from public.orders o where o.id = order_id and o.salesman_id = auth.uid())));

-- order_items_read / invoices_read already delegate to orders RLS via exists(), so they follow the fix.

-- 2. place_order: always run the credit check.
-- Available credit = credit_limit - ledger outstanding - open order value.
-- Open orders = placed, needs_review, confirmed, packing, packed (not yet invoiced).
-- credit_limit 0 therefore means cash only: every order goes to review for admin approval.
create or replace function public.place_order(p_customer_id uuid, p_items jsonb, p_notes text, p_client_id uuid)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_is_admin boolean := current_role_is('admin');
  v_existing orders%rowtype;
  v_cust customers%rowtype;
  v_company_state char(2);
  v_interstate boolean;
  v_order_id uuid;
  v_taxable numeric(12, 2) := 0;
  v_cgst numeric(12, 2) := 0;
  v_sgst numeric(12, 2) := 0;
  v_igst numeric(12, 2) := 0;
  v_total numeric(14, 2);
  v_grand numeric(12, 2);
  v_outstanding numeric(14, 2);
  v_open numeric(14, 2);
  v_short boolean := false;
  v_status order_status;
  r record;
begin
  if v_uid is null or not (v_is_admin or current_role_is('salesman')) then
    raise exception 'not allowed';
  end if;

  if p_client_id is not null then
    perform pg_advisory_xact_lock(hashtextextended(p_client_id::text, 0));
    select * into v_existing from orders where client_id = p_client_id;
    if found then
      if v_existing.salesman_id = v_uid then return v_existing.id; end if;
      raise exception 'duplicate client id';
    end if;
  end if;

  -- Lock the customer row so concurrent orders cannot both pass the credit check
  select * into v_cust from customers where id = p_customer_id for update;
  if not found or not v_cust.active then raise exception 'customer not found or inactive'; end if;
  if not v_is_admin and v_cust.salesman_id is distinct from v_uid then raise exception 'not your customer'; end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'order has no items';
  end if;
  if length(coalesce(p_notes, '')) > 1000 then raise exception 'notes too long'; end if;

  drop table if exists _lines;
  drop table if exists _calc;
  create temp table _lines on commit drop as
  select (e ->> 'product_id')::uuid as product_id, sum((e ->> 'qty')::int) as qty
  from jsonb_array_elements(p_items) e
  group by 1;

  if exists (select 1 from _lines where product_id is null or qty is null or qty <= 0 or qty > 100000) then
    raise exception 'invalid item quantity';
  end if;
  if exists (select 1 from _lines l left join products p on p.id = l.product_id where p.id is null or not p.active) then
    raise exception 'product missing or inactive';
  end if;

  select state_code into v_company_state from company where id = 1;
  if v_company_state is null then raise exception 'company not configured'; end if;
  v_interstate := v_company_state <> v_cust.state_code;

  -- Lock stock rows in a stable order to avoid deadlocks
  perform 1 from stock s where s.product_id in (select product_id from _lines) order by s.product_id for update;

  create temp table _calc on commit drop as
  select l.product_id, l.qty, p.price as rate, p.gst_rate, p.hsn,
         round(l.qty * p.price, 2) as taxable,
         coalesce(s.on_hand - s.reserved, 0) as available
  from _lines l join products p on p.id = l.product_id
  left join stock s on s.product_id = l.product_id;

  select coalesce(sum(taxable), 0),
         coalesce(sum(case when v_interstate then 0 else round(taxable * gst_rate / 200, 2) end), 0),
         coalesce(sum(case when v_interstate then round(taxable * gst_rate / 100, 2) else 0 end), 0),
         bool_or(available < qty)
    into v_taxable, v_cgst, v_igst, v_short
  from _calc;
  v_sgst := v_cgst;
  v_total := v_taxable + v_cgst + v_sgst + v_igst;
  v_grand := round(v_total);

  v_status := 'placed';
  if v_short then v_status := 'needs_review'; end if;

  select coalesce(sum(debit - credit), 0) into v_outstanding
  from customer_ledger where customer_id = v_cust.id;
  select coalesce(sum(grand_total), 0) into v_open
  from orders
  where customer_id = v_cust.id
    and status in ('placed', 'needs_review', 'confirmed', 'packing', 'packed');
  if v_grand > v_cust.credit_limit - v_outstanding - v_open then
    v_status := 'needs_review';
  end if;

  insert into orders (customer_id, salesman_id, status, is_interstate, taxable_total, cgst_total, sgst_total,
                      igst_total, round_off, grand_total, notes, client_id)
  values (v_cust.id, v_uid, v_status, v_interstate, v_taxable, v_cgst, v_sgst, v_igst,
          v_grand - v_total, v_grand, nullif(trim(p_notes), ''), p_client_id)
  returning id into v_order_id;

  insert into order_items (order_id, product_id, qty, rate, gst_rate, hsn, taxable, cgst, sgst, igst)
  select v_order_id, product_id, qty, rate, gst_rate, hsn, taxable,
         case when v_interstate then 0 else round(taxable * gst_rate / 200, 2) end,
         case when v_interstate then 0 else round(taxable * gst_rate / 200, 2) end,
         case when v_interstate then round(taxable * gst_rate / 100, 2) else 0 end
  from _calc;

  if v_status = 'placed' then
    for r in select product_id, qty from _calc order by product_id loop
      update stock set reserved = reserved + r.qty, updated_at = now() where product_id = r.product_id;
      insert into stock_movements (product_id, type, qty, ref_type, ref_id, created_by)
      values (r.product_id, 'reserve', r.qty, 'order', v_order_id, v_uid);
    end loop;
  end if;

  return v_order_id;
end $$;

revoke execute on function public.place_order(uuid, jsonb, text, uuid) from public, anon;
grant execute on function public.place_order(uuid, jsonb, text, uuid) to authenticated;
