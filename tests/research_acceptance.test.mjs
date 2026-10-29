// Acceptance tests from the app research spec §8 (numbers in test names), run against a local
// in-process Postgres (PGlite) loaded with supabase/schema.sql + schools.sql + research.sql.
// No network, no Supabase project. Run: npm test
import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { makeDb, Db, MASTER_SEED_HEX } from "./helpers/db.mjs";
import { masterSeedFromHex, verifyAssignments, assignUnit } from "../tools/randomizer.mjs";

const RESEARCH_TABLES = async db =>
  (await db.admin(`select schemaname || '.' || tablename as t from pg_tables where schemaname in ('research','research_private') order by 1`)).map(r => r.t);

/** a site with one released unit, a consented student who has done the Learn pass */
async function basicSite(db, opts = {}) {
  await db.setDay(0, { hour: 9 });   // units are released at 09:00 on day 0; later "day 0" activity is at noon
  const site = await db.makeStudySite(opts);
  const u1 = await db.makeDeck(site, "Unit1", opts.n ?? 6);
  await db.lockUnit(site, u1, "1");
  return { site, u1 };
}
async function learnAll(db, site, uid, deck) {
  const cards = await db.rpc(uid, "study_open_unit", [site.inst, deck.deck]);
  for (const c of cards) await db.rpc(uid, "study_learn_view", [site.inst, c.card_id, "good", null]);
  return cards;
}
const conditions = async (db, uid) => Object.fromEntries((await db.admin(
  `select a.card_id, a.condition from research.assignments a join research.members m using (student_pid) where m.user_id = $1`, [uid]))
  .map(r => [r.card_id, r.condition]));
const pidOf = async (db, uid) => (await db.admin(`select student_pid from research.members where user_id = $1`, [uid]))[0]?.student_pid;

