-- Flashcards for Life: research mode for FFL-Beta-1
-- (protocol v0.1 §§5-8, 12-13; app spec 2026-10-29_app-research-feature-spec.md §§2-7)
--
-- Run AFTER schema.sql and schools.sql. Run on the STAGING project first (docs/DEPLOY-CHECKLIST.md).
-- Safe to run again (create if not exists / create or replace), except that it never re-creates
-- data. It does not insert the master seed: that is a separate, manual step (checklist §3).
--
-- Security posture (do not weaken):
--   * Schemas `research` and `research_private` are not usable by anon/authenticated at all.
--   * Every research table has RLS on and NO policies.
--   * The browser reaches study data only through the public.study_* RPCs below
--     (security definer). They never return a student_pid or a condition.
--   * Admin/export functions (public.research_*) are executable by service_role only.

create extension if not exists pgcrypto with schema extensions;

create schema if not exists research;
create schema if not exists research_private;
revoke all on schema research, research_private from public, anon, authenticated;

-- ---------------------------------------------------------------
-- Private settings: master seed (never exposed), environment, staging clock
-- ---------------------------------------------------------------
create table if not exists research_private.settings (
  id                 int primary key default 1 check (id = 1),
  master_seed        bytea not null check (length(master_seed) = 32),  -- 256-bit; SHA-256 published in the OSF registration
  master_seed_sha256 text not null,
  env                text not null check (env in ('staging', 'production')),
  clock_offset       interval not null default '0',                   -- honoured ONLY when env = 'staging'
  created_at         timestamptz not null default now()
);
alter table research_private.settings enable row level security;

-- Study clock. In production this is exactly now(). In staging, the study admin can move it
-- forward (research_staging_set_clock) to walk through a whole term in minutes.
create or replace function research.clock() returns timestamptz
language sql stable security definer set search_path = '' as $$
  select now() + coalesce((select case when s.env = 'staging' then s.clock_offset else interval '0' end
                             from research_private.settings s where s.id = 1), interval '0')
$$;

-- ---------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------
create table if not exists research.sites (
  id                  uuid primary key default gen_random_uuid(),
  institution_id      uuid not null unique references public.institutions (id) on delete restrict,
  site_code           text not null unique check (site_code ~ '^[A-Z]{1,3}$'),
  site_type           text not null check (site_type in ('university', 'clinical')),
  protocol_version    text not null,
  consent_model       char(1) not null default 'A' check (consent_model in ('A', 'B')),  -- A info sheet, B consent form (typed name)
  consent_doc_version text not null,                 -- e.g. 'A-infosheet-v1.0'; text in consent/<site>-<version>.html
  irb_ref             text,
  irb_date            date,
  dul_signed_on       date,
  nonconsenter_option char(1) not null default 'A' check (nonconsenter_option in ('A', 'B')),
  offsets             int[] not null default '{1,3,7,14}' check (cardinality(offsets) = 4),
  test_min_gap_days   int not null default 14,
  late_join_days      int not null default 7,
  last_test_day       date,                          -- last class session at which a delayed test can be given
  enrollment_open     boolean not null default false,
  unlink_on           date,
  closed_at           timestamptz,
  unlinked_at         timestamptz,
  created_at          timestamptz not null default now()
);

create table if not exists research.custodians (    -- site key custodians (never the instructor)
  site_id uuid not null references research.sites (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  primary key (site_id, user_id)
);

create table if not exists research.units (          -- one locked class deck = one unit (stratum)
  deck_id         uuid primary key references public.inst_decks (id) on delete restrict,
  site_id         uuid not null references research.sites (id),
  unit_code       text not null check (char_length(unit_code) between 1 and 40),
  released_at     timestamptz not null,
  locked_at       timestamptz not null,
  locked_by       uuid references auth.users (id) on delete set null,
  card_ids        uuid[] not null,                   -- snapshot at lock
  content_sha256  text not null,                     -- hash of (id, front, back) at lock
  no_phi_attested boolean not null default false,
  unique (site_id, unit_code)
);

create table if not exists research.members (
  site_id       uuid not null references research.sites (id),
  user_id       uuid references auth.users (id) on delete set null,  -- NULL after unlinking / account deletion
  student_pid   text not null unique,                -- random, site-prefixed (research.new_pid); never derived from identity
  consent_state text not null default 'pending'
    check (consent_state in ('pending', 'consented', 'declined', 'ineligible', 'withdrawn_keep', 'withdrawn_delete')),
  consented_at  timestamptz,
  withdrawn_at  timestamptz,
  joined_at     timestamptz not null default now(),
  primary key (site_id, student_pid),
  unique (site_id, user_id)
);

create table if not exists research.consents (       -- every decision, versioned, append-only
  id                  bigint generated always as identity primary key,
  site_id             uuid not null references research.sites (id),
  student_pid         text not null references research.members (student_pid),
  consent_doc_version text not null,
  decision            text not null check (decision in ('consent', 'decline', 'withdraw_keep', 'withdraw_delete')),
  age_18_attested     boolean,
  opt_exam_link       boolean not null default false,
  opt_public_share    boolean not null default false,
  typed_name          text,                          -- consent model B only; nulled at unlinking
  decided_at          timestamptz not null default now()
);

-- how a student entered a unit: randomised (research) or all items scheduled (late joiner / Option B non-consenter)
create table if not exists research.unit_access (
  student_pid text not null references research.members (student_pid),
  deck_id     uuid not null references research.units (deck_id),
  mode        text not null check (mode in ('randomised', 'all_spaced')),
  opened_at   timestamptz not null,
  primary key (student_pid, deck_id)
);

create table if not exists research.assignments (    -- append-only
  site_id             uuid not null references research.sites (id),
  student_pid         text not null references research.members (student_pid),
  user_id             uuid references auth.users (id) on delete set null,
  card_id             uuid not null references public.inst_cards (id) on delete restrict,
  deck_id             uuid not null references research.units (deck_id),
  condition           text not null check (condition in ('spaced', 'standard')),
  algo_version        text not null default 'hmac-sha256-v1',
  student_seed_sha256 text not null,                 -- hash of seed_s, for audit; seed_s itself is never stored
  assigned_at         timestamptz not null,
  primary key (student_pid, card_id)
);
create index if not exists assignments_site_idx on research.assignments (site_id, deck_id);

create table if not exists research.randomization_log (
  id                  bigint generated always as identity primary key,
  site_id             uuid, student_pid text, deck_id uuid,
  n_items int, n_spaced int, n_standard int, odd_item uuid, odd_condition text,
  algo_version        text, student_seed_sha256 text,
  logged_at           timestamptz not null default now()
);

-- first Learn view per (student, item): the anchor for both conditions (Standard: matched reference date)
create table if not exists research.learn_log (
  student_pid   text not null references research.members (student_pid),
  card_id       uuid not null,
  deck_id       uuid not null references research.units (deck_id),
  first_view_at timestamptz not null,
  primary key (student_pid, card_id)
);

create table if not exists research.schedule (       -- Spaced items only (plus all-spaced operational rows)
  student_pid      text not null references research.members (student_pid),
  card_id          uuid not null,
  deck_id          uuid not null references research.units (deck_id),
  review_no        smallint not null check (review_no between 1 and 4),
  anchor_at        timestamptz not null,
  due_on           date not null,                    -- anchor local date + offsets[review_no]
  window_end       date not null,                    -- next due_on - 1, or due_on + 3 for review 4
  completed_at     timestamptz,
  operational_only boolean not null default false,   -- not research data (non-consenter, late joiner, withdrawn)
  primary key (student_pid, card_id, review_no)
);
create index if not exists schedule_due_idx on research.schedule (student_pid, due_on) where completed_at is null;

-- per-day activity counts for EVERY member (consent-independent), so the course dashboard
-- never reveals who consented. Operational; purged at close.
create table if not exists research.daily_activity (
  site_id     uuid not null references research.sites (id),
  student_pid text not null references research.members (student_pid),
  day         date not null,
  reviews     int not null default 0,
  primary key (site_id, student_pid, day)
);

create table if not exists research.events (
  id          bigint generated always as identity primary key,
  site_id     uuid not null,
  student_pid text not null,                         -- 'STAFF' for deck events
  card_id     uuid,
  event_type  text not null check (event_type in (
    'consent_shown', 'consent_decision', 'learn_view', 'scheduled_review', 'free_study',
    'reveal', 'rate', 'test_start', 'test_item_shown', 'test_item_answer', 'test_item_timeout',
    'test_blur', 'test_submit', 'reminder_sent', 'reminder_failed', 'withdraw',
    'deck_locked', 'deck_edit_after_lock', 'account_deleted')),
  mode        text check (mode in ('learn', 'scheduled', 'free', 'test')),
  rating      text check (rating in ('again', 'hard', 'good', 'easy')),
  server_ts   timestamptz not null default research.clock(),
  client_ts   timestamptz,
  payload     jsonb not null default '{}'
);
create index if not exists events_pid_card_idx on research.events (student_pid, card_id, server_ts);

create table if not exists research.tests (
  id               uuid primary key default gen_random_uuid(),
  site_id          uuid not null references research.sites (id),
  deck_id          uuid not null unique references research.units (deck_id),   -- one delayed test per unit
  source           text not null check (source in ('platform', 'course_quiz')),
  format           text not null default 'typed' check (format in ('typed', 'mcq')),
  per_item_seconds int not null default 45 check (per_item_seconds between 10 and 300),
  opens_at         timestamptz not null,
  closes_at        timestamptz not null,
  created_by       uuid references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  check (closes_at > opens_at)
);
create table if not exists research.test_items (
  test_id          uuid not null references research.tests (id) on delete cascade,
  card_id          uuid not null references public.inst_cards (id),
  accepted_answers text[] not null default '{}',     -- normalised; defaults to the card back
  mcq_options      jsonb,                            -- [{"text": "...", "correct": true|false}]
  primary key (test_id, card_id)
);
create table if not exists research.test_sessions (
  test_id      uuid not null references research.tests (id),
  student_pid  text not null references research.members (student_pid),
  started_at   timestamptz not null,
  submitted_at timestamptz,
  item_order   uuid[] not null,                      -- seeded shuffle, both conditions intermixed
  is_research  boolean not null,                     -- consented at start; otherwise responses are dropped at submit
  primary key (test_id, student_pid)
);
create table if not exists research.test_responses (
  test_id       uuid not null references research.tests (id),
  student_pid   text not null,
  card_id       uuid not null,
  shown_at      timestamptz,
  answered_at   timestamptz,
  response      text,                                -- never exported
  timed_out     boolean not null default false,
  auto_correct  smallint check (auto_correct in (0, 1)),
  human_correct smallint check (human_correct in (0, 1)),
  final_correct smallint check (final_correct in (0, 1)),
  scored_by     text check (scored_by in ('auto', 'human', 'import')),
  score_token   uuid not null default gen_random_uuid() unique,   -- opaque handle for blind scoring
  primary key (test_id, student_pid, card_id)
);
create table if not exists research.quiz_imports (   -- course_quiz route, by the key custodian
  test_id     uuid not null references research.tests (id),
  student_pid text not null references research.members (student_pid),
  card_id     uuid not null,
  correct     smallint not null check (correct in (0, 1)),
  quiz_date   date not null,
  imported_by uuid,
  imported_at timestamptz not null default now(),
  primary key (test_id, student_pid, card_id)
);
create table if not exists research.audit (          -- every export / key export / admin action
  id     bigint generated always as identity primary key,
  actor  uuid,
  role   text default current_user,
  action text not null,
  site_id uuid,
  detail jsonb not null default '{}',
  at     timestamptz not null default now()
);

-- RLS on everywhere, NO policies: only security-definer functions and the table owner get through
do $$ declare t record; begin
  for t in select schemaname, tablename from pg_tables where schemaname in ('research', 'research_private') loop
    execute format('alter table %I.%I enable row level security', t.schemaname, t.tablename);
    execute format('revoke all on %I.%I from public, anon, authenticated', t.schemaname, t.tablename);
  end loop;
end $$;

-- ---------------------------------------------------------------
-- Append-only guards
-- ---------------------------------------------------------------
create or replace function research.deny_mutation() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- only the withdrawal / close / unlink functions set this flag, inside their own transaction
  if current_setting('research.maintenance', true) = 'on' then return coalesce(new, old); end if;
  raise exception '% is append-only', tg_table_name;
end $$;
-- assignments: append-only, except that user_id may become NULL (account deletion FK, unlinking)
create or replace function research.assignments_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_setting('research.maintenance', true) = 'on' then return coalesce(new, old); end if;
  if tg_op = 'UPDATE' and new.user_id is null
     and (to_jsonb(new) - 'user_id') = (to_jsonb(old) - 'user_id') then
    return new;
  end if;
  raise exception 'assignments is append-only';
end $$;
drop trigger if exists assignments_append_only on research.assignments;
create trigger assignments_append_only before update or delete on research.assignments
  for each row execute function research.assignments_guard();
drop trigger if exists consents_append_only on research.consents;
create trigger consents_append_only before update or delete on research.consents
  for each row execute function research.deny_mutation();
drop trigger if exists events_append_only on research.events;
create trigger events_append_only before update or delete on research.events
  for each row execute function research.deny_mutation();
drop trigger if exists randlog_append_only on research.randomization_log;
create trigger randlog_append_only before update or delete on research.randomization_log
  for each row execute function research.deny_mutation();
drop trigger if exists audit_append_only on research.audit;
create trigger audit_append_only before update or delete on research.audit
  for each row execute function research.deny_mutation();

-- ---------------------------------------------------------------
-- Internal helpers (not callable by clients: the schema is closed to them)
-- ---------------------------------------------------------------
create or replace function research.local_date(p_site uuid, p_ts timestamptz) returns date
language sql stable security definer set search_path = public, research, pg_temp as $$
  select (p_ts at time zone coalesce((select i.timezone from research.sites s join public.institutions i on i.id = s.institution_id
                                      where s.id = p_site), 'UTC'))::date
$$;
create or replace function research.today(p_site uuid) returns date
language sql stable security definer set search_path = public, research, pg_temp as $$
  select research.local_date(p_site, research.clock())
$$;

-- random, site-prefixed pseudonymous id, e.g. 'A-7KQ3M9XP' (Crockford base32, 40 random bits)
create or replace function research.new_pid(p_site_code text) returns text
language plpgsql volatile security definer set search_path = public, research, extensions, pg_temp as $$
declare alphabet text := '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; b bytea; v_pid text;
begin
  loop
    b := extensions.gen_random_bytes(8);
    v_pid := p_site_code || '-';
    for i in 0..7 loop v_pid := v_pid || substr(alphabet, 1 + (get_byte(b, i) & 31), 1); end loop;
    exit when not exists (select 1 from research.members where student_pid = v_pid);
  end loop;
  return v_pid;
end $$;

-- seed_s = HMAC-SHA256(key = master_seed, message = site_code || ':' || student_pid)   (protocol §5.2 step 2)
create or replace function research.student_seed(p_site_code text, p_pid text) returns bytea
language plpgsql stable security definer set search_path = '' as $$
declare v bytea;
begin
  select extensions.hmac(convert_to(p_site_code || ':' || p_pid, 'UTF8'), s.master_seed, 'sha256') into v
    from research_private.settings s where s.id = 1;
  if v is null then raise exception 'Study master seed is not set (see DEPLOY-CHECKLIST)'; end if;
  return v;
end $$;

-- deterministic per-student ordering key for any label (learn order, test order)
create or replace function research.order_key(p_seed bytea, p_label text) returns bytea
language sql immutable set search_path = '' as $$
  select extensions.hmac(convert_to(p_label, 'UTF8'), p_seed, 'sha256')
$$;

create or replace function research.norm_answer(t text) returns text
language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(lower(coalesce(t, '')), '[^[:alnum:]]+', ' ', 'g'))
$$;

