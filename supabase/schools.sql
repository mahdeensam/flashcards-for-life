-- Flashcards for Life: Schools (institutions, class decks, points, dashboard, reminder rules)
-- Run after schema.sql. Safe to run again.

-- ---------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------
create table if not exists public.institutions (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null check (char_length(name) between 2 and 120),
  kind               text not null default 'school' check (kind in ('school', 'university', 'company', 'club', 'other')),
  join_code          text not null unique,
  color              text not null default '#7c6cff' check (color ~ '^#[0-9a-fA-F]{6}$'),
  motto              text not null default '' check (char_length(motto) <= 160),
  timezone           text not null default 'UTC',
  created_by         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at         timestamptz not null default now(),
  -- reminder and review rules set by admins
  default_steps      integer[] not null default '{1,3,7,30}',
  daily_goal         integer not null default 20 check (daily_goal between 1 and 500),
  reminders_on       boolean not null default true,
  reminder_hour      integer not null default 17 check (reminder_hour between 0 and 23),
  quiet_weekends     boolean not null default false,
  max_reminders_week integer not null default 5 check (max_reminders_week between 0 and 7),
  leaderboard_on     boolean not null default false
);
-- research mode (FFL-Beta-1). Only the study admin (service role) can change it; see the guard trigger below.
alter table public.institutions add column if not exists research_mode boolean not null default false;
-- leaderboards are opt-in for new institutions (compliance item C3)
alter table public.institutions alter column leaderboard_on set default false;

create table if not exists public.institution_members (
  institution_id uuid not null references public.institutions (id) on delete cascade,
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  role           text not null default 'student' check (role in ('admin', 'teacher', 'student')),
  display_name   text not null default '' check (char_length(display_name) <= 60),
  joined_at      timestamptz not null default now(),
  primary key (institution_id, user_id)
);
create index if not exists institution_members_user_idx on public.institution_members (user_id);

create table if not exists public.inst_decks (
  id             uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete cascade,
  title          text not null check (char_length(title) between 1 and 120),
  description    text not null default '' check (char_length(description) <= 500),
  color          text not null default '#7c6cff' check (color ~ '^#[0-9a-fA-F]{6}$'),
  due_date       date,
  created_by     uuid default auth.uid() references auth.users (id) on delete set null,
  created_at     timestamptz not null default now()
);
create index if not exists inst_decks_inst_idx on public.inst_decks (institution_id);

create table if not exists public.inst_cards (
  id             uuid primary key default gen_random_uuid(),
  deck_id        uuid not null references public.inst_decks (id) on delete cascade,
  institution_id uuid not null references public.institutions (id) on delete cascade,
  front          text not null default '' check (char_length(front) <= 2000),
  back           text not null default '' check (char_length(back) <= 4000),
  notes          text not null default '' check (char_length(notes) <= 4000),
  created_at     timestamptz not null default now()
);
create index if not exists inst_cards_deck_idx on public.inst_cards (deck_id);
create index if not exists inst_cards_inst_idx on public.inst_cards (institution_id);

create table if not exists public.inst_progress (
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  card_id        uuid not null references public.inst_cards (id) on delete cascade,
  institution_id uuid not null references public.institutions (id) on delete cascade,
  step           integer not null default 0,
  done           boolean not null default false,
  due_at         timestamptz,
  reviews        integer not null default 0,
  last_review_at timestamptz,
  primary key (user_id, card_id)
);
create index if not exists inst_progress_inst_user_idx on public.inst_progress (institution_id, user_id);

create table if not exists public.inst_reviews (
  id             bigint generated always as identity primary key,
  institution_id uuid not null references public.institutions (id) on delete cascade,
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  card_id        uuid references public.inst_cards (id) on delete set null,
  rating         text not null check (rating in ('again', 'hard', 'good', 'easy', 'goal')),
  points         integer not null default 0,
  created_at     timestamptz not null default now()
);
create index if not exists inst_reviews_inst_user_time_idx on public.inst_reviews (institution_id, user_id, created_at);

create table if not exists public.inst_announcements (
  id             uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions (id) on delete cascade,
  author         uuid default auth.uid() references auth.users (id) on delete set null,
  title          text not null check (char_length(title) between 1 and 140),
  body           text not null default '' check (char_length(body) <= 2000),
  created_at     timestamptz not null default now()
);
create index if not exists inst_announcements_inst_idx on public.inst_announcements (institution_id, created_at desc);