// ------------------------------------------------------------------
describe("Privacy and RLS", () => {
  let db, site, u1, student, other;
  before(async () => {
    db = await makeDb();
    ({ site, u1 } = await basicSite(db));
    student = await db.joinStudent(site, "Stu One");
    other = await db.joinStudent(site, "Stu Two");
    await db.consent(site, student);
    await learnAll(db, site, student, u1);
  });

  test("1. a student cannot read any research.* or research_private.* table", async () => {
    for (const t of await RESEARCH_TABLES(db)) {
      const msg = await Db.rejects(db.user(student, `select * from ${t}`));
      assert.match(msg, /permission denied/, t);
    }
  });
  test("1b. anon cannot read research tables either", async () => {
    for (const t of await RESEARCH_TABLES(db)) assert.match(await Db.rejects(db.as("anon", null, `select * from ${t}`)), /permission denied/);
  });
  test("2. a teacher cannot read research tables; study_key_export errors", async () => {
    for (const t of await RESEARCH_TABLES(db)) assert.match(await Db.rejects(db.user(site.teacher, `select * from ${t}`)), /permission denied/);
    assert.match(await Db.rejects(db.user(site.teacher, `select * from public.study_key_export('A')`)), /custodian/);
  });
  test("2b. internal research functions are not callable by clients", async () => {
    assert.match(await Db.rejects(db.user(student, `select research.randomize('A-X', gen_random_uuid())`)), /permission denied/);
    assert.match(await Db.rejects(db.user(student, `select research.student_seed('A', 'A-X')`)), /permission denied/);
  });
  test("3. a custodian can export keys for their own site only, and it is audited", async () => {
    const cust = await db.newUser("custodian@test.local");
    await db.service(`select public.research_add_custodian('A', $1)`, [cust]);
    const rows = await db.user(cust, `select * from public.study_key_export('A')`);
    assert.equal(rows.length, 1);                        // only the consented student
    assert.equal(rows[0].display_name, "Stu One");
    assert.equal(rows[0].student_pid, await pidOf(db, student));
    const audit = await db.admin(`select * from research.audit where action = 'key_export' and actor = $1`, [cust]);
    assert.equal(audit.length, 1);
    // another site
    await db.makeStudySite({ siteCode: "B" });
    assert.match(await Db.rejects(db.user(cust, `select * from public.study_key_export('B')`)), /custodian/);
  });
  test("3b. course staff cannot be made key custodian", async () => {
    assert.match(await Db.rejects(db.service(`select public.research_add_custodian('A', $1)`, [site.teacher])), /must not be course staff/);
  });
  test("4. in a research-mode course a student sees only themselves and staff", async () => {
    const rows = await db.user(student, `select user_id, role from public.institution_members where institution_id = $1`, [site.inst]);
    const ids = rows.map(r => r.user_id).sort();
    assert.deepEqual(ids, [student, site.teacher].sort());
    // the teacher still sees everyone
    assert.equal((await db.user(site.teacher, `select * from public.institution_members where institution_id = $1`, [site.inst])).length, 3);
  });
  test("4b. ordinary (non-research) courses are unchanged", async () => {
    const t = await db.newUser();
    const inst = await db.rpc(t, "create_institution", ["Normal", "school", "#7c6cff", "UTC", "T"]);
    const code = (await db.admin(`select join_code from public.institutions where id = $1`, [inst]))[0].join_code;
    const a = await db.newUser(), b = await db.newUser();
    await db.rpc(a, "join_institution", [code, "a"]); await db.rpc(b, "join_institution", [code, "b"]);
    assert.equal((await db.user(a, `select * from public.institution_members where institution_id = $1`, [inst])).length, 3);
    // leaderboard is off by default for new institutions (C3)
    assert.equal((await db.admin(`select leaderboard_on from public.institutions where id = $1`, [inst]))[0].leaderboard_on, false);
  });
  test("5. inst_leaderboard errors in research mode; leaderboard_on cannot be turned on", async () => {
    assert.match(await Db.rejects(db.user(student, `select * from public.inst_leaderboard($1)`, [site.inst])), /off for study courses/);
    await db.user(site.teacher, `update public.institutions set leaderboard_on = true where id = $1`, [site.inst]);
    assert.equal((await db.admin(`select leaderboard_on from public.institutions where id = $1`, [site.inst]))[0].leaderboard_on, false);
  });
  test("5b. points, inst_reviews and inst_progress writes are blocked in research mode (C7, C11)", async () => {
    const card = u1.cards[0];
    assert.ok(await Db.rejects(db.user(student, `insert into public.inst_reviews (institution_id, card_id, rating) values ($1, $2, 'good')`, [site.inst, card])));
    assert.ok(await Db.rejects(db.user(student, `insert into public.inst_progress (card_id, institution_id, step) values ($1, $2, 1)`, [card, site.inst])));
    assert.match(await Db.rejects(db.user(site.teacher, `select public.inst_dashboard($1)`, [site.inst])), /study dashboard/);
  });
  test("6. study_dashboard suppresses cells under 5 and has no per-student rows", async () => {
    let d = await db.rpc(site.teacher, "study_dashboard", [site.inst]);
    const today = d.days[d.days.length - 1];
    assert.equal(today.active, null); assert.equal(today.reviews, null);   // only 1 active student
    for (let i = 0; i < 5; i++) {
      const s = await db.joinStudent(site);
      await db.consent(site, s, { decision: i % 2 ? "consent" : "decline" });   // consent-independent
      await learnAll(db, site, s, u1);
    }
    d = await db.rpc(site.teacher, "study_dashboard", [site.inst]);
    const t2 = d.days[d.days.length - 1];
    assert.equal(t2.active, 6);
    assert.equal(t2.reviews, 36);
    assert.deepEqual(Object.keys(d).sort(), ["days", "min_cell", "tests", "units"]);
    assert.ok(!JSON.stringify(d).includes(student) && !/student_pid|consent/.test(JSON.stringify(d)));
    assert.match(await Db.rejects(db.user(student, `select public.study_dashboard($1)`, [site.inst])), /staff/);
  });
  test("7. research_export_v1 (and every admin function) is denied to authenticated and anon", async () => {
    assert.match(await Db.rejects(db.user(student, `select * from public.research_export_v1('A')`)), /permission denied/);
    assert.match(await Db.rejects(db.user(site.teacher, `select * from public.research_export_v1('A')`)), /permission denied/);
    assert.match(await Db.rejects(db.as("anon", null, `select * from public.research_export_v1('A')`)), /permission denied/);
    const fns = await db.admin(`select p.oid::regprocedure::text as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                                 where n.nspname = 'public' and p.proname like 'research\\_%'`);
    assert.ok(fns.length >= 10);
    for (const { f } of fns) {
      const r = await db.admin(`select has_function_privilege('authenticated', $1, 'execute') a, has_function_privilege('anon', $1, 'execute') b,
                                       has_function_privilege('service_role', $1, 'execute') c`, [f]);
      assert.deepEqual(r[0], { a: false, b: false, c: true }, f);
    }
    const sfns = await db.admin(`select p.oid::regprocedure::text as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                                  where n.nspname = 'public' and p.proname like 'study\\_%'`);
    for (const { f } of sfns) {
      const r = await db.admin(`select has_function_privilege('anon', $1, 'execute') b`, [f]);
      assert.equal(r[0].b, false, f);
    }
  });
  test("8. a non-consenter (Option A) appears in no export row, though randomised", async () => {
    await db.consent(site, other, { decision: "decline" });
    await learnAll(db, site, other, u1);
    assert.equal(Object.keys(await conditions(db, other)).length, 6);   // Option A: assigned like everyone else
    const rows = await db.service(`select * from public.research_export_v1('A')`);
    const opid = await pidOf(db, other);
    assert.ok(rows.length > 0);
    assert.ok(!rows.some(r => r.student_pid === opid));
    const ev = await db.admin(`select count(*)::int n from research.events where student_pid = $1`, [opid]);
    assert.equal(ev[0].n, 0);
  });
  test("pids are random, site-prefixed and not derived from the account", async () => {
    const pids = (await db.admin(`select student_pid, user_id from research.members`));
    for (const p of pids) {
      assert.match(p.student_pid, /^A-[0-9A-HJKMNP-TV-Z]{8}$/);
    }
    assert.equal(new Set(pids.map(p => p.student_pid)).size, pids.length);
    // generated with gen_random_bytes, never from the account: the source has no reference to user_id/email
    const src = (await db.admin(`select prosrc from pg_proc where proname = 'new_pid'`))[0].prosrc;
    assert.match(src, /gen_random_bytes/);
    assert.doesNotMatch(src, /user_id|email|auth\./);
    // student RPC outputs never contain a pid or a condition
    const out = JSON.stringify([await db.rpc(student, "study_home", [site.inst]), await db.rpc(student, "study_open_unit", [site.inst, u1.deck]),
                                await db.rpc(student, "study_today", [site.inst])]);
    assert.ok(!/spaced|standard|student_pid|condition/.test(out));
    assert.ok(!out.includes(await pidOf(db, student)));
  });
});

