// Unit tests for the reference randomiser (tools/randomizer.mjs) and the offline verifier CLI.
// Pure Node; no database. The SQL implementation is checked against this one in
// research_acceptance.test.mjs ("10. offline recomputation ... matches 100%").
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { assignUnit, studentSeed, masterSeedFromHex, verifyAssignments, sha256Hex } from "../tools/randomizer.mjs";

const SEED = masterSeedFromHex("4a6f1e0c9b2d8a7f3e5c1b0d9a8f7e6d5c4b3a291807f6e5d4c3b2a190807060");
// fixed, reproducible item ids
const ids = (prefix, n) => Array.from({ length: n }, (_, i) =>
  `${prefix}${String(i).padStart(4, "0")}-0000-4000-8000-${String(i).padStart(12, "0")}`.slice(0, 36));
const UNITS = [
  { id: "aaaaaaaa-0000-4000-8000-000000000001", cards: ids("1000", 13) },
  { id: "aaaaaaaa-0000-4000-8000-000000000002", cards: ids("2000", 20) },
  { id: "aaaaaaaa-0000-4000-8000-000000000003", cards: ids("3000", 9) },
  { id: "aaaaaaaa-0000-4000-8000-000000000004", cards: ids("4000", 1) }
];
const PIDS = Array.from({ length: 2000 }, (_, i) => `A-S${String(i).padStart(7, "0")}`);

test("student seed follows the protocol formula HMAC-SHA256(master, site:pid)", () => {
  const want = createHmac("sha256", SEED).update("A:A-S0000001").digest();
  assert.deepEqual(studentSeed(SEED, "A", "A-S0000001"), want);
  assert.notDeepEqual(studentSeed(SEED, "B", "A-S0000001"), want);   // site code is part of the message
});

test("determinism: same inputs give the same assignment; input order does not matter", () => {
  const a = assignUnit(SEED, "A", PIDS[7], UNITS[0].id, UNITS[0].cards);
  const b = assignUnit(SEED, "A", PIDS[7], UNITS[0].id, [...UNITS[0].cards].reverse());
  assert.deepEqual(a.rows, b.rows);
  const other = assignUnit(SEED, "A", PIDS[8], UNITS[0].id, UNITS[0].cards);
  const byCard = x => Object.fromEntries(x.rows.map(r => [r.card_id, r.condition]));
  assert.notDeepEqual(byCard(a), byCard(other));
});

test("balance: |spaced - standard| <= 1 for every student-unit, exact half for even units", () => {
  for (const pid of PIDS) for (const u of UNITS) {
    const r = assignUnit(SEED, "A", pid, u.id, u.cards).rows;
    const sp = r.filter(x => x.condition === "spaced").length, st = r.length - sp;
    assert.ok(Math.abs(sp - st) <= 1);
    if (u.cards.length % 2 === 0) assert.equal(sp, st);
  }
});

test("odd units: the odd item is the last in rank order and its condition is ~50/50 across students", () => {
  let sp = 0;
  for (const pid of PIDS) {
    const r = assignUnit(SEED, "A", pid, UNITS[0].id, UNITS[0].cards);
    assert.equal(r.oddItem, r.rows[12].card_id);
    assert.equal(r.rows[12].condition, r.oddCondition);
    // byte 0, lowest bit of HMAC(seed_s, 'odd:' + unit_id)
    const bit = createHmac("sha256", studentSeed(SEED, "A", pid)).update(`odd:${UNITS[0].id}`).digest()[0] & 1;
    assert.equal(r.oddCondition, bit ? "spaced" : "standard");
    if (r.oddCondition === "spaced") sp++;
  }
  assert.ok(Math.abs(sp / PIDS.length - 0.5) < 0.05, `odd spaced share ${sp / PIDS.length}`);
});

