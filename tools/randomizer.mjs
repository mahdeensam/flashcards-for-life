// FFL-Beta-1 randomisation, algorithm 'hmac-sha256-v1' (protocol §5.2).
// Pure Node (no dependencies). This is the reference implementation that the database function
// research.randomize (supabase/research.sql) must match exactly; tests/randomizer.test.mjs checks both.
//
//   seed_s = HMAC-SHA256(key = master_seed, message = site_code + ":" + student_pid)
//   items of a unit are sorted ascending (bytewise) by HMAC-SHA256(key = seed_s, message = item_id),
//     ties broken by item_id text
//   first floor(n/2) -> "spaced", next floor(n/2) -> "standard"
//   n odd -> the last item is "spaced" iff (byte 0 of HMAC-SHA256(seed_s, "odd:" + unit_id)) & 1 === 1
//
// item_id and unit_id are lowercase canonical UUID text (Postgres uuid::text).
import { createHmac, createHash } from "node:crypto";

export const ALGO_VERSION = "hmac-sha256-v1";

const hmac = (key, msg) => createHmac("sha256", key).update(Buffer.from(msg, "utf8")).digest();

export function masterSeedFromHex(hex) {
  const b = Buffer.from(String(hex).trim(), "hex");
  if (b.length !== 32) throw new Error("master seed must be 32 bytes (64 hex characters)");
  return b;
}
export const sha256Hex = buf => createHash("sha256").update(buf).digest("hex");

export function studentSeed(masterSeed, siteCode, pid) {
  return hmac(masterSeed, `${siteCode}:${pid}`);
}

/** Returns [{card_id, condition, rank}] in rank order, plus odd item info. */
export function assignUnit(masterSeed, siteCode, pid, unitId, cardIds) {
  const seed = studentSeed(masterSeed, siteCode, pid);
  const ids = cardIds.map(c => String(c).toLowerCase());
  const keyed = ids.map(id => ({ id, k: hmac(seed, id) }))
    .sort((a, b) => Buffer.compare(a.k, b.k) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const n = keyed.length, half = Math.floor(n / 2);
  const oddCond = (hmac(seed, `odd:${String(unitId).toLowerCase()}`)[0] & 1) === 1 ? "spaced" : "standard";
  const rows = keyed.map((x, i) => ({
    card_id: x.id, rank: i + 1,
    condition: i < half ? "spaced" : i < 2 * half ? "standard" : oddCond
  }));
  return {
    rows,
    oddItem: n % 2 ? keyed[n - 1].id : null,
    oddCondition: n % 2 ? oddCond : null,
    studentSeedSha256: sha256Hex(seed)
  };
}

/** Recompute every stored assignment. `assignments`: [{site_code, student_pid, deck_id, card_id, condition, student_seed_sha256?}]
 *  `units`: {deck_id: [card_id,...]} (the locked snapshot). Returns a report. */
export function verifyAssignments(masterSeed, assignments, units) {
  const groups = new Map();
  for (const a of assignments) {
    const k = `${a.site_code}|${a.student_pid}|${String(a.deck_id).toLowerCase()}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(a);
  }
  const mismatches = [];
  let checked = 0, groupsChecked = 0, imbalanced = 0;
  for (const [k, rows] of groups) {
    const [site, pid, deck] = k.split("|");
    const cards = units[deck];
    if (!cards) { mismatches.push({ key: k, problem: "unit snapshot missing" }); continue; }
    const expect = assignUnit(masterSeed, site, pid, deck, cards);
    const byCard = new Map(expect.rows.map(r => [r.card_id, r.condition]));
    if (rows.length !== cards.length) mismatches.push({ key: k, problem: `stored ${rows.length} items, unit has ${cards.length}` });
    for (const r of rows) {
      checked++;
      const want = byCard.get(String(r.card_id).toLowerCase());
      if (want !== r.condition) mismatches.push({ key: k, card_id: r.card_id, stored: r.condition, expected: want ?? "(not in unit)" });
      if (r.student_seed_sha256 && r.student_seed_sha256 !== expect.studentSeedSha256)
        mismatches.push({ key: k, card_id: r.card_id, problem: "student_seed_sha256 differs" });
    }
    const sp = rows.filter(r => r.condition === "spaced").length;
    if (Math.abs(sp - (rows.length - sp)) > 1) imbalanced++;
    groupsChecked++;
  }
  return { checked, groupsChecked, imbalanced, mismatches, ok: mismatches.length === 0 && imbalanced === 0 };
}
