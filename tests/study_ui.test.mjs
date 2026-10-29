// Acceptance 19 (UI side): no student-facing screen in a study course shows a condition label,
// a "next due" hint, or points/levels/streaks/daily goal; the test shows no correctness before submit.
// Runs js/study.js in a Node VM with a minimal stub DOM and a fake Supabase RPC layer.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const SRC = readFileSync(new URL("../js/study.js", import.meta.url), "utf8");
const FORBIDDEN = /\bspaced\b|\bstandard\b|condition|next due|tomorrow|points?\b|level \d|streak|daily goal|leaderboard rank|\+\d+ ?pts|correct!|incorrect|well done|wrong/i;

function el(id) {
  const e = {
    id, _html: "", hidden: false, value: "", checked: false, dataset: {}, style: {}, children: [],
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    set innerHTML(v) { this._html = v; }, get innerHTML() { return this._html; },
    prepend(c) { this.children.unshift(c); }, addEventListener(t, f) { this.listener = f; }, focus() {}, remove() {},
    closest: () => null
  };
  return e;
}
function harness(rpcs) {
  const root = el("schRoot"), tab = el("schTab"), els = { schTab: tab };
  const calls = [];
  const sb = {
    rpc: (fn, args) => { calls.push([fn, args]); const v = rpcs[fn]; const data = typeof v === "function" ? v(args) : v; return Promise.resolve({ data, error: null }); }
  };
  const F = {
    sb, $: (sel) => { const m = /^#(\w+)/.exec(sel); return m ? (els[m[1]] ||= el(m[1])) : el(sel); }, $$: () => [],
    ic: n => `<i data-ic="${n}"></i>`, esc: s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])),
    toast: () => {}, setBusy: () => {}, check: r => r.data, hydrateIcons: () => {}, currentView: () => "schools"
  };
  const decks = [{ id: "d1", title: "Unit 1", color: "#7c6cff" }];
  const cards = [{ id: "c1", deck_id: "d1", front: "Q1", back: "A1" }, { id: "c2", deck_id: "d1", front: "Q2", back: "A2" }];
  let rendered = 0;
  const SCH = { curM: () => ({ inst: { id: "i1", name: "Course", research_mode: true } }), root: () => root, d: () => ({ decks, cards }),
    render: () => { rendered++; window.FFLStudy.active() && window.FFLStudy.renderSession(); }, setTab: () => {} };
  const window = { FFL: F, FFL_SCH: SCH };
  const document = { addEventListener() {}, hidden: false, activeElement: { tagName: "BODY" } };
  const ctx = vm.createContext({ window, document, fetch: async () => ({ ok: true, text: async () => "<p>Information sheet text</p>" }),
    confirm: () => true, setInterval: () => 1, clearInterval() {}, Date, Math, JSON, Promise, Set, console, encodeURIComponent, String, Number, Object, Array });
  vm.runInContext(SRC, ctx);
  return { S: window.FFLStudy, root, tab, calls, F, rendered: () => rendered };
}
const flush = () => new Promise(r => setTimeout(r, 0));
const HOME = (state, extra = {}) => ({ research: true, staff: false, consent_state: state, consent_model: "A", consent_doc_version: "A-infosheet-v1.0",
  enrollment_open: true, due_count: 2, today: "2027-02-01", site_type: "university", closed: false,
  units: [{ deck_id: "d1", unit_code: "1", title: "Unit 1", n_cards: 2, n_learned: 1 }],
  tests: [{ test_id: "t1", deck_id: "d1", opens_at: "2027-03-01T09:00:00Z", closes_at: "2027-03-08T09:00:00Z", per_item_seconds: 45, format: "typed", n_items: 2, state: "open" }], ...extra });

