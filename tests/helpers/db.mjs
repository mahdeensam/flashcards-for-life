// Local, offline stand-in for the Supabase Postgres database, for tests only.
// Uses PGlite (real Postgres compiled to WebAssembly, in-process). Never connects to any network
// database. Emulates the parts of Supabase the migrations rely on:
//   roles anon / authenticated / service_role (BYPASSRLS), auth.users, auth.uid(),
//   Supabase's default grants on schema public, the extensions schema with pgcrypto,
//   and stubs for storage.buckets / storage.objects / storage.foldername.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { randomUUID, randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const sqlFile = f => readFileSync(join(ROOT, "supabase", f), "utf8");

const SUPABASE_EMULATION = `
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;

create schema extensions;
create extension pgcrypto schema extensions;
grant usage on schema extensions to anon, authenticated, service_role;

create schema auth;
create table auth.users (id uuid primary key, email text, created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                  (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid
$$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;

create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select string_to_array(name, '/') $$;

-- Supabase's defaults on schema public
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
`;

export const MASTER_SEED_HEX = "9f1c2a7be04d3c55a1e8f60b2d7c4e19a3b5c6d7e8f90a1b2c3d4e5f60718293";

export async function makeDb({ env = "staging", seedHex = MASTER_SEED_HEX, withSettings = true } = {}) {
  const pg = new PGlite({ extensions: { pgcrypto }, parsers: { 1082: v => v } });  // dates as YYYY-MM-DD
  await pg.exec(SUPABASE_EMULATION);
  await pg.exec(sqlFile("schema.sql"));
  await pg.exec(sqlFile("schools.sql"));
  await pg.exec(sqlFile("research.sql"));
  const db = new Db(pg);
  if (withSettings) await db.service(`select public.research_init_settings($1, $2)`, [seedHex, env]);
  return db;
}

export class Db {
  constructor(pg) { this.pg = pg; }

  /** run as a role ('authenticated' with a user id, 'anon', 'service_role', or 'postgres') in one transaction */
  async as(role, uid, sql, params = []) {
    return this.pg.transaction(async tx => {
      if (role !== "postgres") {
        await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(uid ? { sub: uid, role } : { role })]);
        await tx.exec(`set local role ${role}`);
      }
      const r = await tx.query(sql, params);
      return r.rows;
    });
  }
  user(uid, sql, params) { return this.as("authenticated", uid, sql, params); }
  service(sql, params) { return this.as("service_role", null, sql, params); }
  admin(sql, params) { return this.as("postgres", null, sql, params); }
  async one(...a) { const r = await this.user(...a); return r[0]; }
  /** call a public RPC as a user, return the single scalar value */
  async rpc(uid, fn, args = []) {
    const ph = args.map((_, i) => `$${i + 1}`).join(", ");
    const r = await this.user(uid, `select public.${fn}(${ph}) as v`, args);
    return r[0].v;
  }

  async newUser(email) {
    const id = randomUUID();
    await this.admin(`insert into auth.users (id, email) values ($1, $2)`, [id, email || `${id.slice(0, 8)}@test.local`]);
    return id;
  }
  /** Set the staging study clock to local `hour` o'clock on (today + days) in time zone `tz`
   *  (deterministic local dates regardless of when the tests run). Returns the study time. */
  async setDay(days, { tz = "America/New_York", hour = 12, minute = 0 } = {}) {
    return (await this.service(
      `select public.research_staging_set_clock(
         ((((now() at time zone $2)::date + $1::int) + make_time($3::int, $4::int, 0)) at time zone $2) - now()) as t`,
      [days, tz, hour, minute]))[0].t;
  }
  /** local date of the study clock (+ days) in the site's time zone, as YYYY-MM-DD */
  async localDate(site, plusDays = 0) {
    return (await this.admin(`select (research.today($1) + $2::int)::text as d`, [site.site, plusDays]))[0].d;
  }

  /** an institution in research mode with a teacher and a site; returns ids */
  async makeStudySite({ siteCode = "A", siteType = "university", tz = "America/New_York", option = "A", consentModel = "A",
                        lastTestDay = null, enrollment = true } = {}) {
    const teacher = await this.newUser(`teacher-${siteCode}@test.local`);
    const inst = await this.rpc(teacher, "create_institution", [`Course ${siteCode}`, "university", "#7c6cff", tz, "Teacher"]);
    const joinCode = (await this.admin(`select join_code from public.institutions where id = $1`, [inst]))[0].join_code;
    const docVersion = `${consentModel}-infosheet-v1.0`;
    const site = (await this.service(
      `select public.research_create_site($1, $2, $3, 'v0.1', $4, $5, $6, $7) as v`,
      [inst, siteCode, siteType, docVersion, consentModel, option, lastTestDay]))[0].v;
    if (enrollment) await this.service(`select public.research_set_enrollment($1, true)`, [siteCode]);
    return { inst, teacher, joinCode, site, siteCode, docVersion };
  }
  async makeDeck(site, title, n) {
    const deck = (await this.user(site.teacher,
      `insert into public.inst_decks (institution_id, title) values ($1, $2) returning id`, [site.inst, title]))[0].id;
    const cards = [];
    for (let i = 0; i < n; i++) {
      const r = await this.user(site.teacher,
        `insert into public.inst_cards (deck_id, institution_id, front, back) values ($1, $2, $3, $4) returning id`,
        [deck, site.inst, `${title} Q${i + 1}`, `Answer ${title} ${i + 1}`]);
      cards.push(r[0].id);
    }
    return { deck, cards };
  }
  async lockUnit(site, deck, code, releaseAt = null) {
    return this.rpc(site.teacher, "study_lock_unit", [deck.deck ?? deck, code, true, releaseAt]);
  }
  async joinStudent(site, name = "Student") {
    const uid = await this.newUser();
    await this.rpc(uid, "join_institution", [site.joinCode, name]);
    return uid;
  }
  async consent(site, uid, { age = true, decision = "consent" } = {}) {
    await this.rpc(uid, "study_home", [site.inst]);
    return this.rpc(uid, "study_consent", [site.inst, decision, age, false, false, site.typedName ?? null, site.docVersion]);
  }
  /** expect a promise to reject; returns the message */
  static async rejects(p) {
    try { await p; } catch (e) { return e.message; }
    throw new Error("expected an error, but the call succeeded");
  }
}

export const randomSeedHex = () => randomBytes(32).toString("hex");
