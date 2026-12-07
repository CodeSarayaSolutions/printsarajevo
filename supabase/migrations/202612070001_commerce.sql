-- Run this complete file in the SQL Editor of the shared Supabase project.
begin;
create schema if not exists printsarajevo;
grant usage on schema printsarajevo to anon, authenticated, service_role;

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
create table if not exists printsarajevo.gift_catalog (
  slug text primary key,
  name text not null,
  model_path text,
  base_price numeric(10,2) not null default 0 check (base_price >= 0),
  active boolean not null default true,
  sort_order integer not null
);
alter table printsarajevo.gift_catalog enable row level security;
revoke all on printsarajevo.gift_catalog from public,anon,authenticated;
grant select on printsarajevo.gift_catalog to anon, authenticated;
grant all on printsarajevo.gift_catalog to service_role;
drop policy if exists gift_catalog_active on printsarajevo.gift_catalog;
create policy gift_catalog_active on printsarajevo.gift_catalog for select to anon, authenticated using (active);

insert into printsarajevo.gift_catalog(slug, name, model_path, sort_order) values
 ('cup','Šolja','/gift/models/cup.glb',1), ('bag','Platnena torba','/gift/models/bag/scene.gltf',2),
 ('badge','Bedž','/gift/models/badge/scene.gltf',3), ('pen','Olovka','/gift/models/pen.glb',4),
 ('lighter','Upaljač','/gift/models/lighter.glb',5), ('cap','Kačket','/gift/models/cap.glb',6),
 ('shirt','Majica','/gift/models/shirt/scene.gltf',7), ('hoodie','Dukserica','/gift/models/hoodie.glb',8),
 ('poster','Poster',null,9) on conflict (slug) do nothing;
-- Independent shop membership. Supabase Auth supplies the verified user ID.
create table if not exists printsarajevo.staff (
  user_id uuid primary key, created_at timestamptz not null default now()
);
create table if not exists printsarajevo.profiles (
  user_id uuid primary key default auth.uid(), full_name text not null default '',
  phone text not null default '', address text not null default '', city text not null default '',
  postal_code text not null default '', created_at timestamptz not null default now()
);
create table if not exists printsarajevo.cart_items (
  user_id uuid not null default auth.uid(), id uuid not null,
  item jsonb not null check(jsonb_typeof(item)='object' and octet_length(item::text)<=33554432),
  primary key(user_id,id)
);
create table if not exists printsarajevo.saved_designs (
  user_id uuid not null default auth.uid(), href text not null, title text not null,
  updated_at timestamptz not null default now(), primary key(user_id,href)
);
-- A saved account bookmark keeps its BSC design beyond the guest sharing period.
create or replace function printsarajevo.keep_bookmarked_design() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if split_part(new.href,'?',1) in ('/studio/bsc','/studio/print') then
    update printsarajevo.bsc_designs set expires_at='infinity'
    where session_id=substring(new.href from '[?&]code=([A-F0-9]{32})(&|$)');
  end if;
  return new;
end $$;
revoke all on function printsarajevo.keep_bookmarked_design() from public,anon,authenticated;
drop trigger if exists ps_keep_design on printsarajevo.saved_designs;
create trigger ps_keep_design after insert or update on printsarajevo.saved_designs
for each row execute function printsarajevo.keep_bookmarked_design();
create table if not exists printsarajevo.gift_drafts (
  product text not null, code uuid not null, design_data jsonb not null, primary key(product,code)
);
create table if not exists printsarajevo.shop_settings (
  id integer primary key check(id=1), delivery_fee numeric(10,2) not null check(delivery_fee>=0),
  pickup_address text not null default ''
);
insert into printsarajevo.shop_settings(id,delivery_fee) values(1,12) on conflict do nothing;
create table if not exists printsarajevo.standard_products (
  slug text primary key, name text not null, price numeric(10,2) not null check(price>=0)
);
insert into printsarajevo.standard_products(slug,name,price) values
 ('majice/shirt','Majica',30), ('print/wallpaper','Tapeta',35), ('print/poster','Slika na platnu',25)
 on conflict do nothing;
