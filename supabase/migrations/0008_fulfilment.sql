-- Phase 3: admin order fulfilment (review → pack → invoice → dispatch → deliver).
-- Every transition is a security-definer RPC that locks the order row, validates the
-- current status and writes an order_events audit row. Stock rows are always locked in
-- product_id order (same as place_order) to avoid deadlocks.
-- ALTER TYPE ... ADD VALUE cannot be used in the same transaction it is added in, so run
-- this file without wrapping it in a single transaction (psql default autocommit is fine).

alter type public.order_status add value if not exists 'partially_delivered';
alter type public.order_status add value if not exists 'delivery_failed';

-- Columns ---------------------------------------------------------------------------
alter table public.orders
  add column if not exists reviewed_by uuid references public.profiles (id),
  add column if not exists reviewed_at timestamptz,
  add column if not exists packed_by uuid references public.profiles (id),
  add column if not exists packed_at timestamptz,
  add column if not exists dispatched_at timestamptz,
  add column if not exists vehicle_no text,
  add column if not exists driver_name text,
  add column if not exists delivered_at timestamptz,
  add column if not exists delivery_note text;

alter table public.order_items
  add column if not exists picked_qty int check (picked_qty is null or picked_qty >= 0),
  add column if not exists returned_qty int not null default 0 check (returned_qty >= 0);

-- Audit trail -----------------------------------------------------------------------
create table if not exists public.order_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders (id) on delete cascade,
  from_status public.order_status,
  to_status public.order_status not null,
  note text,
  created_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists order_events_order_idx on public.order_events (order_id, created_at);

alter table public.order_events enable row level security;
drop policy if exists order_events_read on public.order_events;
create policy order_events_read on public.order_events for select to authenticated
  using (public.current_role_is('admin')
    or exists (select 1 from public.orders o where o.id = order_id and o.salesman_id = auth.uid()));
revoke all on public.order_events from anon;
revoke insert, update, delete on public.order_events from authenticated;

-- Gapless invoice numbering per financial year (only touched inside create_invoice)
create table if not exists public.invoice_counters (
  fy text primary key,
  last_seq int not null default 0
);
alter table public.invoice_counters enable row level security;
revoke all on public.invoice_counters from public, anon, authenticated;

-- Internal helpers (not callable by clients) ----------------------------------------
create or replace function public._order_event(p_order_id uuid, p_from public.order_status, p_to public.order_status, p_note text)
returns void language sql security definer set search_path = public, pg_temp as $$
  insert into public.order_events (order_id, from_status, to_status, note, created_by)
  values (p_order_id, p_from, p_to, nullif(trim(p_note), ''), auth.uid());
$$;

