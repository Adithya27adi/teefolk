-- ============================================================================
-- TEEFOLK — Complete Supabase Schema (Catalogue + Likes + Feedback + Admin)
-- Run this entire script in your Supabase Project -> SQL Editor -> New Query.
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Admin Authorization Table & Helper
-- ----------------------------------------------------------------------------
create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  created_at timestamptz not null default now()
);

alter table public.admin_users enable row level security;

drop policy if exists "Allow user to read own admin record" on public.admin_users;
create policy "Allow user to read own admin record"
  on public.admin_users
  for select
  to authenticated
  using (user_id = auth.uid());

create or replace function public.is_admin()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1
    from public.admin_users au
    where au.user_id = auth.uid()
  );
$$;

-- ----------------------------------------------------------------------------
-- 2. Categories Table
-- ----------------------------------------------------------------------------
create table if not exists public.categories (
  category_id text primary key,
  category_name text not null,
  slug text not null unique,
  description text default '',
  image_url text default '',
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_categories_active_sort
  on public.categories (active, sort_order, category_name);

alter table public.categories enable row level security;

drop policy if exists "Public read active categories" on public.categories;
create policy "Public read active categories"
  on public.categories
  for select
  to anon
  using (active = true);

drop policy if exists "Admin full access categories" on public.categories;
create policy "Admin full access categories"
  on public.categories
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ----------------------------------------------------------------------------
-- 3. Products Table
-- ----------------------------------------------------------------------------
create table if not exists public.products (
  product_id text primary key,
  product_name text not null,
  category_id text not null references public.categories(category_id) on update cascade on delete restrict,
  description text default '',
  image_1 text default '',
  image_2 text default '',
  extra_images jsonb not null default '[]'::jsonb,
  quality_prices text default '',
  colors text default '',
  sizes text default '',
  in_stock boolean not null default true,
  active boolean not null default true,
  sort_order integer not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.products
  add column if not exists sort_order integer not null default 100;

create index if not exists idx_products_category_sort
  on public.products (category_id, sort_order, created_at desc);

create index if not exists idx_products_active_created
  on public.products (active, created_at desc);

create index if not exists idx_products_category
  on public.products (category_id);

alter table public.products enable row level security;

drop policy if exists "Public read active products" on public.products;
create policy "Public read active products"
  on public.products
  for select
  to anon
  using (active = true);

drop policy if exists "Admin full access products" on public.products;
create policy "Admin full access products"
  on public.products
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ----------------------------------------------------------------------------
-- 4. Hero Slides & Site Offers Tables (Admin-manageable)
-- ----------------------------------------------------------------------------
create table if not exists public.hero_slides (
  id uuid primary key default gen_random_uuid(),
  image_url text not null,
  tag text default '',
  heading text default '',
  description text default '',
  button_text text default '',
  button_link text default '',
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.hero_slides enable row level security;

drop policy if exists "Public read active hero slides" on public.hero_slides;
create policy "Public read active hero slides"
  on public.hero_slides
  for select
  to anon
  using (active = true);

drop policy if exists "Admin full access hero slides" on public.hero_slides;
create policy "Admin full access hero slides"
  on public.hero_slides
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create table if not exists public.site_offers (
  id uuid primary key default gen_random_uuid(),
  title text not null default 'Launching Offer',
  message text not null,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

alter table public.site_offers enable row level security;

drop policy if exists "Public read active site offers" on public.site_offers;
create policy "Public read active site offers"
  on public.site_offers
  for select
  to anon
  using (active = true);

drop policy if exists "Admin full access site offers" on public.site_offers;
create policy "Admin full access site offers"
  on public.site_offers
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ----------------------------------------------------------------------------
-- 4b. Coupons Table (Admin-manageable)
-- ----------------------------------------------------------------------------
create table if not exists public.coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  target_quality text not null default 'ALL',
  pricing_mode text not null default 'fixed_price' check (pricing_mode in ('fixed_price', 'flat_discount')),
  amount integer not null check (amount > 0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.coupons
  add column if not exists target_quality text not null default 'ALL';

alter table public.coupons
  drop constraint if exists coupons_code_key;

create unique index if not exists idx_coupons_code_quality
  on public.coupons (code, target_quality);

alter table public.coupons enable row level security;

drop policy if exists "Public read active coupons" on public.coupons;
create policy "Public read active coupons"
  on public.coupons
  for select
  to anon
  using (active = true);

drop policy if exists "Admin full access coupons" on public.coupons;
create policy "Admin full access coupons"
  on public.coupons
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ----------------------------------------------------------------------------
-- 5. Product Likes & Customer Feedback (Preserved)
-- ----------------------------------------------------------------------------
create table if not exists public.product_likes (
  id uuid primary key default gen_random_uuid(),
  product_id text not null,
  visitor_id text not null,
  created_at timestamptz not null default now(),
  constraint product_likes_unique_vote unique (product_id, visitor_id)
);

create index if not exists idx_product_likes_product_id
  on public.product_likes (product_id);

create index if not exists idx_product_likes_visitor_id
  on public.product_likes (visitor_id);

alter table public.product_likes enable row level security;

create table if not exists public.customer_feedback (
  id uuid primary key default gen_random_uuid(),
  feedback text not null check (char_length(trim(feedback)) >= 3 and char_length(feedback) <= 1000),
  category text,
  whatsapp_number text,
  image_url text,
  created_at timestamptz not null default now()
);

alter table public.customer_feedback
  add column if not exists whatsapp_number text;

alter table public.customer_feedback
  add column if not exists image_url text;

alter table public.customer_feedback enable row level security;

drop policy if exists "Allow anon insert feedback" on public.customer_feedback;
create policy "Allow anon insert feedback"
  on public.customer_feedback
  for insert
  to anon
  with check (
    char_length(trim(feedback)) >= 3
    and char_length(feedback) <= 1000
    and (category is null or char_length(category) <= 80)
    and (whatsapp_number is null or char_length(whatsapp_number) <= 25)
    and (image_url is null or char_length(image_url) <= 500)
  );

drop policy if exists "Admin read and delete feedback" on public.customer_feedback;
create policy "Admin read and delete feedback"
  on public.customer_feedback
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Storage bucket for customer feedback reference images
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'feedback-images',
  'feedback-images',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
on conflict (id) do nothing;

drop policy if exists "Allow anon upload feedback images" on storage.objects;
create policy "Allow anon upload feedback images"
  on storage.objects
  for insert
  to anon
  with check (bucket_id = 'feedback-images');

drop policy if exists "Public read feedback images" on storage.objects;
create policy "Public read feedback images"
  on storage.objects
  for select
  to public
  using (bucket_id = 'feedback-images');

-- ----------------------------------------------------------------------------
-- 6. RPCs for Likes
-- ----------------------------------------------------------------------------
create or replace function public.get_like_summary(p_visitor_id text default '')
returns table (
  product_id text,
  like_count bigint,
  liked_by_visitor boolean
)
language sql
security definer
set search_path = public
as $$
  select
    pl.product_id,
    count(*)::bigint as like_count,
    bool_or(pl.visitor_id = nullif(trim(p_visitor_id), '')) as liked_by_visitor
  from public.product_likes pl
  group by pl.product_id;
$$;

create or replace function public.toggle_product_like(
  p_product_id text,
  p_visitor_id text
)
returns table (
  product_id text,
  like_count bigint,
  liked_by_visitor boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_product_id text := trim(coalesce(p_product_id, ''));
  v_visitor_id text := trim(coalesce(p_visitor_id, ''));
  v_deleted boolean := false;
begin
  if v_product_id = '' or char_length(v_product_id) > 64 then
    raise exception 'Invalid product_id';
  end if;

  if v_visitor_id = '' or char_length(v_visitor_id) > 128 then
    raise exception 'Invalid visitor_id';
  end if;

  delete from public.product_likes pl
  where pl.product_id = v_product_id
    and pl.visitor_id = v_visitor_id;

  if found then
    v_deleted := true;
  else
    insert into public.product_likes (product_id, visitor_id)
    values (v_product_id, v_visitor_id)
    on conflict on constraint product_likes_unique_vote do nothing;
  end if;

  return query
  select
    v_product_id as product_id,
    (select count(*)::bigint from public.product_likes pl where pl.product_id = v_product_id) as like_count,
    (not v_deleted) as liked_by_visitor;
end;
$$;

-- ----------------------------------------------------------------------------
-- 7. Explicit Grants & Schema Cache Reload
-- ----------------------------------------------------------------------------
grant usage on schema public to anon, authenticated;

grant select on public.categories to anon;
grant select on public.products to anon;
grant select on public.hero_slides to anon;
grant select on public.site_offers to anon;
grant select on public.coupons to anon;
grant insert on public.customer_feedback to anon;

grant select on public.admin_users to authenticated;
grant select, insert, update, delete on public.categories to authenticated;
grant select, insert, update, delete on public.products to authenticated;
grant select, insert, update, delete on public.hero_slides to authenticated;
grant select, insert, update, delete on public.site_offers to authenticated;
grant select, insert, update, delete on public.coupons to authenticated;
grant select, delete on public.customer_feedback to authenticated;

grant execute on function public.is_admin() to authenticated;
grant execute on function public.get_like_summary(text) to anon, authenticated;
grant execute on function public.toggle_product_like(text, text) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 8. Storefront Visitor Analytics & Admin Growth Stats
-- ----------------------------------------------------------------------------
create table if not exists public.site_visits (
  id uuid primary key default gen_random_uuid(),
  visitor_id text not null,
  visit_date date not null default current_date,
  created_at timestamptz not null default now(),
  constraint site_visits_unique_daily unique (visitor_id, visit_date)
);

create index if not exists idx_site_visits_date
  on public.site_visits (visit_date);

alter table public.site_visits enable row level security;

drop policy if exists "Admin read site visits" on public.site_visits;
create policy "Admin read site visits"
  on public.site_visits
  for select
  to authenticated
  using (public.is_admin());

create or replace function public.record_site_visit(p_visitor_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_visitor_id text := trim(coalesce(p_visitor_id, ''));
begin
  if v_visitor_id = '' or char_length(v_visitor_id) > 128 then
    return;
  end if;

  insert into public.site_visits (visitor_id, visit_date)
  values (v_visitor_id, (now() at time zone 'Asia/Kolkata')::date)
  on conflict on constraint site_visits_unique_daily do nothing;
end;
$$;

create or replace function public.get_admin_growth_stats()
returns table (
  visitors_today bigint,
  total_visitors bigint,
  likes_today bigint,
  total_likes bigint
)
language plpgsql
security definer
stable
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not public.is_admin() then
    raise exception 'Unauthorized';
  end if;

  return query
  select
    (select count(*)::bigint from public.site_visits sv where sv.visit_date = v_today) as visitors_today,
    (select count(distinct sv.visitor_id)::bigint from public.site_visits sv) as total_visitors,
    (select count(*)::bigint from public.product_likes pl where (pl.created_at at time zone 'Asia/Kolkata')::date = v_today) as likes_today,
    (select count(*)::bigint from public.product_likes pl) as total_likes;
end;
$$;

grant execute on function public.record_site_visit(text) to anon, authenticated;
grant execute on function public.get_admin_growth_stats() to authenticated;

-- ----------------------------------------------------------------------------
-- 9. Universal Color & Size Stock Availability
-- ----------------------------------------------------------------------------
create table if not exists public.variant_availability (
  id uuid primary key default gen_random_uuid(),
  variant_type text not null check (variant_type in ('color', 'size')),
  variant_value text not null,
  in_stock boolean not null default true,
  updated_at timestamptz not null default now(),
  constraint variant_availability_unique unique (variant_type, variant_value)
);

alter table public.variant_availability enable row level security;

drop policy if exists "Public read variant availability" on public.variant_availability;
create policy "Public read variant availability"
  on public.variant_availability
  for select
  to anon
  using (true);

drop policy if exists "Admin full access variant availability" on public.variant_availability;
create policy "Admin full access variant availability"
  on public.variant_availability
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

grant select on public.variant_availability to anon;
grant select, insert, update, delete on public.variant_availability to authenticated;

notify pgrst, 'reload schema';