alter table printsarajevo.standard_products enable row level security;
revoke all on printsarajevo.standard_products from public,anon,authenticated;
grant select on printsarajevo.standard_products to anon,authenticated,service_role;
grant update(price) on printsarajevo.standard_products to authenticated;
drop policy if exists public_prices on printsarajevo.standard_products;
create policy public_prices on printsarajevo.standard_products for select to anon,authenticated using(true);
create table if not exists printsarajevo.coupons (
  code text primary key check(code=upper(trim(code)) and length(code) between 1 and 40),
  percent numeric(5,2) not null check(percent>0 and percent<=100), active boolean not null default true,
  expires_at timestamptz, max_uses integer check(max_uses>0), uses integer not null default 0
);
create table if not exists printsarajevo.orders (
  id uuid primary key default gen_random_uuid(), request_id uuid not null unique, request_hash text not null,
  order_number text not null unique default ('PS-' || upper(replace(gen_random_uuid()::text,'-',''))),
  user_id uuid, customer jsonb not null, delivery_method text not null check(delivery_method in ('delivery','pickup')),
  pickup_address text, payment_method text not null check(payment_method in ('cod','inquiry','bankart_debit')),
  status text not null default 'pending' check(status in ('pending','confirmed','processing','printing','quality_check','shipped','delivered','cancelled','refunded')),
  subtotal numeric(12,2) not null, shipping numeric(10,2) not null, discount numeric(12,2) not null,
  total numeric(12,2), coupon text, created_at timestamptz not null default now()
);
create index if not exists ps_order_customer_date on printsarajevo.orders(user_id,created_at desc);
create table if not exists printsarajevo.order_items (
  id uuid primary key default gen_random_uuid(), order_id uuid not null references printsarajevo.orders(id),
  sku text not null, title text not null, quantity integer not null check(quantity between 1 and 999),
  unit_price numeric(10,2) not null, artwork jsonb not null
);
create index if not exists ps_order_lines on printsarajevo.order_items(order_id);
create table if not exists printsarajevo.order_events (
  id uuid primary key default gen_random_uuid(), order_id uuid not null references printsarajevo.orders(id),
  status text not null, changed_at timestamptz not null default now()
);
create index if not exists ps_events_order on printsarajevo.order_events(order_id);
create or replace function printsarajevo.record_order_status() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='INSERT' or new.status is distinct from old.status then
    insert into printsarajevo.order_events(order_id,status) values(new.id,new.status);
  end if;
  return new;
end $$;
drop trigger if exists ps_status_changed on printsarajevo.orders;
create trigger ps_status_changed after insert or update of status on printsarajevo.orders
for each row execute function printsarajevo.record_order_status();

create or replace function printsarajevo.is_staff() returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from printsarajevo.staff where user_id=auth.uid())
$$;
do $setup$
declare t text;
begin
  foreach t in array array['staff','profiles','cart_items','saved_designs','gift_drafts','shop_settings','coupons','orders','order_items','order_events'] loop
    execute format('alter table printsarajevo.%I enable row level security',t);
    execute format('revoke all on printsarajevo.%I from public,anon,authenticated',t);
    execute format('grant all on printsarajevo.%I to service_role',t);
  end loop;
  foreach t in array array['profiles','cart_items','saved_designs'] loop
    execute format('drop policy if exists owner_rows on printsarajevo.%I',t);
    execute format('create policy owner_rows on printsarajevo.%I for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid())',t);
    execute format('grant select,insert,update,delete on printsarajevo.%I to authenticated',t);
  end loop;
  foreach t in array array['profiles','inquiries','orders','gift_catalog','standard_products','shop_settings','coupons','bsc_models'] loop
    execute format('drop policy if exists staff_access on printsarajevo.%I',t);
    execute format('create policy staff_access on printsarajevo.%I for all to authenticated using(printsarajevo.is_staff()) with check(printsarajevo.is_staff())',t);
  end loop;
  foreach t in array array['order_items','order_events'] loop
    execute format('drop policy if exists order_reader on printsarajevo.%I',t);
    execute format('create policy order_reader on printsarajevo.%I for select to authenticated using(exists(select 1 from printsarajevo.orders o where o.id=order_id))',t);
    execute format('grant select on printsarajevo.%I to authenticated',t);
  end loop;
