-- Phase 5: GST credit notes and store returns check-in.
--  * mark_delivered no longer restocks or credits the customer directly. Returned
--    quantities become pending returns that the store checks in (receive_return).
--  * When the last pending return of an order is checked in, one GST credit note is
--    issued for the full returned quantity (good + damaged: the customer returned them)
--    and the customer ledger is credited once, with the same amount mark_delivered
--    used to post (sum of per-line values incl. GST, rounded to the rupee).
--  * The ledger row keeps ref_id = invoice id (sales reports join on it) and links the
--    credit note through customer_ledger.credit_note_id.

-- Credit notes ----------------------------------------------------------------------
create table if not exists public.credit_note_counters (
  fy text primary key,
  last_seq int not null default 0
);
alter table public.credit_note_counters enable row level security;
revoke all on public.credit_note_counters from public, anon, authenticated;

create table if not exists public.credit_notes (
  id uuid primary key default gen_random_uuid(),
  credit_note_no text not null unique,
  fy text not null,
  seq int not null,
  invoice_id uuid not null references public.invoices (id),
  order_id uuid not null references public.orders (id),
  customer_id uuid not null references public.customers (id),
  note_date date not null default ((now() at time zone 'Asia/Kolkata')::date),
  reason text not null,
  is_interstate boolean not null,
  taxable_total numeric(12, 2) not null default 0,
  cgst_total numeric(12, 2) not null default 0,
  sgst_total numeric(12, 2) not null default 0,
  igst_total numeric(12, 2) not null default 0,
  round_off numeric(6, 2) not null default 0,
  total numeric(12, 2) not null default 0 check (total >= 0),
  supplier_name text,
  supplier_gstin text,
  supplier_state_code char(2),
  supplier_address text,
  supplier_phone text,
  buyer_name text,
  buyer_gstin text,
  buyer_state_code char(2),
  buyer_address text,
  buyer_contact text,
  buyer_phone text,
  status text not null default 'issued' check (status in ('issued', 'cancelled')),
  created_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now(),
  unique (fy, seq)
);
create index if not exists credit_notes_order_idx on public.credit_notes (order_id);
create index if not exists credit_notes_customer_idx on public.credit_notes (customer_id, created_at);

create table if not exists public.credit_note_items (
  id bigint generated always as identity primary key,
  credit_note_id uuid not null references public.credit_notes (id) on delete cascade,
  order_item_id uuid references public.order_items (id),
  product_id uuid not null references public.products (id),
  name text not null,
  sku text not null,
  unit text,
  hsn text,
  qty int not null check (qty > 0),
  rate numeric(12, 2) not null,
  gst_rate numeric(5, 2) not null,
  taxable numeric(12, 2) not null,
  cgst numeric(12, 2) not null default 0,
  sgst numeric(12, 2) not null default 0,
  igst numeric(12, 2) not null default 0
);
create index if not exists credit_note_items_cn_idx on public.credit_note_items (credit_note_id);

alter table public.credit_notes enable row level security;
alter table public.credit_note_items enable row level security;

drop policy if exists credit_notes_read on public.credit_notes;
create policy credit_notes_read on public.credit_notes for select to authenticated
  using (public.current_role_is('admin')
    or (public.current_role_is('salesman')
        and exists (select 1 from public.customers c where c.id = customer_id and c.salesman_id = auth.uid())));

drop policy if exists credit_note_items_read on public.credit_note_items;
create policy credit_note_items_read on public.credit_note_items for select to authenticated
  using (exists (select 1 from public.credit_notes n where n.id = credit_note_id));

revoke all on public.credit_notes, public.credit_note_items from public, anon;
revoke insert, update, delete, truncate on public.credit_notes, public.credit_note_items from authenticated;
grant select on public.credit_notes, public.credit_note_items to authenticated;

alter table public.customer_ledger
  add column if not exists credit_note_id uuid references public.credit_notes (id);

-- Returns (no money columns: the store sees these) -----------------------------------
create table if not exists public.returns (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id),
  order_item_id uuid not null references public.order_items (id),
  product_id uuid not null references public.products (id),
  qty int not null check (qty > 0),
  good_qty int check (good_qty is null or good_qty >= 0),
  damaged_qty int check (damaged_qty is null or damaged_qty >= 0),
  reason text,
  status text not null default 'pending' check (status in ('pending', 'received')),
  credit_note_id uuid references public.credit_notes (id),
  created_by uuid references public.profiles (id) default auth.uid(),
  created_at timestamptz not null default now(),
  received_by uuid references public.profiles (id),
  received_at timestamptz,
  check (status = 'pending' or good_qty + damaged_qty = qty)
);
create index if not exists returns_order_idx on public.returns (order_id);
create index if not exists returns_pending_idx on public.returns (created_at) where status = 'pending';

alter table public.returns enable row level security;
drop policy if exists returns_read on public.returns;
create policy returns_read on public.returns for select to authenticated
  using (public.current_role_is('admin') or public.current_role_is('inventory'));
