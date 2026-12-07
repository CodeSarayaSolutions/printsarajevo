-- Run this complete file in the SQL Editor of the shared Supabase project.
begin;
create schema if not exists printsarajevo;
grant usage on schema printsarajevo to anon, authenticated, service_role;

insert into storage.buckets (id, name, public)
values ('printsarajevo3d','printsarajevo3d',false)
on conflict (id) do nothing;
do $bucket$
begin
  if exists(select 1 from storage.buckets where id='printsarajevo3d' and public) then
    raise exception 'printsarajevo3d already exists as a public bucket. Customer artwork requires a private bucket.';
  end if;
end
$bucket$;

create table if not exists printsarajevo.inquiries (
  id uuid primary key,
  kind text not null check(kind in ('cart','business')),
  customer_name text not null,
  email text not null,
  company text not null default '',
  message text not null default '',
  items jsonb not null check(jsonb_typeof(items)='array'),
  artwork_path text,
  created_at timestamptz not null default now()
);
alter table printsarajevo.inquiries enable row level security;
revoke all on printsarajevo.inquiries from public, anon, authenticated;
grant select, insert on printsarajevo.inquiries to service_role;
-- Bearer codes allow a customer to reopen and update a saved shirt design.
create table if not exists printsarajevo.apparel_designs (
  code uuid primary key default gen_random_uuid(),
  design_data jsonb not null check (jsonb_typeof(design_data) = 'object'),
  updated_at timestamptz not null default now()
);
alter table printsarajevo.apparel_designs enable row level security;
revoke all on printsarajevo.apparel_designs from public, anon, authenticated;
grant select, update, insert on printsarajevo.apparel_designs to service_role;

create table if not exists printsarajevo.bsc_designs (
  id uuid primary key default gen_random_uuid(), session_id text unique not null,
  product_id uuid, name text, design_data jsonb not null, preview_url text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), expires_at timestamptz
);
create table if not exists printsarajevo.bsc_models (
  slug text primary key, id uuid not null, name text not null, price numeric not null, color text not null, zoom numeric not null
);
alter table printsarajevo.bsc_models enable row level security;
alter table printsarajevo.bsc_designs enable row level security;
revoke all on printsarajevo.bsc_models, printsarajevo.bsc_designs from public, anon, authenticated;
grant select on printsarajevo.bsc_models to service_role;
grant select, insert, update on printsarajevo.bsc_designs to service_role;
do $bsc$
begin
  if to_regclass('b2bprint.products') is not null then
    insert into printsarajevo.bsc_models(slug,id,name,price,color,zoom)
    select distinct on (model) model,id,name,coalesce(sale_price,base_price,0),coalesce(default_color,'#ffffff'),coalesce(zoom_editor,1)
    from (select p.*,substring(model_path from '/(shirt|hoodie|cap|cup|pen|bag|badge|lighter)(?:[.]glb|/scene[.]gltf)$') as model
          from b2bprint.products p) models
    where model is not null order by model,id on conflict (slug) do nothing;
  end if;
end
$bsc$;

create table if not exists printsarajevo.gift_catalog (
  slug text primary key,
  name text not null,
  model_path text,
  base_price numeric(10,2) not null default 0 check (base_price >= 0),
  active boolean not null default true,
  sort_order integer not null
);
alter table printsarajevo.gift_catalog enable row level security;
grant select on printsarajevo.gift_catalog to anon, authenticated;
grant all on printsarajevo.gift_catalog to service_role;
drop policy if exists gift_catalog_active on printsarajevo.gift_catalog;
create policy gift_catalog_active on printsarajevo.gift_catalog for select to anon, authenticated using (active);

create temporary table ps_gift_seed (like printsarajevo.gift_catalog including defaults) on commit drop;
insert into ps_gift_seed(slug, name, model_path, sort_order) values
 ('cup','Šolja','/gift/models/cup.glb',1), ('bag','Platnena torba','/gift/models/bag/scene.gltf',2),
 ('badge','Bedž','/gift/models/badge/scene.gltf',3), ('pen','Olovka','/gift/models/pen.glb',4),
 ('lighter','Upaljač','/gift/models/lighter.glb',5), ('cap','Kačket','/gift/models/cap.glb',6),
 ('shirt','Majica','/gift/models/shirt/scene.gltf',7), ('hoodie','Dukserica','/gift/models/hoodie.glb',8),
 ('poster','Poster',null,9);

-- Preserve configured active status, names and prices from the legacy catalog at migration time.
do $gift_migration$
begin
  if to_regclass('giftshop.editor_products') is not null then
    update ps_gift_seed g
    set name = p.name, base_price = coalesce(p.base_price, 0), active = coalesce(p.is_active, true)
    from giftshop.editor_products p
    where (p.editor_type = '2d' and g.slug = 'poster' and lower(p.name) = 'poster')
       or (p.editor_type = '3d' and split_part(p.model_path, '?', 1) like '%/' || g.slug || '.glb');
  end if;
end
$gift_migration$;

insert into printsarajevo.gift_catalog(slug,name,model_path,base_price,active,sort_order)
select slug,name,model_path,base_price,active,sort_order from ps_gift_seed
on conflict (slug) do nothing;

notify pgrst, 'reload schema';
commit;
