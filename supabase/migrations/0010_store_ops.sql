-- 0010: store (inventory role) operations.
-- * Store can start packing / mark packed (bodies copied from 0008; only the role check changes).
-- * packing_queue(): order lines for the pick list, no rates or totals.
-- * receive_stock / adjust_stock: goods inward and stock adjustments.
-- * Price lock: only admin may change products.price / mrp / gst_rate.

-- Packing (admin or inventory) ------------------------------------------------------
create or replace function public.start_packing(p_order_ids uuid[])
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r record;
  v_n int := 0;
begin
  if auth.uid() is null or not (public.current_role_is('admin') or public.current_role_is('inventory')) then
    raise exception 'admin or store only' using errcode = '42501';
  end if;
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

create or replace function public.mark_packed(p_order_id uuid, p_lines jsonb, p_box_count int)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_status public.order_status;
  v_short text := '';
  r record;
begin
  if auth.uid() is null or not (public.current_role_is('admin') or public.current_role_is('inventory')) then
    raise exception 'admin or store only' using errcode = '42501';
  end if;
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

revoke execute on function public.start_packing(uuid[]), public.mark_packed(uuid, jsonb, int) from public, anon;
grant execute on function public.start_packing(uuid[]), public.mark_packed(uuid, jsonb, int) to authenticated;

-- Packing queue: no money fields --------------------------------------------------
create or replace function public.packing_queue()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not (public.current_role_is('admin') or public.current_role_is('inventory')) then
    raise exception 'admin or store only' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', o.id, 'order_no', o.order_no, 'status', o.status, 'shop_name', cu.shop_name,
      'created_at', o.created_at,
      'items', coalesce((
        select jsonb_agg(jsonb_build_object(
          'item_id', i.id, 'sku', p.sku, 'name', p.name, 'unit', p.unit, 'qty', i.qty
        ) order by p.name)
        from public.order_items i join public.products p on p.id = i.product_id
        where i.order_id = o.id
      ), '[]'::jsonb)
    ) order by o.created_at)
    from public.orders o join public.customers cu on cu.id = o.customer_id
    where o.status in ('confirmed', 'packing')
  ), '[]'::jsonb);
end $$;

revoke execute on function public.packing_queue() from public, anon;
grant execute on function public.packing_queue() to authenticated;

-- Goods inward ----------------------------------------------------------------------
create or replace function public.receive_stock(p_lines jsonb, p_supplier text, p_ref text)
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r record;
  v_n int := 0;
  v_reason text;
begin
  if auth.uid() is null or not (public.current_role_is('admin') or public.current_role_is('inventory')) then
    raise exception 'admin or store only' using errcode = '42501';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'add at least one line'; end if;
  if jsonb_array_length(p_lines) > 200 then raise exception 'too many lines'; end if;
  if length(coalesce(p_supplier, '')) > 120 then raise exception 'supplier name too long'; end if;
  if length(coalesce(p_ref, '')) > 60 then raise exception 'reference too long'; end if;
  v_reason := nullif(concat_ws(' · ', nullif(btrim(p_supplier), ''), nullif(btrim(p_ref), '')), '');

  drop table if exists _inward;
  create temp table _inward on commit drop as
  select (e ->> 'product_id')::uuid as product_id, (e ->> 'qty')::int as qty
  from jsonb_array_elements(p_lines) e;

  if exists (select 1 from _inward where product_id is null or qty is null or qty <= 0 or qty > 1000000) then
    raise exception 'each line needs a product and a quantity of at least 1';
  end if;
  if exists (select 1 from _inward k left join public.products p on p.id = k.product_id where p.id is null) then
    raise exception 'product not found';
  end if;

  insert into public.stock (product_id)
  select distinct product_id from _inward on conflict (product_id) do nothing;
  perform 1 from public.stock where product_id in (select product_id from _inward) order by product_id for update;

  for r in select product_id, sum(qty)::int as qty from _inward group by product_id order by product_id loop
    update public.stock set on_hand = on_hand + r.qty, updated_at = now() where product_id = r.product_id;
    insert into public.stock_movements (product_id, type, qty, ref_type, reason, created_by)
    values (r.product_id, 'purchase', r.qty, 'inward', v_reason, auth.uid());
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- Adjustments -----------------------------------------------------------------------
create or replace function public.adjust_stock(p_product uuid, p_delta int, p_reason text)
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_stock public.stock%rowtype;
begin
  if auth.uid() is null or not (public.current_role_is('admin') or public.current_role_is('inventory')) then
    raise exception 'admin or store only' using errcode = '42501';
  end if;
  if p_delta is null or p_delta = 0 or abs(p_delta) > 1000000 then raise exception 'quantity must not be zero'; end if;
  if p_reason is null or p_reason not in ('damaged', 'expired', 'count_variance', 'sample', 'other') then
    raise exception 'invalid reason';
  end if;
  if not exists (select 1 from public.products where id = p_product) then raise exception 'product not found'; end if;

  insert into public.stock (product_id) values (p_product) on conflict (product_id) do nothing;
  select * into v_stock from public.stock where product_id = p_product for update;
  if v_stock.on_hand + p_delta < v_stock.reserved then
    raise exception 'on hand would drop below reserved (% on hand, % reserved)', v_stock.on_hand, v_stock.reserved;
  end if;

  update public.stock set on_hand = on_hand + p_delta, updated_at = now() where product_id = p_product;
  insert into public.stock_movements (product_id, type, qty, ref_type, reason, created_by)
  values (p_product, 'adjust', p_delta, 'adjustment', p_reason, auth.uid());
  return v_stock.on_hand + p_delta;
end $$;

revoke execute on function public.receive_stock(jsonb, text, text), public.adjust_stock(uuid, int, text) from public, anon;
grant execute on function public.receive_stock(jsonb, text, text), public.adjust_stock(uuid, int, text) to authenticated;

-- Price lock ------------------------------------------------------------------------
create or replace function public.guard_product_price()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if (new.price is distinct from old.price or new.mrp is distinct from old.mrp or new.gst_rate is distinct from old.gst_rate)
     and auth.uid() is not null and not public.current_role_is('admin') then
    raise exception 'only an admin can change price, MRP or GST' using errcode = '42501';
  end if;
  return new;
end $$;

revoke execute on function public.guard_product_price() from public, anon, authenticated;

drop trigger if exists products_price_guard on public.products;
create trigger products_price_guard before update on public.products
  for each row execute function public.guard_product_price();