revoke all on public.returns from public, anon;
revoke insert, update, delete, truncate on public.returns from authenticated;
grant select on public.returns to authenticated;

-- Delivery outcome (0008 body; returns go to the store instead of restock + credit) ---
create or replace function public.mark_delivered(p_order_id uuid, p_outcome text, p_note text, p_returns jsonb default null)
returns public.order_status language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_order public.orders%rowtype;
  v_inv public.invoices%rowtype;
  v_to public.order_status;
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
    for r in
      select i.id, i.product_id, t.qty, p.sku
      from _ret t join public.order_items i on i.id = t.item_id join public.products p on p.id = i.product_id
      where t.qty > 0
      order by i.product_id
    loop
      insert into public.returns (order_id, order_item_id, product_id, qty, reason, created_by)
      values (p_order_id, r.id, r.product_id, r.qty, left(trim(p_note), 200), auth.uid());
      update public.order_items set returned_qty = r.qty where id = r.id;
      v_desc := v_desc || format('%s ×%s; ', r.sku, r.qty);
    end loop;
  end if;

  update public.orders set status = v_to, delivered_at = now(), delivery_note = nullif(trim(p_note), ''), updated_at = now()
  where id = p_order_id;
  perform public._order_event(p_order_id, 'dispatched', v_to,
    concat_ws(' · ', nullif(trim(p_note), ''),
      case when v_desc <> '' then 'Returned: ' || rtrim(v_desc, '; ') || ' (credit note on store check-in)' end));
  return v_to;
end $$;

-- Issue the credit note for all checked-in returns of an order (internal) ------------
create or replace function public._issue_credit_note(p_order_id uuid)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_order public.orders%rowtype;
  v_inv public.invoices%rowtype;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_start int;
  v_fy text;
  v_seq int;
  v_no text;
  v_cn uuid;
  v_taxable numeric(12, 2);
  v_cgst numeric(12, 2);
  v_sgst numeric(12, 2);
  v_igst numeric(12, 2);
  v_sum numeric(14, 2);
  v_total numeric(12, 2);
  v_reason text;
begin
  select * into v_order from public.orders where id = p_order_id;
  select * into v_inv from public.invoices where order_id = p_order_id;
  if not found then raise exception 'order has no invoice'; end if;
  if not exists (select 1 from public.returns where order_id = p_order_id and status = 'received' and credit_note_id is null) then
    return null;
  end if;

  v_start := extract(year from v_today)::int - case when extract(month from v_today) < 4 then 1 else 0 end;
  v_fy := to_char(v_start % 100, 'FM00') || '-' || to_char((v_start + 1) % 100, 'FM00');
  insert into public.credit_note_counters (fy, last_seq) values (v_fy, 0) on conflict (fy) do nothing;
  select last_seq + 1 into v_seq from public.credit_note_counters where fy = v_fy for update;
  update public.credit_note_counters set last_seq = v_seq where fy = v_fy;
  v_no := 'CN/' || v_fy || '/' || lpad(v_seq::text, 5, '0');

  select string_agg(distinct reason, '; ') into v_reason
  from public.returns where order_id = p_order_id and status = 'received' and credit_note_id is null;
  v_reason := left(coalesce(nullif(v_reason, ''), 'Goods returned'), 500);

  insert into public.credit_notes (credit_note_no, fy, seq, invoice_id, order_id, customer_id, note_date, reason, is_interstate,
    supplier_name, supplier_gstin, supplier_state_code, supplier_address, supplier_phone,
    buyer_name, buyer_gstin, buyer_state_code, buyer_address, buyer_contact, buyer_phone, created_by)
  values (v_no, v_fy, v_seq, v_inv.id, p_order_id, v_order.customer_id, v_today, v_reason, v_order.is_interstate,
    v_inv.supplier_name, v_inv.supplier_gstin, v_inv.supplier_state_code, v_inv.supplier_address, v_inv.supplier_phone,
    v_inv.buyer_name, v_inv.buyer_gstin, v_inv.buyer_state_code, v_inv.buyer_address, v_inv.buyer_contact, v_inv.buyer_phone, auth.uid())
  returning id into v_cn;

  -- Same per-line rounding as place_order / _line_value.
  insert into public.credit_note_items (credit_note_id, order_item_id, product_id, name, sku, unit, hsn, qty, rate, gst_rate,
    taxable, cgst, sgst, igst)
  select v_cn, i.id, i.product_id, p.name, p.sku, p.unit, p.hsn, t.qty, i.rate, i.gst_rate,
    round(t.qty * i.rate, 2),
    case when v_order.is_interstate then 0 else round(round(t.qty * i.rate, 2) * i.gst_rate / 200, 2) end,
    case when v_order.is_interstate then 0 else round(round(t.qty * i.rate, 2) * i.gst_rate / 200, 2) end,
    case when v_order.is_interstate then round(round(t.qty * i.rate, 2) * i.gst_rate / 100, 2) else 0 end
  from (select order_item_id, sum(qty)::int as qty from public.returns
        where order_id = p_order_id and status = 'received' and credit_note_id is null group by order_item_id) t
  join public.order_items i on i.id = t.order_item_id
  join public.products p on p.id = i.product_id
  order by i.product_id;

  select sum(taxable), sum(cgst), sum(sgst), sum(igst) into v_taxable, v_cgst, v_sgst, v_igst
  from public.credit_note_items where credit_note_id = v_cn;
  v_sum := v_taxable + v_cgst + v_sgst + v_igst;
  v_total := round(v_sum);

  update public.credit_notes set taxable_total = v_taxable, cgst_total = v_cgst, sgst_total = v_sgst, igst_total = v_igst,
    round_off = v_total - v_sum, total = v_total
  where id = v_cn;
  update public.returns set credit_note_id = v_cn
  where order_id = p_order_id and status = 'received' and credit_note_id is null;

  if v_total > 0 then
    insert into public.customer_ledger (customer_id, type, credit, ref_id, credit_note_id, note, created_by)
    values (v_order.customer_id, 'credit_note', v_total, v_inv.id, v_cn,
            left(format('Credit note %s vs %s', v_no, v_inv.invoice_no), 500), auth.uid());
  end if;
  return v_no;