// ------------------------------------------------------------------
describe("Randomisation", () => {
  let db, site, units;
  const N = 1000;
  before(async () => {
    db = await makeDb();
    await db.setDay(0, { hour: 9 });
    site = await db.makeStudySite();
    units = [await db.makeDeck(site, "U1", 13), await db.makeDeck(site, "U2", 20), await db.makeDeck(site, "U3", 9)];
    for (const [i, u] of units.entries()) await db.lockUnit(site, u, String(i + 1));
    // 1,000 synthetic students with fixed pids (deterministic test), randomised by the real DB function
    await db.admin(`insert into research.members (site_id, student_pid, consent_state)
                    select $1, 'A-T' || lpad(g::text, 7, '0'), 'consented' from generate_series(1, $2) g`, [site.site, N]);
    await db.admin(`select research.randomize(m.student_pid, u.deck_id) from research.members m cross join research.units u
                     where m.student_pid like 'A-T%'`);
  });

  test("9. |spaced - standard| <= 1 for every student-unit (odd and even unit sizes)", async () => {
    const r = await db.admin(`select student_pid, deck_id, count(*) filter (where condition='spaced') s, count(*) filter (where condition='standard') t
                                from research.assignments group by 1, 2`);
    assert.equal(r.length, N * 3);
    for (const x of r) assert.ok(Math.abs(Number(x.s) - Number(x.t)) <= 1);
    const log = await db.admin(`select count(*)::int n from research.randomization_log`);
    assert.equal(log[0].n, N * 3);
  });
  test("10. offline recomputation from the master seed matches 100%", async () => {
    const asg = await db.service(`select * from public.research_assignments_dump('A')`);
    const units = Object.fromEntries((await db.service(`select * from public.research_units_dump('A')`)).map(u => [u.deck_id, u.card_ids]));
    const rep = verifyAssignments(masterSeedFromHex(MASTER_SEED_HEX), asg, units);
    assert.equal(rep.checked, N * (13 + 20 + 9));
    assert.deepEqual(rep.mismatches, []);
    assert.ok(rep.ok);
    // and a wrong seed is detected
    const bad = verifyAssignments(masterSeedFromHex("00".repeat(32)), asg.slice(0, 200), units);
    assert.ok(!bad.ok && bad.mismatches.length > 0);
  });
  test("10b. the odd item and the log agree with the reference implementation", async () => {
    const lg = await db.admin(`select l.*, u.card_ids from research.randomization_log l join research.units u on u.deck_id = l.deck_id
                                where l.n_items % 2 = 1 limit 50`);
    for (const l of lg) {
      const ref = assignUnit(masterSeedFromHex(MASTER_SEED_HEX), "A", l.student_pid, l.deck_id, l.card_ids);
      assert.equal(l.odd_item, ref.oddItem);
      assert.equal(l.odd_condition, ref.oddCondition);
      assert.equal(l.student_seed_sha256, ref.studentSeedSha256);
    }
  });
  test("11. assignments are append-only, even for the database owner", async () => {
    assert.match(await Db.rejects(db.admin(`update research.assignments set condition = 'spaced' where condition = 'standard'`)), /append-only/);
    assert.match(await Db.rejects(db.admin(`delete from research.assignments`)), /append-only/);
  });
  test("11b. calling study_open_unit twice does not change assignments", async () => {
    const s = await db.joinStudent(site);
    await db.consent(site, s);
    await db.rpc(s, "study_open_unit", [site.inst, units[0].deck]);
    const a1 = await conditions(db, s);
    await db.rpc(s, "study_open_unit", [site.inst, units[0].deck]);
    assert.deepEqual(await conditions(db, s), a1);
    assert.equal(Object.keys(a1).length, 13);
    assert.match(await Db.rejects(db.admin(`delete from research.consents`)), /append-only/);
    assert.match(await Db.rejects(db.admin(`update research.consents set decision = 'decline'`)), /append-only/);
  });
  test("12. per-item Spaced share has mean ~0.5; chi-square does not reject (diagnostic)", async () => {
    const r = await db.admin(`select a.deck_id, a.card_id, avg((condition='spaced')::int)::float8 p
                                from research.assignments a where a.student_pid like 'A-T%' group by 1, 2`);
    const mean = r.reduce((s, x) => s + x.p, 0) / r.length;
    assert.ok(Math.abs(mean - 0.5) < 0.02, `mean ${mean}`);
    for (const u of units) {
      const ps = r.filter(x => x.deck_id === u.deck).map(x => x.p * N);
      const exp = ps.reduce((a, b) => a + b, 0) / ps.length;
      const chi = ps.reduce((s, o) => s + (o - exp) ** 2 / exp, 0);
      const df = ps.length - 1;
      // conservative bound: chi-square 0.999 quantile ~ df + 4.5*sqrt(2df) for these df
      assert.ok(chi < df + 4.5 * Math.sqrt(2 * df), `unit ${u.deck} chi ${chi.toFixed(1)} df ${df}`);
    }
  });
  test("13. a student who joins after release + late_join_days gets no assignment for that unit", async () => {
    await db.setDay(8);
    const late = await db.joinStudent(site);
    await db.consent(site, late);
    const cards = await db.rpc(late, "study_open_unit", [site.inst, units[0].deck]);
    assert.equal(cards.length, 13);                        // can still use the unit
    assert.equal(Object.keys(await conditions(db, late)).length, 0);
    const acc = await db.admin(`select mode from research.unit_access ua join research.members m using (student_pid) where m.user_id = $1`, [late]);
    assert.equal(acc[0].mode, "all_spaced");
    // a unit released after they joined is randomised normally
    const u4 = await db.makeDeck(site, "U4", 8);
    await db.lockUnit(site, u4, "4");
    await db.rpc(late, "study_open_unit", [site.inst, u4.deck]);
    assert.equal(Object.keys(await conditions(db, late)).length, 8);
    await db.setDay(0);
  });
  test("randomisation refuses to run without a master seed", async () => {
    const db2 = await makeDb({ withSettings: false });
    await db2.setDay(0).catch(() => {});
    const s2 = await db2.makeStudySite();
    const d = await db2.makeDeck(s2, "X", 4);
    await db2.lockUnit(s2, d, "1");
    const st = await db2.joinStudent(s2);
    await db2.consent(s2, st);
    assert.match(await Db.rejects(db2.rpc(st, "study_open_unit", [s2.inst, d.deck])), /master seed/);
  });
});

