-- Phase 1: core schema, roles, RLS, credit ledger
create extension if not exists pgcrypto;

create type user_role as enum ('admin', 'salesman', 'inventory');
create type order_status as enum (
  'draft', 'placed', 'needs_review', 'confirmed', 'packing', 'packed',
  'invoiced', 'dispatched', 'delivered', 'cancelled'
);
create type movement_type as enum ('purchase', 'reserve', 'release', 'dispatch', 'adjust', 'return');
create type ledger_type as enum ('invoice', 'payment', 'credit_note', 'opening', 'adjust');
create type payment_mode as enum ('cash', 'upi', 'bank', 'cheque', 'other');

-- Company (single row)
create table company (
  id int primary key default 1 check (id = 1),
  name text not null,
  gstin text,
  state_code char(2) not null,
  address text,
  phone text,
  invoice_prefix text not null default 'INV',
  updated_at timestamptz not null default now()
);

create table profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  phone text,
  role user_role not null default 'salesman',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  sort int not null default 0
);

create table products (
  id uuid primary key default gen_random_uuid(),
  sku text not null unique,
  name text not null,
  category_id uuid references categories (id) on delete set null,
  hsn text not null,
  gst_rate numeric(5, 2) not null check (gst_rate in (0, 0.25, 3, 5, 12, 18, 28)),
  price numeric(12, 2) not null check (price >= 0), -- GST exclusive
  mrp numeric(12, 2),
  unit text not null default 'pcs',
  pack_size int not null default 1 check (pack_size > 0),
  image_url text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index products_category_idx on products (category_id);

create table stock (
  product_id uuid primary key references products (id) on delete cascade,
  on_hand int not null default 0 check (on_hand >= 0),
  reserved int not null default 0 check (reserved >= 0),
  reorder_level int not null default 0,
  updated_at timestamptz not null default now()
);

create table stock_movements (
  id bigint generated always as identity primary key,
  product_id uuid not null references products (id),
  type movement_type not null,
  qty int not null,
  ref_type text,
  ref_id uuid,
  reason text,
  created_by uuid references profiles (id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index stock_movements_product_idx on stock_movements (product_id, created_at desc);

create table customers (
  id uuid primary key default gen_random_uuid(),
  shop_name text not null,
  contact_name text,
  phone text,
  gstin text check (gstin is null or gstin ~ '^[0-9]{2}[A-Z0-9]{13}$'),
  state_code char(2) not null,
  address text,
  salesman_id uuid references profiles (id) on delete set null,
  credit_limit numeric(12, 2) not null default 0 check (credit_limit >= 0),
  credit_days int not null default 0 check (credit_days >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index customers_salesman_idx on customers (salesman_id);

-- Credit ledger: debit = customer owes more, credit = customer paid
create table customer_ledger (
  id bigint generated always as identity primary key,
  customer_id uuid not null references customers (id),
  type ledger_type not null,
  debit numeric(12, 2) not null default 0 check (debit >= 0),
  credit numeric(12, 2) not null default 0 check (credit >= 0),
  ref_id uuid,
  note text,
  created_by uuid references profiles (id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index customer_ledger_customer_idx on customer_ledger (customer_id, created_at);

create table payments (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers (id),
  amount numeric(12, 2) not null check (amount > 0),
  mode payment_mode not null,
  reference text,
  received_by uuid references profiles (id) default auth.uid(),
  received_at timestamptz not null default now()
);

create view customer_balances with (security_invoker = true) as
select c.id as customer_id,
       c.credit_limit,
       coalesce(sum(l.debit - l.credit), 0)::numeric(12, 2) as outstanding,
       (c.credit_limit - coalesce(sum(l.debit - l.credit), 0))::numeric(12, 2) as available_credit
from customers c
left join customer_ledger l on l.customer_id = c.id
group by c.id;

-- Payment writes a ledger credit
create function payments_to_ledger() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into customer_ledger (customer_id, type, credit, ref_id, note, created_by)
  values (new.customer_id, 'payment', new.amount, new.id, new.mode || coalesce(' ' || new.reference, ''), new.received_by);
  return new;
end $$;
create trigger payments_ledger after insert on payments for each row execute function payments_to_ledger();

-- Orders / invoices (filled in phases 2-4)
create table orders (
  id uuid primary key default gen_random_uuid(),
  order_no bigint generated always as identity unique,
  customer_id uuid not null references customers (id),
  salesman_id uuid not null references profiles (id) default auth.uid(),
  status order_status not null default 'placed',
  is_interstate boolean not null default false,
  taxable_total numeric(12, 2) not null default 0,
  cgst_total numeric(12, 2) not null default 0,
  sgst_total numeric(12, 2) not null default 0,
  igst_total numeric(12, 2) not null default 0,
  round_off numeric(6, 2) not null default 0,
  grand_total numeric(12, 2) not null default 0,
  notes text,
  client_id uuid unique, -- offline idempotency key
  box_count int,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index orders_status_idx on orders (status, created_at desc);
create index orders_salesman_idx on orders (salesman_id, created_at desc);

create table order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders (id) on delete cascade,
  product_id uuid not null references products (id),
  qty int not null check (qty > 0),
  rate numeric(12, 2) not null,
  gst_rate numeric(5, 2) not null,
  hsn text not null,
  taxable numeric(12, 2) not null,
  cgst numeric(12, 2) not null default 0,
  sgst numeric(12, 2) not null default 0,
  igst numeric(12, 2) not null default 0
);
create index order_items_order_idx on order_items (order_id);

create table invoices (
  id uuid primary key default gen_random_uuid(),
  invoice_no text not null unique,
  fy text not null,
  seq int not null,
  order_id uuid not null unique references orders (id),
  pdf_path text,
  eway_bill_no text,
  vehicle_no text,
  created_at timestamptz not null default now(),
  unique (fy, seq)
);

-- Role helpers
create function current_role_is(r user_role) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = r and active)
$$;

create function is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and active)
$$;

-- New auth user -> profile (role always salesman; admin promotes)
create function handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, full_name) values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

-- New product -> stock row
create function handle_new_product() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into stock (product_id) values (new.id);
  return new;
end $$;
create trigger on_product_created after insert on products for each row execute function handle_new_product();

-- Block non-admins from changing role or active flag
create function guard_profile_role() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (new.role is distinct from old.role or new.active is distinct from old.active) and not current_role_is('admin') then
    raise exception 'only admin can change role or active';
  end if;
  return new;
end $$;
create trigger profiles_role_guard before update on profiles for each row execute function guard_profile_role();

-- RLS
alter table company enable row level security;
alter table profiles enable row level security;
alter table categories enable row level security;
alter table products enable row level security;
alter table stock enable row level security;
alter table stock_movements enable row level security;
alter table customers enable row level security;
alter table customer_ledger enable row level security;
alter table payments enable row level security;
alter table orders enable row level security;
alter table order_items enable row level security;
alter table invoices enable row level security;

create policy company_read on company for select using (is_staff());
create policy company_admin on company for all using (current_role_is('admin')) with check (current_role_is('admin'));

create policy profiles_self_read on profiles for select using (id = auth.uid() or current_role_is('admin'));
create policy profiles_self_update on profiles for update using (id = auth.uid() or current_role_is('admin'));

create policy categories_read on categories for select using (is_staff());
create policy categories_write on categories for all
  using (current_role_is('admin') or current_role_is('inventory'))
  with check (current_role_is('admin') or current_role_is('inventory'));

create policy products_read on products for select using (is_staff());
create policy products_write on products for all
  using (current_role_is('admin') or current_role_is('inventory'))
  with check (current_role_is('admin') or current_role_is('inventory'));

create policy stock_read on stock for select using (is_staff());
create policy movements_read on stock_movements for select
  using (current_role_is('admin') or current_role_is('inventory'));
-- stock / movement writes only via security-definer RPCs (later phases)

create policy customers_read on customers for select
  using (current_role_is('admin') or salesman_id = auth.uid());
create policy customers_salesman_insert on customers for insert
  with check (current_role_is('admin') or (current_role_is('salesman') and salesman_id = auth.uid()));
create policy customers_admin_write on customers for update
  using (current_role_is('admin')) with check (current_role_is('admin'));

create policy ledger_read on customer_ledger for select
  using (current_role_is('admin')
    or exists (select 1 from customers c where c.id = customer_id and c.salesman_id = auth.uid()));
create policy ledger_admin_insert on customer_ledger for insert
  with check (current_role_is('admin') and type in ('opening', 'adjust', 'credit_note'));

create policy payments_read on payments for select
  using (current_role_is('admin') or received_by = auth.uid());
create policy payments_insert on payments for insert
  with check (received_by = auth.uid() and (current_role_is('admin')
    or exists (select 1 from customers c where c.id = customer_id and c.salesman_id = auth.uid())));

create policy orders_read on orders for select
  using (current_role_is('admin') or current_role_is('inventory') or salesman_id = auth.uid());
create policy order_items_read on order_items for select
  using (exists (select 1 from orders o where o.id = order_id));
create policy invoices_read on invoices for select
  using (exists (select 1 from orders o where o.id = order_id));
-- order / invoice writes via RPCs in phases 2-4

-- Product images bucket
insert into storage.buckets (id, name, public) values ('product-images', 'product-images', true)
on conflict (id) do nothing;
create policy product_images_write on storage.objects for insert
  with check (bucket_id = 'product-images' and (current_role_is('admin') or current_role_is('inventory')));
create policy product_images_update on storage.objects for update
  using (bucket_id = 'product-images' and (current_role_is('admin') or current_role_is('inventory')));