end $setup$;
drop policy if exists customer_orders on printsarajevo.orders;
create policy customer_orders on printsarajevo.orders for select to authenticated using(user_id=auth.uid());
grant select on printsarajevo.orders,printsarajevo.inquiries,printsarajevo.bsc_models,printsarajevo.coupons to authenticated;
grant update(status) on printsarajevo.orders to authenticated;
grant insert(code,percent,expires_at,max_uses,active), update(percent,active,expires_at,max_uses) on printsarajevo.coupons to authenticated;
grant update(base_price,active) on printsarajevo.gift_catalog to authenticated;
grant select on printsarajevo.shop_settings to anon,authenticated;
grant update(delivery_fee,pickup_address) on printsarajevo.shop_settings to authenticated;
drop policy if exists checkout_settings on printsarajevo.shop_settings;
create policy checkout_settings on printsarajevo.shop_settings for select to anon,authenticated using(true);

insert into printsarajevo.bsc_models(slug,id,name,price,color,zoom)
select slug,gen_random_uuid(),name,base_price,'#ffffff',1 from printsarajevo.gift_catalog where model_path is not null
on conflict(slug) do nothing;
grant update(price) on printsarajevo.bsc_models to authenticated;

-- Server validates the incoming identity and normalizes editor-specific lines.
-- Pricing, discounts, immutable artwork snapshots and coupon use are committed together.
create or replace function printsarajevo.checkout(
  p_user uuid, p_request uuid, p_hash text, p_customer jsonb, p_delivery text,
  p_coupon text, p_items jsonb, p_submit boolean, p_expected numeric, p_payment text default 'cod'
) returns jsonb language plpgsql set search_path='' as $$
declare
  ord printsarajevo.orders%rowtype; settings printsarajevo.shop_settings%rowtype;
  promo printsarajevo.coupons%rowtype; line jsonb; sku text; price numeric; label text; qty integer;
  lines jsonb='[]'; sub numeric=0; disc numeric=0; fee numeric; due numeric; quote boolean=false; result jsonb;
begin
  if p_payment not in ('cod','bankart_debit') then raise exception 'Neispravan način plaćanja.'; end if;
  if p_submit then
    perform pg_advisory_xact_lock(hashtextextended(p_request::text,0));
    select * into ord from printsarajevo.orders where request_id=p_request;
    if found then
      if ord.request_hash<>p_hash or ord.user_id is distinct from p_user then raise exception 'Ponovite potvrdu narudžbe.'; end if;
      return jsonb_build_object('number',ord.order_number,'total',ord.total,'quote',ord.payment_method='inquiry');
    end if;
  end if;
  if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items) not between 1 and 100 then raise exception 'Provjerite korpu.'; end if;
  select * into strict settings from printsarajevo.shop_settings where id=1;
  if p_delivery not in ('delivery','pickup') or (p_delivery='pickup' and settings.pickup_address='') then raise exception 'Dostava nije dostupna.'; end if;
  fee=case when p_delivery='pickup' then 0 else settings.delivery_fee end;
  for line in select value from jsonb_array_elements(p_items) loop
    sku=line->>'sku'; qty=(line->>'quantity')::integer;
    if qty is null or qty not between 1 and 999 then raise exception 'Neispravna količina.'; end if;
    if sku like 'gift/%' then
      select name,base_price into label,price from printsarajevo.gift_catalog where slug=split_part(sku,'/',2) and active;
    elsif sku like 'bsc/%' then
      select name,m.price into label,price from printsarajevo.bsc_models m where slug=split_part(sku,'/',2);
    else
      select name,p.price into label,price from printsarajevo.standard_products p where p.slug=sku;
    end if;
    if label is null then raise exception 'Proizvod više nije dostupan.'; end if;
    quote=quote or price=0;
    sub=sub+price*qty;
    lines=lines || jsonb_build_object('sku',sku,'title',label,'quantity',qty,'unit_price',price);
  end loop;
  if nullif(p_coupon,'') is not null then
    select * into promo from printsarajevo.coupons where code=upper(trim(p_coupon)) for update;
    if not found or not promo.active or promo.expires_at<=now() or promo.uses>=promo.max_uses or quote then
      raise exception 'Kupon nije primjenjiv.'; end if;
    disc=round(sub*promo.percent/100,2);
  end if;
  due=case when quote then null else sub+fee-disc end;
  result=jsonb_build_object('lines',lines,'subtotal',sub,'shipping',fee,'discount',disc,'total',due,'quote',quote);
  if not p_submit then return result; end if;
  if p_expected is distinct from due then raise exception 'Cijena je promijenjena. Provjerite iznos.'; end if;
  insert into printsarajevo.orders(request_id,request_hash,user_id,customer,delivery_method,pickup_address,payment_method,subtotal,discount,shipping,total,coupon)
    values(p_request,p_hash,p_user,p_customer,p_delivery,case when p_delivery='pickup' then settings.pickup_address end,
    case when quote then 'inquiry' else p_payment end,sub,disc,fee,due,promo.code) returning * into ord;
  insert into printsarajevo.order_items(order_id,sku,title,quantity,unit_price,artwork)
    select ord.id,l->>'sku',l->>'title',(l->>'quantity')::integer,(l->>'unit_price')::numeric,p_items->(n::integer-1)->'artwork'
    from jsonb_array_elements(lines) with ordinality as entries(l,n);
  if promo.code is not null then update printsarajevo.coupons set uses=uses+1 where code=promo.code; end if;
  return result || jsonb_build_object('number',ord.order_number);
