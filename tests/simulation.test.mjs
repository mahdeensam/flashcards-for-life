// Synthetic end-to-end term (V3-06 "synthetic end-to-end test").
// Two sites, a whole term walked day by day on a time-compressed staging clock, against the real
// migrations in a local in-process Postgres (no network). Students behave stochastically
// (seeded PRNG). An independent JavaScript model of the protocol (fixed 1/3/7/14 offsets,
// windows, consent rules) predicts every student's due list every day and every export cell;
// the database must agree exactly.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { makeDb, MASTER_SEED_HEX } from "./helpers/db.mjs";
import { masterSeedFromHex, verifyAssignments } from "../tools/randomizer.mjs";
import { toCsv, EXPORT_V1_COLUMNS } from "../tools/export.mjs";

const OFF = [1, 3, 7, 14];
const LAST_DAY = 50;
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const rand = rng(20261029);
const pick = arr => arr[Math.floor(rand() * arr.length)];

const SITES = [
  { code: "A", type: "university", tz: "America/New_York", option: "A", students: 36,
    units: [{ code: "1", n: 10, rel: 0 }, { code: "2", n: 9, rel: 7 }, { code: "3", n: 12, rel: 14 }] },
  { code: "B", type: "clinical", tz: "America/Chicago", option: "B", students: 14,
    units: [{ code: "1", n: 8, rel: 0 }, { code: "2", n: 7, rel: 7 }] }
];

let db;
const world = { sites: [], students: [], checks: { todayCompared: 0, dueCountsCompared: 0 } };

// ---------- the independent model ----------
function windows(anchor) {
  return OFF.map((o, k) => ({ k: k + 1, due: anchor + o, end: k < 3 ? anchor + OFF[k + 1] - 1 : anchor + o + 3 }));
}
function modelToday(st, day) {
  const out = [];
  for (const it of Object.values(st.items)) {
    if (!it.scheduled) continue;
    for (const w of it.windows) if (!it.done[w.k] && w.due <= day && day <= w.end) out.push(it.card);
  }
  return out.sort();
}
const isResearchNow = st => st.state === "consented";