create or replace function research.log_event(p_site uuid, p_pid text, p_card uuid, p_type text,
  p_mode text default null, p_rating text default null, p_client_ts timestamptz default null,
  p_payload jsonb default '{}', p_force boolean default false) returns void
language plpgsql security definer set search_path = public, research, pg_temp as $$
begin
  -- research events are recorded only while the student is consented (protocol §12.2, acceptance 26-27)
  if not p_force and not exists (select 1 from research.members m where m.student_pid = p_pid and m.consent_state = 'consented') then
    return;
  end if;
  insert into research.events (site_id, student_pid, card_id, event_type, mode, rating, server_ts, client_ts, payload)
  values (p_site, p_pid, p_card, p_type, p_mode, p_rating, research.clock(), p_client_ts, coalesce(p_payload, '{}'));
end $$;

create or replace function research.bump_activity(p_site uuid, p_pid text, p_reviews int) returns void
language sql security definer set search_path = public, research, pg_temp as $$
  insert into research.daily_activity (site_id, student_pid, day, reviews)
  values (p_site, p_pid, research.today(p_site), p_reviews)
  on conflict (site_id, student_pid, day) do update set reviews = research.daily_activity.reviews + excluded.reviews;
$$;

create or replace function research.audit_log(p_action text, p_site uuid, p_detail jsonb) returns void
language sql security definer set search_path = public, research, pg_temp as $$
  insert into research.audit (actor, action, site_id, detail) values (auth.uid(), p_action, p_site, coalesce(p_detail, '{}'));
$$;

-- site of an institution (research mode only)
create or replace function research.site_of(p_inst uuid) returns research.sites
language plpgsql stable security definer set search_path = public, research, pg_temp as $$
declare s research.sites;
begin
  select rs.* into s from research.sites rs join public.institutions i on i.id = rs.institution_id
   where rs.institution_id = p_inst and i.research_mode;
  if not found then raise exception 'This course is not a study course'; end if;
  return s;
end $$;

-- the calling student's member row (creates it, with a new random pid, on first call)
create or replace function research.me(p_inst uuid, p_create boolean default false) returns research.members
language plpgsql security definer set search_path = public, research, pg_temp as $$
declare s research.sites; m research.members; uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Not signed in'; end if;
  if not public.is_inst_member(p_inst) then raise exception 'Not a member of this course'; end if;
  if public.is_inst_staff(p_inst) then raise exception 'Course staff do not take part in the study'; end if;
  s := research.site_of(p_inst);
  select * into m from research.members where site_id = s.id and user_id = uid;
  if found then return m; end if;
  if not p_create then raise exception 'Open the course first'; end if;
  if s.closed_at is not null then raise exception 'This study has closed'; end if;
  insert into research.members (site_id, user_id, student_pid, joined_at)
  values (s.id, uid, research.new_pid(s.site_code), research.clock())
  returning * into m;
  return m;
end $$;