end $$;
revoke all on function printsarajevo.checkout(uuid,uuid,text,jsonb,text,text,jsonb,boolean,numeric,text) from public,anon,authenticated;
grant execute on function printsarajevo.checkout(uuid,uuid,text,jsonb,text,text,jsonb,boolean,numeric,text) to service_role;
revoke all on function printsarajevo.record_order_status(),printsarajevo.is_staff() from public,anon,authenticated;
grant execute on function printsarajevo.is_staff() to authenticated,service_role;

alter table printsarajevo.orders add column if not exists payment_status text not null default 'pending',
  add column if not exists payment_reference text unique,
  add column if not exists payment_redirect text,
  add column if not exists updated_at timestamptz not null default now();
create table if not exists printsarajevo.payment_transactions(
  id uuid primary key default gen_random_uuid(), order_id uuid not null references printsarajevo.orders(id),
  order_number text, merchant_transaction_id text, gateway_uuid text, event_type text not null,
  payload jsonb not null default '{}', signature text, signature_valid boolean, idempotency_key text,
  event_key text unique, processed_at timestamptz, accepted boolean, rejection_reason text,
  created_at timestamptz not null default now()
);
create table if not exists printsarajevo.order_mail(
  id uuid primary key default gen_random_uuid(), order_id uuid not null references printsarajevo.orders(id),
  recipient text not null check(recipient in ('customer','staff')), lease_until timestamptz,
  attempts integer not null default 0, sent_at timestamptz, unique(order_id,recipient)
);
alter table printsarajevo.payment_transactions enable row level security;
alter table printsarajevo.order_mail enable row level security;
revoke all on printsarajevo.payment_transactions,printsarajevo.order_mail from public,anon,authenticated;
grant all on printsarajevo.payment_transactions,printsarajevo.order_mail to service_role;

create or replace function printsarajevo.queue_order_mail() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.payment_method<>'bankart_debit' or new.payment_status='paid' then
    insert into printsarajevo.order_mail(order_id,recipient)
      values(new.id,'customer'),(new.id,'staff') on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists ps_mail_created on printsarajevo.orders;
create trigger ps_mail_created after insert or update of payment_status on printsarajevo.orders
for each row execute function printsarajevo.queue_order_mail();
create or replace function printsarajevo.claim_mail(p_count integer) returns setof printsarajevo.order_mail
language sql set search_path='' as $$
  update printsarajevo.order_mail set lease_until=now()+interval '5 minutes', attempts=attempts+1
  where id in (select id from printsarajevo.order_mail where sent_at is null and
    (lease_until is null or lease_until<now()) order by attempts,id for update skip locked limit least(p_count,10))
  returning *
