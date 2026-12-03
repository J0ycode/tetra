-- Up to 2 photos per product. images[1] is the primary photo; image_url mirrors it
-- so existing readers of image_url keep working.
begin;

alter table public.products
  add column if not exists images text[] not null default '{}';

alter table public.products
  drop constraint if exists products_images_max2;
alter table public.products
  add constraint products_images_max2 check (cardinality(images) <= 2);

update public.products
   set images = array[image_url]
 where image_url is not null and cardinality(images) = 0;

create or replace function public.products_sync_image_url()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- Legacy writer changed only image_url: reflect it into images.
  if tg_op = 'UPDATE'
     and new.images is not distinct from old.images
     and new.image_url is distinct from old.image_url then
    if new.image_url is null then
      new.images := '{}';
    elsif cardinality(new.images) = 0 then
      new.images := array[new.image_url];
    else
      new.images[1] := new.image_url;
    end if;
  elsif tg_op = 'INSERT' and cardinality(new.images) = 0 and new.image_url is not null then
    new.images := array[new.image_url];
  end if;
  new.image_url := new.images[1];
  return new;
end;
$$;

drop trigger if exists products_sync_image_url on public.products;
create trigger products_sync_image_url
  before insert or update of images, image_url on public.products
  for each row execute function public.products_sync_image_url();

commit;
