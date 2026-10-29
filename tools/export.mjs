#!/usr/bin/env node
// FFL-Beta-1 research export (spec §7). Run by the PI on their own machine, never in the browser.
//
//   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=... \
//     node tools/export.mjs --site A [--no-ext] [--assignments] [--out ./exports]
//
// The service-role key is read from the environment only. Never commit it, never put it in js/.
// Writes:
//   YYYY-MM-DD_FFL-Beta-1_site<A>_export_v1.csv        (NULL -> NA; columns exactly as protocol §13)
//   YYYY-MM-DD_FFL-Beta-1_site<A>_export_ext_v1.csv    (default; --no-ext skips it: + anchor_date, free_study_views, primary_eligible, baseline_active_days_14)
//   YYYY-MM-DD_FFL-Beta-1_site<A>_assignments.csv / _units.csv   (--assignments: inputs for verify_randomization.mjs)
//   <file>.sha256 next to each file (SHA-256 manifest).
// Every call writes a row to research.audit (done inside the database functions).
import { createHash } from "node:crypto";
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export const EXPORT_V1_COLUMNS = ["site_id", "student_pid", "item_id", "unit", "condition", "scheduled_reviews", "completed_reviews",
  "delayed_test_correct", "delayed_test_date", "last_exposure_date", "site_type"];
export const EXPORT_EXT_V1_COLUMNS = [...EXPORT_V1_COLUMNS, "anchor_date", "free_study_views", "primary_eligible", "baseline_active_days_14"];

const cell = v => {
  if (v === null || v === undefined) return "NA";
  if (typeof v === "boolean") return v ? "1" : "0";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (Array.isArray(v)) v = `{${v.join(",")}}`;
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** rows -> CSV text with a fixed column order; NULL -> NA */
export function toCsv(rows, columns) {
  return [columns.join(","), ...rows.map(r => columns.map(c => cell(r[c])).join(","))].join("\n") + "\n";
}
export const sha256 = text => createHash("sha256").update(text).digest("hex");

async function rpcAll(url, key, fn, args) {
  const out = [], page = 1000;   // PostgREST caps rows per response; page through with a stable order
  for (let offset = 0; ; offset += page) {
    const res = await fetch(`${url}/rest/v1/rpc/${fn}?limit=${page}&offset=${offset}`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(args)
    });
    if (!res.ok) throw new Error(`${fn}: ${res.status} ${await res.text()}`);
    const rows = await res.json();
    out.push(...rows);
    if (rows.length < page) return out;
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const flag = f => argv.includes(f);
  const opt = (f, d) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : d; };
  const site = opt("--site"), outDir = opt("--out", ".");
  const url = (process.env.SUPABASE_URL || "").replace(/\/$/, ""), key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!site || !/^[A-Z]{1,3}$/.test(site)) { console.error("usage: node tools/export.mjs --site <A> [--no-ext] [--assignments] [--out dir]"); process.exit(2); }
  if (!url || !key) { console.error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the environment (never in a file in this repo)."); process.exit(2); }
  mkdirSync(outDir, { recursive: true });
  const day = new Date().toISOString().slice(0, 10);
  const write = (name, text) => {
    const p = join(outDir, name);
    writeFileSync(p, text);
    writeFileSync(p + ".sha256", `${sha256(text)}  ${name}\n`);
    console.log(`wrote ${p} (${text.split("\n").length - 2} rows) sha256 ${sha256(text)}`);
  };
  write(`${day}_FFL-Beta-1_site${site}_export_v1.csv`, toCsv(await rpcAll(url, key, "research_export_v1", { p_site_code: site }), EXPORT_V1_COLUMNS));
  if (!flag("--no-ext"))
    write(`${day}_FFL-Beta-1_site${site}_export_ext_v1.csv`, toCsv(await rpcAll(url, key, "research_export_ext_v1", { p_site_code: site }), EXPORT_EXT_V1_COLUMNS));
  if (flag("--assignments")) {
    write(`${day}_FFL-Beta-1_site${site}_assignments.csv`, toCsv(await rpcAll(url, key, "research_assignments_dump", { p_site_code: site }),
      ["site_code", "student_pid", "deck_id", "card_id", "condition", "algo_version", "student_seed_sha256"]));
    write(`${day}_FFL-Beta-1_site${site}_units.csv`, toCsv(await rpcAll(url, key, "research_units_dump", { p_site_code: site }),
      ["deck_id", "unit_code", "card_ids", "content_sha256", "released_at"]));
  }
}
if (import.meta.url === pathToFileURL(process.argv[1] || "").href) main().catch(e => { console.error(e.message); process.exit(1); });