test("~50% Spaced per item across students; chi-square does not reject uniformity", () => {
  for (const u of UNITS.slice(0, 3)) {
    const counts = Object.fromEntries(u.cards.map(c => [c, 0]));
    for (const pid of PIDS) for (const r of assignUnit(SEED, "A", pid, u.id, u.cards).rows) if (r.condition === "spaced") counts[r.card_id]++;
    const obs = Object.values(counts), exp = obs.reduce((a, b) => a + b, 0) / obs.length;
    for (const o of obs) assert.ok(Math.abs(o / PIDS.length - 0.5) < 0.06, `item share ${o / PIDS.length}`);
    const chi = obs.reduce((s, o) => s + (o - exp) ** 2 / exp, 0), df = obs.length - 1;
    assert.ok(chi < df + 4.5 * Math.sqrt(2 * df), `chi ${chi} df ${df}`);
  }
});

test("a single-item unit is decided by the odd bit alone", () => {
  const r = assignUnit(SEED, "A", PIDS[0], UNITS[3].id, UNITS[3].cards);
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].condition, r.oddCondition);
});

test("recompute matches; tampering and a wrong seed are detected", () => {
  const stored = [];
  for (const pid of PIDS.slice(0, 300)) for (const u of UNITS) {
    const r = assignUnit(SEED, "A", pid, u.id, u.cards);
    for (const x of r.rows) stored.push({ site_code: "A", student_pid: pid, deck_id: u.id, card_id: x.card_id, condition: x.condition,
                                          student_seed_sha256: r.studentSeedSha256 });
  }
  const units = Object.fromEntries(UNITS.map(u => [u.id, u.cards]));
  const ok = verifyAssignments(SEED, stored, units);
  assert.ok(ok.ok); assert.equal(ok.checked, 300 * 43); assert.equal(ok.mismatches.length, 0);

  const tampered = stored.map((r, i) => i === 5 ? { ...r, condition: r.condition === "spaced" ? "standard" : "spaced" } : r);
  const t = verifyAssignments(SEED, tampered, units);
  assert.ok(!t.ok); assert.ok(t.mismatches.some(m => m.card_id === stored[5].card_id));

  const w = verifyAssignments(masterSeedFromHex("ab".repeat(32)), stored, units);
  assert.ok(!w.ok);
});

test("verify_randomization CLI: exit 0 on a correct dump, 1 on a mismatch or a wrong published hash", () => {
  const dir = mkdtempSync(join(tmpdir(), "ffl-verify-"));
  const unit = { id: randomUUID(), cards: Array.from({ length: 7 }, () => randomUUID()) };
  const lines = ["site_code,student_pid,deck_id,card_id,condition,algo_version,student_seed_sha256"];
  for (const pid of PIDS.slice(0, 50)) {
    const r = assignUnit(SEED, "A", pid, unit.id, unit.cards);
    for (const x of r.rows) lines.push([ "A", pid, unit.id, x.card_id, x.condition, "hmac-sha256-v1", r.studentSeedSha256].join(","));
  }
  writeFileSync(join(dir, "a.csv"), lines.join("\n") + "\n");
  writeFileSync(join(dir, "u.csv"), `deck_id,unit_code,card_ids\n${unit.id},1,"{${unit.cards.join(",")}}"\n`);
  const run = (...extra) => spawnSync(process.execPath, ["tools/verify_randomization.mjs", "--seed", SEED.toString("hex"),
    "--assignments", join(dir, "a.csv"), "--units", join(dir, "u.csv"), ...extra], { encoding: "utf8" });
  const good = run("--seed-sha256", sha256Hex(SEED));
  assert.equal(good.status, 0, good.stdout + good.stderr);
  assert.match(good.stdout, /OK: 100% match/);
  assert.equal(run("--seed-sha256", "00".repeat(32)).status, 1);
  const bad = lines.map((l, i) => i === 3 ? l.replace(/,(spaced|standard),/, (m, c) => `,${c === "spaced" ? "standard" : "spaced"},`) : l);
  writeFileSync(join(dir, "a.csv"), bad.join("\n") + "\n");
  assert.equal(run().status, 1);
});