-- ---------------------------------------------------------------
-- Randomisation (protocol §5.2). Exactly mirrored by tools/randomizer.mjs.
--   seed_s  = HMAC-SHA256(master_seed, site_code || ':' || student_pid)
--   order   = items of the unit sorted ascending by HMAC-SHA256(seed_s, item_id::text) (bytewise; ties by item_id)
--   first floor(n/2) -> spaced, next floor(n/2) -> standard
--   odd n   -> last item: spaced iff (byte 0 of HMAC-SHA256(seed_s, 'odd:' || unit_id::text)) & 1 = 1
-- ---------------------------------------------------------------
create or replace function research.randomize(p_pid text, p_deck uuid) returns void
language plpgsql security definer set search_path = public, research, extensions, pg_temp as $$
declare s research.sites; u research.units; m research.members; seed bytea; n int; half int; v_odd uuid; v_odd_cond text;
begin
  select * into u from research.units where deck_id = p_deck;
  if not found then raise exception 'Unit not locked'; end if;
  if exists (select 1 from research.assignments where student_pid = p_pid and deck_id = p_deck) then return; end if;
  select * into s from research.sites where id = u.site_id;
  select * into m from research.members where student_pid = p_pid and site_id = s.id;
  if not found then raise exception 'Unknown participant'; end if;
  seed := research.student_seed(s.site_code, p_pid);
  n := cardinality(u.card_ids); half := n / 2;
  v_odd_cond := case when get_byte(research.order_key(seed, 'odd:' || p_deck::text), 0) & 1 = 1 then 'spaced' else 'standard' end;

  insert into research.assignments (site_id, student_pid, user_id, card_id, deck_id, condition, student_seed_sha256, assigned_at)
  select s.id, p_pid, m.user_id, o.card_id, p_deck,
         case when o.r <= half then 'spaced' when o.r <= 2 * half then 'standard' else v_odd_cond end,
         encode(extensions.digest(seed, 'sha256'), 'hex'), research.clock()
    from (select c as card_id,
                 row_number() over (order by research.order_key(seed, c::text), c::text) as r
            from unnest(u.card_ids) c) o;

  if n % 2 = 1 then
    select c into v_odd from unnest(u.card_ids) c order by research.order_key(seed, c::text) desc, c::text desc limit 1;
  end if;
  insert into research.randomization_log (site_id, student_pid, deck_id, n_items, n_spaced, n_standard, odd_item, odd_condition,
                                          algo_version, student_seed_sha256)
  select s.id, p_pid, p_deck, n,
         count(*) filter (where condition = 'spaced'), count(*) filter (where condition = 'standard'),
         v_odd, case when n % 2 = 1 then v_odd_cond end,
         'hmac-sha256-v1', encode(extensions.digest(seed, 'sha256'), 'hex')
    from research.assignments where student_pid = p_pid and deck_id = p_deck;
end $$;

-- 4 schedule rows for one item, anchored at p_anchor (offsets from the anchor, not gaps)
create or replace function research.make_schedule(p_site uuid, p_pid text, p_card uuid, p_deck uuid,
                                                  p_anchor timestamptz, p_operational boolean) returns void
language plpgsql security definer set search_path = public, research, pg_temp as $$
declare off int[]; d0 date;
begin
  select offsets into off from research.sites where id = p_site;
  d0 := research.local_date(p_site, p_anchor);
  insert into research.schedule (student_pid, card_id, deck_id, review_no, anchor_at, due_on, window_end, operational_only)
  select p_pid, p_card, p_deck, k, p_anchor, d0 + off[k],
         case when k < 4 then d0 + off[k + 1] - 1 else d0 + off[k] + 3 end,
         p_operational
    from generate_series(1, 4) k
  on conflict do nothing;
end $$;

-- ---------------------------------------------------------------
-- Integrity: locked units
-- ---------------------------------------------------------------
create or replace function research.guard_locked_cards() returns trigger
language plpgsql security definer set search_path = public, research, pg_temp as $$
declare u research.units;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    select * into u from research.units where deck_id = old.deck_id;
  end if;
  if not found and tg_op in ('INSERT', 'UPDATE') then
    select * into u from research.units where deck_id = new.deck_id;
  end if;
  if u.deck_id is null then return coalesce(new, old); end if;
  if tg_op in ('INSERT', 'DELETE') or new.deck_id is distinct from old.deck_id then
    raise exception 'This unit is locked for the study: cards cannot be added, removed or moved';
  end if;
  if new.front is distinct from old.front or new.back is distinct from old.back then
    insert into research.events (site_id, student_pid, card_id, event_type, server_ts, payload)
    values (u.site_id, 'STAFF', new.id, 'deck_edit_after_lock', research.clock(),
            jsonb_build_object('by', auth.uid(), 'old_front', old.front, 'new_front', new.front, 'old_back', old.back, 'new_back', new.back));
  end if;
  return new;
end $$;
drop trigger if exists inst_cards_locked on public.inst_cards;
create trigger inst_cards_locked before insert or update or delete on public.inst_cards
  for each row execute function research.guard_locked_cards();

-- Course join time on the study clock (for the late-join rule; equals joined_at in production)
alter table public.institution_members add column if not exists study_joined_at timestamptz;
create or replace function research.stamp_study_join() returns trigger
language plpgsql security definer set search_path = public, research, pg_temp as $$
begin
  if public.is_research_inst(new.institution_id) then new.study_joined_at := research.clock(); end if;
  return new;
end $$;
drop trigger if exists institution_members_study_join on public.institution_members;
create trigger institution_members_study_join before insert on public.institution_members
  for each row execute function research.stamp_study_join();

-- Account deletion: research rows keep the pid, user_id becomes NULL (FKs), and an event is logged
create or replace function research.on_auth_user_delete() returns trigger
language plpgsql security definer set search_path = public, research, pg_temp as $$
begin
  insert into research.events (site_id, student_pid, event_type, server_ts)
  select m.site_id, m.student_pid, 'account_deleted', research.clock() from research.members m where m.user_id = old.id;
  return old;
end $$;
drop trigger if exists research_on_auth_user_delete on auth.users;
create trigger research_on_auth_user_delete before delete on auth.users
  for each row execute function research.on_auth_user_delete();

-- ===============================================================
-- Student RPCs (granted to authenticated). None returns a pid or a condition.
-- ===============================================================

-- Home: consent state, units, today's count, tests. Creates the member row (and pid) on first call.
create or replace function public.study_home(p_inst uuid) returns jsonb
language plpgsql security definer set search_path = public, research, pg_temp as $$
declare s research.sites; m research.members; v_today date;
begin
  if not public.is_inst_member(p_inst) then raise exception 'Not a member of this course'; end if;
  if not public.is_research_inst(p_inst) then return jsonb_build_object('research', false); end if;
  s := research.site_of(p_inst);
  if public.is_inst_staff(p_inst) then
    return jsonb_build_object('research', true, 'staff', true, 'site_type', s.site_type, 'closed', s.closed_at is not null);
  end if;
  m := research.me(p_inst, true);
  v_today := research.today(s.id);
  return jsonb_build_object(
    'research', true, 'staff', false,
    'site_type', s.site_type,
    'consent_state', m.consent_state,
    'consent_model', s.consent_model,
    'consent_doc_version', s.consent_doc_version,
    'enrollment_open', s.enrollment_open,
    'closed', s.closed_at is not null,
    'today', v_today,
    'due_count', (select count(*) from research.schedule sc where sc.student_pid = m.student_pid
                    and sc.completed_at is null and sc.due_on <= v_today and v_today <= sc.window_end),
    'units', (select coalesce(jsonb_agg(jsonb_build_object(
                  'deck_id', u.deck_id, 'unit_code', u.unit_code, 'title', d.title,
                  'n_cards', cardinality(u.card_ids),
                  'n_learned', (select count(*) from research.learn_log l where l.student_pid = m.student_pid and l.deck_id = u.deck_id))
                order by u.released_at, u.unit_code), '[]'::jsonb)
                from research.units u join public.inst_decks d on d.id = u.deck_id
               where u.site_id = s.id and u.released_at <= research.clock()),
    'tests', (select coalesce(jsonb_agg(jsonb_build_object(
                  'test_id', t.id, 'deck_id', t.deck_id, 'opens_at', t.opens_at, 'closes_at', t.closes_at,
                  'per_item_seconds', t.per_item_seconds, 'format', t.format,
                  'n_items', (select count(*) from research.test_items ti where ti.test_id = t.id),
                  'state', case when ts.submitted_at is not null then 'submitted'
                                when research.clock() < t.opens_at then 'upcoming'
                                when research.clock() > t.closes_at then 'closed'
                                when ts.started_at is not null then 'in_progress'
                                else 'open' end)
                order by t.opens_at), '[]'::jsonb)
                from research.tests t
                left join research.test_sessions ts on ts.test_id = t.id and ts.student_pid = m.student_pid
               where t.site_id = s.id and t.source = 'platform'));
end $$;

-- Called when the information sheet / consent form is actually displayed
create or replace function public.study_consent_shown(p_inst uuid) returns void
language plpgsql security definer set search_path = public, research, pg_temp as $$
declare m research.members;
begin
  m := research.me(p_inst, true);
  if m.consent_state = 'pending' then
    perform research.log_event(m.site_id, m.student_pid, null, 'consent_shown',
                               p_payload => jsonb_build_object('doc', (select consent_doc_version from research.sites where id = m.site_id)),
                               p_force => true);
  end if;
end $$;

create or replace function public.study_consent(p_inst uuid, p_decision text, p_age_18 boolean, p_opt_exam boolean,
                                                p_opt_share boolean, p_typed_name text, p_doc_version text) returns text
language plpgsql security definer set search_path = public, research, pg_temp as $$
declare s research.sites; m research.members; v_state text;
begin
  s := research.site_of(p_inst);
  m := research.me(p_inst, true);
  if s.closed_at is not null then raise exception 'This study has closed'; end if;
  if p_decision not in ('consent', 'decline') then raise exception 'Choose to take part or not to take part'; end if;
  if p_doc_version is distinct from s.consent_doc_version then
    raise exception 'The information sheet has been updated. Please reload and read the current version';
  end if;
  if m.consent_state not in ('pending', 'declined') then
    raise exception 'Your choice is already recorded. To leave the study, use Study settings > Leave study';
  end if;

  if p_decision = 'decline' then
    v_state := 'declined';
    insert into research.consents (site_id, student_pid, consent_doc_version, decision)
    values (s.id, m.student_pid, s.consent_doc_version, 'decline');
  else
    if not s.enrollment_open then raise exception 'Enrollment for this study is not open'; end if;
    if coalesce(p_age_18, false) = false then
      v_state := 'ineligible';          -- under 18 (or not attested): no research data at all
      insert into research.consents (site_id, student_pid, consent_doc_version, decision, age_18_attested)
      values (s.id, m.student_pid, s.consent_doc_version, 'consent', false);
    else
      if s.consent_model = 'B' and char_length(btrim(coalesce(p_typed_name, ''))) < 2 then
        raise exception 'Please type your name to sign the consent form';
      end if;
      v_state := 'consented';
      insert into research.consents (site_id, student_pid, consent_doc_version, decision, age_18_attested,
                                     opt_exam_link, opt_public_share, typed_name)
      values (s.id, m.student_pid, s.consent_doc_version, 'consent', true,
              coalesce(p_opt_exam, false), coalesce(p_opt_share, false),
              case when s.consent_model = 'B' then left(btrim(p_typed_name), 120) end);
    end if;
  end if;

  update research.members set consent_state = v_state,
         consented_at = case when v_state = 'consented' then research.clock() else consented_at end
   where student_pid = m.student_pid;
  if v_state = 'consented' then
    perform research.log_event(s.id, m.student_pid, null, 'consent_decision',
                               p_payload => jsonb_build_object('doc', s.consent_doc_version));
  end if;
  return v_state;