// ------------------------------------------------------------------
describe("Schedule and reminders", () => {
  let db, site, u1, s1, cond, day0;
  before(async () => {
    db = await makeDb();
    ({ site, u1 } = await basicSite(db, { n: 8 }));
    s1 = await db.joinStudent(site);
    await db.consent(site, s1);
  });

  test("14. first Learn view of a Spaced card creates 4 rows at anchor + {1,3,7,14}, local date at a time-zone boundary", async () => {
    // 23:30 in New York is already the next day in UTC
    await db.setDay(0, { hour: 23, minute: 30 });
    day0 = await db.localDate(site);
    const utcDate = (await db.admin(`select (research.clock() at time zone 'UTC')::date::text d`))[0].d;
    assert.notEqual(day0, utcDate);
    await learnAll(db, site, s1, u1);
    cond = await conditions(db, s1);
    const sp = Object.keys(cond).filter(c => cond[c] === "spaced");
    assert.equal(sp.length, 4);
    const rows = await db.admin(`select card_id, review_no, due_on::text, window_end::text from research.schedule order by card_id, review_no`);
    assert.equal(rows.length, 16);
    const add = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
    for (const c of sp) {
      const r = rows.filter(x => x.card_id === c);
      assert.deepEqual(r.map(x => x.due_on), [1, 3, 7, 14].map(n => add(day0, n)));
      assert.deepEqual(r.map(x => x.window_end), [2, 6, 13, 17].map(n => add(day0, n)));
    }
  });
  test("15. a Standard card never has schedule rows, never appears in study_today, never counts in reminders", async () => {
    const st = Object.keys(cond).filter(c => cond[c] === "standard");
    assert.equal((await db.admin(`select count(*)::int n from research.schedule where card_id = any($1::uuid[])`, [st]))[0].n, 0);
    for (let d = 0; d <= 20; d++) {
      await db.setDay(d);
      const today = await db.rpc(s1, "study_today", [site.inst]);
      assert.ok(!today.some(c => st.includes(c)), `day ${d}`);
      const counts = await db.service(`select * from public.research_due_counts($1)`, [site.inst]);
      const mine = counts.find(c => c.user_id === s1);
      assert.equal(mine.due, today.length, `day ${d}`);
      assert.ok(mine.due <= 4);
    }
  });
  test("16. a rating of 'again' does not change any due date", async () => {
    const before = await db.admin(`select card_id, review_no, due_on::text from research.schedule order by 1, 2`);
    await db.setDay(1);
    for (const c of await db.rpc(s1, "study_today", [site.inst])) await db.rpc(s1, "study_review", [site.inst, c, "scheduled", "again", null]);
    for (const c of Object.keys(cond)) await db.rpc(s1, "study_review", [site.inst, c, "free", "again", null]);
    assert.deepEqual(await db.admin(`select card_id, review_no, due_on::text from research.schedule order by 1, 2`), before);
    const done = await db.admin(`select count(*)::int n from research.schedule where review_no = 1 and completed_at is not null`);
    assert.equal(done[0].n, 4);
  });
  test("17. a late review inside the window completes it; after window_end it is free study", async () => {
    const sp = Object.keys(cond).filter(c => cond[c] === "spaced");
    await db.setDay(6);                                   // review 2 due day 3, window to day 6
    await db.rpc(s1, "study_review", [site.inst, sp[0], "scheduled", "good", null]);
    await db.setDay(14);                                  // review 3 due day 7, window to day 13: missed. Review 4 window open.
    await db.setDay(18);                                  // review 4 window is day 14..17: closed
    await db.rpc(s1, "study_review", [site.inst, sp[1], "scheduled", "good", null]);
    const r = await db.admin(`select card_id, review_no, completed_at is not null as done from research.schedule where card_id = any($1::uuid[]) order by 1,2`, [sp.slice(0, 2)]);
    assert.equal(r.find(x => x.card_id === sp[0] && x.review_no === 2).done, true);
    assert.equal(r.filter(x => x.card_id === sp[1] && x.review_no >= 2).every(x => !x.done), true);
    const ev = await db.admin(`select event_type, payload from research.events where card_id = $1 and server_ts = (select max(server_ts) from research.events where card_id = $1)`, [sp[1]]);
    assert.equal(ev[0].event_type, "free_study");
    assert.equal(ev[0].payload.outside_window, true);
  });
  test("18. reminder due counts are Spaced-only and reminder events are logged", async () => {
    await db.setDay(3);
    const counts = await db.service(`select * from public.research_due_counts($1)`, [site.inst]);
    const mine = counts.find(c => c.user_id === s1);
    assert.equal(mine.due, (await db.rpc(s1, "study_today", [site.inst])).length);
    assert.equal(mine.units_to_start, 0);
    const fresh = await db.joinStudent(site);
    const c2 = (await db.service(`select * from public.research_due_counts($1)`, [site.inst])).find(c => c.user_id === fresh);
    assert.deepEqual([c2.due, c2.units_to_start], [0, 1]);   // Learn-pass nudge: same for every student
    await db.service(`select public.research_log_reminder($1, $2, true, $3)`, [site.inst, s1, mine.due]);
    await db.service(`select public.research_log_reminder($1, $2, true, 0)`, [site.inst, fresh]);   // pending: not logged
    const ev = await db.admin(`select student_pid, payload from research.events where event_type = 'reminder_sent'`);
    assert.equal(ev.length, 1);
    assert.equal(ev[0].payload.due, mine.due);
  });
});

