-- Reject duplicate item_ids in mark_packed picks (each duplicate released the reservation again).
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
  if exists (select 1 from _picks group by item_id having count(*) > 1) then raise exception 'duplicate item in picked lines'; end if;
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