end $$;

-- Leave the study. keep = true: data so far kept. keep = false: research data deleted now.
create or replace function public.study_withdraw(p_inst uuid, p_keep boolean) returns text
language plpgsql security definer set search_path = public, research, pg_temp as $$
declare s research.sites; m research.members; v_state text;
begin
  s := research.site_of(p_inst);
  m := research.me(p_inst, false);
  if m.consent_state <> 'consented' then raise exception 'You are not taking part in the study'; end if;
  if s.unlinked_at is not null then raise exception 'Study records are no longer linked to accounts'; end if;
  v_state := case when p_keep then 'withdrawn_keep' else 'withdrawn_delete' end;
  if p_keep then
    perform research.log_event(s.id, m.student_pid, null, 'withdraw', p_payload => '{"keep": true}');
  end if;
  insert into research.consents (site_id, student_pid, consent_doc_version, decision)
  values (s.id, m.student_pid, s.consent_doc_version, case when p_keep then 'withdraw_keep' else 'withdraw_delete' end);
  update research.members set consent_state = v_state, withdrawn_at = research.clock() where student_pid = m.student_pid;
  -- from now on nothing this student does is research data
  update research.schedule set operational_only = true where student_pid = m.student_pid;
  if not p_keep then
    perform set_config('research.maintenance', 'on', true);
    delete from research.events where student_pid = m.student_pid;
    delete from research.test_responses where student_pid = m.student_pid;
    delete from research.quiz_imports where student_pid = m.student_pid;
    update research.test_sessions set is_research = false where student_pid = m.student_pid;
    perform set_config('research.maintenance', 'off', true);
  end if;
  return v_state;
end $$;

-- Open a released unit for Learn. Randomises on first open (if eligible). Returns the cards
-- in a seeded order that is independent of the assignment order. Never returns conditions.
create or replace function public.study_open_unit(p_inst uuid, p_deck uuid) returns jsonb
language plpgsql security definer set search_path = public, research, pg_temp as $$
declare s research.sites; m research.members; u research.units; v_joined timestamptz; v_mode text; seed bytea;
begin
  s := research.site_of(p_inst);
  m := research.me(p_inst, false);
  if m.consent_state = 'pending' then raise exception 'Please make your study choice first'; end if;
  select * into u from research.units where deck_id = p_deck and site_id = s.id;
  if not found or u.released_at > research.clock() then raise exception 'This unit is not open yet'; end if;

  if not exists (select 1 from research.unit_access where student_pid = m.student_pid and deck_id = p_deck) then
    select coalesce(study_joined_at, joined_at) into v_joined from public.institution_members where institution_id = p_inst and user_id = auth.uid();
    if v_joined > u.released_at + make_interval(days => s.late_join_days) then
      v_mode := 'all_spaced';           -- late joiner: randomised for later units only (protocol §5.4)
    elsif s.nonconsenter_option = 'B' and m.consent_state <> 'consented' then
      v_mode := 'all_spaced';           -- Option B non-consenter: everything scheduled, no assignment
    else
      v_mode := 'randomised';           -- Option A: every eligible student, consent-independent
    end if;
    insert into research.unit_access (student_pid, deck_id, mode, opened_at) values (m.student_pid, p_deck, v_mode, research.clock());
    if v_mode = 'randomised' then perform research.randomize(m.student_pid, p_deck); end if;
  end if;

  seed := research.student_seed(s.site_code, m.student_pid);
  return (select coalesce(jsonb_agg(jsonb_build_object(
              'card_id', c.id, 'front', c.front, 'back', c.back,
              'learned', exists (select 1 from research.learn_log l where l.student_pid = m.student_pid and l.card_id = c.id))
            order by research.order_key(seed, 'learn:' || c.id::text)), '[]'::jsonb)
            from public.inst_cards c where c.id = any (u.card_ids));
end $$;

-- First (or repeated) Learn view of a card. The first view anchors the item; Spaced items get 4 reviews.
create or replace function public.study_learn_view(p_inst uuid, p_card uuid, p_rating text, p_client_ts timestamptz default null) returns void
language plpgsql security definer set search_path = public, research, pg_temp as $$
declare s research.sites; m research.members; v_deck uuid; v_access text; v_cond text; v_now timestamptz := research.clock(); v_first boolean;
begin
  s := research.site_of(p_inst);
  m := research.me(p_inst, false);
  if p_rating is not null and p_rating not in ('again', 'hard', 'good', 'easy') then raise exception 'Bad rating'; end if;
  select u.deck_id into v_deck from research.units u where u.site_id = s.id and p_card = any (u.card_ids);
  if v_deck is null then raise exception 'Card is not in a study unit'; end if;
  select mode into v_access from research.unit_access where student_pid = m.student_pid and deck_id = v_deck;
  if v_access is null then raise exception 'Open the unit first'; end if;

  insert into research.learn_log (student_pid, card_id, deck_id, first_view_at)
  values (m.student_pid, p_card, v_deck, v_now) on conflict do nothing;
  v_first := found;
  if v_first then
    select condition into v_cond from research.assignments where student_pid = m.student_pid and card_id = p_card;
    if v_access = 'all_spaced' or v_cond = 'spaced' then
      perform research.make_schedule(s.id, m.student_pid, p_card, v_deck, v_now,
                                     v_access = 'all_spaced' or m.consent_state <> 'consented');
    end if;
  end if;
  perform research.bump_activity(s.id, m.student_pid, 1);
  perform research.log_event(s.id, m.student_pid, p_card, 'learn_view', 'learn', p_rating, p_client_ts,
                             jsonb_build_object('first', v_first));
end $$;

-- Today's scheduled reviews (card ids only). Only Spaced items can ever be listed.
create or replace function public.study_today(p_inst uuid) returns jsonb
language plpgsql security definer set search_path = public, research, pg_temp as $$
declare s research.sites; m research.members; v_today date;
begin
  s := research.site_of(p_inst);
  m := research.me(p_inst, false);
  if m.consent_state = 'pending' then return '[]'::jsonb; end if;
  v_today := research.today(s.id);
  return (select coalesce(jsonb_agg(sc.card_id order by research.order_key(research.student_seed(s.site_code, m.student_pid), 'today:' || v_today::text || sc.card_id::text)), '[]'::jsonb)
            from research.schedule sc
           where sc.student_pid = m.student_pid and sc.completed_at is null
             and sc.due_on <= v_today and v_today <= sc.window_end);
end $$;

-- A rated review. mode 'scheduled' completes the open window for the card if there is one
-- (otherwise it is logged as free study); mode 'free' only logs. Never changes a due date.
create or replace function public.study_review(p_inst uuid, p_card uuid, p_mode text, p_rating text, p_client_ts timestamptz default null) returns void
language plpgsql security definer set search_path = public, research, pg_temp as $$
declare s research.sites; m research.members; v_today date; v_no smallint;
begin
  s := research.site_of(p_inst);
  m := research.me(p_inst, false);
  if m.consent_state = 'pending' then raise exception 'Please make your study choice first'; end if;
  if p_mode not in ('scheduled', 'free') then raise exception 'Bad mode'; end if;
  if p_rating not in ('again', 'hard', 'good', 'easy') then raise exception 'Bad rating'; end if;
  if not exists (select 1 from public.inst_cards c where c.id = p_card and c.institution_id = p_inst) then
    raise exception 'Card not found in this course';
  end if;
  v_today := research.today(s.id);
  if p_mode = 'scheduled' then
    select review_no into v_no from research.schedule
     where student_pid = m.student_pid and card_id = p_card and completed_at is null
       and due_on <= v_today and v_today <= window_end
     order by review_no limit 1;
    if v_no is not null then
      update research.schedule set completed_at = research.clock()
       where student_pid = m.student_pid and card_id = p_card and review_no = v_no;
      perform research.log_event(s.id, m.student_pid, p_card, 'scheduled_review', 'scheduled', p_rating, p_client_ts,
                                 jsonb_build_object('review_no', v_no));
    else
      perform research.log_event(s.id, m.student_pid, p_card, 'free_study', 'scheduled', p_rating, p_client_ts,
                                 '{"outside_window": true}');
    end if;
  else
    perform research.log_event(s.id, m.student_pid, p_card, 'free_study', 'free', p_rating, p_client_ts);
  end if;
  perform research.bump_activity(s.id, m.student_pid, 1);
end $$;

-- Small client-side events (answer revealed, test window lost focus)
create or replace function public.study_log(p_inst uuid, p_event text, p_card uuid default null, p_client_ts timestamptz default null,
                                            p_payload jsonb default '{}') returns void
language plpgsql security definer set search_path = public, research, pg_temp as $$
declare s research.sites; m research.members; v_mode text;
begin
  if p_event not in ('reveal', 'test_blur') then raise exception 'Event not allowed'; end if;
  s := research.site_of(p_inst);
  m := research.me(p_inst, false);
  v_mode := case when p_event = 'test_blur' then 'test' else nullif(p_payload ->> 'mode', '') end;
  if v_mode is not null and v_mode not in ('learn', 'scheduled', 'free', 'test') then v_mode := null; end if;
  perform research.log_event(s.id, m.student_pid, p_card, p_event, v_mode, null, p_client_ts,
                             jsonb_strip_nulls(jsonb_build_object('test_id', p_payload ->> 'test_id')));
end $$;

