-- Flashcards for Life: database setup
-- Run this once in Supabase: Dashboard > SQL Editor > New query > paste > Run.
-- Safe to run again; it only creates what is missing.

-- ---------------------------------------------------------------
-- Cards
-- ---------------------------------------------------------------
create table if not exists public.cards (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  type        text not null default 'word' check (type in ('word', 'question', 'other')),
  front       text not null default '',
  back        text not null default '',
  front_img   text,            -- path inside the card-images bucket
  back_img    text,
  notes       text not null default '',
  groups      text[] not null default '{}',
  status      text not null default '' check (status in ('', 'learning', 'almost', 'learned', 'confused', 'hard')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists cards_user_created_idx on public.cards (user_id, created_at);

alter table public.cards enable row level security;

drop policy if exists "cards: read own"   on public.cards;
drop policy if exists "cards: insert own" on public.cards;
drop policy if exists "cards: update own" on public.cards;
drop policy if exists "cards: delete own" on public.cards;
create policy "cards: read own"   on public.cards for select to authenticated using ((select auth.uid()) = user_id);
create policy "cards: insert own" on public.cards for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "cards: update own" on public.cards for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "cards: delete own" on public.cards for delete to authenticated using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------
-- Concept groups (categories)
-- ---------------------------------------------------------------
create table if not exists public.groups (
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 120),
  created_at  timestamptz not null default now(),
  primary key (user_id, name)
);

alter table public.groups enable row level security;

drop policy if exists "groups: read own"   on public.groups;
drop policy if exists "groups: insert own" on public.groups;
drop policy if exists "groups: update own" on public.groups;
drop policy if exists "groups: delete own" on public.groups;
create policy "groups: read own"   on public.groups for select to authenticated using ((select auth.uid()) = user_id);
create policy "groups: insert own" on public.groups for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "groups: update own" on public.groups for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "groups: delete own" on public.groups for delete to authenticated using ((select auth.uid()) = user_id);

-- Rename a group everywhere it is used (runs with the caller's permissions, so RLS still applies)
create or replace function public.rename_group(old_name text, new_name text)
returns void
language sql
security invoker
set search_path = public
as $$
  insert into public.groups (user_id, name) values (auth.uid(), new_name) on conflict do nothing;
  update public.cards
     set groups = array(select distinct g from unnest(array_replace(groups, old_name, new_name)) as g),
         updated_at = now()
   where user_id = auth.uid() and old_name = any (groups);
  delete from public.groups where user_id = auth.uid() and name = old_name;
$$;

-- Delete a group; the cards are kept, they just leave the group
create or replace function public.delete_group(group_name text)
returns void
language sql
security invoker
set search_path = public
as $$
  update public.cards
     set groups = array_remove(groups, group_name),
         updated_at = now()
   where user_id = auth.uid() and group_name = any (groups);
  delete from public.groups where user_id = auth.uid() and name = group_name;
$$;

grant execute on function public.rename_group(text, text) to authenticated;
grant execute on function public.delete_group(text) to authenticated;

-- ---------------------------------------------------------------
-- Image storage (private bucket, each user has their own folder)
-- ---------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('card-images', 'card-images', false, 5242880,
        array['image/webp', 'image/jpeg', 'image/png', 'image/gif', 'image/svg+xml'])
on conflict (id) do nothing;

drop policy if exists "card-images: read own"   on storage.objects;
drop policy if exists "card-images: insert own" on storage.objects;
drop policy if exists "card-images: update own" on storage.objects;
drop policy if exists "card-images: delete own" on storage.objects;
create policy "card-images: read own" on storage.objects for select to authenticated
  using (bucket_id = 'card-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "card-images: insert own" on storage.objects for insert to authenticated
  with check (bucket_id = 'card-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "card-images: update own" on storage.objects for update to authenticated
  using (bucket_id = 'card-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "card-images: delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'card-images' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ---------------------------------------------------------------
-- Spaced repetition
-- ---------------------------------------------------------------
alter table public.cards add column if not exists sr_on          boolean not null default false;
alter table public.cards add column if not exists sr_steps       integer[];          -- null = use the user's default series
alter table public.cards add column if not exists sr_step        integer not null default 0;
alter table public.cards add column if not exists sr_done        boolean not null default false;
alter table public.cards add column if not exists due_at         timestamptz;
alter table public.cards add column if not exists last_review_at timestamptz;
alter table public.cards add column if not exists review_count   integer not null default 0;
create index if not exists cards_due_idx on public.cards (user_id, due_at) where sr_on and not sr_done;

-- Per-user settings: default review series and email reminders
create table if not exists public.user_settings (
  user_id          uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  default_steps    integer[] not null default '{1,3,7,30}',
  after_series     text not null default 'stop' check (after_series in ('stop', 'repeat')),
  auto_new         boolean not null default false,
  email_reminders  boolean not null default false,
  reminder_hour    integer not null default 8 check (reminder_hour between 0 and 23),
  timezone         text not null default 'UTC',
  last_reminder_on date,
  updated_at       timestamptz not null default now()
);

alter table public.user_settings enable row level security;

drop policy if exists "settings: read own"   on public.user_settings;
drop policy if exists "settings: insert own" on public.user_settings;
drop policy if exists "settings: update own" on public.user_settings;
create policy "settings: read own"   on public.user_settings for select to authenticated using ((select auth.uid()) = user_id);
create policy "settings: insert own" on public.user_settings for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "settings: update own" on public.user_settings for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