before(async () => {
  db = await makeDb();
  for (const cfg of SITES) {
    await db.setDay(0, { tz: cfg.tz, hour: 8 });
    const site = await db.makeStudySite({ siteCode: cfg.code, siteType: cfg.type, tz: cfg.tz, option: cfg.option });
    site.cfg = cfg;
    site.units = [];
    for (const u of cfg.units) site.units.push({ ...u, ...(await db.makeDeck(site, `${cfg.code}-U${u.code}`, u.n)) });
    site.D = {};
    for (let d = 0; d <= LAST_DAY + 5; d++) site.D[d] = await db.localDate(site, d);
    world.sites.push(site);
    for (let i = 0; i < cfg.students; i++) {
      const r = rand();
      world.students.push({
        site, i, uid: null, joinDay: i === 0 ? 10 : 0,                 // student 0 joins late (after unit 1 release + 7)
        plan: i === 1 ? "ineligible" : r < 0.78 ? "consent" : "decline",
        withdraw: i === 2 ? { day: 20, keep: false } : i === 3 ? { day: 25, keep: true } : null,
        adherence: pick([0.95, 0.75, 0.4, 0.1]), lag: pick([0, 0, 1, 2]),
        state: "none", items: {}, units: {}, testDay: {}, test: {}
      });
    }
  }

  for (let day = 0; day <= LAST_DAY; day++) {
    for (const site of world.sites) {
      await db.setDay(day, { tz: site.cfg.tz, hour: 9 });
      // releases (09:00) and the delayed tests (open at release + 28 days, one week window)
      for (const u of site.units) if (u.rel === day) {
        await db.lockUnit(site, u, u.code);
        const rel = (await db.admin(`select released_at from research.units where deck_id = $1`, [u.deck]))[0].released_at;
        const plus = d => new Date(new Date(rel).getTime() + d * 864e5).toISOString();
        u.test = await db.rpc(site.teacher, "study_schedule_test", [u.deck, plus(28), plus(35), 60, "typed", "platform"]);
        u.backs = Object.fromEntries((await db.admin(`select id, back from public.inst_cards where deck_id = $1`, [u.deck])).map(r => [r.id, r.back]));
      }
      await db.setDay(day, { tz: site.cfg.tz, hour: 14 });
      for (const st of world.students.filter(s => s.site === site)) {
        // join and decide
        if (st.joinDay === day && !st.uid) {
          st.uid = await db.joinStudent(site, `S${site.cfg.code}${st.i}`);
          await db.rpc(st.uid, "study_home", [site.inst]);
          await db.rpc(st.uid, "study_consent_shown", [site.inst]);
          const res = await db.consent(site, st.uid, st.plan === "ineligible" ? { age: false } : { decision: st.plan === "consent" ? "consent" : "decline" });
          st.state = res;
          st.pid = (await db.admin(`select student_pid from research.members where user_id = $1`, [st.uid]))[0].student_pid;
        }
        if (!st.uid) continue;
        if (st.withdraw && st.withdraw.day === day && st.state === "consented") {
          st.state = await db.rpc(st.uid, "study_withdraw", [site.inst, st.withdraw.keep]);
          st.withdrawDay = day;
        }
        // Learn pass: whole unit on release day + lag
        for (const u of site.units) {
          if (u.rel > day || st.units[u.deck] || day < u.rel + st.lag) continue;
          const cards = await db.rpc(st.uid, "study_open_unit", [site.inst, u.deck]);
          const asg = Object.fromEntries((await db.admin(`select card_id, condition from research.assignments where student_pid = $1 and deck_id = $2`, [st.pid, u.deck])).map(r => [r.card_id, r.condition]));
          const lateJoin = st.joinDay > u.rel + 7;
          const allSpaced = lateJoin || (site.cfg.option === "B" && st.state !== "consented");
          st.units[u.deck] = { randomised: !allSpaced, researchAtOpen: st.state === "consented" && !allSpaced, assigned: Object.keys(asg).length };
          assert.equal(Object.keys(asg).length, allSpaced ? 0 : cards.length, `assignment presence ${site.cfg.code}${st.i}`);
          for (const c of cards) {
            await db.rpc(st.uid, "study_learn_view", [site.inst, c.card_id, pick(["again", "hard", "good", "easy"]), null]);
            const scheduled = allSpaced || asg[c.card_id] === "spaced";
            st.items[c.card_id] = { card: c.card_id, deck: u.deck, unit: u, cond: asg[c.card_id] ?? null, scheduled, anchor: day,
              windows: windows(day), done: {}, doneDay: {}, exposures: isResearchNow(st) ? [day] : [], free: 0 };
          }
        }
        // today's due list must equal the model exactly
        const today = (await db.rpc(st.uid, "study_today", [site.inst])).slice().sort();
        assert.deepEqual(today, modelToday(st, day), `study_today ${site.cfg.code}${st.i} day ${day}`);
        world.checks.todayCompared++;
        // scheduled reviews, done with probability = adherence (per day)
        if (today.length && rand() < st.adherence) {
          for (const c of today) {
            await db.rpc(st.uid, "study_review", [site.inst, c, "scheduled", pick(["again", "hard", "good", "easy"]), null]);
            const it = st.items[c];
            const w = it.windows.find(w => !it.done[w.k] && w.due <= day && day <= w.end);
            it.done[w.k] = true; it.doneDay[w.k] = day;
            if (isResearchNow(st)) it.exposures.push(day);
          }
        }
        // occasional free study of a few random items (any condition)
        if (rand() < 0.12 && Object.keys(st.items).length) {
          for (let j = 0; j < 3; j++) {
            const it = st.items[pick(Object.keys(st.items))];
            await db.rpc(st.uid, "study_review", [site.inst, it.card, "free", "good", null]);
            if (isResearchNow(st)) { it.exposures.push(day); it.free++; }
          }
        }
        // delayed test: each student picks a day in the window (85% take it)
        for (const u of site.units) {
          if (st.testDay[u.deck] === undefined && day === u.rel + 28) st.testDay[u.deck] = rand() < 0.85 ? day + Math.floor(rand() * 6) : -1;
          if (st.testDay[u.deck] !== day || !st.units[u.deck]) continue;
          await db.rpc(st.uid, "study_test_start", [u.test]);
          for (;;) {
            const item = await db.rpc(st.uid, "study_test_next", [u.test]);
            if (item.done) break;
            const it = st.items[item.card_id];
            const p = it.cond === "spaced" ? 0.3 + 0.12 * Object.keys(it.done).length : 0.3 + 0.05 * it.free;
            const right = rand() < p;
            await db.rpc(st.uid, "study_test_answer", [u.test, item.card_id, right ? u.backs[item.card_id].toLowerCase() : "not sure", null]);
            if (isResearchNow(st)) st.test[item.card_id] = { day, correct: right ? 1 : 0 };   // otherwise not kept
          }
          await db.rpc(st.uid, "study_test_submit", [u.test]);
        }
      }
      // the reminder job's view: due counts (Spaced only) per student, compared with the model
      const counts = await db.service(`select * from public.research_due_counts($1)`, [site.inst]);
      for (const c of counts) {
        const st = world.students.find(s => s.uid === c.user_id);
        assert.equal(c.due, modelToday(st, day).length);
        world.checks.dueCountsCompared++;
        if (c.due > 0 || c.units_to_start > 0) await db.service(`select public.research_log_reminder($1, $2, true, $3)`, [site.inst, c.user_id, c.due]);
      }
    }
  }
});

test("the DB's daily due list matched the independent model for every student on every day", () => {
  assert.ok(world.checks.todayCompared > 1500, String(world.checks.todayCompared));
  assert.ok(world.checks.dueCountsCompared > 1500);
});