-- ---------------------------------------------------------------
-- Delayed test (protocol §7): timed, server-enforced, no feedback until submit
-- ---------------------------------------------------------------
create or replace function research.my_test(p_test uuid, out t research.tests, out m research.members, out sess research.test_sessions)
language plpgsql security definer set search_path = public, research, pg_temp as $$
declare v_inst uuid;
begin
  select * into t from research.tests where id = p_test;
  if not found or t.source <> 'platform' then raise exception 'Test not found'; end if;
  select institution_id into v_inst from research.sites where id = t.site_id;
  m := research.me(v_inst, false);
  select * into sess from research.test_sessions where test_id = p_test and student_pid = m.student_pid;
end $$;

create or replace function public.study_test_start(p_test uuid) returns jsonb
language plpgsql security definer set search_path = public, research, pg_temp as $$
declare r record; v_now timestamptz := research.clock(); v_order uuid[]; seed bytea;
begin
  select * into r from research.my_test(p_test);
  if (r.m).consent_state = 'pending' then raise exception 'Please make your study choice first'; end if;
  if (r.sess).submitted_at is not null then raise exception 'You have already submitted this test'; end if;
  if (r.sess).started_at is null then
    if v_now < (r.t).opens_at then raise exception 'This test is not open yet'; end if;
    if v_now > (r.t).closes_at then raise exception 'This test has closed'; end if;
    seed := research.student_seed((select site_code from research.sites where id = (r.t).site_id), (r.m).student_pid);
    select array_agg(ti.card_id order by research.order_key(seed, 'test:' || p_test::text || ':' || ti.card_id::text))
      into v_order from research.test_items ti where ti.test_id = p_test;
    insert into research.test_sessions (test_id, student_pid, started_at, item_order, is_research)
    values (p_test, (r.m).student_pid, v_now, v_order, (r.m).consent_state = 'consented');
    perform research.log_event((r.t).site_id, (r.m).student_pid, null, 'test_start', 'test', p_payload => jsonb_build_object('test_id', p_test));
  else
    v_order := (r.sess).item_order;
    if v_now > (r.t).closes_at then raise exception 'This test has closed'; end if;
  end if;
  return jsonb_build_object('n_items', cardinality(v_order), 'per_item_seconds', (r.t).per_item_seconds, 'format', (r.t).format,
    'answered', (select count(*) from research.test_responses tr where tr.test_id = p_test and tr.student_pid = (r.m).student_pid
                   and (tr.answered_at is not null or tr.timed_out)));
end $$;

-- Next unanswered item. The server stamps shown_at the first time an item is served; a refresh
-- resumes the same item with the remaining time. Expired items are closed as timed out.
create or replace function public.study_test_next(p_test uuid) returns jsonb
language plpgsql security definer set search_path = public, research, pg_temp as $$
declare r record; v_now timestamptz := research.clock(); v_card uuid; v_idx int; tr research.test_responses; v_opts jsonb;
begin
  select * into r from research.my_test(p_test);
  if (r.sess).started_at is null then raise exception 'Start the test first'; end if;
  if (r.sess).submitted_at is not null then raise exception 'You have already submitted this test'; end if;
  for v_idx in 1 .. cardinality((r.sess).item_order) loop
    v_card := (r.sess).item_order[v_idx];
    select * into tr from research.test_responses where test_id = p_test and student_pid = (r.m).student_pid and card_id = v_card;
    if not found then
      insert into research.test_responses (test_id, student_pid, card_id, shown_at)
      values (p_test, (r.m).student_pid, v_card, v_now) returning * into tr;
      perform research.log_event((r.t).site_id, (r.m).student_pid, v_card, 'test_item_shown', 'test', p_payload => jsonb_build_object('test_id', p_test));
    elsif tr.answered_at is not null or tr.timed_out then
      continue;
    elsif v_now > tr.shown_at + make_interval(secs => (r.t).per_item_seconds + 5) then
      update research.test_responses set timed_out = true, auto_correct = 0, final_correct = 0, scored_by = 'auto'
       where test_id = p_test and student_pid = (r.m).student_pid and card_id = v_card;
      perform research.log_event((r.t).site_id, (r.m).student_pid, v_card, 'test_item_timeout', 'test', p_payload => jsonb_build_object('test_id', p_test));
      continue;
    end if;
    if (r.t).format = 'mcq' then
      select jsonb_agg(o ->> 'text' order by md5(p_test::text || v_card::text || (r.m).student_pid || (o ->> 'text')))
        into v_opts from research.test_items ti, jsonb_array_elements(ti.mcq_options) o
       where ti.test_id = p_test and ti.card_id = v_card;
    end if;
    return jsonb_build_object('done', false, 'index', v_idx, 'n_items', cardinality((r.sess).item_order),
      'card_id', v_card, 'front', (select front from public.inst_cards where id = v_card),
      'options', v_opts,
      'seconds_left', greatest(0, (r.t).per_item_seconds - floor(extract(epoch from (v_now - tr.shown_at)))::int));
  end loop;
  return jsonb_build_object('done', true, 'n_items', cardinality((r.sess).item_order));
end $$;

-- Store an answer. Returns nothing about correctness.
create or replace function public.study_test_answer(p_test uuid, p_card uuid, p_response text, p_client_ts timestamptz default null) returns jsonb
language plpgsql security definer set search_path = public, research, pg_temp as $$
declare r record; v_now timestamptz := research.clock(); tr research.test_responses; ti research.test_items; v_auto smallint; v_late boolean;
begin
  select * into r from research.my_test(p_test);
  if (r.sess).started_at is null or (r.sess).submitted_at is not null then raise exception 'No open test session'; end if;
  select * into tr from research.test_responses where test_id = p_test and student_pid = (r.m).student_pid and card_id = p_card;
  if not found or tr.shown_at is null then raise exception 'Item not shown yet'; end if;
  if tr.answered_at is not null or tr.timed_out then raise exception 'Item already answered'; end if;
  select * into ti from research.test_items where test_id = p_test and card_id = p_card;
  v_late := v_now > tr.shown_at + make_interval(secs => (r.t).per_item_seconds + 5);
  if v_late then
    update research.test_responses set timed_out = true, auto_correct = 0, final_correct = 0, scored_by = 'auto'
     where test_id = p_test and student_pid = (r.m).student_pid and card_id = p_card;
    perform research.log_event((r.t).site_id, (r.m).student_pid, p_card, 'test_item_timeout', 'test', null, p_client_ts,
                               jsonb_build_object('test_id', p_test, 'late_answer', true));
  else
    if (r.t).format = 'mcq' then
      v_auto := case when exists (select 1 from jsonb_array_elements(ti.mcq_options) o
                                   where (o ->> 'correct')::boolean and o ->> 'text' = p_response) then 1 else 0 end;
    else
      v_auto := case when research.norm_answer(p_response) <> '' and research.norm_answer(p_response) = any (ti.accepted_answers) then 1 else 0 end;
    end if;
    update research.test_responses
       set answered_at = v_now, response = left(p_response, 2000), auto_correct = v_auto,
           final_correct = coalesce(human_correct, v_auto), scored_by = 'auto'
     where test_id = p_test and student_pid = (r.m).student_pid and card_id = p_card;
    perform research.log_event((r.t).site_id, (r.m).student_pid, p_card, 'test_item_answer', 'test', null, p_client_ts,
                               jsonb_build_object('test_id', p_test));
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Close the session. Only now are answers and keys returned (for learning).
create or replace function public.study_test_submit(p_test uuid) returns jsonb
language plpgsql security definer set search_path = public, research, pg_temp as $$
declare r record; v_now timestamptz := research.clock(); v_review jsonb;
begin
  select * into r from research.my_test(p_test);
  if (r.sess).started_at is null then raise exception 'Start the test first'; end if;
  if (r.sess).submitted_at is not null then raise exception 'You have already submitted this test'; end if;
  -- items never shown or never answered count as incorrect
  insert into research.test_responses (test_id, student_pid, card_id, auto_correct, final_correct, scored_by)
  select p_test, (r.m).student_pid, c, 0, 0, 'auto' from unnest((r.sess).item_order) c
  on conflict do nothing;
  update research.test_responses set timed_out = true, auto_correct = 0, final_correct = 0, scored_by = 'auto'
   where test_id = p_test and student_pid = (r.m).student_pid and shown_at is not null and answered_at is null and not timed_out;
  update research.test_sessions set submitted_at = v_now where test_id = p_test and student_pid = (r.m).student_pid;
  perform research.log_event((r.t).site_id, (r.m).student_pid, null, 'test_submit', 'test', p_payload => jsonb_build_object('test_id', p_test));

  select jsonb_agg(jsonb_build_object('front', c.front, 'your_answer', tr.response,
           'answer', case when (r.t).format = 'mcq'
                          then (select string_agg(o ->> 'text', ' / ') from jsonb_array_elements(ti.mcq_options) o where (o ->> 'correct')::boolean)
                          else c.back end)
         order by array_position((r.sess).item_order, c.id))
    into v_review
    from research.test_responses tr
    join public.inst_cards c on c.id = tr.card_id
    join research.test_items ti on ti.test_id = tr.test_id and ti.card_id = tr.card_id
   where tr.test_id = p_test and tr.student_pid = (r.m).student_pid;

  -- not a research session (not consented at start, or withdrew): keep no responses
  if not (r.sess).is_research or (r.m).consent_state <> 'consented' then
    delete from research.test_responses where test_id = p_test and student_pid = (r.m).student_pid;
  end if;
  return coalesce(v_review, '[]'::jsonb);
end $$;

-- ===============================================================
-- Staff RPCs (course admins and teachers). No per-student or consent information.
-- ===============================================================
create or replace function research.staff_site_of_deck(p_deck uuid) returns research.sites
language plpgsql stable security definer set search_path = public, research, pg_temp as $$
declare v_inst uuid;
begin
  select institution_id into v_inst from public.inst_decks where id = p_deck;
  if v_inst is null then raise exception 'Deck not found'; end if;
  if not public.is_inst_staff(v_inst) then raise exception 'Only course staff can do this'; end if;
  return research.site_of(v_inst);
end $$;

