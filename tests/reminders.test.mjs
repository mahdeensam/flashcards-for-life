// Research-mode reminder content (acceptance 18, content side). The due counts themselves come from
// public.research_due_counts, tested in research_acceptance.test.mjs and simulation.test.mjs.
// Node >= 22.18 / 23.6 runs the .ts module directly (type stripping).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { researchMessage } from "../supabase/functions/review-reminders/research.ts";

test("18. research reminders give the due Spaced count only: no points, daily goal, new-card count or card text", () => {
  const m = researchMessage("Bio 101", { user_id: "u", due: 3, units_to_start: 0 });
  assert.equal(m.title, "You have 3 cards to review today");
  assert.equal(m.subject, "Bio 101: you have 3 cards to review today");
  assert.deepEqual(m.lines, ["3 cards to review today"]);
  const all = JSON.stringify(m);
  assert.doesNotMatch(all, /point|goal|bonus|new card|spaced|standard/i);
});
test("nothing due and nothing to start -> no email", () => {
  assert.equal(researchMessage("X", { user_id: "u", due: 0, units_to_start: 0 }), null);
});
test("Learn-pass nudge is identical for every student", () => {
  const a = researchMessage("X", { user_id: "a", due: 0, units_to_start: 1 });
  const b = researchMessage("X", { user_id: "b", due: 0, units_to_start: 1 });
  assert.deepEqual(a, b);
  assert.equal(a.title, "A new unit is ready to start");
  assert.equal(researchMessage("X", { user_id: "c", due: 1, units_to_start: 2 }).lines[1], "2 new units ready to start");
});
test("the Edge Function branches on research_mode, logs every send, and keeps quiet weekends and the weekly cap", () => {
  const src = readFileSync(new URL("../supabase/functions/review-reminders/index.ts", import.meta.url), "utf8");
  const branch = src.slice(src.indexOf("if (inst.research_mode)"), src.indexOf("const { count: totalCards }"));
  assert.match(branch, /research_due_counts/);
  assert.match(branch, /research_log_reminder/);
  assert.match(branch, /max_reminders_week/);
  assert.doesNotMatch(branch, /daily_goal|point|fronts|inst_progress/);
  assert.ok(src.indexOf("quiet_weekends && (weekday") < src.indexOf("if (inst.research_mode)"));
});