create table if not exists public.inst_reminder_log (
  institution_id uuid not null references public.institutions (id) on delete cascade,
  user_id        uuid not null references auth.users (id) on delete cascade,
  sent_on        date not null,
  primary key (institution_id, user_id, sent_on)
);

-- ---------------------------------------------------------------
-- Role helpers (security definer so policies don't recurse)
-- ---------------------------------------------------------------
create or replace function public.inst_role(inst uuid) returns text
language sql stable security definer set search_path = public as $$
  select role from public.institution_members where institution_id = inst and user_id = auth.uid()
$$;
create or replace function public.is_inst_member(inst uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.institution_members where institution_id = inst and user_id = auth.uid())
$$;
create or replace function public.is_inst_staff(inst uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.inst_role(inst) in ('admin', 'teacher'), false)
$$;
create or replace function public.is_research_inst(inst uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select research_mode from public.institutions where id = inst), false)
$$;
create or replace function public.inst_today(inst uuid) returns date
language sql stable security definer set search_path = public as $$
  select (now() at time zone coalesce((select timezone from public.institutions where id = inst), 'UTC'))::date
$$;

-- ---------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------
alter table public.institutions        enable row level security;
alter table public.institution_members enable row level security;
alter table public.inst_decks          enable row level security;
alter table public.inst_cards          enable row level security;
alter table public.inst_progress       enable row level security;
alter table public.inst_reviews        enable row level security;
alter table public.inst_announcements  enable row level security;
alter table public.inst_reminder_log   enable row level security;

do $$ declare r record; begin
  for r in select schemaname, tablename, policyname from pg_policies
           where schemaname = 'public' and tablename in
           ('institutions','institution_members','inst_decks','inst_cards','inst_progress','inst_reviews','inst_announcements','inst_reminder_log')
  loop execute format('drop policy %I on %I.%I', r.policyname, r.schemaname, r.tablename); end loop;
end $$;

create policy "inst: members read"  on public.institutions for select to authenticated using (public.is_inst_member(id));
create policy "inst: admins update" on public.institutions for update to authenticated using (public.inst_role(id) = 'admin') with check (public.inst_role(id) = 'admin');
create policy "inst: admins delete" on public.institutions for delete to authenticated using (public.inst_role(id) = 'admin');

-- in research-mode institutions a student sees only themselves and the course staff
create policy "members: read"         on public.institution_members for select to authenticated using (
  public.is_inst_member(institution_id) and (
    not public.is_research_inst(institution_id)
    or user_id = (select auth.uid())
    or public.is_inst_staff(institution_id)
    or role in ('admin', 'teacher')));
create policy "members: admin update" on public.institution_members for update to authenticated using (public.inst_role(institution_id) = 'admin') with check (public.inst_role(institution_id) = 'admin');
create policy "members: leave or remove" on public.institution_members for delete to authenticated using (user_id = (select auth.uid()) or public.inst_role(institution_id) = 'admin');

create policy "decks: read"         on public.inst_decks for select to authenticated using (public.is_inst_member(institution_id));
create policy "decks: staff insert" on public.inst_decks for insert to authenticated with check (public.is_inst_staff(institution_id));
create policy "decks: staff update" on public.inst_decks for update to authenticated using (public.is_inst_staff(institution_id)) with check (public.is_inst_staff(institution_id));
create policy "decks: staff delete" on public.inst_decks for delete to authenticated using (public.is_inst_staff(institution_id));

create policy "cards: read"         on public.inst_cards for select to authenticated using (public.is_inst_member(institution_id));
create policy "cards: staff insert" on public.inst_cards for insert to authenticated with check (public.is_inst_staff(institution_id));
create policy "cards: staff update" on public.inst_cards for update to authenticated using (public.is_inst_staff(institution_id)) with check (public.is_inst_staff(institution_id));
create policy "cards: staff delete" on public.inst_cards for delete to authenticated using (public.is_inst_staff(institution_id));

create policy "progress: read own or staff" on public.inst_progress for select to authenticated using (user_id = (select auth.uid()) or public.is_inst_staff(institution_id));
-- research-mode institutions: progress and reviews go through the study RPCs (supabase/research.sql), never the client
create policy "progress: insert own" on public.inst_progress for insert to authenticated with check (user_id = (select auth.uid()) and public.is_inst_member(institution_id) and not public.is_research_inst(institution_id));
create policy "progress: update own" on public.inst_progress for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and not public.is_research_inst(institution_id));

create policy "reviews: read own or staff" on public.inst_reviews for select to authenticated using (user_id = (select auth.uid()) or public.is_inst_staff(institution_id));
create policy "reviews: insert own" on public.inst_reviews for insert to authenticated with check (user_id = (select auth.uid()) and public.is_inst_member(institution_id) and not public.is_research_inst(institution_id));

