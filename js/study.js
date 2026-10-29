// Study courses (research mode, FFL-Beta-1). Loaded after schools.js, which hands over the Home and
// Dashboard tabs, deck study and the course's study settings when inst.research_mode is true.
//
// Rules this file must keep (protocol §§6-7, app spec §4):
//   * Every study action goes through the public.study_* RPCs; the server decides everything.
//   * Nothing shown to a student reveals an item's condition or its schedule: no "next due" hints,
//     no "spaced"/"standard" labels, and no points, levels, streaks, badges or daily goal.
//   * The delayed test shows no correctness of any kind until the student submits.
(() => {
"use strict";
const F = window.FFL, SCH = window.FFL_SCH;
if (!F || !F.sb || !SCH) return;
const { sb, $, $$, ic, esc, toast, setBusy, check } = F;

const RATINGS = [["again", "Again"], ["hard", "Hard"], ["good", "Good"], ["easy", "Easy"]];
const T = { home: null, homeFor: null, session: null, test: null, shown: new Set(), staff: null, queue: null };
const inst = () => SCH.curM().inst;
const tab = () => $("#schTab");
const rpc = async (fn, args) => check(await sb.rpc(fn, args));
const fmtDay = iso => new Date(iso).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
const fmtTime = iso => new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const nowIso = () => new Date().toISOString();
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

async function loadHome(force) {
  if (!force && T.home && T.homeFor === inst().id) return T.home;
  T.home = await rpc("study_home", { p_inst: inst().id });
  T.homeFor = inst().id;
  return T.home;
}
const banner = () => `<div class="study-banner glass">${ic("school")}<div><b>This course is part of a research study.</b>
  <span class="muted small">Points, levels and leaderboards are off here. Taking part in the research is your choice and does not affect your grades.</span></div></div>`;

/* ================================================================
   Home
   ================================================================ */
async function home() {
  tab().innerHTML = `<div class="skeleton sk-item"></div><div class="skeleton sk-item"></div>`;
  let h;
  try { h = await loadHome(true); } catch (e) { tab().innerHTML = `<div class="empty"><h3>Study course</h3>${esc(e.message || e)}</div>`; return; }
  if (h.staff) {
    tab().innerHTML = banner() + `<div class="glass sh-panel"><h3>${ic("users")} You are course staff</h3>
      <p class="muted small">Course staff do not take part in the study and cannot see who takes part. Lock units, schedule the delayed tests,
      score typed answers and see course-level activity in the <button class="link" data-sa="tab" data-t="dash">Dashboard</button> tab.</p></div>`;
    return F.hydrateIcons(tab());
  }
  if (h.consent_state === "pending") return consentGate(h);
  const tests = h.tests.filter(t => ["open", "in_progress"].includes(t.state));
  const upcoming = h.tests.filter(t => t.state === "upcoming");
  const units = h.units.map(u => {
    const deck = (SCH.d().decks || []).find(d => d.id === u.deck_id) || {};
    const left = u.n_cards - u.n_learned;
    return `<div class="mini-deck" style="--dc:${esc(deck.color || "#7c6cff")}"><span class="md-dot"></span><b>${esc(u.title)}</b>
      <span class="muted small">${left ? `${left} of ${u.n_cards} cards to learn` : "Learned"}</span>
      ${left ? `<button class="btn btn-primary btn-sm" data-st="learn" data-deck="${u.deck_id}">${ic("play")} ${u.n_learned ? "Continue" : "Learn"}</button>` : ""}</div>`;
  }).join("");
  tab().innerHTML = banner() + `
  <div class="sh-grid">
    <div class="glass sh-panel study-today">
      <h3>${ic("calendar")} Today's review</h3>
      ${h.due_count ? `<p class="muted small">${h.due_count} card${h.due_count === 1 ? "" : "s"} to review today.</p>
        <button class="btn btn-primary" data-st="today">${ic("play")} Start today's review (${h.due_count})</button>`
        : `<div class="all-done">${ic("check")} Nothing to review today</div>`}
      <p class="muted small" style="margin-top:12px">You can study any class deck at any time from <button class="link" data-sa="tab" data-t="decks">Class decks</button>.</p>
    </div>
    <div class="glass sh-panel">
      <h3>${ic("target")} Tests</h3>
      ${tests.length ? tests.map(t => `<div class="mini-deck"><b>${esc(unitTitle(t.deck_id))}</b><span class="muted small">Open until ${fmtTime(t.closes_at)} · ${t.n_items} questions, ${t.per_item_seconds}s each</span>
          <button class="btn btn-primary btn-sm" data-st="test" data-id="${t.test_id}">${t.state === "in_progress" ? "Resume test" : "Take test"}</button></div>`).join("")
        : upcoming.length ? upcoming.map(t => `<div class="mini-deck"><b>${esc(unitTitle(t.deck_id))}</b><span class="muted small">Opens ${fmtTime(t.opens_at)}</span></div>`).join("")
        : `<p class="muted small">No test is open right now.</p>`}
    </div>
  </div>
  <div class="glass sh-panel"><div class="sh-panel-h"><h3>${ic("cards")} Units</h3></div>
    ${units || `<p class="muted small">Your instructor hasn't released a unit yet.</p>`}</div>`;
  F.hydrateIcons(tab());
}
const unitTitle = deckId => ((T.home && T.home.units.find(u => u.deck_id === deckId)) || {}).title || "Unit test";

/* ---------- consent gate ---------- */
async function consentGate(h) {
  let sheet = "";
  try {
    const r = await fetch(`consent/${encodeURIComponent(h.consent_doc_version)}.html`, { cache: "no-cache" });
    if (!r.ok) throw new Error(String(r.status));
    sheet = await r.text();
  } catch { sheet = ""; }
  const B = h.consent_model === "B";
  tab().innerHTML = banner() + `
  <div class="glass consent-box">
    <h3>${ic("megaphone")} ${B ? "Consent form" : "Information sheet"}</h3>
    <div class="consent-sheet" tabindex="0">${sheet || `<p class="muted">The information sheet could not be loaded. Please reload the page, or contact the study team.</p>`}</div>
    <p class="muted small">Version ${esc(h.consent_doc_version)}. You can still browse the class decks before you choose.</p>
    ${h.enrollment_open ? `
    <label class="chk"><input type="checkbox" id="cAge"> <span>I am 18 years old or older.</span></label>
    <label class="chk"><input type="checkbox" id="cExam"> <span>Optional: I agree that my course exam results for these topics may be linked to my study data.</span></label>
    <label class="chk"><input type="checkbox" id="cShare"> <span>Optional: I agree that my de-identified study data may be shared publicly for other researchers.</span></label>
    ${B ? `<label class="fld"><span>Type your full name to sign</span><input type="text" id="cName" maxlength="120" autocomplete="name"></label>` : ""}`
    : `<p class="muted small">Enrollment in the study is not open at the moment. You can still decline now, or come back later.</p>`}
    <div class="consent-btns">
      <button class="btn btn-ghost consent-btn" data-st="consent" data-d="consent" ${h.enrollment_open && sheet ? "" : "disabled"}>I agree to take part</button>
      <button class="btn btn-ghost consent-btn" data-st="consent" data-d="decline">I do not want to take part</button>
    </div>
    <p class="muted small">Either choice is fine. It does not change your access to the course or the app, and your instructor will not know which you chose.</p>
  </div>`;
  F.hydrateIcons(tab());
  if (sheet && !T.shown.has(inst().id)) {
    T.shown.add(inst().id);
    sb.rpc("study_consent_shown", { p_inst: inst().id }).then(() => {});
  }
}
async function decide(btn) {
  const h = T.home, d = btn.dataset.d;
  const age = $("#cAge") ? $("#cAge").checked : false;
  if (d === "consent" && !age && !confirm("You did not confirm that you are 18 or older. Only people aged 18 or over can take part.\n\nContinue without taking part in the research?")) return;
  setBusy(btn, true);
  try {
    const state = await rpc("study_consent", {
      p_inst: inst().id, p_decision: d, p_age_18: age, p_opt_exam: !!($("#cExam") && $("#cExam").checked),
      p_opt_share: !!($("#cShare") && $("#cShare").checked), p_typed_name: $("#cName") ? $("#cName").value : null, p_doc_version: h.consent_doc_version
    });
    toast(state === "consented" ? "Thank you. You are taking part in the study." : "Your choice is saved. You can use the course as normal.");
    home();
  } catch (e) { toast(e.message || String(e), "err"); setBusy(btn, false); }
}

/* ================================================================
   Sessions: learn, today's review, free study (same flashcard UI)
   ================================================================ */
async function startLearn(deckId) {
  try {
    const cards = (await rpc("study_open_unit", { p_inst: inst().id, p_deck: deckId })).filter(c => !c.learned);
    if (!cards.length) return toast("You have learned every card in this unit");
    begin("learn", cards.map(c => ({ id: c.card_id, front: c.front, back: c.back })), unitTitle(deckId));
  } catch (e) { toast(e.message || String(e), "err"); }
}
async function startToday() {
  try {
    const ids = await rpc("study_today", { p_inst: inst().id });
    const cards = ids.map(id => (SCH.d().cards || []).find(c => c.id === id)).filter(Boolean);
    if (!cards.length) { toast("Nothing to review today"); return home(); }
    begin("scheduled", cards, "Today's review");
  } catch (e) { toast(e.message || String(e), "err"); }
}
function startFree(deckId) {
  const h = T.home;
  if (h && !h.staff && h.consent_state === "pending") { toast("Please make your study choice on the Home tab first", "err"); return; }
  const deck = (SCH.d().decks || []).find(d => d.id === deckId) || {};
  const cards = shuffle((SCH.d().cards || []).filter(c => c.deck_id === deckId));
  if (!cards.length) return toast("This deck has no cards yet", "err");
  begin("free", cards, deck.title || "Study");
}
function begin(mode, q, title) {
  T.session = { mode, q, i: 0, revealed: false, title };
  SCH.render();
  window.scrollTo(0, 0);
}
function renderSession() {
  const ss = T.session, root = SCH.root();
  if (ss.i >= ss.q.length) return endSession(true);
  const c = ss.q[ss.i];
  root.innerHTML = `
  <div class="cr-top">
    <div><div class="muted small">${esc(inst().name)} · ${esc(ss.title)}</div><b class="counter">${ss.i + 1} / ${ss.q.length}</b></div>
    <div class="cr-right"><button class="btn btn-ghost btn-sm" data-st="end">${ic("x")} End</button></div>
  </div>
  <div class="progress"><div style="width:${ss.i / ss.q.length * 100}%"></div></div>
  <div class="fc-wrap"><div class="flashcard" id="stCard">
    <div class="face front"><div class="face-top"><span class="type-pill">${esc(ss.title)}</span></div>
      <div class="face-body"><div class="card-word ${c.front.length > 120 ? "sm" : c.front.length > 30 ? "md" : ""}">${esc(c.front)}</div><div class="hint">Recall the answer, then reveal it</div></div></div>
    <div class="face back"><div class="face-top"><span class="type-pill">Answer</span></div>
      <div class="face-body"><div class="sec"><div class="label">Answer</div><div class="pre">${esc(c.back)}</div></div>
      ${c.notes ? `<div class="sec"><div class="label">Notes</div><div class="ital pre">${esc(c.notes)}</div></div>` : ""}</div></div>
  </div></div>
  <div class="rv-show" ${ss.revealed ? "hidden" : ""}><button class="btn btn-primary btn-lg" data-st="reveal">Show answer</button></div>
  <div class="rate-row" ${ss.revealed ? "" : "hidden"}>
    ${RATINGS.map(([r, l]) => `<button class="rate ${r}" data-st="rate" data-r="${r}"><b>${l}</b></button>`).join("")}
  </div>
  <div class="kbd-hint hide-mobile"><span><kbd>Space</kbd> reveal</span><span><kbd>1</kbd>-<kbd>4</kbd> rate</span></div>`;
  F.hydrateIcons(root);
  if (ss.revealed) $("#stCard").classList.add("flipped");
  $("#stCard").onclick = () => { if (!ss.revealed) reveal(); else $("#stCard").classList.toggle("flipped"); };
}
function reveal() {
  const ss = T.session; if (!ss || ss.revealed) return;
  ss.revealed = true;
  $("#stCard").classList.add("flipped");
  $(".rv-show", SCH.root()).hidden = true;
  $(".rate-row", SCH.root()).hidden = false;
  sb.rpc("study_log", { p_inst: inst().id, p_event: "reveal", p_card: ss.q[ss.i].id, p_client_ts: nowIso(), p_payload: { mode: ss.mode } }).then(() => {});
}
async function rate(r) {
  const ss = T.session; if (!ss || !ss.revealed || ss.busy) return;
  const c = ss.q[ss.i];
  ss.busy = true;
  try {
    if (ss.mode === "learn") await rpc("study_learn_view", { p_inst: inst().id, p_card: c.id, p_rating: r, p_client_ts: nowIso() });
    else await rpc("study_review", { p_inst: inst().id, p_card: c.id, p_mode: ss.mode, p_rating: r, p_client_ts: nowIso() });
    ss.i++; ss.revealed = false;
  } catch (e) { toast("Couldn't save: " + (e.message || e), "err"); }
  ss.busy = false;
  renderSession();
}
function endSession(finished) {
  const ss = T.session; T.session = null;
  if (finished && ss) toast(ss.mode === "learn" ? "Unit session done" : "Session done");
  SCH.setTab("home");
}

/* ================================================================
   Delayed test: one item at a time, timed by the server, no feedback until submit
   ================================================================ */
async function startTest(testId) {
  if (!confirm("Start the test now?\n\nEach question has a time limit. You cannot go back to a question, and answers are shown only after you submit.")) return;
  try {
    const st = await rpc("study_test_start", { p_test: testId });
    T.test = { id: testId, info: st, item: null, timer: null, review: null };
    T.session = { mode: "test" };
    await nextItem();
  } catch (e) { toast(e.message || String(e), "err"); }
}
async function nextItem() {
  const t = T.test;
  clearInterval(t.timer);
  try { t.item = await rpc("study_test_next", { p_test: t.id }); } catch (e) { toast(e.message || String(e), "err"); return quitTest(); }
  t.deadline = Date.now() + (t.item.seconds_left || 0) * 1000;
  SCH.render();
}
function renderTest() {
  const t = T.test, root = SCH.root(), it = t.item;
  if (t.review) {
    root.innerHTML = `<div class="glass test-box"><h2>Test submitted</h2><p class="muted">Here are your answers and the answer key, for learning.</p>
      <div class="test-review">${t.review.map((r, i) => `<div class="tr-row"><b>${i + 1}. ${esc(r.front)}</b>
        <div><span class="label">Your answer</span> ${r.your_answer ? esc(r.your_answer) : `<em class="muted">no answer</em>`}</div>
        <div><span class="label">Answer</span> ${esc(r.answer)}</div></div>`).join("")}</div>
      <button class="btn btn-primary" data-st="test-done">Done</button></div>`;
    return F.hydrateIcons(root);
  }
  if (!it) { root.innerHTML = `<div class="skeleton sk-item"></div>`; return; }
  if (it.done) {
    root.innerHTML = `<div class="glass test-box"><h2>All questions answered</h2><p class="muted">Submit the test to see the answers. You cannot reopen it afterwards.</p>
      <button class="btn btn-primary btn-lg" data-st="test-submit">Submit test</button></div>`;
    return;
  }
  root.innerHTML = `<div class="glass test-box">
    <div class="cr-top"><b class="counter">Question ${it.index} of ${it.n_items}</b><b class="test-timer" id="tTimer"></b></div>
    <div class="test-q">${esc(it.front)}</div>
    ${it.options ? `<div class="test-opts">${it.options.map((o, i) => `<label class="chk"><input type="radio" name="tOpt" value="${esc(o)}" ${i ? "" : ""}> <span>${esc(o)}</span></label>`).join("")}</div>`
      : `<input type="text" id="tAns" class="test-input" maxlength="2000" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Type your answer">`}
    <div class="set-actions"><button class="btn btn-primary" data-st="test-next">Next ${ic("right")}</button></div>
    <p class="muted small">No going back. Answers are shown after you submit the whole test.</p></div>`;
  F.hydrateIcons(root);
  const inp = $("#tAns"); if (inp) { inp.focus(); inp.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); answer(); } }; }
  const tick = () => {
    const left = Math.max(0, Math.ceil((t.deadline - Date.now()) / 1000));
    const el = $("#tTimer"); if (el) { el.textContent = `${left}s`; el.classList.toggle("low", left <= 10); }
    if (left <= 0) answer();
  };
  tick(); clearInterval(t.timer); t.timer = setInterval(tick, 250);
}
async function answer() {
  const t = T.test; if (!t || !t.item || t.item.done || t.sending) return;
  t.sending = true; clearInterval(t.timer);
  const sel = $("input[name=tOpt]:checked"), inp = $("#tAns");
  const resp = sel ? sel.value : inp ? inp.value : "";
  try { await rpc("study_test_answer", { p_test: t.id, p_card: t.item.card_id, p_response: resp, p_client_ts: nowIso() }); }
  catch (e) { if (!/already answered/i.test(e.message || "")) toast(e.message || String(e), "err"); }
  t.sending = false;
  await nextItem();
}
async function submitTest(btn) {
  setBusy(btn, true);
  try { T.test.review = await rpc("study_test_submit", { p_test: T.test.id }); SCH.render(); }
  catch (e) { toast(e.message || String(e), "err"); setBusy(btn, false); }
}
function quitTest() { if (T.test) clearInterval(T.test.timer); T.test = null; T.session = null; SCH.setTab("home"); }
document.addEventListener("visibilitychange", () => {
  if (document.hidden && T.test && !T.test.review && T.test.item && !T.test.item.done)
    sb.rpc("study_log", { p_inst: inst().id, p_event: "test_blur", p_client_ts: nowIso(), p_payload: { test_id: T.test.id } }).then(() => {});
});

/* ================================================================
   Study settings (student): participation status and leaving the study
   ================================================================ */
async function settingsSection() {
  const box = document.createElement("div");
  box.className = "glass members-box";
  tab().prepend(box);
  let h; try { h = await loadHome(true); } catch { return; }
  if (h.staff) { box.innerHTML = `<h3>${ic("school")} Study course</h3><p class="muted small">The review series, daily goal and leaderboard are fixed by the study and cannot be changed here.</p>`; return F.hydrateIcons(box); }
  const S = {
    pending: "You have not made a choice about the study yet. See the Home tab.",
    consented: "You are taking part in the study.",
    declined: "You chose not to take part in the study. Nothing you do here is used for research.",
    ineligible: "You are not taking part in the study (participants must be 18 or older). Nothing you do here is used for research.",
    withdrawn_keep: "You left the study. Data from before you left may be used, as the information sheet explains. Nothing from now on is used.",
    withdrawn_delete: "You left the study and your study data were deleted. Nothing from now on is used."
  };
  box.innerHTML = `<h3>${ic("school")} Study settings</h3><p>${esc(S[h.consent_state] || "")}</p>
    ${h.consent_state === "consented" ? `
    <details class="leave-study"><summary>Leave study</summary>
      <p class="muted small">You can leave at any time. You can keep using the course and the app exactly as before either way.</p>
      <label class="chk"><input type="radio" name="lvKeep" value="keep" checked> <span><b>Leave, and keep the data collected so far.</b> Nothing from now on is used.</span></label>
      <label class="chk"><input type="radio" name="lvKeep" value="delete"> <span><b>Leave, and delete my study data now.</b> Only a record that you left is kept.</span></label>
      <button class="btn btn-danger btn-sm" data-st="withdraw">Leave study</button>
    </details>` : ""}
    ${h.consent_state === "declined" && h.enrollment_open ? `<button class="link" data-st="reconsider">Changed your mind? Read the information sheet again</button>` : ""}`;
  F.hydrateIcons(box);
}
async function withdraw(btn) {
  const keep = ($("input[name=lvKeep]:checked") || {}).value !== "delete";
  if (!confirm(keep ? "Leave the study and keep the data collected so far?" : "Leave the study and delete your study data now? This cannot be undone.")) return;
  setBusy(btn, true);
  try { await rpc("study_withdraw", { p_inst: inst().id, p_keep: keep }); toast("You have left the study"); SCH.setTab("settings"); }
  catch (e) { toast(e.message || String(e), "err"); setBusy(btn, false); }
}

/* ================================================================
   Staff: units, delayed tests, blind scoring, course-level dashboard
   ================================================================ */
async function staff() {
  tab().innerHTML = `<div class="skeleton sk-item"></div><div class="skeleton sk-item"></div>`;
  let ov, dash;
  try { [ov, dash] = await Promise.all([rpc("study_staff_overview", { p_inst: inst().id }), rpc("study_dashboard", { p_inst: inst().id })]); }
  catch (e) { tab().innerHTML = `<div class="empty"><h3>Study dashboard</h3>${esc(e.message || e)}</div>`; return; }
  T.staff = ov;
  const locked = new Set(ov.units.map(u => u.deck_id));
  const free = (SCH.d().decks || []).filter(d => !locked.has(d.id));
  const cell = v => v === null || v === undefined ? `<span class="muted" title="Fewer than ${dash.min_cell} learners">&lt;${dash.min_cell}</span>` : v;
  const dt = iso => { const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
  tab().innerHTML = banner() + `
  <div class="glass sh-panel"><h3>${ic("chart")} Course activity (last 14 days)</h3>
    <p class="muted small">All students in the course, whether or not they take part in the research. Days with fewer than ${dash.min_cell} active learners are hidden. There are no per-student figures in study courses.</p>
    <table class="study-table"><thead><tr><th>Day</th><th>Active learners</th><th>Reviews</th></tr></thead>
    <tbody>${dash.days.map(d => `<tr><td>${fmtDay(d.day + "T12:00:00")}</td><td>${cell(d.active)}</td><td>${cell(d.reviews)}</td></tr>`).join("")}</tbody></table></div>
  <div class="glass sh-panel"><h3>${ic("cards")} Study units</h3>
    ${ov.units.length ? ov.units.map(u => {
      const deck = (SCH.d().decks || []).find(d => d.id === u.deck_id) || {};
      return `<div class="unit-row"><div><b>Unit ${esc(u.unit_code)} · ${esc(deck.title || "")}</b>
        <span class="muted small">${u.n_cards} cards · released ${fmtTime(u.released_at)} · locked</span></div>
        ${u.test ? `<div class="muted small">Delayed test (${esc(u.test.source === "platform" ? "in the app" : "course quiz")}): ${fmtTime(u.test.opens_at)} to ${fmtTime(u.test.closes_at)}
            ${u.test.source === "platform" && u.test.format === "typed" ? ` · <button class="link" data-st="score" data-id="${u.test.test_id}">Score typed answers</button>` : ""}</div>`
          : `<form class="nd-form test-form" data-deck="${u.deck_id}">
            <label class="fld"><span>Test opens (earliest ${fmtTime(u.earliest_test)})</span><input type="datetime-local" name="opens" value="${dt(u.earliest_test)}" required></label>
            <label class="fld"><span>Test closes</span><input type="datetime-local" name="closes" value="${dt(new Date(new Date(u.earliest_test).getTime() + 7 * 864e5).toISOString())}" required></label>
            <label class="fld"><span>Seconds per question</span><input type="number" name="secs" min="10" max="300" value="45"></label>
            <label class="fld"><span>Test</span><select name="source"><option value="platform">In the app (typed answers)</option><option value="course_quiz">In my own course quiz</option></select></label>
            <button class="btn btn-primary btn-sm" type="submit">Schedule delayed test</button></form>`}
      </div>`; }).join("") : `<p class="muted small">No unit is locked yet.</p>`}
    ${free.length ? `<h3 style="margin-top:18px">${ic("lock")} Lock a deck as a study unit</h3>
      <p class="muted small">Locking releases the deck to students and freezes its cards: cards cannot be added or removed, and edits are logged.
      ${ov.last_test_day ? `Units must be released at least ${ov.offsets[3] + ov.test_min_gap_days + 7} days before the last test day (${esc(ov.last_test_day)}).` : ""}</p>
      <form class="nd-form" id="lockForm">
        <label class="fld"><span>Deck</span><select name="deck">${free.map(d => `<option value="${d.id}">${esc(d.title)}</option>`).join("")}</select></label>
        <label class="fld"><span>Unit code</span><input type="text" name="code" maxlength="40" required placeholder="e.g. 1"></label>
        <label class="fld"><span>Release (optional, default now)</span><input type="datetime-local" name="release"></label>
        <label class="chk nd-wide"><input type="checkbox" name="nophi" ${ov.site_type === "clinical" ? "required" : ""}> <span>I confirm this deck contains no patient information${ov.site_type === "clinical" ? " (required)" : ""}.</span></label>
        <button class="btn btn-primary btn-sm" type="submit">Lock and release</button></form>` : ""}
  </div>
  <div id="scoreBox"></div>`;
  F.hydrateIcons(tab());
  const lf = $("#lockForm");
  if (lf) lf.onsubmit = async e => {
    e.preventDefault();
    const f = e.target, deck = f.deck.value, title = f.deck.selectedOptions[0].textContent;
    if (!confirm(`Lock "${title}" as unit ${f.code.value}? Cards can no longer be added or removed.`)) return;
    try {
      await rpc("study_lock_unit", { p_deck: deck, p_unit_code: f.code.value.trim(), p_no_phi: f.nophi.checked,
        p_release_at: f.release.value ? new Date(f.release.value).toISOString() : null });
      toast("Unit locked and released"); staff();
    } catch (err) { toast(err.message || String(err), "err"); }
  };
  $$(".test-form", tab()).forEach(f => f.onsubmit = async e => {
    e.preventDefault();
    try {
      await rpc("study_schedule_test", { p_deck: f.dataset.deck, p_opens_at: new Date(f.opens.value).toISOString(), p_closes_at: new Date(f.closes.value).toISOString(),
        p_per_item_seconds: +f.secs.value || 45, p_format: "typed", p_source: f.source.value });
      toast("Delayed test scheduled"); staff();
    } catch (err) { toast(err.message || String(err), "err"); }
  });
}
async function scoring(testId) {
  const box = $("#scoreBox");
  try { T.queue = { id: testId, items: await rpc("study_score_queue", { p_test: testId }) }; } catch (e) { return toast(e.message || String(e), "err"); }
  const q = T.queue.items;
  box.innerHTML = `<div class="glass sh-panel"><h3>${ic("check")} Score typed answers (${q.length})</h3>
    <p class="muted small">These answers did not match the key exactly. You see only the question, the key and the answer, in random order.</p>
    ${q.length ? q.map(x => `<div class="score-row" data-tok="${x.token}"><div><b>${esc(x.front)}</b>
      <div class="muted small">Key: ${esc(x.key)}</div><div>Answer: <span class="pre">${esc(x.response)}</span></div></div>
      <div class="dk-btns"><button class="btn btn-ghost btn-sm" data-st="mark" data-ok="1">Correct</button><button class="btn btn-ghost btn-sm" data-st="mark" data-ok="0">Incorrect</button></div></div>`).join("")
      : `<p class="muted small">Nothing to score.</p>`}</div>`;
}
async function mark(btn) {
  const row = btn.closest("[data-tok]");
  try { await rpc("study_score", { p_token: row.dataset.tok, p_correct: btn.dataset.ok === "1" }); row.remove(); }
  catch (e) { toast(e.message || String(e), "err"); }
}

/* ================================================================
   Events
   ================================================================ */
SCH.root().addEventListener("click", e => {
  const b = e.target.closest("[data-st]"); if (!b) return;
  const a = b.dataset.st;
  if (a === "consent") return decide(b);
  if (a === "learn") return startLearn(b.dataset.deck);
  if (a === "today") return startToday();
  if (a === "reveal") return reveal();
  if (a === "rate") return rate(b.dataset.r);
  if (a === "end") return endSession(false);
  if (a === "test") return startTest(b.dataset.id);
  if (a === "test-next") return answer();
  if (a === "test-submit") return submitTest(b);
  if (a === "test-done") return quitTest();
  if (a === "withdraw") return withdraw(b);
  if (a === "reconsider") { T.home.consent_state = "pending"; SCH.setTab("home"); return consentGate(T.home); }
  if (a === "score") return scoring(b.dataset.id);
  if (a === "mark") return mark(b);
});
document.addEventListener("keydown", e => {
  const ss = T.session;
  if (!ss || ss.mode === "test" || F.currentView() !== "schools" || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) || e.metaKey || e.ctrlKey) return;
  if (e.key === " " || e.key === "Enter") { e.preventDefault(); reveal(); }
  const r = { "1": "again", "2": "hard", "3": "good", "4": "easy" }[e.key];
  if (r && ss.revealed) rate(r);
});

window.FFLStudy = {
  active: () => !!T.session,
  renderSession: () => (T.session.mode === "test" ? renderTest() : renderSession()),
  home, staff, settingsSection, startFree,
  /** due count for the bell and the Schools badge (students only; never a condition) */
  async dueCount(instId) {
    try { const h = check(await sb.rpc("study_home", { p_inst: instId })); return h.staff || h.consent_state === "pending" ? 0 : h.due_count; }
    catch { return 0; }
  },
  reset() { T.home = null; T.homeFor = null; T.session = null; if (T.test) clearInterval(T.test.timer); T.test = null; }
};
})();
