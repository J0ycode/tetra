-- Store role must see no money: inventory_overview no longer returns stock_value or category value.

create or replace function inventory_overview() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  result jsonb;
begin
  perform inventory_assert_role();

  with s as (
    select p.id, p.sku, p.name, p.active, p.unit,
           coalesce(c.name, 'Uncategorised') as category,
           coalesce(st.on_hand, 0) as on_hand,
           coalesce(st.reserved, 0) as reserved,
           coalesce(st.on_hand, 0) - coalesce(st.reserved, 0) as available,
           coalesce(st.reorder_level, 0) as reorder_level
    from products p
    left join categories c on c.id = p.category_id
    left join stock st on st.product_id = p.id
  ),
  demand as (
    select oi.product_id, sum(oi.qty)::int as qty, count(distinct o.id)::int as orders
    from order_items oi
    join orders o on o.id = oi.order_id
    where o.status in ('placed', 'confirmed', 'packing', 'packed')
    group by oi.product_id
  )
  select jsonb_build_object(
    'generated_at', now(),
    'kpis', (
      select jsonb_build_object(
        'total_skus', count(*),
        'active_skus', count(*) filter (where active),
        'out_of_stock', count(*) filter (where active and available <= 0),
        'low_stock', count(*) filter (where active and available > 0 and available <= reorder_level),
        'on_hand', coalesce(sum(on_hand), 0),
        'reserved', coalesce(sum(reserved), 0),
        'available', coalesce(sum(available), 0)
      ) from s
    ),
    'demand', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'sku', s.sku, 'name', s.name, 'unit', s.unit,
        'demand', d.qty, 'orders', d.orders, 'on_hand', s.on_hand,
        'shortfall', greatest(d.qty - s.on_hand, 0)
      ) order by greatest(d.qty - s.on_hand, 0) desc, d.qty desc)
      from demand d join s on s.id = d.product_id
    ), '[]'::jsonb),
    'packing', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'order_no', o.order_no, 'status', o.status, 'shop_name', cu.shop_name,
        'created_at', o.created_at,
        'lines', (select count(*) from order_items i where i.order_id = o.id),
        'units', (select coalesce(sum(i.qty), 0) from order_items i where i.order_id = o.id)
      ) order by o.created_at)
      from orders o join customers cu on cu.id = o.customer_id
      where o.status in ('confirmed', 'packing')
    ), '[]'::jsonb),
    'reorder', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id, 'sku', sku, 'name', name, 'available', available,
        'reorder_level', reorder_level, 'shortfall', reorder_level - available
      ) order by reorder_level - available desc, name)
      from s where active and available <= reorder_level and (reorder_level > 0 or available <= 0)
    ), '[]'::jsonb),
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
        'category', category, 'skus', skus, 'units', units
      ) order by units desc, category)
      from (
        select category, count(*) as skus, sum(on_hand) as units
        from s group by category
      ) g
    ), '[]'::jsonb),
    'movements', coalesce((
      select jsonb_agg(m order by m.created_at desc) from (
        select sm.id, sm.type, sm.qty, sm.ref_type, sm.reason, sm.created_at,
               sm.product_id, p.sku, p.name, pr.full_name as user_name
        from stock_movements sm
        join products p on p.id = sm.product_id
        left join profiles pr on pr.id = sm.created_by
        order by sm.created_at desc
        limit 20
      ) m
    ), '[]'::jsonb)
  ) into result;

  return result;
end $$;

