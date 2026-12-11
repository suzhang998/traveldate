-- Saura & Sabrina: database tables, private media bucket and access rules.
-- Run this once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- It is safe to run again.

-- ───────── 1. Who is allowed in ─────────
-- Only signed-in people whose email is in this table can read or write anything.
create table if not exists public.members (
  email text primary key
);
alter table public.members enable row level security; -- no policies: unreachable through the API

-- EDIT THESE TWO LINES to your real sign-in emails before running.
insert into public.members (email) values
  ('saura@example.com'),
  ('sabrina@example.com')
on conflict (email) do nothing;

create or replace function public.is_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.members m
    where lower(m.email) = lower(auth.jwt() ->> 'email')
  );
$$;
revoke execute on function public.is_member() from public, anon;
grant execute on function public.is_member() to authenticated;

-- ───────── 2. Tables ─────────
create table if not exists public.settings (
  id int primary key default 1 check (id = 1), -- a single row
  name_a text not null default 'Saura',
  name_b text not null default 'Sabrina',
  together_since date,
  special_dates jsonb not null default '[]'::jsonb, -- [{ id, label, date, kind }]
  home_place text not null default '',
  home_lat double precision,
  home_lng double precision
);
alter table public.settings add column if not exists special_dates jsonb not null default '[]'::jsonb;

create table if not exists public.moments (
  id text primary key,
  title text not null,
  kind text not null check (kind in ('trip', 'celebration')),
  place text not null default '',
  country text not null default '',
  lat double precision not null,
  lng double precision not null,
  start_date date not null,
  end_date date,
  story text not null default '',
  cover_id text,
  flights jsonb not null default '[]'::jsonb, -- [{ airline, number, from, to, depart, arrive, seat, confirmation, ... }]
  stays jsonb not null default '[]'::jsonb,   -- [{ name, city, check_in, check_out, confirmation, note }]
  spots jsonb not null default '[]'::jsonb,   -- older versions only; places now live inside cities
  cities jsonb not null default '[]'::jsonb,  -- [{ name, country, lat, lng, arrive, leave, note, transports: [...], spots: [...] }]
  created_at timestamptz not null default now()
);
-- If you ran an earlier version of this file, these add the trip-planner columns.
alter table public.moments add column if not exists flights jsonb not null default '[]'::jsonb;
alter table public.moments add column if not exists stays jsonb not null default '[]'::jsonb;
alter table public.moments add column if not exists spots jsonb not null default '[]'::jsonb;
alter table public.moments add column if not exists cities jsonb not null default '[]'::jsonb;

create table if not exists public.chapters (
  id text primary key,
  title text not null,
  platform text not null default 'other' check (platform in ('dating', 'instagram', 'imessage', 'other')),
  happened_on date,
  note text not null default '',
  messages jsonb not null default '[]'::jsonb, -- [{ "from": "a" | "b", "text": "...", "at": "..." }]
  position int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.media (
  id text primary key,
  moment_id text references public.moments (id) on delete cascade,
  chapter_id text references public.chapters (id) on delete cascade,
  kind text not null check (kind in ('photo', 'video')),
  path text not null,
  thumb_path text,
  caption text not null default '',
  taken_on date,
  width int not null default 0,
  height int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.media add column if not exists bytes bigint not null default 0;
create index if not exists media_moment_idx on public.media (moment_id);
create index if not exists media_chapter_idx on public.media (chapter_id);

-- ───────── 3. Row level security: members only ─────────
alter table public.settings enable row level security;
alter table public.moments enable row level security;
alter table public.chapters enable row level security;
alter table public.media enable row level security;

grant usage on schema public to authenticated;
grant select, insert, update, delete on public.settings, public.moments, public.chapters, public.media to authenticated;
revoke all on public.settings, public.moments, public.chapters, public.media, public.members from anon;

drop policy if exists "members only" on public.settings;
create policy "members only" on public.settings for all to authenticated
  using (public.is_member()) with check (public.is_member());

drop policy if exists "members only" on public.moments;
create policy "members only" on public.moments for all to authenticated
  using (public.is_member()) with check (public.is_member());

drop policy if exists "members only" on public.chapters;
create policy "members only" on public.chapters for all to authenticated
  using (public.is_member()) with check (public.is_member());

drop policy if exists "members only" on public.media;
create policy "members only" on public.media for all to authenticated
  using (public.is_member()) with check (public.is_member());

-- ───────── 4. Private bucket for photos and videos ─────────
insert into storage.buckets (id, name, public)
values ('media', 'media', false)
on conflict (id) do update set public = false;

drop policy if exists "members read media" on storage.objects;
create policy "members read media" on storage.objects for select to authenticated
  using (bucket_id = 'media' and public.is_member());

drop policy if exists "members add media" on storage.objects;
create policy "members add media" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and public.is_member());

drop policy if exists "members change media" on storage.objects;
create policy "members change media" on storage.objects for update to authenticated
  using (bucket_id = 'media' and public.is_member())
  with check (bucket_id = 'media' and public.is_member());

drop policy if exists "members delete media" on storage.objects;
create policy "members delete media" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and public.is_member());

-- ───────── 5. Live sync ─────────
-- Lets each browser hear about the other's changes as they happen (Supabase Realtime).
-- The members-only rules above still decide who receives them.
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['settings', 'moments', 'chapters', 'media'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;

-- ───────── 6. Shared settings ─────────
-- A few small values the two of you share that are not part of the trips: the planning
-- assistant's Gemini key and your travel preferences. Members only, like everything else,
-- and deliberately left out of live sync so the key is never sent over the live link.
create table if not exists public.shared_config (
  name text primary key,
  value jsonb,
  updated_at timestamptz not null default now()
);
alter table public.shared_config enable row level security;
grant select, insert, update, delete on public.shared_config to authenticated;
revoke all on public.shared_config from anon;
drop policy if exists "members only" on public.shared_config;
create policy "members only" on public.shared_config for all to authenticated
  using (public.is_member()) with check (public.is_member());
notify pgrst, 'reload schema';