end $$;

-- Store check-in --------------------------------------------------------------------
create or replace function public.receive_return(p_return uuid, p_good int, p_damaged int)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_ret public.returns%rowtype;
  v_order_id uuid;
  v_no text;
begin
  if auth.uid() is null or not (public.current_role_is('admin') or public.current_role_is('inventory')) then
    raise exception 'admin or store only' using errcode = '42501';
  end if;
  if p_good is null or p_damaged is null or p_good < 0 or p_damaged < 0 then raise exception 'invalid quantity'; end if;

  select order_id into v_order_id from public.returns where id = p_return;
  if not found then raise exception 'return not found'; end if;
  -- Serialise check-ins of one order so its credit note is issued exactly once.
  perform 1 from public.orders where id = v_order_id for update;
  select * into v_ret from public.returns where id = p_return for update;
  if v_ret.status <> 'pending' then raise exception 'return already checked in'; end if;
  if p_good + p_damaged <> v_ret.qty then
    raise exception 'good + damaged must equal the returned quantity (%)', v_ret.qty;
  end if;

  insert into public.stock (product_id) values (v_ret.product_id) on conflict (product_id) do nothing;
  perform 1 from public.stock where product_id = v_ret.product_id for update;
  if p_good > 0 then
    update public.stock set on_hand = on_hand + p_good, updated_at = now() where product_id = v_ret.product_id;
    insert into public.stock_movements (product_id, type, qty, ref_type, ref_id, reason, created_by)
    values (v_ret.product_id, 'return', p_good, 'return', v_ret.id, 'returned in good condition', auth.uid());
  end if;
  if p_damaged > 0 then
    -- Received and written off in one step: stock is unchanged, both legs are audited.
    insert into public.stock_movements (product_id, type, qty, ref_type, ref_id, reason, created_by)
    values (v_ret.product_id, 'return', p_damaged, 'return', v_ret.id, 'returned damaged', auth.uid()),
           (v_ret.product_id, 'adjust', -p_damaged, 'return', v_ret.id, 'damaged', auth.uid());
  end if;

  update public.returns set status = 'received', good_qty = p_good, damaged_qty = p_damaged,
    received_by = auth.uid(), received_at = now()
  where id = v_ret.id;

  if not exists (select 1 from public.returns where order_id = v_order_id and status = 'pending') then
    v_no := public._issue_credit_note(v_order_id);
  end if;
  return v_no;
end $$;

-- Pending list for the store (no money; customers table is not readable by the store) --
create or replace function public.pending_returns()
returns table (id uuid, order_id uuid, order_no bigint, shop_name text, product_name text, sku text, unit text,
               qty int, reason text, created_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not (public.current_role_is('admin') or public.current_role_is('inventory')) then
    raise exception 'admin or store only' using errcode = '42501';
  end if;
  return query
  select r.id, r.order_id, o.order_no::bigint, c.shop_name, p.name, p.sku, p.unit::text, r.qty, r.reason, r.created_at
  from public.returns r
  join public.orders o on o.id = r.order_id
  join public.customers c on c.id = o.customer_id
  join public.products p on p.id = r.product_id
  where r.status = 'pending'
  order by r.created_at, o.order_no, p.name;
end $$;

revoke execute on function public._issue_credit_note(uuid) from public, anon, authenticated;
revoke execute on function public.receive_return(uuid, int, int), public.pending_returns() from public, anon;
grant execute on function public.receive_return(uuid, int, int), public.pending_returns() to authenticated;
