#!/usr/bin/env node
// Offline verifier for FFL-Beta-1 assignments (protocol §5.2 step 5). Runs with no network access.
//
// Usage:
//   node tools/verify_randomization.mjs --seed <64-hex master seed> --assignments assignments.csv --units units.csv
//
//   assignments.csv: the output of `select * from public.research_assignments_dump('<SITE>')`
//                    (columns: site_code, student_pid, deck_id, card_id, condition, algo_version, student_seed_sha256)
//   units.csv:       the output of `select deck_id, unit_code, card_ids from public.research_units_dump('<SITE>')`
//                    (card_ids as a Postgres array literal {uuid,uuid,...})
//   --seed-sha256 <hex>  optional: also check the seed against the hash published in the registration.
//
// Exit code 0 = every assignment matches and every student-unit is balanced (|spaced - standard| <= 1).
import { readFileSync } from "node:fs";
import { masterSeedFromHex, sha256Hex, verifyAssignments } from "./randomizer.mjs";

function parseCsv(text) {
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows.filter(r => r.length > 1 || r[0]);
  return body.map(r => Object.fromEntries(head.map((h, i) => [h.trim(), r[i]])));
}
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? acc.push([a.slice(2), all[i + 1]]) : 0, acc), []));
if (!args.seed || !args.assignments || !args.units) {
  console.error("usage: node tools/verify_randomization.mjs --seed <hex> --assignments <csv> --units <csv> [--seed-sha256 <hex>]");
  process.exit(2);
}
const seed = masterSeedFromHex(args.seed);
if (args["seed-sha256"] && sha256Hex(seed) !== args["seed-sha256"].toLowerCase()) {
  console.error("FAIL: the master seed does not match the published SHA-256"); process.exit(1);
}
const units = Object.fromEntries(parseCsv(readFileSync(args.units, "utf8"))
  .map(u => [u.deck_id.toLowerCase(), u.card_ids.replace(/[{}]/g, "").split(",").filter(Boolean)]));
const assignments = parseCsv(readFileSync(args.assignments, "utf8"));
const bad = assignments.filter(a => a.algo_version && a.algo_version !== "hmac-sha256-v1");
if (bad.length) { console.error(`FAIL: ${bad.length} rows use an unknown algo_version`); process.exit(1); }
const r = verifyAssignments(seed, assignments, units);
console.log(`master seed sha256: ${sha256Hex(seed)}`);
console.log(`assignments checked: ${r.checked} in ${r.groupsChecked} student-units; mismatches: ${r.mismatches.length}; imbalanced: ${r.imbalanced}`);
for (const m of r.mismatches.slice(0, 20)) console.log("  ", JSON.stringify(m));
console.log(r.ok ? "OK: 100% match" : "FAIL");
process.exit(r.ok ? 0 : 1);