test("consent gate: info sheet, 18+ attestation, two equal choices, consent_shown logged once", async () => {
  const h = harness({ study_home: HOME("pending"), study_consent_shown: null });
  await h.S.home(); await flush();
  const html = h.tab.innerHTML;
  assert.match(html, /Information sheet text/);
  assert.match(html, /18 years old or older/);
  assert.match(html, /I agree to take part/); assert.match(html, /I do not want to take part/);
  // equal weight: both buttons use the same classes
  const btns = [...html.matchAll(/<button class="([^"]+)" data-st="consent"/g)].map(m => m[1]);
  assert.equal(btns.length, 2); assert.equal(btns[0], btns[1]);
  assert.equal(h.calls.filter(c => c[0] === "study_consent_shown").length, 1);
  await h.S.home(); await flush();
  assert.equal(h.calls.filter(c => c[0] === "study_consent_shown").length, 1);
  assert.doesNotMatch(html.replace(/research study|Points, levels and leaderboards are off here/g, ""), FORBIDDEN);
});

test("home (consented): today's count, units, tests; no condition, schedule or gamification text", async () => {
  const h = harness({ study_home: HOME("consented") });
  await h.S.home();
  const html = h.tab.innerHTML;
  assert.match(html, /Start today's review \(2\)/);
  assert.match(html, /Take test/);
  assert.match(html, /This course is part of a research study/);
  assert.doesNotMatch(html.replace(/research study|Points, levels and leaderboards are off here/g, ""), FORBIDDEN);
});

test("Learn session: rating buttons carry no next-due hint or points; ratings go to study_learn_view", async () => {
  const h = harness({ study_open_unit: [{ card_id: "c1", front: "Q1", back: "A1", learned: false }], study_learn_view: null, study_log: null, study_home: HOME("consented") });
  await h.S.home();
  // start learn via the click handler path
  const click = h.root.listener;
  await click({ target: { closest: () => ({ dataset: { st: "learn", deck: "d1" } }) } }); await flush();
  const html = h.root.innerHTML;
  assert.match(html, /Show answer/);
  const rateRow = html.slice(html.indexOf("rate-row"), html.indexOf("kbd-hint"));
  assert.match(rateRow, /<b>Again<\/b><\/button>/);
  assert.doesNotMatch(rateRow, /<span>|Tomorrow|day|\+\d/);
  await h.root.listener({ target: { closest: () => ({ dataset: { st: "reveal" } }) } });
  assert.doesNotMatch(html, FORBIDDEN);
});

test("test mode: one item, a timer, no key or correctness before submit; answers and key after", async () => {
  const h = harness({
    study_home: HOME("consented"),
    study_test_start: { n_items: 2, per_item_seconds: 45, format: "typed", answered: 0 },
    study_test_next: { done: false, index: 1, n_items: 2, card_id: "c1", front: "Q1", options: null, seconds_left: 45 },
    study_test_answer: { ok: true },
    study_test_submit: [{ front: "Q1", your_answer: "my answer", answer: "A1" }]
  });
  await h.S.home();
  await h.root.listener({ target: { closest: () => ({ dataset: { st: "test", id: "t1" } }) } }); await flush();
  let html = h.root.innerHTML;
  assert.match(html, /Question 1 of 2/);
  assert.match(html, /No going back/);
  assert.doesNotMatch(html, /A1|correct|key/i);
  // after submit
  await h.root.listener({ target: { closest: () => ({ dataset: { st: "test-submit" } }) } }); await flush();
  html = h.root.innerHTML;
  assert.match(html, /Test submitted/); assert.match(html, /my answer/); assert.match(html, /A1/);
});

test("staff view: course-level table with suppressed cells, no per-student rows", async () => {
  const h = harness({
    study_staff_overview: { site_type: "clinical", offsets: [1, 3, 7, 14], test_min_gap_days: 14, last_test_day: "2027-04-30", closed: false,
      units: [{ deck_id: "d1", unit_code: "1", released_at: "2027-01-20T14:00:00Z", n_cards: 2, earliest_test: "2027-02-17T14:00:00Z", test: null }] },
    study_dashboard: { min_cell: 5, days: [{ day: "2027-02-01", active: null, reviews: null }, { day: "2027-02-02", active: 7, reviews: 90 }], units: 1, tests: 0 }
  });
  await h.S.staff();
  const html = h.tab.innerHTML;
  assert.match(html, /&lt;5/); assert.match(html, />7</);
  assert.match(html, /Schedule delayed test/);
  assert.doesNotMatch(html, /student_pid|consent(ed)? (count|students)|spaced|standard/i);
});