create policy "announcements: read"         on public.inst_announcements for select to authenticated using (public.is_inst_member(institution_id));
create policy "announcements: staff insert" on public.inst_announcements for insert to authenticated with check (public.is_inst_staff(institution_id));
create policy "announcements: staff delete" on public.inst_announcements for delete to authenticated using (public.is_inst_staff(institution_id));
-- inst_reminder_log: no policies, only the server (service role) uses it

-- ---------------------------------------------------------------
-- Integrity and anti-cheat triggers
-- ---------------------------------------------------------------
-- cards always belong to their deck's institution
create or replace function public.inst_cards_set_inst() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select institution_id into new.institution_id from public.inst_decks where id = new.deck_id;
  if new.institution_id is null then raise exception 'Deck not found'; end if;
  return new;
end $$;
drop trigger if exists inst_cards_set_inst on public.inst_cards;
create trigger inst_cards_set_inst before insert or update of deck_id on public.inst_cards
  for each row execute function public.inst_cards_set_inst();

-- progress always belongs to the card's institution
create or replace function public.inst_progress_set_inst() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select institution_id into new.institution_id from public.inst_cards where id = new.card_id;
  if new.institution_id is null then raise exception 'Card not found'; end if;
  return new;
end $$;
drop trigger if exists inst_progress_set_inst on public.inst_progress;
create trigger inst_progress_set_inst before insert or update of card_id on public.inst_progress
  for each row execute function public.inst_progress_set_inst();

-- research mode: leaderboard always off, fixed 1/3/7/14 series, and only the study admin can switch the mode
create or replace function public.inst_research_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.research_mode and current_user not in ('postgres', 'service_role', 'supabase_admin') then
      raise exception 'Only the study admin can turn on research mode';
    end if;
  elsif new.research_mode is distinct from old.research_mode
        and current_user not in ('postgres', 'service_role', 'supabase_admin') then
    raise exception 'Only the study admin can change research mode';
  end if;
  if new.research_mode then
    new.leaderboard_on := false;
    new.default_steps := '{1,3,7,14}';
  end if;
  return new;
end $$;
drop trigger if exists institutions_research_guard on public.institutions;
create trigger institutions_research_guard before insert or update on public.institutions
  for each row execute function public.inst_research_guard();

-- points are decided by the server, never by the browser
create or replace function public.inst_reviews_score() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  goal int; today date; tz text; done_today int; prog record;
begin
  new.created_at := now();
  if public.is_research_inst(new.institution_id) then
    raise exception 'Points are off in study courses';
  end if;
  select daily_goal, timezone into goal, tz from public.institutions where id = new.institution_id;
  today := (now() at time zone coalesce(tz, 'UTC'))::date;

  if new.rating = 'goal' then
    new.card_id := null;
    select count(*) into done_today from public.inst_reviews
      where institution_id = new.institution_id and user_id = new.user_id and rating <> 'goal'
        and (created_at at time zone coalesce(tz, 'UTC'))::date = today;
    if done_today < goal then raise exception 'Daily goal not reached yet'; end if;
    if exists (select 1 from public.inst_reviews where institution_id = new.institution_id and user_id = new.user_id
               and rating = 'goal' and (created_at at time zone coalesce(tz, 'UTC'))::date = today) then
      raise exception 'Daily goal bonus already earned today';
    end if;
    new.points := 25;
    return new;
  end if;

  if new.card_id is null or not exists (select 1 from public.inst_cards where id = new.card_id and institution_id = new.institution_id) then
    raise exception 'Card not found in this institution';
  end if;
  -- only reviews of new or due cards earn points (no farming the same card)
  select * into prog from public.inst_progress where user_id = new.user_id and card_id = new.card_id;
  if found and (prog.done or (prog.due_at is not null and prog.due_at > now() + interval '1 minute'))
     and exists (select 1 from public.inst_reviews where user_id = new.user_id and card_id = new.card_id and created_at > now() - interval '20 hours') then
    new.points := 0;
  else
    new.points := case new.rating when 'easy' then 12 when 'good' then 10 when 'hard' then 5 else 2 end;
  end if;
  return new;
end $$;
drop trigger if exists inst_reviews_score on public.inst_reviews;
create trigger inst_reviews_score before insert on public.inst_reviews
  for each row execute function public.inst_reviews_score();

