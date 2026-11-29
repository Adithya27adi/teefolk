-- ============================================================================
-- TEEFOLK — Supabase Schema for "What Our Customers Love" & Feedback
-- Run this entire script in your Supabase Project -> SQL Editor -> New Query.
-- ============================================================================

-- 1. Enable UUID helper if not already enabled
create extension if not exists pgcrypto;

-- 2. Table: product_likes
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

-- 3. Table: customer_feedback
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

-- 3b. Storage bucket for optional customer reference / AI-generated images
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

-- 4. Row Level Security (RLS)
alter table public.product_likes enable row level security;
alter table public.customer_feedback enable row level security;

-- Lock down direct public table mutations on product_likes;
-- all reads/toggles go through the controlled RPC functions below.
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

-- 5. RPC: Get aggregated like counts + whether the current visitor liked each product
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

-- 6. RPC: Toggle a visitor's like on a product (insert if absent, delete if present)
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

-- 7. Grant execute & insert permissions to anonymous frontend role
grant usage on schema public to anon;
grant insert on public.customer_feedback to anon;
grant execute on function public.get_like_summary(text) to anon;
grant execute on function public.toggle_product_like(text, text) to anon;

-- 8. Reload Supabase API schema cache immediately
notify pgrst, 'reload schema';