-- Recompute line GST and order totals with the exact math of place_order (0003).
create or replace function public._recalc_order(p_order_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_inter boolean;
  v_taxable numeric(12, 2);
  v_cgst numeric(12, 2);
  v_igst numeric(12, 2);
  v_total numeric(14, 2);
  v_grand numeric(12, 2);
begin
  select is_interstate into v_inter from public.orders where id = p_order_id;

  update public.order_items i set
    taxable = round(i.qty * i.rate, 2),
    cgst = case when v_inter then 0 else round(round(i.qty * i.rate, 2) * i.gst_rate / 200, 2) end,
    sgst = case when v_inter then 0 else round(round(i.qty * i.rate, 2) * i.gst_rate / 200, 2) end,
    igst = case when v_inter then round(round(i.qty * i.rate, 2) * i.gst_rate / 100, 2) else 0 end
  where i.order_id = p_order_id;

  select coalesce(sum(taxable), 0), coalesce(sum(cgst), 0), coalesce(sum(igst), 0)
    into v_taxable, v_cgst, v_igst
  from public.order_items where order_id = p_order_id;
  v_total := v_taxable + v_cgst + v_cgst + v_igst;
  v_grand := round(v_total);

  update public.orders set taxable_total = v_taxable, cgst_total = v_cgst, sgst_total = v_cgst,
    igst_total = v_igst, round_off = v_grand - v_total, grand_total = v_grand, updated_at = now()
  where id = p_order_id;
end $$;

-- Value incl. GST of p_qty units of one line, same per-line rounding as place_order.
create or replace function public._line_value(p_qty int, p_rate numeric, p_gst numeric, p_inter boolean)
returns numeric language sql immutable set search_path = public, pg_temp as $$
  select round(p_qty * p_rate, 2)
       + case when p_inter then round(round(p_qty * p_rate, 2) * p_gst / 100, 2)
              else 2 * round(round(p_qty * p_rate, 2) * p_gst / 200, 2) end;
$$;

create or replace function public._assert_admin()
returns void language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not public.current_role_is('admin') then
    raise exception 'admin only' using errcode = '42501';
  end if;
end $$;

-- Review ----------------------------------------------------------------------------
create or replace function public.review_order(p_order_id uuid, p_action text, p_note text)
returns public.order_status language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_order public.orders%rowtype;
  v_short text := '';
  v_left int;
  r record;
begin
  perform public._assert_admin();
  if p_action not in ('approve', 'reject') then raise exception 'action must be approve or reject'; end if;
  if length(coalesce(p_note, '')) > 500 then raise exception 'note too long'; end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'order not found'; end if;
  if v_order.status <> 'needs_review' then raise exception 'order is not awaiting review (status %)', v_order.status; end if;

  if p_action = 'reject' then
    if coalesce(trim(p_note), '') = '' then raise exception 'a reason is required to reject'; end if;
    update public.orders set status = 'cancelled', reviewed_by = auth.uid(), reviewed_at = now(), updated_at = now()
    where id = p_order_id;
    perform public._order_event(p_order_id, 'needs_review', 'cancelled', 'Rejected: ' || trim(p_note));
    return 'cancelled';
  end if;

  perform 1 from public.stock s
  where s.product_id in (select product_id from public.order_items where order_id = p_order_id)
  order by s.product_id for update;

  for r in
    select i.id, i.product_id, i.qty, p.sku, greatest(coalesce(s.on_hand - s.reserved, 0), 0) as available
    from public.order_items i
    join public.products p on p.id = i.product_id
    left join public.stock s on s.product_id = i.product_id
    where i.order_id = p_order_id order by i.product_id
  loop
    v_left := least(r.qty, r.available);
    if v_left < r.qty then
      v_short := v_short || format('%s %s→%s; ', r.sku, r.qty, v_left);
      if v_left = 0 then
        delete from public.order_items where id = r.id;
        continue;
      end if;
      update public.order_items set qty = v_left where id = r.id;
    end if;
    update public.stock set reserved = reserved + v_left, updated_at = now() where product_id = r.product_id;
    insert into public.stock_movements (product_id, type, qty, ref_type, ref_id, created_by)
    values (r.product_id, 'reserve', v_left, 'order', p_order_id, auth.uid());
  end loop;

  if not exists (select 1 from public.order_items where order_id = p_order_id) then
    raise exception 'no stock available for any line; reject the order instead';
  end if;

  perform public._recalc_order(p_order_id);
  update public.orders set status = 'confirmed', reviewed_by = auth.uid(), reviewed_at = now(), updated_at = now()
  where id = p_order_id;
  perform public._order_event(p_order_id, 'needs_review', 'confirmed',
    concat_ws(' · ', 'Approved', nullif(trim(p_note), ''),
      case when v_short <> '' then 'Reduced to available stock: ' || rtrim(v_short, '; ') end));
  return 'confirmed';
end $$;

-- Edit lines ------------------------------------------------------------------------
create or replace function public.update_order_items(p_order_id uuid, p_items jsonb)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_order public.orders%rowtype;
  v_reserved boolean;
  v_changes text := '';
  r record;
begin
  perform public._assert_admin();
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'no changes given';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'order not found'; end if;
  if v_order.status not in ('needs_review', 'placed', 'confirmed') then
    raise exception 'items cannot be edited at status %', v_order.status;
  end if;
  v_reserved := v_order.status in ('placed', 'confirmed');

  drop table if exists _edits;
  create temp table _edits on commit drop as
  select (e ->> 'item_id')::uuid as item_id, (e ->> 'qty')::int as qty
  from jsonb_array_elements(p_items) e;

  if exists (select 1 from _edits where item_id is null or qty is null or qty < 0 or qty > 100000) then
    raise exception 'invalid item quantity';
  end if;
  if (select count(*) from _edits) <> (select count(distinct item_id) from _edits) then
    raise exception 'duplicate item in changes';
  end if;
  if exists (select 1 from _edits e left join public.order_items i on i.id = e.item_id and i.order_id = p_order_id
             where i.id is null) then
    raise exception 'item does not belong to this order';
  end if;

  perform 1 from public.stock s
  where s.product_id in (select i.product_id from public.order_items i join _edits e on e.item_id = i.id)
  order by s.product_id for update;

  for r in
    select i.id, i.product_id, i.qty as old_qty, e.qty as new_qty, p.sku,
           coalesce(s.on_hand - s.reserved, 0) as available
    from _edits e
    join public.order_items i on i.id = e.item_id
    join public.products p on p.id = i.product_id
    left join public.stock s on s.product_id = i.product_id
    where e.qty <> i.qty
    order by i.product_id
  loop
    if v_reserved then
      if r.new_qty > r.old_qty then
        if r.available < r.new_qty - r.old_qty then
          raise exception 'only % more of % available', greatest(r.available, 0), r.sku;
        end if;
        update public.stock set reserved = reserved + (r.new_qty - r.old_qty), updated_at = now() where product_id = r.product_id;
        insert into public.stock_movements (product_id, type, qty, ref_type, ref_id, created_by)
        values (r.product_id, 'reserve', r.new_qty - r.old_qty, 'order', p_order_id, auth.uid());
      else
        update public.stock set reserved = greatest(reserved - (r.old_qty - r.new_qty), 0), updated_at = now() where product_id = r.product_id;
        insert into public.stock_movements (product_id, type, qty, ref_type, ref_id, created_by)
        values (r.product_id, 'release', r.old_qty - r.new_qty, 'order', p_order_id, auth.uid());
      end if;
    end if;
    if r.new_qty = 0 then
      delete from public.order_items where id = r.id;
    else
      update public.order_items set qty = r.new_qty where id = r.id;
    end if;
    v_changes := v_changes || format('%s %s→%s; ', r.sku, r.old_qty, r.new_qty);
  end loop;

  if not exists (select 1 from public.order_items where order_id = p_order_id) then
    raise exception 'an order needs at least one line; cancel it instead';
  end if;
  if v_changes = '' then return; end if;

  perform public._recalc_order(p_order_id);
  perform public._order_event(p_order_id, v_order.status, v_order.status, 'Items edited: ' || rtrim(v_changes, '; '));
end $$;

-- Confirm / start packing -----------------------------------------------------------
create or replace function public.confirm_order(p_order_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_status public.order_status;
begin
  perform public._assert_admin();
  select status into v_status from public.orders where id = p_order_id for update;
  if not found then raise exception 'order not found'; end if;
  if v_status <> 'placed' then raise exception 'only placed orders can be confirmed (status %)', v_status; end if;
  update public.orders set status = 'confirmed', reviewed_by = auth.uid(), reviewed_at = now(), updated_at = now()
  where id = p_order_id;
  perform public._order_event(p_order_id, 'placed', 'confirmed', null);
end $$;

create or replace function public.start_packing(p_order_ids uuid[])
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r record;
  v_n int := 0;
begin
  perform public._assert_admin();
  if p_order_ids is null or cardinality(p_order_ids) = 0 then raise exception 'no orders selected'; end if;
  if cardinality(p_order_ids) > 200 then raise exception 'too many orders in one batch'; end if;

  for r in select id, order_no, status from public.orders where id = any (p_order_ids) order by id for update loop
    if r.status <> 'confirmed' then raise exception 'order #% is % — only confirmed orders can start packing', r.order_no, r.status; end if;
    update public.orders set status = 'packing', updated_at = now() where id = r.id;
    perform public._order_event(r.id, 'confirmed', 'packing', null);
    v_n := v_n + 1;
  end loop;
  if v_n <> cardinality(array(select distinct unnest(p_order_ids))) then raise exception 'order not found'; end if;
  return v_n;
end $$;

-- Packed ----------------------------------------------------------------------------
create or replace function public.mark_packed(p_order_id uuid, p_lines jsonb, p_box_count int)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_status public.order_status;
  v_short text := '';
  r record;
begin
  perform public._assert_admin();
  if p_box_count is null or p_box_count <= 0 or p_box_count > 1000 then raise exception 'box count must be at least 1'; end if;
  if p_lines is not null and jsonb_typeof(p_lines) <> 'array' then raise exception 'invalid picked lines'; end if;

  select status into v_status from public.orders where id = p_order_id for update;
  if not found then raise exception 'order not found'; end if;
  if v_status <> 'packing' then raise exception 'only orders being packed can be marked packed (status %)', v_status; end if;

  drop table if exists _picks;
  create temp table _picks on commit drop as
  select (e ->> 'item_id')::uuid as item_id, (e ->> 'picked_qty')::int as picked
  from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) e;

  if exists (select 1 from _picks where item_id is null or picked is null or picked < 0) then raise exception 'invalid picked quantity'; end if;
  if exists (select 1 from _picks k left join public.order_items i on i.id = k.item_id and i.order_id = p_order_id
             where i.id is null or k.picked > i.qty) then
    raise exception 'picked quantity exceeds ordered quantity or item not in order';
  end if;

  perform 1 from public.stock s
  where s.product_id in (select product_id from public.order_items where order_id = p_order_id)
  order by s.product_id for update;

  for r in
    select i.id, i.product_id, i.qty, coalesce(k.picked, i.qty) as picked, p.sku
    from public.order_items i
    join public.products p on p.id = i.product_id
    left join _picks k on k.item_id = i.id
    where i.order_id = p_order_id order by i.product_id
  loop
    if r.picked < r.qty then
      update public.stock set reserved = greatest(reserved - (r.qty - r.picked), 0), updated_at = now() where product_id = r.product_id;
      insert into public.stock_movements (product_id, type, qty, ref_type, ref_id, reason, created_by)
      values (r.product_id, 'release', r.qty - r.picked, 'order', p_order_id, 'short pick', auth.uid());
      v_short := v_short || format('%s %s→%s; ', r.sku, r.qty, r.picked);
      if r.picked = 0 then
        delete from public.order_items where id = r.id;
        continue;
      end if;
    end if;
    update public.order_items set qty = r.picked, picked_qty = r.picked where id = r.id;
  end loop;

  if not exists (select 1 from public.order_items where order_id = p_order_id) then
    raise exception 'nothing was picked; cancel the order instead';
  end if;

  perform public._recalc_order(p_order_id);
  update public.orders set status = 'packed', box_count = p_box_count, packed_by = auth.uid(), packed_at = now(), updated_at = now()
  where id = p_order_id;
  perform public._order_event(p_order_id, 'packing', 'packed',
    concat_ws(' · ', p_box_count || ' box(es)', case when v_short <> '' then 'Short pick: ' || rtrim(v_short, '; ') end));
end $$;

-- Invoice ---------------------------------------------------------------------------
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

  insert into public.invoices (invoice_no, fy, seq, order_id, eway_bill_no)
  values (v_no, v_fy, v_seq, p_order_id, v_eway)
  returning id into v_invoice_id;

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

-- Dispatch --------------------------------------------------------------------------
create or replace function public.dispatch_orders(p_order_ids uuid[], p_vehicle_no text, p_driver_name text)
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_vehicle text := upper(regexp_replace(coalesce(p_vehicle_no, ''), '\s+', '', 'g'));
  v_driver text := trim(coalesce(p_driver_name, ''));
  v_inv public.invoices%rowtype;
  v_order public.orders%rowtype;
  v_n int := 0;
  r record;
begin
  perform public._assert_admin();
  if p_order_ids is null or cardinality(p_order_ids) = 0 then raise exception 'no orders selected'; end if;
  if cardinality(p_order_ids) > 200 then raise exception 'too many orders in one batch'; end if;
  if v_vehicle = '' or length(v_vehicle) > 15 then raise exception 'vehicle number is required'; end if;
  if v_driver = '' or length(v_driver) > 80 then raise exception 'driver name is required'; end if;

  for v_order in select * from public.orders where id = any (p_order_ids) order by id for update loop
    if v_order.status not in ('invoiced', 'delivery_failed') then
      raise exception 'order #% is % — only invoiced or failed-delivery orders can be dispatched', v_order.order_no, v_order.status;
    end if;
    select * into v_inv from public.invoices where order_id = v_order.id;
    if not found then raise exception 'order #% has no invoice', v_order.order_no; end if;

    if v_order.status = 'delivery_failed' then
      -- Failed delivery put goods back and credited the customer; re-dispatch takes them out again.
      perform 1 from public.stock s
      where s.product_id in (select product_id from public.order_items where order_id = v_order.id)
      order by s.product_id for update;
      for r in select product_id, sum(qty)::int as qty from public.order_items where order_id = v_order.id
               group by product_id order by product_id loop
        update public.stock set on_hand = on_hand - r.qty, updated_at = now() where product_id = r.product_id;
        insert into public.stock_movements (product_id, type, qty, ref_type, ref_id, reason, created_by)
        values (r.product_id, 'dispatch', r.qty, 'invoice', v_inv.id, 're-dispatch', auth.uid());
      end loop;
      update public.order_items set returned_qty = 0 where order_id = v_order.id;
      insert into public.customer_ledger (customer_id, type, debit, ref_id, note, created_by)
      values (v_order.customer_id, 'invoice', v_order.grand_total, v_inv.id, 'Re-dispatch ' || v_inv.invoice_no, auth.uid());
    end if;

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

-- Delivery outcome ------------------------------------------------------------------
create or replace function public.mark_delivered(p_order_id uuid, p_outcome text, p_note text, p_returns jsonb default null)
returns public.order_status language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_order public.orders%rowtype;
  v_inv public.invoices%rowtype;
  v_to public.order_status;
  v_credit numeric(14, 2) := 0;
  v_desc text := '';
  r record;
begin
  perform public._assert_admin();
  if p_outcome not in ('delivered', 'partial', 'failed') then raise exception 'outcome must be delivered, partial or failed'; end if;
  if length(coalesce(p_note, '')) > 500 then raise exception 'note too long'; end if;
  if p_outcome <> 'delivered' and coalesce(trim(p_note), '') = '' then raise exception 'a reason is required'; end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'order not found'; end if;
  if v_order.status <> 'dispatched' then raise exception 'only orders out for delivery can be closed (status %)', v_order.status; end if;
  select * into v_inv from public.invoices where order_id = p_order_id;
  if not found then raise exception 'order has no invoice'; end if;

  v_to := case p_outcome when 'delivered' then 'delivered' when 'partial' then 'partially_delivered' else 'delivery_failed' end::public.order_status;

  if p_outcome = 'partial' then
    if p_returns is null or jsonb_typeof(p_returns) <> 'array' or jsonb_array_length(p_returns) = 0 then
      raise exception 'list the returned items for a partial delivery';
    end if;
    drop table if exists _ret;
    create temp table _ret on commit drop as
    select (e ->> 'item_id')::uuid as item_id, sum((e ->> 'qty')::int)::int as qty
    from jsonb_array_elements(p_returns) e group by 1;
    delete from _ret where qty = 0;
    if not exists (select 1 from _ret) then raise exception 'list the returned items for a partial delivery'; end if;
    if exists (select 1 from _ret where item_id is null or qty is null or qty < 0) then raise exception 'invalid return quantity'; end if;
    if exists (select 1 from _ret t left join public.order_items i on i.id = t.item_id and i.order_id = p_order_id
               where i.id is null or t.qty > i.qty) then
      raise exception 'return quantity exceeds delivered quantity or item not in order';
    end if;
  elsif p_outcome = 'failed' then
    drop table if exists _ret;
    create temp table _ret on commit drop as
    select id as item_id, qty from public.order_items where order_id = p_order_id;
  end if;

  if p_outcome <> 'delivered' then
    perform 1 from public.stock s
    where s.product_id in (select i.product_id from public.order_items i join _ret t on t.item_id = i.id)
    order by s.product_id for update;

    for r in
      select i.id, i.product_id, t.qty, i.rate, i.gst_rate, p.sku
      from _ret t join public.order_items i on i.id = t.item_id join public.products p on p.id = i.product_id
      order by i.product_id
    loop
      update public.stock set on_hand = on_hand + r.qty, updated_at = now() where product_id = r.product_id;
      insert into public.stock_movements (product_id, type, qty, ref_type, ref_id, reason, created_by)
      values (r.product_id, 'return', r.qty, 'invoice', v_inv.id, left(trim(p_note), 200), auth.uid());
      update public.order_items set returned_qty = r.qty where id = r.id;
      v_credit := v_credit + public._line_value(r.qty, r.rate, r.gst_rate, v_order.is_interstate);
      v_desc := v_desc || format('%s ×%s; ', r.sku, r.qty);
    end loop;

    v_credit := case when p_outcome = 'failed' then v_order.grand_total else round(v_credit) end;
    if v_credit > 0 then
      insert into public.customer_ledger (customer_id, type, credit, ref_id, note, created_by)
      values (v_order.customer_id, 'credit_note', v_credit, v_inv.id,
              left(format('Credit note vs %s (%s): %s', v_inv.invoice_no, p_outcome, rtrim(v_desc, '; ')), 500), auth.uid());
    end if;
  end if;

  update public.orders set status = v_to, delivered_at = now(), delivery_note = nullif(trim(p_note), ''), updated_at = now()
  where id = p_order_id;
  perform public._order_event(p_order_id, 'dispatched', v_to,
    concat_ws(' · ', nullif(trim(p_note), ''),
      case when v_desc <> '' then 'Returned: ' || rtrim(v_desc, '; ') end,
      case when v_credit > 0 then 'Credit note ₹' || v_credit end));
  return v_to;
end $$;

-- Cancel (audit fix: admin cannot cancel invoiced or later; adds audit row) -----------
create or replace function public.cancel_order(p_order_id uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_order public.orders%rowtype;
  r record;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'order not found'; end if;

  if public.current_role_is('admin') then
    if v_order.status not in ('draft', 'placed', 'needs_review', 'confirmed', 'packing', 'packed') then
      raise exception 'order cannot be cancelled at status % (issue a credit note instead)', v_order.status;
    end if;
  elsif public.current_role_is('salesman') and v_order.salesman_id = v_uid then
    if v_order.status not in ('placed', 'needs_review') then raise exception 'order cannot be cancelled'; end if;
  else
    raise exception 'not allowed';
  end if;

  if v_order.status in ('placed', 'confirmed', 'packing', 'packed') then
    perform 1 from public.stock s
    where s.product_id in (select product_id from public.order_items where order_id = p_order_id)
    order by s.product_id for update;
    for r in select product_id, sum(qty)::int as qty from public.order_items where order_id = p_order_id
             group by product_id order by product_id loop
      update public.stock set reserved = greatest(reserved - r.qty, 0), updated_at = now() where product_id = r.product_id;
      insert into public.stock_movements (product_id, type, qty, ref_type, ref_id, created_by)
      values (r.product_id, 'release', r.qty, 'order', p_order_id, v_uid);
    end loop;
  end if;

  update public.orders set status = 'cancelled', updated_at = now() where id = p_order_id;
  perform public._order_event(p_order_id, v_order.status, 'cancelled', null);
end $$;

-- Board tab counts --------------------------------------------------------------------
create or replace function public.order_status_counts()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public._assert_admin();
  return coalesce((select jsonb_object_agg(status, n) from (
    select status, count(*) as n from public.orders where status <> 'draft' group by status) t), '{}'::jsonb);
end $$;

-- Grants ------------------------------------------------------------------------------
revoke execute on function public._order_event(uuid, public.order_status, public.order_status, text),
  public._recalc_order(uuid), public._line_value(int, numeric, numeric, boolean), public._assert_admin()
  from public, anon, authenticated;

revoke execute on function public.review_order(uuid, text, text), public.update_order_items(uuid, jsonb),
  public.confirm_order(uuid), public.start_packing(uuid[]), public.mark_packed(uuid, jsonb, int),
  public.create_invoice(uuid, text), public.dispatch_orders(uuid[], text, text),
  public.mark_delivered(uuid, text, text, jsonb), public.cancel_order(uuid), public.order_status_counts()
  from public, anon;
grant execute on function public.review_order(uuid, text, text), public.update_order_items(uuid, jsonb),
  public.confirm_order(uuid), public.start_packing(uuid[]), public.mark_packed(uuid, jsonb, int),
  public.create_invoice(uuid, text), public.dispatch_orders(uuid[], text, text),
  public.mark_delivered(uuid, text, text, jsonb), public.cancel_order(uuid), public.order_status_counts()
  to authenticated;

-- Realtime for the admin board (RLS still applies to subscribers)
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime'
                     and schemaname = 'public' and tablename = 'orders') then
    alter publication supabase_realtime add table public.orders;
  end if;
end $$;

-- Fix: place_order failed when called twice in one transaction (temp tables already existed).
-- Same signature and behaviour as 0003; only drops leftover temp tables first and pins search_path.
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
  v_available_credit numeric(12, 2);
  v_short boolean := false;
  v_status order_status;
  r record;
begin
  if v_uid is null or not (v_is_admin or current_role_is('salesman')) then
    raise exception 'not allowed';
  end if;

  if p_client_id is not null then
    select * into v_existing from orders where client_id = p_client_id;
    if found then
      if v_existing.salesman_id = v_uid then return v_existing.id; end if;
      raise exception 'duplicate client id';
    end if;
  end if;

  select * into v_cust from customers where id = p_customer_id;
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

  if exists (select 1 from _lines where product_id is null or qty is null or qty <= 0) then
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
  if v_cust.credit_limit > 0 then
    select available_credit into v_available_credit from customer_balances where customer_id = v_cust.id;
    if v_grand > coalesce(v_available_credit, v_cust.credit_limit) then v_status := 'needs_review'; end if;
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
