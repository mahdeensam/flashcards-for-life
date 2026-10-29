// Research-mode (FFL-Beta-1) class reminder content. Pure functions, no I/O, so they can be tested
// with Node (tests/reminders.test.mjs) as well as imported by the Deno Edge Function.
//
// Rules (spec §5):
//   * n = due Spaced reviews today (open windows). Standard items have no schedule rows, so they
//     can never be counted. No "new cards" count, no daily goal, no points.
//   * The Learn-pass nudge ("a new unit is ready") is the same for every student, whatever
//     their assignment.
//   * Counts only: no card text in the email.

export type ResearchDue = { user_id: string; due: number; units_to_start: number };
export type ResearchMessage = { subject: string; title: string; lines: string[] };

export function researchMessage(courseName: string, r: ResearchDue): ResearchMessage | null {
  const due = Math.max(0, r.due | 0), units = Math.max(0, r.units_to_start | 0);
  if (!due && !units) return null;
  const lines: string[] = [];
  if (due) lines.push(`${due} card${due === 1 ? "" : "s"} to review today`);
  if (units) lines.push(`${units} new unit${units === 1 ? "" : "s"} ready to start`);
  const title = due ? `You have ${due} card${due === 1 ? "" : "s"} to review today` : "A new unit is ready to start";
  return { subject: `${courseName}: ${title.charAt(0).toLowerCase()}${title.slice(1)}`, title, lines };
}