-- Lock a deck as a study unit and release it (now or later). Snapshots the cards and a content hash.
create or replace function public.study_lock_unit(p_deck uuid, p_unit_code text, p_no_phi boolean, p_release_at timestamptz default null) returns jsonb
language plpgsql security definer set search_path = public, research, extensions, pg_temp as $$
declare s research.sites; v_ids uuid[]; v_hash text; v_rel timestamptz; v_need int;
begin
  s := research.staff_site_of_deck(p_deck);
  if s.closed_at is not null then raise exception 'This study has closed'; end if;
  if exists (select 1 from research.units where deck_id = p_deck) then raise exception 'This deck is already locked'; end if;
  if s.site_type = 'clinical' and not coalesce(p_no_phi, false) then
    raise exception 'Confirm that the deck contains no patient information';
  end if;
  v_rel := greatest(coalesce(p_release_at, research.clock()), research.clock());
  -- release-by rule (protocol §7): release + last offset + test gap + a one-week test window <= last test day
  v_need := s.offsets[4] + s.test_min_gap_days + 7;
  if s.last_test_day is not null and research.local_date(s.id, v_rel) + v_need > s.last_test_day then
    raise exception 'Too late in the term for a study unit: release at least % days before the last test day (%)', v_need, s.last_test_day;
  end if;
  select array_agg(c.id order by c.id),
         encode(extensions.digest(coalesce(string_agg(c.id::text || chr(31) || c.front || chr(31) || c.back, chr(30) order by c.id), ''), 'sha256'), 'hex')
    into v_ids, v_hash from public.inst_cards c where c.deck_id = p_deck;
  if coalesce(cardinality(v_ids), 0) < 2 then raise exception 'A study unit needs at least 2 cards'; end if;
  insert into research.units (deck_id, site_id, unit_code, released_at, locked_at, locked_by, card_ids, content_sha256, no_phi_attested)
  values (p_deck, s.id, btrim(p_unit_code), v_rel, research.clock(), auth.uid(), v_ids, v_hash, coalesce(p_no_phi, false));
  insert into research.events (site_id, student_pid, event_type, server_ts, payload)
  values (s.id, 'STAFF', 'deck_locked', research.clock(), jsonb_build_object('deck_id', p_deck, 'n', cardinality(v_ids), 'sha256', v_hash));
  perform research.audit_log('lock_unit', s.id, jsonb_build_object('deck_id', p_deck, 'unit_code', p_unit_code, 'n', cardinality(v_ids)));
  return jsonb_build_object('n_cards', cardinality(v_ids), 'released_at', v_rel, 'content_sha256', v_hash);
end $$;

-- Schedule the delayed test for a unit. Opens no earlier than release + last offset + test gap (28 days).
create or replace function public.study_schedule_test(p_deck uuid, p_opens_at timestamptz, p_closes_at timestamptz,
  p_per_item_seconds int default 45, p_format text default 'typed', p_source text default 'platform') returns uuid
language plpgsql security definer set search_path = public, research, pg_temp as $$
declare s research.sites; u research.units; v_id uuid; v_min timestamptz;
begin
  s := research.staff_site_of_deck(p_deck);
  select * into u from research.units where deck_id = p_deck;
  if not found then raise exception 'Lock the unit first'; end if;
  if exists (select 1 from research.tests where deck_id = p_deck) then raise exception 'This unit already has a test'; end if;
  v_min := u.released_at + make_interval(days => s.offsets[4] + s.test_min_gap_days);
  if p_opens_at < v_min then
    raise exception 'The test can open no earlier than % (% days after release)', v_min, s.offsets[4] + s.test_min_gap_days;
  end if;
  if p_closes_at <= p_opens_at then raise exception 'The test must close after it opens'; end if;
  if s.last_test_day is not null and research.local_date(s.id, p_closes_at) > s.last_test_day then
    raise exception 'The test must close by the last test day (%)', s.last_test_day;
  end if;
  insert into research.tests (site_id, deck_id, source, format, per_item_seconds, opens_at, closes_at, created_by)
  values (s.id, p_deck, p_source, p_format, p_per_item_seconds, p_opens_at, p_closes_at, auth.uid())
  returning id into v_id;
  insert into research.test_items (test_id, card_id, accepted_answers)
  select v_id, c.id, array[research.norm_answer(c.back)] from public.inst_cards c where c.id = any (u.card_ids);
  perform research.audit_log('schedule_test', s.id, jsonb_build_object('test_id', v_id, 'deck_id', p_deck, 'opens_at', p_opens_at));
  return v_id;
end $$;

-- Set accepted answers / MCQ options for one test item (before the test opens)
create or replace function public.study_set_test_item(p_test uuid, p_card uuid, p_accepted text[], p_mcq jsonb default null) returns void
language plpgsql security definer set search_path = public, research, pg_temp as $$
declare t research.tests;
begin
  select * into t from research.tests where id = p_test;
  if not found then raise exception 'Test not found'; end if;
  perform research.staff_site_of_deck(t.deck_id);
  if research.clock() >= t.opens_at then raise exception 'The test has opened; items can no longer change'; end if;
  update research.test_items
     set accepted_answers = coalesce((select array_agg(distinct research.norm_answer(a)) from unnest(p_accepted) a where research.norm_answer(a) <> ''), accepted_answers),
         mcq_options = coalesce(p_mcq, mcq_options)
   where test_id = p_test and card_id = p_card;
  if not found then raise exception 'Card is not in this test'; end if;
end $$;

-- Units and tests for the staff view
create or replace function public.study_staff_overview(p_inst uuid) returns jsonb
language plpgsql security definer set search_path = public, research, pg_temp as $$
declare s research.sites;
begin
  if not public.is_inst_staff(p_inst) then raise exception 'Only course staff can do this'; end if;
  s := research.site_of(p_inst);
  return jsonb_build_object(
    'site_type', s.site_type, 'offsets', to_jsonb(s.offsets), 'test_min_gap_days', s.test_min_gap_days,
    'last_test_day', s.last_test_day, 'closed', s.closed_at is not null,
    'units', (select coalesce(jsonb_agg(jsonb_build_object('deck_id', u.deck_id, 'unit_code', u.unit_code, 'released_at', u.released_at,
                 'n_cards', cardinality(u.card_ids),
                 'earliest_test', u.released_at + make_interval(days => s.offsets[4] + s.test_min_gap_days),
                 'test', (select jsonb_build_object('test_id', t.id, 'opens_at', t.opens_at, 'closes_at', t.closes_at, 'source', t.source,
                                                    'format', t.format, 'per_item_seconds', t.per_item_seconds)
                            from research.tests t where t.deck_id = u.deck_id)) order by u.released_at), '[]'::jsonb)
                from research.units u where u.site_id = s.id));
end $$;

-- Blind scoring queue: typed answers that did not auto-match. No pid, no name, no condition. Shuffled.
create or replace function public.study_score_queue(p_test uuid) returns jsonb
language plpgsql security definer set search_path = public, research, pg_temp as $$
declare t research.tests;
begin
  select * into t from research.tests where id = p_test;
  if not found then raise exception 'Test not found'; end if;
  perform research.staff_site_of_deck(t.deck_id);
  return (select coalesce(jsonb_agg(jsonb_build_object('token', q.score_token, 'front', q.front, 'response', q.response,
                                                       'accepted', to_jsonb(q.accepted_answers), 'key', q.back) order by random()), '[]'::jsonb)
            from (select tr.score_token, c.front, c.back, tr.response, ti.accepted_answers
                    from research.test_responses tr
                    join research.test_sessions ts on ts.test_id = tr.test_id and ts.student_pid = tr.student_pid and ts.submitted_at is not null
                    join research.test_items ti on ti.test_id = tr.test_id and ti.card_id = tr.card_id
                    join public.inst_cards c on c.id = tr.card_id
                   where tr.test_id = p_test and tr.auto_correct = 0 and not tr.timed_out
                     and tr.human_correct is null and research.norm_answer(tr.response) <> '') q);
end $$;

create or replace function public.study_score(p_token uuid, p_correct boolean) returns void
language plpgsql security definer set search_path = public, research, pg_temp as $$
declare v_test uuid; t research.tests;
begin
  select test_id into v_test from research.test_responses where score_token = p_token;
  if v_test is null then raise exception 'Response not found'; end if;
  select * into t from research.tests where id = v_test;
  perform research.staff_site_of_deck(t.deck_id);
  update research.test_responses
     set human_correct = case when p_correct then 1 else 0 end,
         final_correct = coalesce(case when p_correct then 1 else 0 end, auto_correct),
         scored_by = 'human'
   where score_token = p_token and not timed_out;
end $$;

-- Course-level dashboard: active learners and reviews per day, all members (consent-independent),
-- cells with fewer than 5 learners suppressed (null). No per-student rows.
create or replace function public.study_dashboard(p_inst uuid) returns jsonb
language plpgsql security definer set search_path = public, research, pg_temp as $$
declare s research.sites; v_today date;
begin
  if not public.is_inst_staff(p_inst) then raise exception 'Only course staff can view the dashboard'; end if;
  s := research.site_of(p_inst);
  v_today := research.today(s.id);
  return jsonb_build_object(
    'min_cell', 5,
    'days', (select jsonb_agg(jsonb_build_object('day', d::date,
                      'active', case when coalesce(x.a, 0) >= 5 then x.a end,
                      'reviews', case when coalesce(x.a, 0) >= 5 then x.n end) order by d)
               from generate_series(v_today - 13, v_today, interval '1 day') d
               left join (select day, count(distinct student_pid) a, sum(reviews) n from research.daily_activity
                           where site_id = s.id and day > v_today - 14 group by day) x on x.day = d::date),
    'units', (select count(*) from research.units where site_id = s.id),
    'tests', (select count(*) from research.tests where site_id = s.id));
end $$;

-- ===============================================================
-- Key custodian RPCs (not the instructor)
-- ===============================================================
create or replace function research.require_custodian(p_site uuid) returns void
language plpgsql stable security definer set search_path = public, research, pg_temp as $$
begin
  if auth.uid() is null or not exists (select 1 from research.custodians where site_id = p_site and user_id = auth.uid()) then
    raise exception 'Only the site key custodian can do this';
  end if;
end $$;