// ------------------------------------------------------------------
describe("Test mode", () => {
  let db, site, u1, s1, testId, cards;
  before(async () => {
    db = await makeDb();
    ({ site, u1 } = await basicSite(db, { n: 6 }));
    s1 = await db.joinStudent(site);
    await db.consent(site, s1);
    cards = await learnAll(db, site, s1, u1);
  });

  test("25. study_schedule_test refuses opens_at < released_at + 14 + 14 days", async () => {
    const rel = (await db.admin(`select released_at from research.units`))[0].released_at;
    const at = d => new Date(new Date(rel).getTime() + d * 864e5).toISOString();
    assert.match(await Db.rejects(db.rpc(site.teacher, "study_schedule_test", [u1.deck, at(27.9), at(35), 30, "typed", "platform"])), /no earlier than/);
    assert.match(await Db.rejects(db.rpc(s1, "study_schedule_test", [u1.deck, at(28), at(35), 30, "typed", "platform"])), /staff/);
    testId = await db.rpc(site.teacher, "study_schedule_test", [u1.deck, at(28), at(35), 30, "typed", "platform"]);
    assert.ok(testId);
  });
  test("20. study_test_start before opens_at, after closes_at, or after submitting -> error", async () => {
    await db.setDay(27);
    assert.match(await Db.rejects(db.rpc(s1, "study_test_start", [testId])), /not open yet/);
    await db.setDay(36);
    assert.match(await Db.rejects(db.rpc(s1, "study_test_start", [testId])), /closed/);
    await db.setDay(29);
    const st = await db.rpc(s1, "study_test_start", [testId]);
    assert.equal(st.n_items, 6);
    assert.equal(st.answered, 0);
    const again = await db.rpc(s1, "study_test_start", [testId]);   // a refresh resumes
    assert.equal(again.n_items, 6);
  });
  test("21/22. answers after the limit time out; nothing before submit reveals correctness or the key", async () => {
    const backs = Object.fromEntries((await db.admin(`select id, back from public.inst_cards where deck_id = $1`, [u1.deck])).map(r => [r.id, r.back]));
    const seen = [];
    let item = await db.rpc(s1, "study_test_next", [testId]);
    seen.push(item);
    // item 1: correct answer (normalisation: case, punctuation, spaces)
    seen.push(await db.rpc(s1, "study_test_answer", [testId, item.card_id, "  " + backs[item.card_id].toUpperCase() + "!! ", null]));
    // item 2: wrong answer
    item = await db.rpc(s1, "study_test_next", [testId]); seen.push(item);
    seen.push(await db.rpc(s1, "study_test_answer", [testId, item.card_id, "no idea really", null]));
    // item 3: answered after 30 + 5 seconds -> timed out
    item = await db.rpc(s1, "study_test_next", [testId]); seen.push(item);
    const late = item.card_id;
    await db.service(`select public.research_staging_advance_clock(interval '36 seconds')`);
    seen.push(await db.rpc(s1, "study_test_answer", [testId, late, backs[late], null]));
    // item 4: refresh: the same item is served again, with less time
    item = await db.rpc(s1, "study_test_next", [testId]); seen.push(item);
    await db.service(`select public.research_staging_advance_clock(interval '10 seconds')`);
    const again = await db.rpc(s1, "study_test_next", [testId]); seen.push(again);
    assert.equal(again.card_id, item.card_id);
    assert.ok(again.seconds_left <= 20 && again.seconds_left >= 19);
    const r = await db.admin(`select timed_out, final_correct, response from research.test_responses where card_id = $1`, [late]);
    assert.deepEqual(r[0], { timed_out: true, final_correct: 0, response: null });
    const txt = JSON.stringify(seen);
    for (const b of Object.values(backs)) assert.ok(!txt.includes(b), "key leaked");
    assert.ok(!/correct|accepted|spaced|standard/i.test(txt), txt);
    assert.match(await Db.rejects(db.rpc(s1, "study_test_answer", [testId, late, "again", null])), /already answered/);
  });
  test("23. after submit, answers and keys are shown; re-entry is refused", async () => {
    const review = await db.rpc(s1, "study_test_submit", [testId]);
    assert.equal(review.length, 6);
    assert.ok(review.every(x => x.answer && x.front));
    assert.ok(review.some(x => x.your_answer === "no idea really"));
    assert.match(await Db.rejects(db.rpc(s1, "study_test_start", [testId])), /already submitted/);
    assert.match(await Db.rejects(db.rpc(s1, "study_test_next", [testId])), /already submitted/);
    const r = await db.admin(`select count(*)::int n, sum(final_correct)::int c from research.test_responses`);
    assert.deepEqual(r[0], { n: 6, c: 1 });
  });
  test("24. the scoring queue shows no pid, name or condition; final_correct = coalesce(human, auto)", async () => {
    assert.match(await Db.rejects(db.rpc(s1, "study_score_queue", [testId])), /staff/);
    const q = await db.rpc(site.teacher, "study_score_queue", [testId]);
    assert.equal(q.length, 1);                            // only the non-matching typed answer
    assert.deepEqual(Object.keys(q[0]).sort(), ["accepted", "front", "key", "response", "token"]);
    assert.ok(!JSON.stringify(q).includes(await pidOf(db, s1)));
    await db.rpc(site.teacher, "study_score", [q[0].token, true]);
    const r = await db.admin(`select auto_correct, human_correct, final_correct, scored_by from research.test_responses where response = 'no idea really'`);
    assert.deepEqual(r[0], { auto_correct: 0, human_correct: 1, final_correct: 1, scored_by: "human" });
    assert.equal((await db.rpc(site.teacher, "study_score_queue", [testId])).length, 0);
  });
  test("non-consenters can take the test as a course activity, but no responses are kept", async () => {
    const nc = await db.joinStudent(site);
    await db.setDay(0);
    await db.consent(site, nc, { decision: "decline" });
    await learnAll(db, site, nc, u1);
    await db.setDay(30);
    await db.rpc(nc, "study_test_start", [testId]);
    const it = await db.rpc(nc, "study_test_next", [testId]);
    await db.rpc(nc, "study_test_answer", [testId, it.card_id, "x", null]);
    const review = await db.rpc(nc, "study_test_submit", [testId]);
    assert.equal(review.length, 6);
    const pid = await pidOf(db, nc);
    assert.equal((await db.admin(`select count(*)::int n from research.test_responses where student_pid = $1`, [pid]))[0].n, 0);
  });
  test("course-quiz import is custodian-only, validated and audited", async () => {
    const u2 = await db.makeDeck(site, "Unit2", 4);
    await db.setDay(0);
    await db.lockUnit(site, u2, "2");
    const rel = (await db.admin(`select released_at from research.units where deck_id = $1`, [u2.deck]))[0].released_at;
    const at = d => new Date(new Date(rel).getTime() + d * 864e5).toISOString();
    const qt = await db.rpc(site.teacher, "study_schedule_test", [u2.deck, at(30), at(31), 30, "typed", "course_quiz"]);
    const cust = await db.newUser();
    await db.service(`select public.research_add_custodian('A', $1)`, [cust]);
    const pid = await pidOf(db, s1);
    const rows = JSON.stringify([
      { student_pid: pid, card_id: u2.cards[0], correct: 1, quiz_date: "2027-03-01" },
      { student_pid: pid, card_id: u2.cards[1], correct: 0, quiz_date: "2027-03-01" },
      { student_pid: pid, card_id: u1.cards[0], correct: 1, quiz_date: "2027-03-01" },    // wrong unit
      { student_pid: "A-NOTREAL1", card_id: u2.cards[2], correct: 1, quiz_date: "2027-03-01" },
      { student_pid: pid, card_id: u2.cards[3], correct: 2, quiz_date: "2027-03-01" }]);
    assert.match(await Db.rejects(db.rpc(site.teacher, "study_quiz_import", [qt, rows])), /custodian/);
    const res = await db.rpc(cust, "study_quiz_import", [qt, rows]);
    assert.deepEqual(res, { imported: 2, rejected: 3 });
    assert.equal((await db.admin(`select count(*)::int n from research.audit where action = 'quiz_import'`))[0].n, 1);
  });
});