$$;
revoke all on function printsarajevo.queue_order_mail(),printsarajevo.claim_mail(integer) from public,anon,authenticated;
grant execute on function printsarajevo.claim_mail(integer) to service_role;
create or replace function printsarajevo.claim_and_apply_bankart_callback(
  p_order_id uuid,
  p_order_number text,
  p_merchant_transaction_id text,
  p_gateway_uuid text,
  p_event_key text,
  p_event_type text,
  p_payload jsonb,
  p_signature text,
  p_signature_valid boolean,
  p_idempotency_key text,
  p_kind text,
  p_outcome text,
  p_changed_by text
) returns jsonb
language plpgsql set search_path=''
as $$
declare
  v_inserted_id uuid;
  v_prev_status text;
  v_prev_payment text;
  v_total numeric;
  v_payment_reference text;
  v_original_uuid text;
  v_reference_uuid text;
  v_currency text;
  v_amount numeric;
  v_refund_sum numeric;
  v_next_status text;
  v_next_payment text;
  v_enqueue boolean := false;
  v_note text;
  v_kind text := lower(coalesce(p_kind, 'unknown'));
  v_outcome text := lower(coalesce(p_outcome, 'pending'));
  v_valid boolean := true;
  v_reason text;
begin
  insert into printsarajevo.payment_transactions (
    order_id,
    order_number,
    merchant_transaction_id,
    gateway_uuid,
    event_type,
    payload,
    signature,
    signature_valid,
    idempotency_key,
    event_key,
    processed_at
  ) values (
    p_order_id,
    p_order_number,
    p_merchant_transaction_id,
    p_gateway_uuid,
    coalesce(p_event_type, 'callback'),
    coalesce(p_payload, '{}'::jsonb),
    p_signature,
    p_signature_valid,
    p_idempotency_key,
    p_event_key,
    now()
  )
  on conflict (event_key) where event_key is not null
  do nothing
  returning id into v_inserted_id;

  if v_inserted_id is null then
    return jsonb_build_object(
      'duplicate', true,
      'applied', false,
      'enqueued_notification', false
    );
  end if;

  select o.status, o.payment_status, o.total, o.payment_reference
    into v_prev_status, v_prev_payment, v_total, v_payment_reference
  from printsarajevo.orders o
  where o.id = p_order_id and o.payment_method='bankart_debit'
  for update;

  if v_prev_status is null then
    raise exception 'order % not found', p_order_id;
  end if;

  select coalesce(nullif(t.gateway_uuid, ''), nullif(t.payload->>'uuid', ''))
    into v_original_uuid
  from printsarajevo.payment_transactions t
  where t.order_id = p_order_id
    and t.event_type in ('init_response', 'callback') and (t.accepted is true or t.event_type='init_response')
    and coalesce(nullif(t.gateway_uuid, ''), nullif(t.payload->>'uuid', '')) is not null
    and (
      t.event_type = 'init_response'
      or coalesce(t.payload->>'transactionType', '') = ''
      or upper(replace(coalesce(t.payload->>'transactionType', ''), '_', '-')) like 'DEBIT%'
    )
  order by t.created_at asc
  limit 1;

  v_reference_uuid := coalesce(
    nullif(p_payload->>'referenceUuid', ''),
    nullif(p_payload->'chargebackData'->>'originalUuid', ''),
    nullif(p_payload->'chargebackData'->>'referenceUuid', ''),
    nullif(p_payload->'chargebackReversalData'->>'originalUuid', ''),
    nullif(p_payload->'chargebackReversalData'->>'referenceUuid', '')
  );
  v_currency := upper(coalesce(p_payload->>'currency', ''));
  if (p_payload ? 'amount') and (p_payload->>'amount') ~ '^-?[0-9]+(\.[0-9]+)?$' then
    v_amount := (p_payload->>'amount')::numeric;
  end if;

  if v_kind = 'purchase' then
    if p_merchant_transaction_id is null
       or p_merchant_transaction_id is distinct from v_payment_reference then
      v_valid := false;
      v_reason := 'merchant_transaction_mismatch';
    elsif v_currency is distinct from 'BAM' then
      v_valid := false;
      v_reason := 'currency_mismatch';
    elsif v_amount is null or abs(v_amount - v_total) > 0.009 then
      v_valid := false;
      v_reason := 'amount_mismatch';
    end if;
  elsif v_kind in ('refund', 'reversal') then
    if p_merchant_transaction_id is distinct from v_payment_reference
       and (v_original_uuid is null or v_reference_uuid is null or v_reference_uuid is distinct from v_original_uuid) then
      v_valid := false;
      v_reason := 'refund_identity_mismatch';
    elsif v_kind = 'refund' then
      if v_currency <> '' and v_currency is distinct from 'BAM' then
        v_valid := false;
        v_reason := 'currency_mismatch';
      elsif v_amount is null or v_amount <= 0 then
        v_valid := false;
        v_reason := 'refund_amount_invalid';
      elsif v_amount - v_total > 0.009 then
        v_valid := false;
        v_reason := 'refund_amount_exceeds_total';
      end if;
    end if;
  else
    v_valid := false;
    v_reason := 'unknown_transaction_type';
  end if;

  update printsarajevo.payment_transactions
  set
    accepted = v_valid,
    rejection_reason = case when v_valid then null else v_reason end
  where id = v_inserted_id;

  v_next_status := v_prev_status;
  v_next_payment := v_prev_payment;

  -- SQL sum uses accepted IS TRUE (rejected identity/currency/amount rows excluded).
  if v_valid and v_kind = 'refund' and v_outcome = 'paid' then
    select coalesce(sum(
      case
        when (t.payload->>'amount') ~ '^-?[0-9]+(\.[0-9]+)?$'
          then (t.payload->>'amount')::numeric
        else 0
      end
    ), 0)
      into v_refund_sum
    from printsarajevo.payment_transactions t
    where t.order_id = p_order_id
      and t.event_key is not null
      and t.accepted is true
      and upper(replace(coalesce(t.payload->>'transactionType', ''), '_', '-'))
        in ('REFUND', 'REFUND-WITH-DATA', 'CHARGEBACK')
      and (
        upper(coalesce(t.payload->>'result', '')) = 'OK'
        or upper(coalesce(t.payload->>'transactionStatus', '')) in ('SUCCESS', 'OK', 'FINISHED')
      );

    if v_refund_sum + 0.009 < v_total then
      v_next_payment := 'partially_refunded';
    else
      v_next_payment := 'refunded';
    end if;
    v_note := format('Bankart %s: %s', coalesce(p_event_type, 'callback'), v_next_payment);
  elsif v_valid and v_kind = 'purchase' and v_outcome = 'paid' then
    if v_prev_payment in ('pending', 'failed') then
      v_next_payment := 'paid';
      v_enqueue := true;
    end if;
    if v_prev_status = 'pending' and v_next_payment = 'paid' then
      v_next_status := 'confirmed';
    end if;
    v_note := format('Bankart %s: payment approved', coalesce(p_event_type, 'callback'));
  elsif v_valid and v_kind = 'purchase' and v_outcome = 'failed' then
    if v_prev_payment not in ('paid', 'refunded', 'partially_refunded') then
      v_next_payment := 'failed';
    end if;
    v_note := format('Bankart %s: payment failed', coalesce(p_event_type, 'callback'));
  elsif v_kind = 'reversal' then
    v_note := format('Bankart %s: chargeback reversal recorded for review', coalesce(p_event_type, 'callback'));
  else
    v_note := format('Bankart %s: ignored (%s)', coalesce(p_event_type, 'callback'), coalesce(v_reason, v_kind));
  end if;

  if v_next_status is distinct from v_prev_status
     or v_next_payment is distinct from v_prev_payment then
    update printsarajevo.orders
    set
      status = v_next_status,
      payment_status = v_next_payment,
      updated_at = now()
    where id = p_order_id;

    return jsonb_build_object(
      'duplicate', false,
      'applied', true,
      'enqueued_notification', v_enqueue,
      'status', v_next_status,
      'payment_status', v_next_payment,
      'previous_status', v_prev_status,
      'previous_payment_status', v_prev_payment
    );
  end if;

  return jsonb_build_object(
    'duplicate', false,
    'applied', false,
    'enqueued_notification', false,
    'status', v_prev_status,
    'payment_status', v_prev_payment,
    'reason', v_reason
  );
end;
$$;
revoke all on function printsarajevo.claim_and_apply_bankart_callback(uuid,text,text,text,text,text,jsonb,text,boolean,text,text,text,text) from public,anon,authenticated;
grant execute on function printsarajevo.claim_and_apply_bankart_callback(uuid,text,text,text,text,text,jsonb,text,boolean,text,text,text,text) to service_role;
notify pgrst,'reload schema';
commit;