create or replace function public.study_key_export(p_site_code text)
returns table (student_pid text, display_name text, email text, consent_state text, opt_exam_link boolean)
language plpgsql security definer set search_path = public, research, pg_temp as $$
#variable_conflict use_column
declare s research.sites;
begin
  select * into s from research.sites where site_code = p_site_code;
  if not found then raise exception 'Only the site key custodian can do this'; end if;
  perform research.require_custodian(s.id);
  perform research.audit_log('key_export', s.id, '{}');
  return query
    select m.student_pid, im.display_name, u.email::text, m.consent_state,
           coalesce((select c.opt_exam_link from research.consents c where c.student_pid = m.student_pid and c.decision = 'consent'
                      order by c.id desc limit 1), false)
      from research.members m
      join auth.users u on u.id = m.user_id
      left join public.institution_members im on im.institution_id = s.institution_id and im.user_id = m.user_id
     where m.site_id = s.id and m.consent_state in ('consented', 'withdrawn_keep')
     order by m.student_pid;
end $$;

-- Course-quiz route: rows = [{"student_pid": "...", "card_id": "...", "correct": 0|1, "quiz_date": "YYYY-MM-DD"}]
create or replace function public.study_quiz_import(p_test uuid, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public, research, pg_temp as $$
declare t research.tests; u research.units; r jsonb; v_ok int := 0; v_bad int := 0; v_pid text; v_card uuid; v_correct int; v_date date;
begin
  select * into t from research.tests where id = p_test;
  if not found then raise exception 'Test not found'; end if;
  perform research.require_custodian(t.site_id);
  if t.source <> 'course_quiz' then raise exception 'This test is not a course-quiz test'; end if;
  select * into u from research.units where deck_id = t.deck_id;
  for r in select * from jsonb_array_elements(p_rows) loop
    begin
      v_pid := r ->> 'student_pid'; v_card := (r ->> 'card_id')::uuid; v_correct := (r ->> 'correct')::int; v_date := (r ->> 'quiz_date')::date;
      if v_correct not in (0, 1) or v_card <> all (u.card_ids)
         or not exists (select 1 from research.members m where m.student_pid = v_pid and m.site_id = t.site_id and m.consent_state = 'consented') then
        v_bad := v_bad + 1; continue;
      end if;
      insert into research.quiz_imports (test_id, student_pid, card_id, correct, quiz_date, imported_by)
      values (p_test, v_pid, v_card, v_correct, v_date, auth.uid())
      on conflict (test_id, student_pid, card_id) do update set correct = excluded.correct, quiz_date = excluded.quiz_date,
                                                               imported_by = excluded.imported_by, imported_at = now();
      v_ok := v_ok + 1;
    exception when others then v_bad := v_bad + 1;
    end;
  end loop;
  perform research.audit_log('quiz_import', t.site_id, jsonb_build_object('test_id', p_test, 'ok', v_ok, 'rejected', v_bad));
  return jsonb_build_object('imported', v_ok, 'rejected', v_bad);
end $$;

-- ===============================================================
-- Research export (protocol §13 schema; spec §7). Service role only.
-- One row per assignment of a member who is consented or withdrawn_keep, AND whose
-- assignment was made while consented (units opened before a later consent are excluded).
-- ===============================================================
create or replace function research.export_rows(p_site uuid)
returns table (site_id text, student_pid text, item_id uuid, unit text, condition text,
               scheduled_reviews int, completed_reviews int, delayed_test_correct smallint,
               delayed_test_date date, last_exposure_date date, site_type text,
               -- extended columns (export_ext_v1 only)
               anchor_date date, free_study_views int, primary_eligible boolean, baseline_active_days_14 int)
language sql stable security definer set search_path = public, research, pg_temp as $$
  with tz as (
    select coalesce(i.timezone, 'UTC') as tz from research.sites s join public.institutions i on i.id = s.institution_id where s.id = p_site),
  a as (
    select a.student_pid, a.card_id, a.deck_id, a.condition, m.withdrawn_at, s.site_code, s.site_type, s.offsets, s.test_min_gap_days, u.unit_code
      from research.assignments a
      join research.members m on m.student_pid = a.student_pid and m.consent_state in ('consented', 'withdrawn_keep')
                              and m.consented_at is not null and m.consented_at <= a.assigned_at
      join research.units u on u.deck_id = a.deck_id
      join research.sites s on s.id = a.site_id
     where a.site_id = p_site),
  t as (   -- one test per unit: platform response (submitted, research session) or course-quiz import
    select a.student_pid, a.card_id,
           coalesce(r.final_correct, q.correct) as correct,
           coalesce(case when r.final_correct is not null then (ts.submitted_at at time zone (select tz from tz))::date end, q.quiz_date) as tdate
      from a
      left join research.tests te on te.deck_id = a.deck_id
      left join research.test_sessions ts on ts.test_id = te.id and ts.student_pid = a.student_pid
                                          and ts.submitted_at is not null and ts.is_research
      left join research.test_responses r on r.test_id = te.id and r.student_pid = a.student_pid and r.card_id = a.card_id
                                          and ts.student_pid is not null
      left join research.quiz_imports q on q.test_id = te.id and q.student_pid = a.student_pid and q.card_id = a.card_id),
  ev as (
    select e.student_pid, e.card_id, (e.server_ts at time zone (select tz from tz))::date as d, e.event_type
      from research.events e
     where e.site_id = p_site and e.event_type in ('learn_view', 'scheduled_review', 'free_study')),
  evx as (   -- per (student, item): last exposure and free-study views before the test date
    select ev.student_pid, ev.card_id, max(ev.d) as last_d, count(*) filter (where ev.event_type = 'free_study')::int as free_n
      from ev join t on t.student_pid = ev.student_pid and t.card_id = ev.card_id
     where t.tdate is null or ev.d < t.tdate
     group by 1, 2),
  sc as (    -- per (student, item): scheduled and completed reviews before the test date
    select x.student_pid, x.card_id,
           count(*) filter (where t.tdate is null or x.due_on < t.tdate)::int as n_sched,
           count(*) filter (where x.completed_at is not null
                              and (a.withdrawn_at is null or x.completed_at <= a.withdrawn_at)
                              and (t.tdate is null or (x.due_on < t.tdate and (x.completed_at at time zone (select tz from tz))::date < t.tdate)))::int as n_comp
      from research.schedule x
      join a on a.student_pid = x.student_pid and a.card_id = x.card_id and a.condition = 'spaced'
      join t on t.student_pid = x.student_pid and t.card_id = x.card_id
     group by 1, 2),
  base as (  -- baseline engagement: active days in the first 14 days from the student's first Learn view
    select f.student_pid, count(distinct ev.d)::int as n
      from (select l.student_pid, (min(l.first_view_at) at time zone (select tz from tz))::date as d0
              from research.learn_log l where l.student_pid in (select student_pid from a) group by 1) f
      join ev on ev.student_pid = f.student_pid and ev.d >= f.d0 and ev.d < f.d0 + 14
     group by 1)
  select a.site_code, a.student_pid, a.card_id, a.unit_code, a.condition,
         case when a.condition = 'spaced' then coalesce(sc.n_sched, 0) else 0 end,
         case when a.condition = 'spaced' then coalesce(sc.n_comp, 0) else 0 end,
         t.correct,
         t.tdate,
         evx.last_d,
         a.site_type,
         (ll.first_view_at at time zone (select tz from tz))::date,
         coalesce(evx.free_n, 0),
         -- test >= 14 days after the last scheduled exposure (Spaced) / matched reference date (Standard):
         -- both are anchor + offsets[4]
         case when t.tdate is null or ll.first_view_at is null then null
              else t.tdate >= (ll.first_view_at at time zone (select tz from tz))::date + a.offsets[4] + a.test_min_gap_days end,
         coalesce(base.n, 0)
    from a
    join t on t.student_pid = a.student_pid and t.card_id = a.card_id
    left join sc on sc.student_pid = a.student_pid and sc.card_id = a.card_id
    left join evx on evx.student_pid = a.student_pid and evx.card_id = a.card_id
    left join base on base.student_pid = a.student_pid
    left join research.learn_log ll on ll.student_pid = a.student_pid and ll.card_id = a.card_id
   order by a.student_pid, a.unit_code, a.card_id;
$$;

create or replace function public.research_export_v1(p_site_code text)
returns table (site_id text, student_pid text, item_id uuid, unit text, condition text,
               scheduled_reviews int, completed_reviews int, delayed_test_correct smallint,
               delayed_test_date date, last_exposure_date date, site_type text)
language plpgsql security definer set search_path = public, research, pg_temp as $$
declare v_site uuid;
begin
  select id into v_site from research.sites where site_code = p_site_code;
  if v_site is null then raise exception 'Unknown site'; end if;
  perform research.audit_log('export_v1', v_site, '{}');
  return query select x.site_id, x.student_pid, x.item_id, x.unit, x.condition, x.scheduled_reviews, x.completed_reviews,
                      x.delayed_test_correct, x.delayed_test_date, x.last_exposure_date, x.site_type
                 from research.export_rows(v_site) x;
end $$;

create or replace function public.research_export_ext_v1(p_site_code text)
returns table (site_id text, student_pid text, item_id uuid, unit text, condition text,
               scheduled_reviews int, completed_reviews int, delayed_test_correct smallint,
               delayed_test_date date, last_exposure_date date, site_type text,
               anchor_date date, free_study_views int, primary_eligible boolean, baseline_active_days_14 int)
language plpgsql security definer set search_path = public, research, pg_temp as $$
declare v_site uuid;
begin
  select id into v_site from research.sites where site_code = p_site_code;
  if v_site is null then raise exception 'Unknown site'; end if;
  perform research.audit_log('export_ext_v1', v_site, '{}');
  return query select * from research.export_rows(v_site);
end $$;

-- Assignments for offline verification (tools/verify_randomization.mjs). Service role only.
create or replace function public.research_assignments_dump(p_site_code text)
returns table (site_code text, student_pid text, deck_id uuid, card_id uuid, condition text, algo_version text, student_seed_sha256 text)
language plpgsql security definer set search_path = public, research, pg_temp as $$
declare v_site uuid;
begin
  select id into v_site from research.sites where research.sites.site_code = p_site_code;
  if v_site is null then raise exception 'Unknown site'; end if;
  perform research.audit_log('assignments_dump', v_site, '{}');
  return query select p_site_code, a.student_pid, a.deck_id, a.card_id, a.condition, a.algo_version, a.student_seed_sha256
                 from research.assignments a where a.site_id = v_site order by a.student_pid, a.deck_id, a.card_id;
end $$;

-- Unit snapshots for the verifier
create or replace function public.research_units_dump(p_site_code text)
returns table (deck_id uuid, unit_code text, card_ids uuid[], content_sha256 text, released_at timestamptz)
language sql security definer set search_path = public, research, pg_temp as $$
  select u.deck_id, u.unit_code, u.card_ids, u.content_sha256, u.released_at
    from research.units u join research.sites s on s.id = u.site_id where s.site_code = p_site_code order by u.released_at;
$$;

-- ===============================================================
-- Reminder support (review-reminders Edge Function, service role only)
-- ===============================================================
-- Per member: due Spaced reviews today (open windows), and released units not yet started.
-- Standard items have no schedule rows, so they can never be counted.
create or replace function public.research_due_counts(p_inst uuid)
returns table (user_id uuid, due int, units_to_start int)
language plpgsql stable security definer set search_path = public, research, pg_temp as $$
#variable_conflict use_column
declare s research.sites; v_today date;
begin
  s := research.site_of(p_inst);
  if s.closed_at is not null then return; end if;
  v_today := research.today(s.id);
  return query
    select im.user_id,
           coalesce((select count(*) from research.schedule sc where sc.student_pid = m.student_pid and sc.completed_at is null
                       and sc.due_on <= v_today and v_today <= sc.window_end), 0)::int,
           (select count(*) from research.units u where u.site_id = s.id and u.released_at <= research.clock()
               and not exists (select 1 from research.learn_log l where l.student_pid = m.student_pid and l.deck_id = u.deck_id))::int
      from public.institution_members im
      left join research.members m on m.site_id = s.id and m.user_id = im.user_id
     where im.institution_id = p_inst and im.role = 'student';
end $$;

create or replace function public.research_log_reminder(p_inst uuid, p_user uuid, p_ok boolean, p_due int, p_detail text default null) returns void
language plpgsql security definer set search_path = public, research, pg_temp as $$
declare s research.sites; v_pid text;
begin
  s := research.site_of(p_inst);
  select student_pid into v_pid from research.members where site_id = s.id and user_id = p_user;
  if v_pid is null then return; end if;
  perform research.log_event(s.id, v_pid, null, case when p_ok then 'reminder_sent' else 'reminder_failed' end,
                             p_payload => jsonb_strip_nulls(jsonb_build_object('due', p_due, 'detail', left(p_detail, 300))));
end $$;

-- ===============================================================
-- Study admin (PI) functions. Service role only; run from the SQL editor or a local script.
-- ===============================================================
create or replace function public.research_init_settings(p_master_seed_hex text, p_env text) returns text
language plpgsql security definer set search_path = public, research, extensions, pg_temp as $$
declare v_seed bytea := decode(p_master_seed_hex, 'hex'); v_hash text;
begin
  if exists (select 1 from research_private.settings) then raise exception 'Settings already exist; the master seed never changes'; end if;
  if length(v_seed) <> 32 then raise exception 'The master seed must be 32 bytes (64 hex characters)'; end if;
  v_hash := encode(extensions.digest(v_seed, 'sha256'), 'hex');
  insert into research_private.settings (master_seed, master_seed_sha256, env) values (v_seed, v_hash, p_env);
  perform research.audit_log('init_settings', null, jsonb_build_object('env', p_env, 'master_seed_sha256', v_hash));
  return v_hash;   -- publish this in the OSF registration
end $$;

create or replace function public.research_create_site(p_inst uuid, p_site_code text, p_site_type text, p_protocol_version text,
  p_consent_doc_version text, p_consent_model text default 'A', p_nonconsenter_option text default 'A',
  p_last_test_day date default null, p_irb_ref text default null, p_irb_date date default null) returns uuid
language plpgsql security definer set search_path = public, research, pg_temp as $$
declare v_id uuid;
begin
  insert into research.sites (institution_id, site_code, site_type, protocol_version, consent_doc_version, consent_model,
                              nonconsenter_option, last_test_day, irb_ref, irb_date)
  values (p_inst, p_site_code, p_site_type, p_protocol_version, p_consent_doc_version, p_consent_model,
          p_nonconsenter_option, p_last_test_day, p_irb_ref, p_irb_date)
  returning id into v_id;
  update public.institutions set research_mode = true where id = p_inst;
  perform research.audit_log('create_site', v_id, jsonb_build_object('site_code', p_site_code, 'institution_id', p_inst));
  return v_id;
end $$;

create or replace function public.research_add_custodian(p_site_code text, p_user uuid) returns void
language plpgsql security definer set search_path = public, research, pg_temp as $$
declare s research.sites;
begin
  select * into s from research.sites where site_code = p_site_code;
  if not found then raise exception 'Unknown site'; end if;
  if exists (select 1 from public.institution_members where institution_id = s.institution_id and user_id = p_user and role in ('admin', 'teacher')) then
    raise exception 'The key custodian must not be course staff';
  end if;
  insert into research.custodians (site_id, user_id) values (s.id, p_user) on conflict do nothing;
  perform research.audit_log('add_custodian', s.id, jsonb_build_object('user_id', p_user));
end $$;

create or replace function public.research_set_enrollment(p_site_code text, p_open boolean) returns void
language plpgsql security definer set search_path = public, research, pg_temp as $$
declare v_site uuid;
begin
  update research.sites set enrollment_open = p_open where site_code = p_site_code and closed_at is null returning id into v_site;
  if v_site is null then raise exception 'Unknown or closed site'; end if;
  perform research.audit_log('set_enrollment', v_site, jsonb_build_object('open', p_open));
end $$;

-- Staging only: move the study clock (e.g. '1 day'). Refuses in production.
create or replace function public.research_staging_set_clock(p_offset interval) returns timestamptz
language plpgsql security definer set search_path = public, research, pg_temp as $$
begin
  if not exists (select 1 from research_private.settings where env = 'staging') then
    raise exception 'The study clock can only be moved on staging';
  end if;
  update research_private.settings set clock_offset = p_offset where id = 1;
  return research.clock();
end $$;

create or replace function public.research_staging_advance_clock(p_by interval) returns timestamptz
language plpgsql security definer set search_path = public, research, pg_temp as $$
begin
  if not exists (select 1 from research_private.settings where env = 'staging') then
    raise exception 'The study clock can only be moved on staging';
  end if;
  update research_private.settings set clock_offset = clock_offset + p_by where id = 1;
  return research.clock();
end $$;

-- Close a site at the end of the term: enrollment closed, operational data of non-participants purged.
create or replace function public.research_close_site(p_site_code text) returns jsonb
language plpgsql security definer set search_path = public, research, pg_temp as $$
declare s research.sites; v_np text[];
begin
  select * into s from research.sites where site_code = p_site_code;
  if not found then raise exception 'Unknown site'; end if;
  perform set_config('research.maintenance', 'on', true);
  select coalesce(array_agg(student_pid), '{}') into v_np from research.members
   where site_id = s.id and consent_state not in ('consented', 'withdrawn_keep');
  delete from research.test_responses where student_pid = any (v_np);
  delete from research.test_sessions where student_pid = any (v_np);
  delete from research.schedule where student_pid = any (v_np);
  delete from research.learn_log where student_pid = any (v_np);
  delete from research.daily_activity where student_pid = any (v_np);
  delete from research.events where student_pid = any (v_np);
  -- operational rows of participants that were never research data
  delete from research.schedule where operational_only and student_pid in
    (select student_pid from research.members where site_id = s.id and consent_state = 'consented');
  perform set_config('research.maintenance', 'off', true);
  update research.sites set closed_at = coalesce(closed_at, now()), enrollment_open = false where id = s.id;
  perform research.audit_log('close_site', s.id, jsonb_build_object('purged_members', cardinality(v_np)));
  return jsonb_build_object('purged_members', cardinality(v_np));
end $$;

-- Unlink: remove every link from research rows to accounts, and typed names. Irreversible.
create or replace function public.research_unlink_site(p_site_code text) returns jsonb
language plpgsql security definer set search_path = public, research, pg_temp as $$
declare s research.sites;
begin
  select * into s from research.sites where site_code = p_site_code;
  if not found then raise exception 'Unknown site'; end if;
  if s.closed_at is null then raise exception 'Close the site first (research_close_site)'; end if;
  perform set_config('research.maintenance', 'on', true);
  update research.members set user_id = null where site_id = s.id;
  update research.assignments set user_id = null where site_id = s.id;
  update research.consents set typed_name = null where site_id = s.id;
  delete from research.custodians where site_id = s.id;
  update research.events set payload = payload - 'by' where site_id = s.id and student_pid = 'STAFF';
  update research.audit set actor = null where site_id = s.id;
  perform set_config('research.maintenance', 'off', true);
  update research.sites set unlinked_at = now() where id = s.id;
  insert into research.audit (actor, action, site_id) values (null, 'unlink_site', s.id);
  return jsonb_build_object('unlinked', true);
end $$;

-- ---------------------------------------------------------------
-- Grants. Supabase grants EXECUTE on new public functions to anon and authenticated by
-- default, so every function is revoked first and then granted explicitly.
-- ---------------------------------------------------------------
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig, n.nspname, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where (n.nspname = 'public' and (p.proname like 'study\_%' or p.proname like 'research\_%'))
              or n.nspname in ('research', 'research_private') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.nspname = 'public' and f.proname like 'study\_%' then
      execute format('grant execute on function %s to authenticated', f.sig);
    elsif f.nspname = 'public' and f.proname like 'research\_%' then
      execute format('grant execute on function %s to service_role', f.sig);
    end if;
  end loop;
end $$;