// ------------------------------------------------------------------
describe("Consent and withdrawal", () => {
  let db, site, u1;
  before(async () => {
    db = await makeDb();
    ({ site, u1 } = await basicSite(db, { n: 6 }));
  });
  const eventsOf = async uid => db.admin(`select event_type from research.events e join research.members m using (student_pid) where m.user_id = $1`, [uid]);
  const exportPids = async () => new Set((await db.service(`select student_pid from public.research_export_v1('A')`)).map(r => r.student_pid));

  test("26. with no consent decision there are no events other than consent_shown, no study access and no export rows", async () => {
    const s = await db.joinStudent(site);
    await db.rpc(s, "study_home", [site.inst]);
    await db.rpc(s, "study_consent_shown", [site.inst]);
    assert.match(await Db.rejects(db.rpc(s, "study_open_unit", [site.inst, u1.deck])), /study choice first/);
    assert.match(await Db.rejects(db.rpc(s, "study_review", [site.inst, u1.cards[0], "free", "good", null])), /study choice first/);
    assert.deepEqual((await eventsOf(s)).map(e => e.event_type), ["consent_shown"]);
    assert.ok(!(await exportPids()).has(await pidOf(db, s)));
  });
  test("27. age_18 = false -> ineligible, with no research data", async () => {
    const s = await db.joinStudent(site);
    assert.equal(await db.consent(site, s, { age: false }), "ineligible");
    await learnAll(db, site, s, u1);                     // may still use the course (Option A)
    assert.deepEqual(await eventsOf(s), []);
    assert.ok(!(await exportPids()).has(await pidOf(db, s)));
    const c = await db.admin(`select decision, age_18_attested, typed_name from research.consents c join research.members m using (student_pid) where m.user_id = $1`, [s]);
    assert.deepEqual(c[0], { decision: "consent", age_18_attested: false, typed_name: null });
    assert.match(await Db.rejects(db.consent(site, s)), /already recorded/);
  });
  test("consent checks: current document version, enrollment open, typed name for model B", async () => {
    const s = await db.joinStudent(site);
    await db.rpc(s, "study_home", [site.inst]);
    assert.match(await Db.rejects(db.rpc(s, "study_consent", [site.inst, "consent", true, false, false, null, "A-infosheet-v0.9"])), /updated/);
    await db.service(`select public.research_set_enrollment('A', false)`);
    assert.match(await Db.rejects(db.consent(site, s)), /not open/);
    assert.equal(await db.consent(site, s, { decision: "decline" }), "declined");    // declining is always possible
    await db.service(`select public.research_set_enrollment('A', true)`);
    assert.equal(await db.consent(site, s), "consented");                             // a decline can be changed
    const b = await db.makeStudySite({ siteCode: "B", consentModel: "B" });
    const sb = await db.joinStudent(b);
    assert.match(await Db.rejects(db.consent(b, sb)), /type your name/);
    b.typedName = "Bea Student";
    assert.equal(await db.consent(b, sb), "consented");
  });
  test("units opened before a later consent are excluded from the export", async () => {
    const s = await db.joinStudent(site);
    await db.consent(site, s, { decision: "decline" });
    await learnAll(db, site, s, u1);
    await db.consent(site, s);
    assert.ok(!(await exportPids()).has(await pidOf(db, s)));
    const u2 = await db.makeDeck(site, "Unit2", 4);
    await db.lockUnit(site, u2, "2");
    await learnAll(db, site, s, u2);
    const mine = (await db.service(`select unit from public.research_export_v1('A') where student_pid = $1`, [await pidOf(db, s)]));
    assert.deepEqual([...new Set(mine.map(r => r.unit))], ["2"]);
    assert.equal(mine.length, 4);
  });
  test("28. withdraw with deletion removes events, responses and imports; export omits the pid; consent rows kept", async () => {
    const s = await db.joinStudent(site);
    await db.consent(site, s);
    await learnAll(db, site, s, u1);
    const pid = await pidOf(db, s);
    assert.ok((await exportPids()).has(pid));
    assert.ok((await eventsOf(s)).length > 0);
    assert.match(await Db.rejects(db.admin(`delete from research.events where student_pid = $1`, [pid])), /append-only/);
    assert.equal(await db.rpc(s, "study_withdraw", [site.inst, false]), "withdrawn_delete");
    assert.equal((await db.admin(`select count(*)::int n from research.events where student_pid = $1`, [pid]))[0].n, 0);
    assert.equal((await db.admin(`select count(*)::int n from research.test_responses where student_pid = $1`, [pid]))[0].n, 0);
    assert.equal((await db.admin(`select count(*)::int n from research.quiz_imports where student_pid = $1`, [pid]))[0].n, 0);
    assert.ok(!(await exportPids()).has(pid));
    const c = await db.admin(`select decision from research.consents where student_pid = $1 order by id`, [pid]);
    assert.deepEqual(c.map(x => x.decision), ["consent", "withdraw_delete"]);
    // still usable as a course activity, nothing recorded
    await db.rpc(s, "study_review", [site.inst, u1.cards[0], "free", "good", null]);
    assert.equal((await db.admin(`select count(*)::int n from research.events where student_pid = $1`, [pid]))[0].n, 0);
  });
  test("withdraw keeping data: export keeps the pid, nothing after withdrawal is counted", async () => {
    await db.setDay(0);
    const s = await db.joinStudent(site);
    await db.consent(site, s);
    await learnAll(db, site, s, u1);
    await db.setDay(1);
    for (const c of await db.rpc(s, "study_today", [site.inst])) await db.rpc(s, "study_review", [site.inst, c, "scheduled", "good", null]);
    await db.setDay(2);
    assert.equal(await db.rpc(s, "study_withdraw", [site.inst, true]), "withdrawn_keep");
    await db.setDay(3);
    for (const c of await db.rpc(s, "study_today", [site.inst])) await db.rpc(s, "study_review", [site.inst, c, "scheduled", "good", null]);
    const rows = await db.service(`select * from public.research_export_v1('A') where student_pid = $1`, [await pidOf(db, s)]);
    assert.equal(rows.length, 6);
    for (const r of rows.filter(r => r.condition === "spaced")) assert.equal(r.completed_reviews, 1);
    await db.setDay(0);
  });
  test("29. account deletion: user_id becomes NULL, account_deleted is logged, export still works", async () => {
    const s = await db.joinStudent(site);
    await db.consent(site, s);
    await learnAll(db, site, s, u1);
    const pid = await pidOf(db, s);
    await db.admin(`delete from auth.users where id = $1`, [s]);
    const m = await db.admin(`select user_id, consent_state from research.members where student_pid = $1`, [pid]);
    assert.deepEqual(m[0], { user_id: null, consent_state: "consented" });
    assert.equal((await db.admin(`select count(*)::int n from research.assignments where student_pid = $1 and user_id is not null`, [pid]))[0].n, 0);
    assert.equal((await db.admin(`select count(*)::int n from research.events where student_pid = $1 and event_type = 'account_deleted'`, [pid]))[0].n, 1);
    assert.ok((await exportPids()).has(pid));
  });
  test("30. close + unlink: no user_id left in research.*, typed_name null, non-participants purged", async () => {
    const b = { inst: (await db.admin(`select institution_id from research.sites where site_code = 'B'`))[0].institution_id };
    await db.service(`select public.research_close_site('A')`);
    await db.service(`select public.research_close_site('B')`);
    await db.service(`select public.research_unlink_site('B')`);
    await db.service(`select public.research_unlink_site('A')`);
    for (const t of ["members", "assignments", "custodians"]) {
      assert.equal((await db.admin(`select count(*)::int n from research.${t} where user_id is not null`))[0].n, 0, t);
    }
    assert.equal((await db.admin(`select count(*)::int n from research.consents where typed_name is not null`))[0].n, 0);
    assert.equal((await db.admin(`select count(*)::int n from research.audit where actor is not null`))[0].n, 0);
    const np = await db.admin(`select count(*)::int n from research.schedule s join research.members m using (student_pid)
                                where m.consent_state not in ('consented','withdrawn_keep')`);
    assert.equal(np[0].n, 0);
    assert.ok((await exportPids()).size > 0);
    assert.ok(b.inst);
  });
});