-- ---------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------
create or replace function public.gen_join_code() returns text
language plpgsql volatile set search_path = public as $$
declare code text; alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
  loop
    code := '';
    for i in 1..6 loop code := code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1); end loop;
    exit when not exists (select 1 from public.institutions where join_code = code);
  end loop;
  return code;
end $$;

create or replace function public.create_institution(p_name text, p_kind text, p_color text, p_timezone text, p_display_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare new_id uuid; uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if (select count(*) from public.institutions where created_by = uid) >= 10 then raise exception 'You can register up to 10 institutions'; end if;
  insert into public.institutions (name, kind, color, timezone, created_by, join_code)
    values (trim(p_name), coalesce(nullif(p_kind, ''), 'school'), coalesce(nullif(p_color, ''), '#7c6cff'), coalesce(nullif(p_timezone, ''), 'UTC'), uid, public.gen_join_code())
    returning id into new_id;
  insert into public.institution_members (institution_id, user_id, role, display_name)
    values (new_id, uid, 'admin', left(trim(coalesce(p_display_name, '')), 60));
  return new_id;
end $$;

create or replace function public.join_institution(p_code text, p_display_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare inst uuid; uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Not signed in'; end if;
  select id into inst from public.institutions where join_code = upper(trim(p_code));
  if inst is null then raise exception 'No institution found with that code'; end if;
  insert into public.institution_members (institution_id, user_id, role, display_name)
    values (inst, uid, 'student', left(trim(coalesce(p_display_name, '')), 60))
    on conflict (institution_id, user_id) do nothing;
  return inst;
end $$;

create or replace function public.regenerate_join_code(inst uuid)
returns text language plpgsql security definer set search_path = public as $$
declare code text;
begin
  if public.inst_role(inst) is distinct from 'admin' then raise exception 'Only admins can do this'; end if;
  code := public.gen_join_code();
  update public.institutions set join_code = code where id = inst;
  return code;
end $$;

create or replace function public.set_my_display_name(inst uuid, p_name text)
returns void language sql security definer set search_path = public as $$
  update public.institution_members set display_name = left(trim(coalesce(p_name, '')), 60)
   where institution_id = inst and user_id = auth.uid();
$$;

-- leaderboard: points this week and all time, streak, reviews this week
create or replace function public.inst_leaderboard(inst uuid)
returns table (user_id uuid, display_name text, role text, points_week int, points_total int, reviews_week int, streak int)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare tz text; today date; show_all boolean;
begin
  if not public.is_inst_member(inst) then raise exception 'Not a member'; end if;
  if public.is_research_inst(inst) then raise exception 'Leaderboard is off for study courses'; end if;
  select coalesce(i.timezone, 'UTC'), i.leaderboard_on or public.is_inst_staff(inst) into tz, show_all from public.institutions i where i.id = inst;
  today := (now() at time zone tz)::date;
  return query
  with m as (
    select im.user_id, im.display_name, im.role from public.institution_members im
     where im.institution_id = inst and (show_all or im.user_id = auth.uid())
  ),
  pts as (
    select r.user_id,
           coalesce(sum(r.points) filter (where (r.created_at at time zone tz)::date > today - 7), 0)::int as pw,
           coalesce(sum(r.points), 0)::int as pt,
           (count(*) filter (where r.rating <> 'goal' and (r.created_at at time zone tz)::date > today - 7))::int as rw
      from public.inst_reviews r where r.institution_id = inst group by r.user_id
  ),
  days as (
    select distinct r.user_id, (r.created_at at time zone tz)::date as d
      from public.inst_reviews r where r.institution_id = inst and r.created_at > now() - interval '400 days'
  ),
  grp as (select dd.user_id, dd.d, dd.d - (row_number() over (partition by dd.user_id order by dd.d))::int as g from days dd),
  runs as (select gg.user_id, max(gg.d) as last_d, count(*)::int as len from grp gg group by gg.user_id, gg.g),
  stk as (select ru.user_id, max(ru.len) filter (where ru.last_d >= today - 1) as s from runs ru group by ru.user_id)
  select m.user_id, m.display_name, m.role, coalesce(p.pw, 0), coalesce(p.pt, 0), coalesce(p.rw, 0), coalesce(s.s, 0)::int
    from m left join pts p on p.user_id = m.user_id left join stk s on s.user_id = m.user_id
   order by coalesce(p.pw, 0) desc, coalesce(p.pt, 0) desc;
end $$;

-- staff dashboard
create or replace function public.inst_dashboard(inst uuid)
returns json language plpgsql stable security definer set search_path = public as $$
declare tz text; today date; result json;
begin
  if not public.is_inst_staff(inst) then raise exception 'Only teachers and admins can view the dashboard'; end if;
  -- research mode: no per-student rows; use study_dashboard (course-level, small cells suppressed)
  if public.is_research_inst(inst) then raise exception 'Use the study dashboard for study courses'; end if;
  select coalesce(timezone, 'UTC') into tz from public.institutions where id = inst;
  today := (now() at time zone tz)::date;
  select json_build_object(
    'kpis', (select json_build_object(
        'members', (select count(*) from public.institution_members where institution_id = inst),
        'students', (select count(*) from public.institution_members where institution_id = inst and role = 'student'),
        'active_7d', (select count(distinct user_id) from public.inst_reviews where institution_id = inst and created_at > now() - interval '7 days'),
        'reviews_7d', (select count(*) from public.inst_reviews where institution_id = inst and rating <> 'goal' and created_at > now() - interval '7 days'),
        'reviews_today', (select count(*) from public.inst_reviews where institution_id = inst and rating <> 'goal' and (created_at at time zone tz)::date = today),
        'accuracy_7d', (select round(100.0 * count(*) filter (where rating in ('good','easy')) / nullif(count(*), 0))
                          from public.inst_reviews where institution_id = inst and rating <> 'goal' and created_at > now() - interval '7 days'),
        'cards', (select count(*) from public.inst_cards where institution_id = inst),
        'decks', (select count(*) from public.inst_decks where institution_id = inst))),
    'activity', (select coalesce(json_agg(json_build_object('day', d, 'reviews', coalesce(x.n, 0), 'active', coalesce(x.a, 0)) order by d), '[]'::json)
        from generate_series(today - 13, today, interval '1 day') as d
        left join (select (created_at at time zone tz)::date as day, count(*) filter (where rating <> 'goal') as n, count(distinct user_id) as a
                     from public.inst_reviews where institution_id = inst and created_at > now() - interval '15 days' group by 1) x on x.day = d::date),
    'members', (select coalesce(json_agg(row_to_json(mm) order by mm.points_week desc), '[]'::json) from (
        select im.user_id, im.display_name, im.role, im.joined_at,
               coalesce((select sum(points) from public.inst_reviews r where r.institution_id = inst and r.user_id = im.user_id and r.created_at > now() - interval '7 days'), 0) as points_week,
               coalesce((select sum(points) from public.inst_reviews r where r.institution_id = inst and r.user_id = im.user_id), 0) as points_total,
               (select count(*) from public.inst_reviews r where r.institution_id = inst and r.user_id = im.user_id and r.rating <> 'goal' and r.created_at > now() - interval '7 days') as reviews_week,
               (select max(created_at) from public.inst_reviews r where r.institution_id = inst and r.user_id = im.user_id) as last_active,
               (select count(*) from public.inst_progress p where p.institution_id = inst and p.user_id = im.user_id and not p.done and p.due_at <= now()) as overdue,
               (select count(*) from public.inst_progress p where p.institution_id = inst and p.user_id = im.user_id and p.done) as mastered,
               (select count(*) from public.inst_progress p where p.institution_id = inst and p.user_id = im.user_id) as started
          from public.institution_members im where im.institution_id = inst) mm),
    'decks', (select coalesce(json_agg(row_to_json(dd) order by dd.created_at), '[]'::json) from (
        select d.id, d.title, d.color, d.due_date, d.created_at,
               (select count(*) from public.inst_cards c where c.deck_id = d.id) as cards,
               (select count(distinct p.user_id) from public.inst_progress p join public.inst_cards c on c.id = p.card_id where c.deck_id = d.id) as learners,
               (select count(*) from public.inst_progress p join public.inst_cards c on c.id = p.card_id where c.deck_id = d.id and p.done) as mastered,
               (select count(*) from public.inst_progress p join public.inst_cards c on c.id = p.card_id where c.deck_id = d.id) as started
          from public.inst_decks d where d.institution_id = inst) dd)
  ) into result;
  return result;
end $$;

grant execute on function public.create_institution(text, text, text, text, text) to authenticated;
grant execute on function public.join_institution(text, text) to authenticated;
grant execute on function public.regenerate_join_code(uuid) to authenticated;
grant execute on function public.set_my_display_name(uuid, text) to authenticated;
grant execute on function public.inst_leaderboard(uuid) to authenticated;
grant execute on function public.inst_dashboard(uuid) to authenticated;
revoke execute on function public.gen_join_code() from public, anon, authenticated;