test("every export cell equals the model (scheduled, completed, test result and date, last exposure)", async () => {
  for (const site of world.sites) {
    const rows = await db.service(`select * from public.research_export_v1($1)`, [site.cfg.code]);
    const D = site.D;
    let expectedRows = 0;
    for (const st of world.students.filter(s => s.site === site)) {
      const mine = rows.filter(r => r.student_pid === st.pid);
      const inExport = ["consented", "withdrawn_keep"].includes(st.state);
      if (!inExport) { assert.equal(mine.length, 0, `${site.cfg.code}${st.i} ${st.state} must not be exported`); continue; }
      for (const it of Object.values(st.items)) {
        const u = st.units[it.deck];
        const row = mine.find(r => r.item_id === it.card);
        if (!u.researchAtOpen) { assert.equal(row, undefined); continue; }
        expectedRows++;
        assert.ok(row, `missing row ${site.cfg.code}${st.i}`);
        const t = st.test[it.card];
        const tday = t ? t.day : Infinity;
        const cutoff = st.withdrawDay ?? Infinity;
        const sched = it.cond === "spaced" ? it.windows.filter(w => w.due < tday).length : 0;
        const comp = it.cond === "spaced" ? it.windows.filter(w => it.done[w.k] && w.due < tday && it.doneDay[w.k] < tday && it.doneDay[w.k] < cutoff).length : 0;   // withdrawal happens before that day's activity
        const exp = it.exposures.filter(d => d < tday);
        assert.deepEqual(
          [row.condition, row.scheduled_reviews, row.completed_reviews, row.delayed_test_correct, row.delayed_test_date, row.last_exposure_date],
          [it.cond, sched, comp, t ? t.correct : null, t ? D[t.day] : null, exp.length ? D[Math.max(...exp)] : null],
          `${site.cfg.code}${st.i} ${it.card}`);
        assert.equal(row.unit, it.unit.code);
        assert.equal(row.site_type, site.cfg.type);
      }
    }
    assert.equal(rows.length, expectedRows);
    assert.ok(rows.length > 100);
    assert.equal(toCsv(rows, EXPORT_V1_COLUMNS).split("\n")[0], EXPORT_V1_COLUMNS.join(","));
  }
});

test("balance and offline verification hold for every student-unit in the term", async () => {
  for (const site of world.sites) {
    const asg = await db.service(`select * from public.research_assignments_dump($1)`, [site.cfg.code]);
    const units = Object.fromEntries((await db.service(`select * from public.research_units_dump($1)`, [site.cfg.code])).map(u => [u.deck_id, u.card_ids]));
    const rep = verifyAssignments(masterSeedFromHex(MASTER_SEED_HEX), asg, units);
    assert.ok(rep.ok, JSON.stringify(rep.mismatches.slice(0, 3)));
    assert.equal(rep.imbalanced, 0);
  }
});

test("Option B non-consenters and late joiners have no assignments; everything was scheduled for them", async () => {
  const b = world.students.filter(s => s.site.cfg.option === "B" && s.state !== "consented" && s.state !== "withdrawn_keep" && s.state !== "withdrawn_delete");
  assert.ok(b.length > 0);
  for (const st of b) {
    assert.equal((await db.admin(`select count(*)::int n from research.assignments where student_pid = $1`, [st.pid]))[0].n, 0);
    assert.ok(Object.values(st.items).every(it => it.scheduled));
  }
  const late = world.students.filter(s => s.joinDay > 0);
  for (const st of late) {
    const u1 = st.site.units[0];
    assert.equal((await db.admin(`select count(*)::int n from research.assignments where student_pid = $1 and deck_id = $2`, [st.pid, u1.deck]))[0].n, 0);
  }
});

test("research events exist only for research activity; reminders were logged for consented students only", async () => {
  const ev = await db.admin(`select m.consent_state, e.event_type, count(*)::int n from research.events e join research.members m using (student_pid) group by 1, 2`);
  for (const e of ev) {
    if (e.consent_state === "declined" || e.consent_state === "ineligible") assert.equal(e.event_type, "consent_shown", JSON.stringify(e));
    assert.notEqual(e.consent_state, "withdrawn_delete");
  }
  assert.ok(ev.some(e => e.event_type === "reminder_sent" && e.consent_state === "consented"));
  assert.ok(ev.some(e => e.event_type === "scheduled_review"));
});

test("close and unlink at the end of the term; the export is unchanged", async () => {
  const before = await db.service(`select * from public.research_export_v1('A')`);
  await db.service(`select public.research_close_site('A')`);
  await db.service(`select public.research_unlink_site('A')`);
  const after = await db.service(`select * from public.research_export_v1('A')`);
  assert.deepEqual(after, before);
  assert.equal((await db.admin(`select count(*)::int n from research.members m join research.sites s on s.id = m.site_id where s.site_code = 'A' and m.user_id is not null`))[0].n, 0);
});