// ------------------------------------------------------------------
describe("Integrity", () => {
  let db, site, u1;
  before(async () => {
    db = await makeDb();
    ({ site, u1 } = await basicSite(db, { n: 4 }));
  });
  test("33. deleting, adding or moving a card in a locked unit errors; editing logs deck_edit_after_lock", async () => {
    assert.match(await Db.rejects(db.user(site.teacher, `delete from public.inst_cards where id = $1`, [u1.cards[0]])), /locked/);
    assert.match(await Db.rejects(db.user(site.teacher, `insert into public.inst_cards (deck_id, institution_id, front, back) values ($1, $2, 'x', 'y')`, [u1.deck, site.inst])), /locked/);
    const other = await db.makeDeck(site, "Other", 1);
    assert.match(await Db.rejects(db.user(site.teacher, `update public.inst_cards set deck_id = $1 where id = $2`, [other.deck, u1.cards[0]])), /locked/);
    assert.ok(await Db.rejects(db.user(site.teacher, `delete from public.inst_decks where id = $1`, [u1.deck])));
    await db.user(site.teacher, `update public.inst_cards set back = 'Fixed typo' where id = $1`, [u1.cards[1]]);
    const ev = await db.admin(`select payload from research.events where event_type = 'deck_edit_after_lock'`);
    assert.equal(ev.length, 1);
    assert.equal(ev[0].payload.new_back, "Fixed typo");
    // locking twice, or a deck with < 2 cards
    assert.match(await Db.rejects(db.lockUnit(site, u1, "1b")), /already locked/);
    assert.match(await Db.rejects(db.lockUnit(site, other, "9")), /at least 2/);
  });
  test("33b. the institution of a study cannot be deleted by its admin", async () => {
    assert.ok(await Db.rejects(db.user(site.teacher, `delete from public.institutions where id = $1`, [site.inst])));
  });
  test("34. research_mode cannot be turned off (or on) by an institution admin", async () => {
    assert.match(await Db.rejects(db.user(site.teacher, `update public.institutions set research_mode = false where id = $1`, [site.inst])), /study admin/);
    const t = await db.newUser();
    const inst = await db.rpc(t, "create_institution", ["Mine", "school", "#7c6cff", "UTC", "T"]);
    assert.match(await Db.rejects(db.user(t, `update public.institutions set research_mode = true where id = $1`, [inst])), /study admin/);
    assert.equal((await db.admin(`select research_mode from public.institutions where id = $1`, [site.inst]))[0].research_mode, true);
    assert.deepEqual((await db.admin(`select default_steps from public.institutions where id = $1`, [site.inst]))[0].default_steps, [1, 3, 7, 14]);
  });
  test("release-by rule: a unit cannot be locked later than 35 days before the last test day", async () => {
    await db.setDay(0);
    const today = await db.localDate(site);
    const last = new Date(Date.parse(today + "T00:00:00Z") + 40 * 864e5).toISOString().slice(0, 10);
    const s2 = await db.makeStudySite({ siteCode: "C", lastTestDay: last });
    const d1 = await db.makeDeck(s2, "Early", 4), d2 = await db.makeDeck(s2, "Late", 4);
    await db.lockUnit(s2, d1, "1");                         // 40 days before: fine
    await db.setDay(6);                                     // 34 days before: refused
    assert.match(await Db.rejects(db.lockUnit(s2, d2, "2")), /Too late in the term/);
    await db.setDay(0);
  });
  test("the staging clock cannot be moved in production", async () => {
    const prod = await makeDb({ env: "production" });
    assert.match(await Db.rejects(prod.service(`select public.research_staging_set_clock('1 day')`)), /only be moved on staging/);
    await prod.admin(`update research_private.settings set clock_offset = '10 days'`);
    const r = await prod.admin(`select abs(extract(epoch from research.clock() - now())) < 1 as same`);
    assert.equal(r[0].same, true);
    assert.match(await Db.rejects(prod.service(`select public.research_init_settings($1, 'production')`, ["11".repeat(32)])), /never changes/);
  });
});
