// Export acceptance tests 31-32: exact schema and a hand-computed fixture of 3 students x 6 items.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { makeDb } from "./helpers/db.mjs";
import { toCsv, EXPORT_V1_COLUMNS, EXPORT_EXT_V1_COLUMNS } from "../tools/export.mjs";

// The analysis code's example file (simulation repo). Falls back to the protocol §13 header if absent.
const EXAMPLE = "/Users/sameerkhan/Desktop/Greencard Projects/_working_files/Project_05_Partners_and_Beta/03_Simulation/data/SIMULATED_example_export.csv";
const PROTOCOL_HEADER = "site_id,student_pid,item_id,unit,condition,scheduled_reviews,completed_reviews,delayed_test_correct,delayed_test_date,last_exposure_date,site_type";

let db, site, unit, S = {}, D = {}, rows, ext;
const at = (d, hour = 12) => db.setDay(d, { hour });

before(async () => {
  db = await makeDb();
  await at(0, 9);
  site = await db.makeStudySite();
  unit = await db.makeDeck(site, "Unit1", 6);
  await db.lockUnit(site, unit, "U1");
  for (let d = 0; d <= 35; d++) D[d] = await db.localDate(site, d);
  for (const k of ["s1", "s2", "s3", "decliner", "pending"]) S[k] = await db.joinStudent(site, k);
  for (const k of ["s1", "s2", "s3"]) await db.consent(site, S[k]);
  await db.consent(site, S.decliner, { decision: "decline" });
  await db.rpc(S.pending, "study_home", [site.inst]);

  const learn = async uid => {
    for (const c of await db.rpc(uid, "study_open_unit", [site.inst, unit.deck])) await db.rpc(uid, "study_learn_view", [site.inst, c.card_id, "good", null]);
  };
  const review = async uid => { for (const c of await db.rpc(uid, "study_today", [site.inst])) await db.rpc(uid, "study_review", [site.inst, c, "scheduled", "good", null]); };

  // day 0: s1, s2, decliner learn. s3 learns on day 2.
  await at(0); await learn(S.s1); await learn(S.s2); await learn(S.decliner);
  // s1 reviews on every due day; the decliner too (must not appear anywhere)
  for (const d of [1, 3, 7, 14]) { await at(d); await review(S.s1); await review(S.decliner); }
  await at(2); await learn(S.s3);
  await at(4); await review(S.s3);                       // review 1 (due day 3, window to day 4): completed
  await at(9); await review(S.s3);                       // review 2 missed (due 5..8); review 3 due day 9: completed
  // s3 free-studies every item on day 10 (only Standard items change last_exposure_date: Spaced already day 9 -> 10)
  await at(10);
  for (const c of unit.cards) await db.rpc(S.s3, "study_review", [site.inst, c, "free", "hard", null]);

  // delayed test: opens day 28 at 09:00 (release + 28), closes day 35
  const rel = (await db.admin(`select released_at from research.units`))[0].released_at;
  const plus = d => new Date(new Date(rel).getTime() + d * 864e5).toISOString();
  const testId = await db.rpc(site.teacher, "study_schedule_test", [unit.deck, plus(28), plus(35), 60, "typed", "platform"]);
  const backs = Object.fromEntries((await db.admin(`select id, back from public.inst_cards where deck_id = $1`, [unit.deck])).map(r => [r.id, r.back]));
  await at(30);
  for (const [uid, right] of [[S.s1, true], [S.s2, false]]) {
    await db.rpc(uid, "study_test_start", [testId]);
    for (;;) {
      const it = await db.rpc(uid, "study_test_next", [testId]);
      if (it.done) break;
      await db.rpc(uid, "study_test_answer", [testId, it.card_id, right ? backs[it.card_id] : "x", null]);
    }
    await db.rpc(uid, "study_test_submit", [testId]);
  }
  rows = await db.service(`select * from public.research_export_v1('A')`);
  ext = await db.service(`select * from public.research_export_ext_v1('A')`);
});

test("31. column names and order match the protocol schema and the analysis example file", async () => {
  let header = PROTOCOL_HEADER;
  try { header = readFileSync(EXAMPLE, "utf8").split("\n")[0].trim(); } catch { /* example not present on this machine */ }
  assert.equal(EXPORT_V1_COLUMNS.join(","), header);
  assert.deepEqual(Object.keys(rows[0]), EXPORT_V1_COLUMNS);   // the SQL function's own column order
  assert.deepEqual(Object.keys(ext[0]), EXPORT_EXT_V1_COLUMNS);
});

