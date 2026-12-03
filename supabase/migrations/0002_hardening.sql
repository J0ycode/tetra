-- Security hardening from RLS audit

-- New signups start inactive; admin activates. Also disable signups in Auth settings.
alter table profiles alter column active set default false;

-- Profiles: users may only edit name/phone; admin changes go through RPC
revoke update on profiles from authenticated;
grant update (full_name, phone) on profiles to authenticated;

create function admin_update_profile(p_id uuid, p_role user_role, p_active boolean, p_full_name text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not current_role_is('admin') then raise exception 'admin only'; end if;
  update profiles set role = p_role, active = p_active, full_name = coalesce(p_full_name, full_name) where id = p_id;
end $$;

-- Anon gets nothing
revoke all on all tables in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;

-- Writes to stock/orders/invoices only via future security-definer RPCs
revoke insert, update, delete on stock, stock_movements, orders, order_items, invoices from authenticated;
revoke update, delete on payments, customer_ledger from authenticated;

-- Function execute grants
revoke execute on function current_role_is(user_role), is_staff() from public, anon;
grant execute on function current_role_is(user_role), is_staff() to authenticated;
revoke execute on function payments_to_ledger(), handle_new_user(), handle_new_product(), guard_profile_role() from public, anon, authenticated;
revoke execute on function admin_update_profile(uuid, user_role, boolean, text) from public, anon;
grant execute on function admin_update_profile(uuid, user_role, boolean, text) to authenticated;

-- Salesman policies require active salesman; salesman cannot set credit terms
drop policy customers_read on customers;
create policy customers_read on customers for select to authenticated
  using (current_role_is('admin') or (current_role_is('salesman') and salesman_id = auth.uid()));

drop policy customers_salesman_insert on customers;
create policy customers_salesman_insert on customers for insert to authenticated with check (
  current_role_is('admin') or (current_role_is('salesman') and salesman_id = auth.uid()
    and credit_limit = 0 and credit_days = 0 and active));

drop policy ledger_read on customer_ledger;
create policy ledger_read on customer_ledger for select to authenticated
  using (current_role_is('admin') or (current_role_is('salesman')
    and exists (select 1 from customers c where c.id = customer_id and c.salesman_id = auth.uid())));

drop policy payments_read on payments;
create policy payments_read on payments for select to authenticated
  using (current_role_is('admin') or (current_role_is('salesman') and received_by = auth.uid()));

drop policy payments_insert on payments;
create policy payments_insert on payments for insert to authenticated
  with check (received_by = auth.uid() and (current_role_is('admin')
    or (current_role_is('salesman')
      and exists (select 1 from customers c where c.id = customer_id and c.salesman_id = auth.uid()))));

-- Storage: enforce type/size at bucket level, allow cleanup
update storage.buckets
set file_size_limit = 2097152, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
where id = 'product-images';

create policy product_images_delete on storage.objects for delete to authenticated
  using (bucket_id = 'product-images' and (current_role_is('admin') or current_role_is('inventory')));