test("31. types, ranges and NA encoding", () => {
  for (const r of rows) {
    assert.match(r.site_id, /^[A-Z]{1,3}$/);
    assert.match(r.item_id, /^[0-9a-f-]{36}$/);
    assert.ok(["spaced", "standard"].includes(r.condition));
    assert.ok(Number.isInteger(r.scheduled_reviews) && r.scheduled_reviews >= 0 && r.scheduled_reviews <= 4);
    assert.ok(r.completed_reviews <= r.scheduled_reviews);
    if (r.condition === "standard") assert.deepEqual([r.scheduled_reviews, r.completed_reviews], [0, 0]);
    assert.ok(r.delayed_test_correct === null || [0, 1].includes(r.delayed_test_correct));
    assert.ok(["university", "clinical"].includes(r.site_type));
  }
  const csv = toCsv(rows, EXPORT_V1_COLUMNS).trim().split("\n");
  assert.equal(csv.length, rows.length + 1);
  const s3pid = rows.find(r => r.delayed_test_correct === null).student_pid;
  const line = csv.find(l => l.includes(s3pid)).split(",");
  assert.equal(line[7], "NA"); assert.equal(line[8], "NA");
  assert.ok(!csv.some(l => /null|undefined/.test(l)));
});

test("32. hand-computed fixture: 3 consented students x 6 items; decliner and pending absent", async () => {
  const pid = async uid => (await db.admin(`select student_pid from research.members where user_id = $1`, [uid]))[0].student_pid;
  const P = { s1: await pid(S.s1), s2: await pid(S.s2), s3: await pid(S.s3) };
  assert.equal(rows.length, 18);
  assert.deepEqual(new Set(rows.map(r => r.student_pid)), new Set(Object.values(P)));
  // [scheduled, completed, correct, test date, last exposure]  (hand-computed from the script above)
  const expected = {
    s1: { spaced: [4, 4, 1, D[30], D[14]], standard: [0, 0, 1, D[30], D[0]] },
    s2: { spaced: [4, 0, 0, D[30], D[0]],  standard: [0, 0, 0, D[30], D[0]] },
    s3: { spaced: [4, 2, null, null, D[10]], standard: [0, 0, null, null, D[10]] }
  };
  for (const [k, p] of Object.entries(P)) {
    const mine = rows.filter(r => r.student_pid === p);
    assert.equal(mine.length, 6);
    assert.equal(mine.filter(r => r.condition === "spaced").length, 3);
    for (const r of mine) {
      assert.deepEqual([r.scheduled_reviews, r.completed_reviews, r.delayed_test_correct, r.delayed_test_date, r.last_exposure_date],
        expected[k][r.condition], `${k} ${r.condition}`);
      assert.equal(r.unit, "U1");
      assert.equal(r.site_type, "university");
    }
  }
  // extended export: anchor date, free-study views, primary eligibility (test >= anchor + 28), baseline active days
  const e = k => ext.filter(r => r.student_pid === P[k]);
  assert.ok(e("s1").every(r => r.anchor_date === D[0] && r.primary_eligible === true && r.free_study_views === 0));
  assert.ok(e("s3").every(r => r.anchor_date === D[2] && r.primary_eligible === null && r.free_study_views === 1));
  assert.ok(e("s1").every(r => r.baseline_active_days_14 === 4));   // days 0, 1, 3, 7 (day 14 is outside [anchor, anchor+14))
  assert.ok(e("s3").every(r => r.baseline_active_days_14 === 4));   // days 2, 4, 9, 10
});

test("a test taken before anchor + 28 is not primary-eligible and reviews due on/after the test date are not counted", async () => {
  // s3-like student who anchors on day 5 and takes the test on day 30: review 4 due day 19 < 30 -> 4 scheduled,
  // but anchor + 28 = day 33 > day 30 -> not primary-eligible
  await db.setDay(5);
  const s4 = await db.joinStudent(site, "s4");
  await db.consent(site, s4);
  for (const c of await db.rpc(s4, "study_open_unit", [site.inst, unit.deck])) await db.rpc(s4, "study_learn_view", [site.inst, c.card_id, "good", null]);
  const testId = (await db.admin(`select id from research.tests`))[0].id;
  await db.setDay(30);
  await db.rpc(s4, "study_test_start", [testId]);
  for (;;) { const it = await db.rpc(s4, "study_test_next", [testId]); if (it.done) break; await db.rpc(s4, "study_test_answer", [testId, it.card_id, "x", null]); }
  await db.rpc(s4, "study_test_submit", [testId]);
  const p = (await db.admin(`select student_pid from research.members where user_id = $1`, [s4]))[0].student_pid;
  const r = (await db.service(`select * from public.research_export_ext_v1('A') where student_pid = $1`, [p]));
  assert.equal(r.length, 6);
  assert.ok(r.every(x => x.primary_eligible === false));
  assert.ok(r.filter(x => x.condition === "spaced").every(x => x.scheduled_reviews === 4));
});
