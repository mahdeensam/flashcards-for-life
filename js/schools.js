// Schools: institutions with class decks, points, leaderboards, a staff dashboard and
// reminder rules. Separate from the personal flashcard system (own tables, own progress).
(() => {
"use strict";
const F = window.FFL;
if (!F || !F.sb) return;
const { sb, $, $$, ic, esc, toast, burst, setBusy, check } = F;

const POINTS = { again: 2, hard: 5, good: 10, easy: 12, goal: 25 };
const LEVELS = [[0, "Novice"], [100, "Learner"], [300, "Scholar"], [700, "Achiever"], [1500, "Expert"], [3000, "Master"], [6000, "Sage"], [10000, "Legend"]];
const KINDS = { school: "School", university: "University", company: "Company", club: "Club", other: "Organization" };
const COLORS = ["#7c6cff", "#c2410c", "#1f7fe0", "#1f9e57", "#d6428a", "#e8930c", "#0ea5a4", "#475569"];
const RATINGS = [["again", "Again"], ["hard", "Hard"], ["good", "Good"], ["easy", "Easy"]];

const S = {
  user: null, list: [], cur: null, tab: "home", d: null, loading: false, err: "",
  board: "week", sort: "points_week", session: null, editDeck: null, joinPrefill: ""
};
const root = () => $("#schRoot");
const me = () => S.user && S.user.id;
const curM = () => S.list.find(m => m.inst.id === S.cur);
const isStaff = () => { const m = curM(); return !!m && (m.role === "admin" || m.role === "teacher"); };
const isAdmin = () => { const m = curM(); return !!m && m.role === "admin"; };
// study course (research mode): js/study.js takes over Home, Dashboard, deck study and study settings
const research = () => { const m = curM(); return !!(m && m.inst.research_mode); };
const Study = () => window.FFLStudy;
const initials = s => (String(s || "?").trim().split(/\s+/).map(w => w[0]).join("").slice(0, 2) || "?").toUpperCase();
const levelOf = pts => {
  let i = 0; while (i + 1 < LEVELS.length && pts >= LEVELS[i + 1][0]) i++;
  const [min, name] = LEVELS[i], next = LEVELS[i + 1];
  return { i, name, min, next: next ? next[0] : null, nextName: next ? next[1] : null, pct: next ? (pts - min) / (next[0] - min) : 1 };
};
const startToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const ago = iso => {
  if (!iso) return "never";
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  if (m < 1) return "just now"; if (m < 60) return m + "m ago";
  const h = Math.round(m / 60); if (h < 24) return h + "h ago";
  const d = Math.round(h / 24); return d < 30 ? d + "d ago" : F.fmtDate(iso);
};
const defaultName = () => F.profileName() || ((S.user && S.user.email) || "").split("@")[0];

/* ================================================================
   Data
   ================================================================ */
async function loadList() {
  const { data, error } = await sb.from("institution_members")
    .select("role, display_name, joined_at, institutions(*)").eq("user_id", me());
  if (error) throw error;
  S.list = (data || []).filter(r => r.institutions)
    .map(r => ({ role: r.role, display_name: r.display_name, inst: r.institutions }))
    .sort((a, b) => a.inst.name.localeCompare(b.inst.name));
  if (!S.list.some(m => m.inst.id === S.cur)) S.cur = S.list.length ? (localStorage.getItem("ffl_sch_cur") || S.list[0].inst.id) : null;
  if (S.cur && !S.list.some(m => m.inst.id === S.cur)) S.cur = S.list[0].inst.id;
}
async function loadInst() {
  const id = S.cur, uid = me();
  const since = new Date(Date.now() - 3 * 864e5).toISOString();
  const rm = research(), none = Promise.resolve({ data: [], count: 0, error: null });   // no points, progress or leaderboard in study courses
  const [decks, cards, prog, ann, board, members, recent, total, goals] = await Promise.all([
    sb.from("inst_decks").select("*").eq("institution_id", id).order("created_at"),
    sb.from("inst_cards").select("id,deck_id,front,back,notes,created_at").eq("institution_id", id).order("created_at"),
    rm ? none : sb.from("inst_progress").select("*").eq("institution_id", id).eq("user_id", uid),
    sb.from("inst_announcements").select("*").eq("institution_id", id).order("created_at", { ascending: false }).limit(30),
    rm ? none : sb.rpc("inst_leaderboard", { inst: id }),
    sb.from("institution_members").select("user_id,display_name,role,joined_at").eq("institution_id", id),
    rm ? none : sb.from("inst_reviews").select("rating,points,created_at").eq("institution_id", id).eq("user_id", uid).gte("created_at", since),
    rm ? none : sb.from("inst_reviews").select("id", { count: "exact", head: true }).eq("institution_id", id).eq("user_id", uid).neq("rating", "goal"),
    rm ? none : sb.from("inst_reviews").select("id", { count: "exact", head: true }).eq("institution_id", id).eq("user_id", uid).eq("rating", "goal")
  ]);
  [decks, cards, prog, ann, board, members, recent].forEach(check);
  const t0 = startToday();
  const todays = (recent.data || []).filter(r => new Date(r.created_at) >= t0);
  S.d = {
    decks: decks.data || [], cards: cards.data || [],
    progress: Object.fromEntries((prog.data || []).map(p => [p.card_id, p])),
    ann: ann.data || [], board: board.data || [], members: members.data || [],
    today: todays.filter(r => r.rating !== "goal").length,
    goalToday: todays.some(r => r.rating === "goal"),
    totalReviews: total.count || 0, goals: goals.count || 0, dash: null
  };
}
async function refresh(full = true) {
  if (!S.user) return;
  S.loading = true; S.err = "";
  if (full) render();
  try {
    await loadList();
    if (S.cur) { localStorage.setItem("ffl_sch_cur", S.cur); await loadInst(); }
  } catch (e) {
    S.err = /institution|relation|PGRST20/i.test((e.message || "") + (e.code || ""))
      ? "Schools isn't set up in the database yet. Run supabase/schools.sql in the Supabase SQL Editor."
      : (e.message || String(e));
  }
  S.loading = false;
  render();
  updateNotifications();
}

/* ---------- derived ---------- */
function myRow() { return (S.d && S.d.board.find(r => r.user_id === me())) || { points_total: 0, points_week: 0, streak: 0, reviews_week: 0 }; }
function myRank(key = "points_week") {
  if (!S.d) return null;
  const sorted = [...S.d.board].sort((a, b) => b[key] - a[key]);
  const i = sorted.findIndex(r => r.user_id === me());
  return i < 0 ? null : i + 1;
}
function deckStats(deckId) {
  const cs = S.d.cards.filter(c => !deckId || c.deck_id === deckId);
  let due = 0, fresh = 0, mastered = 0, started = 0;
  const now = Date.now();
  cs.forEach(c => {
    const p = S.d.progress[c.id];
    if (!p) { fresh++; return; }
    started++;
    if (p.done) mastered++;
    else if (p.due_at && new Date(p.due_at).getTime() <= now) due++;
  });
  return { total: cs.length, due, fresh, mastered, started, pct: cs.length ? Math.round(mastered / cs.length * 100) : 0 };
}
function queueFor(deckId, extraNew = 0) {
  const inst = curM().inst, now = Date.now();
  const cs = S.d.cards.filter(c => !deckId || c.deck_id === deckId);
  const due = cs.filter(c => { const p = S.d.progress[c.id]; return p && !p.done && p.due_at && new Date(p.due_at).getTime() <= now; })
    .sort((a, b) => new Date(S.d.progress[a.id].due_at) - new Date(S.d.progress[b.id].due_at));
  const fresh = cs.filter(c => !S.d.progress[c.id]);
  const room = Math.max(0, inst.daily_goal - S.d.today - due.length) + extraNew;
  return [...due, ...fresh.slice(0, room)];
}
function badgesFor() {
  const r = myRow(), mastered = Object.values(S.d.progress).filter(p => p.done).length, rank = myRank();
  return [
    ["First steps", "Review your first class card", S.d.totalReviews >= 1, "sparkle"],
    ["On fire", "3-day streak", r.streak >= 3, "flame"],
    ["Week warrior", "7-day streak", r.streak >= 7, "flame"],
    ["Goal getter", "Hit your daily goal", S.d.goals >= 1, "target"],
    ["Centurion", "100 reviews", S.d.totalReviews >= 100, "chart"],
    ["Master mind", "Master 25 cards", mastered >= 25, "trophy"],
    ["Podium", "Top 3 this week", rank && rank <= 3 && r.points_week > 0, "crown"]
  ];
}

/* ================================================================
   Rendering
   ================================================================ */
function render() {
  const el = root(); if (!el) return;
  if (Study() && Study().active()) return Study().renderSession();
  if (S.session) return renderSession();
  if (!S.user) { el.innerHTML = ""; return; }
  if (S.loading && !S.d && !S.list.length) {
    el.innerHTML = `<div class="skeleton" style="height:180px;border-radius:24px;margin-bottom:14px"></div><div class="skeleton sk-item"></div><div class="skeleton sk-item"></div>`;
    return;
  }
  if (S.err) { el.innerHTML = `<div class="empty"><h3>Schools is almost ready</h3>${esc(S.err)}</div>`; return; }
  if (!S.list.length || S.tab === "new") return renderOnboarding();
  renderSpace();
}

/* ---------- onboarding: register or join ---------- */
function renderOnboarding() {
  const hasAny = S.list.length > 0;
  root().innerHTML = `
  ${hasAny ? `<button class="link sch-back" data-sa="tab" data-t="home">${ic("left")} Back to ${esc(curM().inst.name)}</button>` : ""}
  <div class="sch-hero glass gb">
    <div class="sch-hero-art" aria-hidden="true">
      <div class="orbit o1"></div><div class="orbit o2"></div>
      <div class="cap">${ic("school")}</div>
      <span class="sat s1">${ic("trophy")}</span><span class="sat s2">${ic("users")}</span><span class="sat s3">${ic("bell")}</span>
    </div>
    <div class="sch-hero-copy">
      <div class="pill">${ic("sparkle")} Schools</div>
      <h2>Bring your <span class="gtext">institution</span> to Flashcards for Life</h2>
      <p class="muted">Shared class decks, points and levels, leaderboards, a teacher dashboard, and spaced-repetition reminders your institution controls. Separate from your personal cards.</p>
      <div class="sch-chips">
        <span>${ic("cards")} Class decks</span><span>${ic("trophy")} Points and levels</span><span>${ic("crown")} Leaderboards</span>
        <span>${ic("chart")} Teacher dashboard</span><span>${ic("bell")} Reminder rules</span>
      </div>
    </div>
  </div>
  <div class="sch-two">
    <form class="sch-card glass" id="schCreate" autocomplete="off">
      <div class="sch-card-ic">${ic("school")}</div>
      <h3>Register your institution</h3>
      <p class="muted small">You become the admin. Invite people with a join code.</p>
      <label class="fld"><span>Institution name</span><input type="text" id="scName" maxlength="120" placeholder="e.g. Oak Grove Capital" required></label>
      <label class="fld"><span>Type</span><select id="scKind">${Object.entries(KINDS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></label>
      <label class="fld"><span>Your name in this institution</span><input type="text" id="scMe" maxlength="60" value="${esc(defaultName())}"></label>
      <div class="fld"><span>Brand color</span><div class="swatches" id="scColors">${COLORS.map((c, i) => `<button type="button" class="sw-c ${i ? "" : "on"}" data-c="${c}" style="--c:${c}" aria-label="${c}"></button>`).join("")}</div></div>
      <button class="btn btn-primary btn-block" type="submit"><span class="btn-label">${ic("plus")} Register</span><span class="spinner"></span></button>
    </form>
    <form class="sch-card glass" id="schJoin" autocomplete="off">
      <div class="sch-card-ic alt">${ic("users")}</div>
      <h3>Join with a code</h3>
      <p class="muted small">Ask your teacher or admin for the 6-character code.</p>
      <label class="fld"><span>Join code</span><input type="text" id="sjCode" class="code-input" maxlength="6" placeholder="ABC123" value="${esc(S.joinPrefill)}" autocapitalize="characters" spellcheck="false"></label>
      <label class="fld"><span>Your name</span><input type="text" id="sjMe" maxlength="60" value="${esc(defaultName())}"></label>
      <button class="btn btn-primary btn-block" type="submit"><span class="btn-label">${ic("arrowRight")} Join</span><span class="spinner"></span></button>
    </form>
  </div>`;
  F.hydrateIcons(root());
  $$("#scColors .sw-c").forEach(b => b.onclick = () => { $$("#scColors .sw-c").forEach(x => x.classList.toggle("on", x === b)); });
  $("#sjCode").addEventListener("input", e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""); });
  $("#schCreate").onsubmit = async e => {
    e.preventDefault();
    const name = $("#scName").value.trim();
    if (name.length < 2) return toast("Enter the institution name", "err");
    const btn = e.target.querySelector("button[type=submit]"); setBusy(btn, true);
    try {
      const id = check(await sb.rpc("create_institution", {
        p_name: name, p_kind: $("#scKind").value, p_color: ($("#scColors .on") || {}).dataset.c || COLORS[0],
        p_timezone: F.TZ, p_display_name: $("#scMe").value.trim() || defaultName()
      }));
      S.cur = id; S.tab = "settings";
      await refresh(false);
      burst($(".sch-banner"), "#ff6fae");
      toast(`${name} registered. Share your join code to invite people.`);
    } catch (err) { toast(err.message || String(err), "err"); }
    setBusy(btn, false);
  };
  $("#schJoin").onsubmit = async e => {
    e.preventDefault();
    const code = $("#sjCode").value.trim();
    if (code.length !== 6) return toast("Join codes have 6 characters", "err");
    const btn = e.target.querySelector("button[type=submit]"); setBusy(btn, true);
    try {
      const id = check(await sb.rpc("join_institution", { p_code: code, p_display_name: $("#sjMe").value.trim() || defaultName() }));
      S.cur = id; S.tab = "home"; S.joinPrefill = "";
      await refresh(false);
      burst($(".sch-banner"), "#7c6cff");
      toast(`Welcome to ${curM() ? curM().inst.name : "your institution"}`);
    } catch (err) { toast(err.message || String(err), "err"); }
    setBusy(btn, false);
  };
}

/* ---------- institution space ---------- */
const TABS = [["home", "Home", "sparkle"], ["decks", "Class decks", "cards"], ["board", "Leaderboard", "crown"], ["news", "Announcements", "megaphone"], ["dash", "Dashboard", "chart", "staff"], ["settings", "Settings", "gear"]];
function renderSpace() {
  const m = curM(), inst = m.inst;
  if (S.tab === "dash" && !isStaff()) S.tab = "home";
  if (S.tab === "board" && research()) S.tab = "home";
  const unread = S.d ? S.d.ann.filter(a => new Date(a.created_at) > new Date(localStorage.getItem(`ffl_ann_${inst.id}`) || 0)).length : 0;
  root().innerHTML = `
  <div class="sch-banner" style="--ic:${esc(inst.color)}">
    <div class="sch-crest">${esc(initials(inst.name))}</div>
    <div class="sch-info">
      <div class="sch-kind">${esc(KINDS[inst.kind] || "Organization")} · ${S.d ? S.d.members.length + (S.d.members.length === 1 ? " member" : " members") : "..."} · <span class="role-chip r-${m.role}">${m.role}</span>${inst.research_mode ? ` · <span class="role-chip">Study course</span>` : ""}</div>
      <h2>${esc(inst.name)}</h2>
      ${inst.motto ? `<p>${esc(inst.motto)}</p>` : ""}
    </div>
    <div class="sch-switch">
      ${S.list.length > 1 ? `<select id="schPick" aria-label="Switch institution">${S.list.map(x => `<option value="${x.inst.id}" ${x.inst.id === S.cur ? "selected" : ""}>${esc(x.inst.name)}</option>`).join("")}</select>` : ""}
      <button class="btn btn-ghost btn-sm" data-sa="tab" data-t="new">${ic("plus")} Join or register</button>
    </div>
  </div>
  <div class="sch-tabs" role="tablist">
    ${TABS.filter(t => (t[3] !== "staff" || isStaff()) && !(inst.research_mode && t[0] === "board")).map(([k, label, i]) => `<button class="sch-tab ${S.tab === k ? "on" : ""}" data-sa="tab" data-t="${k}">${ic(i)}<span>${label}</span>${k === "news" && unread ? `<b class="tab-dot">${unread}</b>` : ""}</button>`).join("")}
  </div>
  <div id="schTab" class="sch-tab-body"></div>`;
  const pick = $("#schPick");
  if (pick) pick.onchange = () => { S.cur = pick.value; S.tab = "home"; S.d = null; if (Study()) Study().reset(); refresh(); };
  if (!S.d) { $("#schTab").innerHTML = `<div class="skeleton sk-item"></div><div class="skeleton sk-item"></div>`; return; }
  const tabs = research() && Study() ? { home: Study().home, decks: tabDecks, news: tabNews, dash: Study().staff, settings: tabSettings }
    : { home: tabHome, decks: tabDecks, board: tabBoard, news: tabNews, dash: tabDash, settings: tabSettings };
  (tabs[S.tab] || tabs.home)();
  F.hydrateIcons(root());
}

/* ---------- Home ---------- */
function ring(val, max, size = 132, stroke = 12) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, pct = Math.min(1, max ? val / max : 0);
  return `<svg class="ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">
    <defs><linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7c6cff"/><stop offset=".55" stop-color="#b46cff"/><stop offset="1" stop-color="#ff6fae"/></linearGradient></defs>
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--panel3)" stroke-width="${stroke}"/>
    <circle class="ring-fg" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="url(#ringGrad)" stroke-width="${stroke}" stroke-linecap="round"
      stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${c.toFixed(1)}" style="--off:${(c * (1 - pct)).toFixed(1)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
  </svg>`;
}
function tabHome() {
  const inst = curM().inst, r = myRow(), lv = levelOf(r.points_total), rank = myRank();
  const st = deckStats(), q = queueFor(null);
  const dueNow = st.due, goal = inst.daily_goal, done = S.d.today;
  const latest = S.d.ann[0];
  const badges = badgesFor();
  $("#schTab").innerHTML = `
  <div class="sh-grid">
    <div class="sh-me glass gb">
      <div class="sh-me-top">
        <div class="lvl-badge l${lv.i}"><b>${lv.i + 1}</b></div>
        <div style="min-width:0">
          <div class="muted small">Level ${lv.i + 1}</div>
          <div class="sh-level">${lv.name}</div>
          <div class="lvl-bar"><span style="--w:${Math.round(lv.pct * 100)}%"></span></div>
          <div class="muted small">${lv.next ? `${(lv.next - r.points_total).toLocaleString()} points to ${lv.nextName}` : "Top level reached"}</div>
        </div>
      </div>
      <div class="sh-stats">
        <div><b data-n="${r.points_total}">${r.points_total.toLocaleString()}</b><span>Total points</span></div>
        <div><b>${r.points_week.toLocaleString()}</b><span>This week</span></div>
        <div><b class="flame">${ic("flame")}${r.streak}</b><span>Day streak</span></div>
        <div><b>${rank ? "#" + rank : "-"}</b><span>Weekly rank</span></div>
      </div>
    </div>
    <div class="sh-goal glass">
      <div class="ring-wrap">${ring(done, goal)}<div class="ring-txt"><b>${done}</b><span>of ${goal}</span></div></div>
      <div class="sh-goal-copy">
        <h3>${done >= goal ? "Daily goal reached" : "Today's goal"}</h3>
        <p class="muted small">${S.d.goalToday ? `Bonus earned: +${POINTS.goal} points.` : `Review ${goal} class cards today for a +${POINTS.goal} bonus.`}</p>
        ${q.length ? `<button class="btn btn-primary" data-sa="study">${ic("play")} Start class review (${q.length})</button>`
          : st.total ? `<div class="all-done">${ic("check")} All caught up</div>${st.fresh ? `<button class="link" data-sa="study-more">Learn 10 more new cards</button>` : ""}`
          : `<div class="muted small">No class cards yet.${isStaff() ? " Create a deck in Class decks." : ""}</div>`}
        ${dueNow ? `<div class="muted small">${dueNow} due for review now</div>` : ""}
      </div>
    </div>
  </div>
  <div class="sh-row">
    <div class="glass sh-panel">
      <div class="sh-panel-h"><h3>${ic("trophy")} Badges</h3><span class="muted small">${badges.filter(b => b[2]).length} of ${badges.length}</span></div>
      <div class="badges">${badges.map(([n, d, ok, i], k) => `<div class="bdg ${ok ? "on" : ""}" style="--i:${k}" title="${esc(d)}"><span class="bdg-ic">${ic(i)}</span><b>${n}</b><em>${d}</em></div>`).join("")}</div>
    </div>
    <div class="glass sh-panel">
      <div class="sh-panel-h"><h3>${ic("megaphone")} Latest announcement</h3>${S.d.ann.length ? `<button class="link small" data-sa="tab" data-t="news">See all</button>` : ""}</div>
      ${latest ? `<div class="ann-mini"><b>${esc(latest.title)}</b><p>${esc(latest.body).slice(0, 220)}${latest.body.length > 220 ? "..." : ""}</p><span class="muted small">${ago(latest.created_at)}</span></div>`
        : `<p class="muted small">No announcements yet.</p>`}
    </div>
  </div>
  ${S.d.decks.length ? `<div class="glass sh-panel"><div class="sh-panel-h"><h3>${ic("cards")} Your class decks</h3><button class="link small" data-sa="tab" data-t="decks">All decks</button></div>
    ${S.d.decks.slice(0, 4).map(dk => { const s = deckStats(dk.id); return `<div class="mini-deck" style="--dc:${esc(dk.color)}"><span class="md-dot"></span><b>${esc(dk.title)}</b><span class="muted small">${s.pct}% mastered</span><div class="pbar"><span style="--w:${s.pct}%"></span></div></div>`; }).join("")}</div>` : ""}`;
  requestAnimationFrame(() => $$("#schTab .ring-fg").forEach(c => c.style.strokeDashoffset = c.style.getPropertyValue("--off")));
}

/* ---------- Class decks ---------- */
function tabDecks() {
  if (S.editDeck && isStaff()) return deckEditor();
  const staff = isStaff();
  $("#schTab").innerHTML = `
  ${staff ? `<details class="glass sch-new" ${S.d.decks.length ? "" : "open"}>
    <summary>${ic("plus")} New class deck</summary>
    <form id="ndForm" class="nd-form" autocomplete="off">
      <label class="fld"><span>Title</span><input type="text" id="ndTitle" maxlength="120" placeholder="e.g. AI infrastructure, week 1" required></label>
      <label class="fld"><span>Due date (optional)</span><input type="date" id="ndDue"></label>
      <label class="fld nd-wide"><span>Description</span><input type="text" id="ndDesc" maxlength="500" placeholder="What is this deck about?"></label>
      <div class="fld"><span>Color</span><div class="swatches" id="ndColors">${COLORS.map((c, i) => `<button type="button" class="sw-c ${i ? "" : "on"}" data-c="${c}" style="--c:${c}"></button>`).join("")}</div></div>
      <button class="btn btn-primary" type="submit"><span class="btn-label">Create deck</span><span class="spinner"></span></button>
    </form>
  </details>` : ""}
  ${S.d.decks.length ? `<div class="deck-grid">${S.d.decks.map((dk, i) => {
    const s = deckStats(dk.id), dueSoon = dk.due_date ? F.daysUntil(dk.due_date + "T00:00:00") : null;
    return `<div class="dk-card glass" style="--dc:${esc(dk.color)};--i:${i}" data-tilt>
      <div class="dk-stripe"></div>
      <div class="dk-head"><h3>${esc(dk.title)}</h3>${dk.due_date ? `<span class="dk-due ${dueSoon !== null && dueSoon <= 2 ? "soon" : ""}">${ic("calendar")} ${dueSoon < 0 ? "Past due" : dueSoon === 0 ? "Due today" : "Due " + F.fmtDate(dk.due_date + "T00:00:00")}</span>` : ""}</div>
      ${dk.description ? `<p class="muted small">${esc(dk.description)}</p>` : ""}
      ${research() ? `<div class="dk-meta"><span>${s.total} cards</span></div>` : `<div class="dk-meta"><span>${s.total} cards</span><span>${s.started} started</span><span>${s.due} due</span></div>
      <div class="pbar big"><span style="--w:${s.pct}%"></span></div>`}
      <div class="dk-foot"><span class="muted small">${research() ? "Study any time" : s.pct + "% mastered"}</span>
        <div class="dk-btns">
          ${staff ? `<button class="btn btn-ghost btn-sm" data-sa="edit-deck" data-id="${dk.id}">${ic("edit")} Cards</button>` : ""}
          <button class="btn btn-primary btn-sm" data-sa="study" data-deck="${dk.id}" ${s.total ? "" : "disabled"}>${ic("play")} Study</button>
        </div></div>
    </div>`; }).join("")}</div>`
    : `<div class="empty"><div class="big">${ic("cards")}</div><h3>No class decks yet</h3>${staff ? "Create the first deck above." : "Your teachers haven't added any decks yet."}</div>`}`;
  if (staff) {
    $$("#ndColors .sw-c").forEach(b => b.onclick = () => $$("#ndColors .sw-c").forEach(x => x.classList.toggle("on", x === b)));
    $("#ndForm").onsubmit = async e => {
      e.preventDefault();
      const btn = e.target.querySelector("button[type=submit]"); setBusy(btn, true);
      try {
        const row = check(await sb.from("inst_decks").insert({
          institution_id: S.cur, title: $("#ndTitle").value.trim(), description: $("#ndDesc").value.trim(),
          color: ($("#ndColors .on") || {}).dataset.c || COLORS[0], due_date: $("#ndDue").value || null
        }).select().single());
        S.d.decks.push(row); S.editDeck = row.id;
        toast("Deck created. Add some cards.");
        renderSpace();
      } catch (err) { toast(err.message || String(err), "err"); }
      setBusy(btn, false);
    };
  }
}
function deckEditor() {
  const dk = S.d.decks.find(d => d.id === S.editDeck);
  if (!dk) { S.editDeck = null; return tabDecks(); }
  const cs = S.d.cards.filter(c => c.deck_id === dk.id);
  $("#schTab").innerHTML = `
  <button class="link sch-back" data-sa="close-deck">${ic("left")} All decks</button>
  <div class="glass de-head" style="--dc:${esc(dk.color)}">
    <div><h3>${esc(dk.title)}</h3><p class="muted small">${cs.length} cards${dk.due_date ? " · due " + F.fmtDate(dk.due_date + "T00:00:00") : ""}</p></div>
    <button class="btn btn-danger btn-sm" data-sa="del-deck" data-id="${dk.id}">${ic("trash")} Delete deck</button>
  </div>
  <div class="de-grid">
    <form class="glass de-form" id="ncForm" autocomplete="off">
      <h4>Add a card</h4>
      <label class="fld"><span>Front</span><textarea id="ncFront" rows="2" placeholder="Word or question"></textarea></label>
      <label class="fld"><span>Back</span><textarea id="ncBack" rows="3" placeholder="Meaning or answer"></textarea></label>
      <label class="fld"><span>Notes (optional)</span><textarea id="ncNotes" rows="2" placeholder="Why it matters, example..."></textarea></label>
      <button class="btn btn-primary btn-block" type="submit"><span class="btn-label">${ic("plus")} Add card</span><span class="spinner"></span></button>
    </form>
    <form class="glass de-form" id="bulkForm" autocomplete="off">
      <h4>Bulk add</h4>
      <p class="muted small">One card per line: <code>front | back | notes</code> (notes optional).</p>
      <textarea id="bulkTxt" rows="8" placeholder="HBM4 | Next-generation high-bandwidth memory used by Rubin&#10;Capitulation | When investors finally give up and sell heavily"></textarea>
      <button class="btn btn-ghost btn-block" type="submit"><span class="btn-label">${ic("upload")} Add all</span><span class="spinner"></span></button>
    </form>
  </div>
  <div class="glass de-list">
    ${cs.length ? cs.map(c => `<div class="de-card"><div><b>${esc(c.front)}</b><p>${esc(c.back)}</p></div><button class="icon-btn" data-sa="del-card" data-id="${c.id}" aria-label="Delete card">${ic("trash")}</button></div>`).join("")
      : `<p class="muted small" style="padding:6px 4px">No cards yet.</p>`}
  </div>`;
  const addCards = async rows => {
    const ins = check(await sb.from("inst_cards").insert(rows.map(r => ({ deck_id: dk.id, institution_id: S.cur, ...r }))).select("id,deck_id,front,back,notes,created_at"));
    S.d.cards.push(...ins);
    return ins.length;
  };
  $("#ncForm").onsubmit = async e => {
    e.preventDefault();
    const front = $("#ncFront").value.trim(), back = $("#ncBack").value.trim();
    if (!front || !back) return toast("Add both a front and a back", "err");
    const btn = e.target.querySelector("button[type=submit]"); setBusy(btn, true);
    try { await addCards([{ front, back, notes: $("#ncNotes").value.trim() }]); toast("Card added"); deckEditor(); F.hydrateIcons(root()); $("#ncFront").focus(); }
    catch (err) { toast(err.message || String(err), "err"); setBusy(btn, false); }
  };
  $("#bulkForm").onsubmit = async e => {
    e.preventDefault();
    const rows = $("#bulkTxt").value.split("\n").map(l => l.split("|").map(x => x.trim())).filter(p => p[0] && p[1])
      .map(([front, back, notes]) => ({ front, back, notes: notes || "" }));
    if (!rows.length) return toast("No lines in the form front | back", "err");
    const btn = e.target.querySelector("button[type=submit]"); setBusy(btn, true);
    try { const n = await addCards(rows); toast(`${n} cards added`); deckEditor(); F.hydrateIcons(root()); }
    catch (err) { toast(err.message || String(err), "err"); setBusy(btn, false); }
  };
}

/* ---------- Leaderboard ---------- */
function tabBoard() {
  const inst = curM().inst;
  const key = S.board === "week" ? "points_week" : "points_total";
  const rows = [...S.d.board].sort((a, b) => b[key] - a[key] || b.points_total - a.points_total);
  const hidden = !inst.leaderboard_on && !isStaff();
  const top = rows.slice(0, 3), rest = rows.slice(3);
  const pod = [top[1], top[0], top[2]];
  $("#schTab").innerHTML = `
  <div class="lb-head">
    <div class="seg lb-seg" data-i="${S.board === "week" ? 0 : 1}" style="grid-template-columns:repeat(2,1fr)">
      <span class="seg-ind" style="width:calc((100% - 8px) / 2)"></span>
      <button class="${S.board === "week" ? "on" : ""}" data-sa="board" data-b="week">This week</button>
      <button class="${S.board === "all" ? "on" : ""}" data-sa="board" data-b="all">All time</button>
    </div>
    <span class="muted small">Easy +${POINTS.easy} · Good +${POINTS.good} · Hard +${POINTS.hard} · Again +${POINTS.again} · Daily goal +${POINTS.goal}</span>
  </div>
  ${hidden ? `<div class="empty"><h3>Leaderboard is private</h3>Your institution keeps rankings visible to teachers only. You have ${myRow()[key].toLocaleString()} points.</div>` : `
  <div class="podium">
    ${pod.map((r, k) => r ? `<div class="pod p${[2, 1, 3][k]} ${r.user_id === me() ? "me" : ""}" style="--i:${k}">
        ${[2, 1, 3][k] === 1 ? `<span class="pod-crown">${ic("crown")}</span>` : ""}
        <div class="pod-av">${esc(initials(r.display_name))}</div>
        <b class="pod-name">${esc(r.display_name || "Member")}</b>
        <span class="pod-pts">${r[key].toLocaleString()} pts</span>
        <div class="pod-step"><span>${[2, 1, 3][k]}</span></div>
      </div>` : `<div class="pod empty-pod"></div>`).join("")}
  </div>
  <div class="glass lb-list">
    ${rest.map((r, i) => `<div class="lb-row ${r.user_id === me() ? "me" : ""}" style="--i:${i}">
        <span class="lb-rank">${i + 4}</span><div class="lb-av">${esc(initials(r.display_name))}</div>
        <div class="lb-name"><b>${esc(r.display_name || "Member")}</b><span class="muted small">${levelOf(r.points_total).name} · ${r.reviews_week} reviews this week</span></div>
        <span class="lb-streak">${ic("flame")}${r.streak}</span><b class="lb-pts">${r[key].toLocaleString()}</b>
      </div>`).join("") || `<p class="muted small" style="padding:10px">Everyone is on the podium. Invite more members!</p>`}
  </div>`}`;
}

/* ---------- Announcements ---------- */
function tabNews() {
  const names = Object.fromEntries(S.d.members.map(m => [m.user_id, m.display_name || "Staff"]));
  localStorage.setItem(`ffl_ann_${S.cur}`, new Date().toISOString());
  updateNotifications();
  $("#schTab").innerHTML = `
  ${isStaff() ? `<form class="glass ann-form" id="annForm" autocomplete="off">
    <h4>${ic("megaphone")} Post an announcement</h4>
    <input type="text" id="annTitle" maxlength="140" placeholder="Title, e.g. Quiz on Friday">
    <textarea id="annBody" rows="3" maxlength="2000" placeholder="Details for your members"></textarea>
    <div class="ann-actions"><button class="btn btn-primary" type="submit"><span class="btn-label">Post</span><span class="spinner"></span></button></div>
  </form>` : ""}
  ${S.d.ann.length ? S.d.ann.map((a, i) => `<div class="ann glass" style="--i:${i}">
      <div class="ann-av">${esc(initials(names[a.author] || "S"))}</div>
      <div class="ann-body"><div class="ann-top"><b>${esc(a.title)}</b><span class="muted small">${esc(names[a.author] || "Staff")} · ${ago(a.created_at)}</span></div>
      ${a.body ? `<p>${esc(a.body)}</p>` : ""}</div>
      ${isStaff() ? `<button class="icon-btn" data-sa="del-ann" data-id="${a.id}" aria-label="Delete">${ic("trash")}</button>` : ""}
    </div>`).join("") : `<div class="empty"><div class="big">${ic("megaphone")}</div><h3>No announcements yet</h3>${isStaff() ? "Post the first one above." : "News from your teachers will appear here."}</div>`}`;
  if (isStaff()) $("#annForm").onsubmit = async e => {
    e.preventDefault();
    const title = $("#annTitle").value.trim();
    if (!title) return toast("Add a title", "err");
    const btn = e.target.querySelector("button[type=submit]"); setBusy(btn, true);
    try {
      const row = check(await sb.from("inst_announcements").insert({ institution_id: S.cur, title, body: $("#annBody").value.trim() }).select().single());
      S.d.ann.unshift(row); toast("Announcement posted"); renderSpace();
    } catch (err) { toast(err.message || String(err), "err"); setBusy(btn, false); }
  };
}

/* ---------- Dashboard (teachers and admins) ---------- */
async function tabDash() {
  const box = $("#schTab");
  if (!S.d.dash) {
    box.innerHTML = `<div class="skeleton" style="height:110px;border-radius:18px;margin-bottom:12px"></div><div class="skeleton" style="height:240px;border-radius:18px"></div>`;
    try { S.d.dash = check(await sb.rpc("inst_dashboard", { inst: S.cur })); }
    catch (err) { box.innerHTML = `<div class="empty">${esc(err.message || String(err))}</div>`; return; }
    if (S.tab !== "dash") return;
  }
  const D = S.d.dash, k = D.kpis;
  const sorted = [...D.members].sort((a, b) => {
    const x = a[S.sort], y = b[S.sort];
    if (S.sort === "display_name") return String(x).localeCompare(String(y));
    if (S.sort === "last_active") return new Date(y || 0) - new Date(x || 0);
    return (y || 0) - (x || 0);
  });
  const atRisk = D.members.filter(m => m.role === "student" && (m.overdue >= 10 || !m.last_active || Date.now() - new Date(m.last_active) > 7 * 864e5));
  const maxR = Math.max(1, ...D.activity.map(a => a.reviews));
  const col = (key, label) => `<th><button data-sa="sort" data-k="${key}" class="${S.sort === key ? "on" : ""}">${label}</button></th>`;
  box.innerHTML = `
  <div class="kpis">
    ${[["users", "Members", k.members, `${k.students} students`], ["flame", "Active this week", k.active_7d, `${k.members ? Math.round(k.active_7d / k.members * 100) : 0}% of members`],
       ["chart", "Reviews this week", (k.reviews_7d || 0).toLocaleString(), `${k.reviews_today} today`], ["target", "Accuracy", k.accuracy_7d === null ? "-" : k.accuracy_7d + "%", "Good or Easy answers"]]
      .map(([i, l, v, s], n) => `<div class="kpi glass gb" style="--i:${n}"><span class="kpi-ic">${ic(i)}</span><b>${v}</b><span>${l}</span><em>${s}</em></div>`).join("")}
  </div>
  <div class="dash-grid">
    <div class="glass dash-panel">
      <div class="sh-panel-h"><h3>Reviews per day</h3><span class="muted small">Last 14 days</span></div>
      <div class="bars">${D.activity.map((a, i) => `<div class="bar-col" style="--i:${i}" data-tip="${esc(F.fmtDate(a.day + "T00:00:00", { weekday: "short", month: "short", day: "numeric" }))}: ${a.reviews} reviews, ${a.active} active">
          <span class="bar-v">${a.reviews || ""}</span><div class="bar" style="--h:${Math.round(a.reviews / maxR * 100)}%"></div><span class="bar-x">${new Date(a.day + "T00:00:00").getDate()}</span></div>`).join("")}</div>
    </div>
    <div class="glass dash-panel">
      <div class="sh-panel-h"><h3>Needs attention</h3><span class="muted small">${atRisk.length}</span></div>
      ${atRisk.length ? atRisk.slice(0, 6).map(m => `<div class="risk"><div class="lb-av">${esc(initials(m.display_name))}</div><div><b>${esc(m.display_name || "Member")}</b>
          <span class="muted small">${m.overdue >= 10 ? m.overdue + " overdue cards" : ""}${m.overdue >= 10 && (!m.last_active || Date.now() - new Date(m.last_active) > 7 * 864e5) ? " · " : ""}${!m.last_active ? "Never studied" : Date.now() - new Date(m.last_active) > 7 * 864e5 ? "Inactive " + ago(m.last_active) : ""}</span></div></div>`).join("")
        : `<p class="muted small">Everyone is on track.</p>`}
    </div>
  </div>
  <div class="glass dash-panel">
    <div class="sh-panel-h"><h3>Class decks</h3></div>
    ${D.decks.length ? D.decks.map(d => { const pct = d.cards && D.members.length ? Math.round(d.mastered / (d.cards * Math.max(1, D.members.length)) * 100) : 0;
      return `<div class="mini-deck" style="--dc:${esc(d.color)}"><span class="md-dot"></span><b>${esc(d.title)}</b><span class="muted small">${d.cards} cards · ${d.learners} learners · ${pct}% mastered</span><div class="pbar"><span style="--w:${pct}%"></span></div></div>`; }).join("")
      : `<p class="muted small">No decks yet.</p>`}
  </div>
  <div class="glass dash-panel">
    <div class="sh-panel-h"><h3>Members</h3><button class="btn btn-ghost btn-sm" data-sa="csv">${ic("download")} Export CSV</button></div>
    <div class="tbl-wrap"><table class="tbl">
      <thead><tr>${col("display_name", "Name")}${col("points_week", "Points (week)")}${col("points_total", "Total")}${col("reviews_week", "Reviews (week)")}${col("mastered", "Mastered")}${col("overdue", "Overdue")}${col("last_active", "Last active")}</tr></thead>
      <tbody>${sorted.map(m => `<tr><td><div class="td-name"><div class="lb-av sm">${esc(initials(m.display_name))}</div><span>${esc(m.display_name || "Member")}</span><span class="role-chip r-${m.role}">${m.role}</span></div></td>
        <td>${m.points_week}</td><td>${m.points_total}</td><td>${m.reviews_week}</td><td>${m.mastered}</td><td class="${m.overdue >= 10 ? "warn" : ""}">${m.overdue}</td><td>${ago(m.last_active)}</td></tr>`).join("")}</tbody>
    </table></div>
  </div>`;
  F.hydrateIcons(box);
  const tip = $("#schTip") || Object.assign(document.body.appendChild(document.createElement("div")), { id: "schTip", className: "viz-tip" });
  $$(".bar-col", box).forEach(b => {
    b.onmousemove = e => { tip.innerHTML = `<b>${esc(b.dataset.tip.split(":")[0])}</b><span>${esc(b.dataset.tip.split(": ")[1])}</span>`; tip.classList.add("show"); tip.style.left = e.clientX + 14 + "px"; tip.style.top = e.clientY - 50 + "px"; };
    b.onmouseleave = () => tip.classList.remove("show");
  });
}

/* ---------- Settings ---------- */
function tabSettings() {
  const m = curM(), inst = m.inst, admin = isAdmin();
  const admins = S.d.members.filter(x => x.role === "admin").length;
  const hours = Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${h === inst.reminder_hour ? "selected" : ""}>${new Date(2000, 0, 1, h).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</option>`).join("");
  $("#schTab").innerHTML = `
  ${admin ? `<div class="glass set-code">
    <div><div class="label">Join code</div><div class="code-big">${inst.join_code.split("").map(ch => `<span>${esc(ch)}</span>`).join("")}</div>
    <p class="muted small">Members enter this code under Schools, or open your invite link.</p></div>
    <div class="code-btns">
      <button class="btn btn-primary btn-sm" data-sa="copy-link">${ic("copy")} Copy invite link</button>
      <button class="btn btn-ghost btn-sm" data-sa="copy-code">${ic("copy")} Copy code</button>
      <button class="btn btn-ghost btn-sm" data-sa="regen">${ic("refresh")} New code</button>
    </div>
  </div>
  <form class="glass rules" id="rulesForm" autocomplete="off">
    <h3>${ic("bell")} Review and reminder rules</h3>
    <p class="muted small">These rules apply to class decks only. Personal flashcards keep their own settings.</p>
    <div class="rules-grid">
      <label class="fld"><span>Review series (days)${inst.research_mode ? " · Fixed by the study" : ""}</span><input type="text" id="rlSteps" value="${esc(inst.default_steps.join(", "))}" ${inst.research_mode ? "disabled" : ""}></label>
      <label class="fld"><span>Daily goal (cards)${inst.research_mode ? " · Off in study courses" : ""}</span><input type="number" id="rlGoal" min="1" max="500" value="${inst.daily_goal}" ${inst.research_mode ? "disabled" : ""}></label>
      <label class="fld"><span>Reminder time</span><select id="rlHour">${hours}</select></label>
      <label class="fld"><span>Max reminders per week: <b id="rlMaxV">${inst.max_reminders_week}</b></span><input type="range" id="rlMax" min="0" max="7" value="${inst.max_reminders_week}"></label>
    </div>
    <div class="presets" ${inst.research_mode ? "hidden" : ""}>${F.PRESETS.map(p => `<button type="button" class="preset" data-steps="${p.steps.join(", ")}">${p.name}<em>${p.steps.join(", ")}</em></button>`).join("")}</div>
    <div class="rules-toggles">
      <label class="toggle-row"><div><b>Email reminders</b><em>Send one email on days members have class cards due</em></div><span class="switch"><input type="checkbox" id="rlOn" ${inst.reminders_on ? "checked" : ""}><span></span></span></label>
      <label class="toggle-row"><div><b>Quiet weekends</b><em>No reminders on Saturday and Sunday</em></div><span class="switch"><input type="checkbox" id="rlQuiet" ${inst.quiet_weekends ? "checked" : ""}><span></span></span></label>
      <label class="toggle-row"><div><b>Leaderboard visible to students</b><em>${inst.research_mode ? "Off in study courses (fixed by the study)" : "Teachers and admins always see it"}</em></div><span class="switch"><input type="checkbox" id="rlBoard" ${inst.leaderboard_on ? "checked" : ""} ${inst.research_mode ? "disabled" : ""}><span></span></span></label>
    </div>
    <h3 style="margin-top:18px">${ic("school")} Branding</h3>
    <div class="rules-grid">
      <label class="fld"><span>Name</span><input type="text" id="brName" maxlength="120" value="${esc(inst.name)}"></label>
      <label class="fld"><span>Motto</span><input type="text" id="brMotto" maxlength="160" value="${esc(inst.motto)}" placeholder="e.g. Patience, discipline, defense"></label>
      <label class="fld"><span>Type</span><select id="brKind">${Object.entries(KINDS).map(([k, v]) => `<option value="${k}" ${k === inst.kind ? "selected" : ""}>${v}</option>`).join("")}</select></label>
      <div class="fld"><span>Color</span><div class="swatches" id="brColors">${COLORS.map(c => `<button type="button" class="sw-c ${c.toLowerCase() === inst.color.toLowerCase() ? "on" : ""}" data-c="${c}" style="--c:${c}"></button>`).join("")}</div></div>
    </div>
    <div class="set-actions"><button class="btn btn-primary" type="submit"><span class="btn-label">Save rules</span><span class="spinner"></span></button></div>
  </form>
  <div class="glass members-box">
    <h3>${ic("users")} Members (${S.d.members.length})</h3>
    ${S.d.members.sort((a, b) => a.display_name.localeCompare(b.display_name)).map(x => `<div class="mem-row">
      <div class="lb-av sm">${esc(initials(x.display_name))}</div><b>${esc(x.display_name || "Member")}${x.user_id === me() ? " (you)" : ""}</b>
      <select data-role="${x.user_id}" ${x.user_id === me() ? "disabled" : ""}>${["student", "teacher", "admin"].map(r => `<option ${r === x.role ? "selected" : ""}>${r}</option>`).join("")}</select>
      ${x.user_id === me() ? "" : `<button class="icon-btn" data-sa="remove" data-id="${x.user_id}" aria-label="Remove member">${ic("x")}</button>`}
    </div>`).join("")}
  </div>` : `<div class="glass rules-ro">
    <h3>${ic("bell")} Your institution's rules</h3>
    <div class="ro-grid">
      <div><b>${inst.research_mode ? "Fixed by the study" : inst.default_steps.join(" · ")}</b><span>Review series</span></div>
      <div><b>${inst.research_mode ? "Off" : inst.daily_goal}</b><span>Daily goal</span></div>
      <div><b>${inst.reminders_on ? new Date(2000, 0, 1, inst.reminder_hour).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "Off"}</b><span>Reminder emails</span></div>
      <div><b>${inst.quiet_weekends ? "Yes" : "No"}</b><span>Quiet weekends</span></div>
    </div>
  </div>`}
  <div class="glass members-box">
    <h3>${ic("user")} You in ${esc(inst.name)}</h3>
    <div class="me-row"><input type="text" id="myInstName" maxlength="60" value="${esc(m.display_name)}" placeholder="Your name"><button class="btn btn-ghost btn-sm" data-sa="save-name">Save name</button></div>
    <div class="danger-row">
      ${m.role === "admin" && admins <= 1 ? `<span class="muted small">You're the only admin. Make someone else an admin before leaving.</span>` : `<button class="btn btn-ghost btn-sm" data-sa="leave">${ic("logout")} Leave institution</button>`}
      ${admin ? `<button class="btn btn-danger btn-sm" data-sa="delete-inst">${ic("trash")} Delete institution</button>` : ""}
    </div>
  </div>`;
  if (research() && Study()) Study().settingsSection();
  if (!admin) return;
  $("#rlMax").oninput = e => { $("#rlMaxV").textContent = e.target.value; };
  $$("#rulesForm .preset").forEach(b => b.onclick = () => { $("#rlSteps").value = b.dataset.steps; });
  $$("#brColors .sw-c").forEach(b => b.onclick = () => $$("#brColors .sw-c").forEach(x => x.classList.toggle("on", x === b)));
  $$("select[data-role]").forEach(sel => sel.onchange = async () => {
    const { error } = await sb.from("institution_members").update({ role: sel.value }).eq("institution_id", S.cur).eq("user_id", sel.dataset.role);
    if (error) return toast(error.message, "err");
    const mm = S.d.members.find(x => x.user_id === sel.dataset.role); if (mm) mm.role = sel.value;
    S.d.dash = null; toast("Role updated");
  });
  $("#rulesForm").onsubmit = async e => {
    e.preventDefault();
    const steps = inst.research_mode ? inst.default_steps : F.parseSteps($("#rlSteps").value);
    if (!steps) return toast("Enter the series as whole days, like 1, 3, 7, 30", "err");
    const patch = {
      default_steps: steps, daily_goal: Math.max(1, Math.min(500, parseInt($("#rlGoal").value, 10) || 20)),
      reminder_hour: +$("#rlHour").value, max_reminders_week: +$("#rlMax").value,
      reminders_on: $("#rlOn").checked, quiet_weekends: $("#rlQuiet").checked, leaderboard_on: $("#rlBoard").checked,
      name: $("#brName").value.trim() || inst.name, motto: $("#brMotto").value.trim(), kind: $("#brKind").value,
      color: ($("#brColors .on") || {}).dataset.c || inst.color, timezone: F.TZ
    };
    if (inst.research_mode) { delete patch.default_steps; delete patch.daily_goal; delete patch.leaderboard_on; delete patch.timezone; }
    const btn = e.target.querySelector("button[type=submit]"); setBusy(btn, true);
    try {
      const row = check(await sb.from("institutions").update(patch).eq("id", S.cur).select().single());
      m.inst = row; toast("Rules saved"); renderSpace();
    } catch (err) { toast(err.message || String(err), "err"); setBusy(btn, false); }
  };
}

/* ================================================================
   Class review session
   ================================================================ */
function nextInst(p, r, steps) {
  const step = p ? Math.min(p.step, steps.length) : 0;
  if (r === "again") return { step: 0, days: 1 };
  if (!p) {
    if (r === "easy") return steps.length > 1 ? { step: 1, days: steps[1] } : { done: true };
    return { step: 0, days: r === "hard" ? Math.max(1, Math.ceil(steps[0] / 2)) : steps[0] };
  }
  if (r === "hard") return { step, days: steps[Math.min(step, steps.length - 1)] };
  const ns = step + (r === "easy" ? 2 : 1);
  return ns >= steps.length ? { done: true } : { step: ns, days: steps[ns] };
}
function startSession(deckId, extraNew = 0) {
  const q = queueFor(deckId || null, extraNew);
  if (!q.length) return toast("Nothing to review right now", "err");
  S.session = { q, i: 0, deckId, revealed: false, earned: 0, lvl: levelOf(myRow().points_total).i };
  render();
  window.scrollTo(0, 0);
}
function renderSession() {
  const ss = S.session, inst = curM().inst;
  if (ss.i >= ss.q.length) return endSession(true);
  const c = ss.q[ss.i], p = S.d.progress[c.id], dk = S.d.decks.find(d => d.id === c.deck_id) || {};
  root().innerHTML = `
  <div class="cr-top">
    <div><div class="muted small">${esc(inst.name)} · ${esc(dk.title || "Class review")}</div><b class="counter">${ss.i + 1} / ${ss.q.length}</b>${p ? "" : ` <span class="new-chip">New</span>`}</div>
    <div class="cr-right"><span class="pts-pill">${ic("trophy")} +${ss.earned}</span><span class="goal-pill">${ic("target")} ${S.d.today}/${inst.daily_goal}</span>
      <button class="btn btn-ghost btn-sm" data-sa="end">${ic("x")} End</button></div>
  </div>
  <div class="progress"><div style="width:${ss.i / ss.q.length * 100}%"></div></div>
  <div class="fc-wrap"><div class="flashcard" id="crCard">
    <div class="face front"><div class="face-top"><span class="type-pill">${esc(dk.title || "Card")}</span></div>
      <div class="face-body"><div class="card-word ${c.front.length > 120 ? "sm" : c.front.length > 30 ? "md" : ""}">${esc(c.front)}</div><div class="hint">Recall the answer, then reveal it</div></div></div>
    <div class="face back"><div class="face-top"><span class="type-pill">Answer</span></div>
      <div class="face-body"><div class="sec"><div class="label">Answer</div><div class="pre">${esc(c.back)}</div></div>
      ${c.notes ? `<div class="sec"><div class="label">Notes</div><div class="ital pre">${esc(c.notes)}</div></div>` : ""}</div></div>
  </div></div>
  <div class="rv-show" ${ss.revealed ? "hidden" : ""}><button class="btn btn-primary btn-lg" data-sa="reveal">Show answer</button></div>
  <div class="rate-row" ${ss.revealed ? "" : "hidden"}>
    ${RATINGS.map(([r, l]) => { const n = nextInst(p, r, inst.default_steps); return `<button class="rate ${r}" data-sa="rate" data-r="${r}"><b>${l}</b><span>${n.done ? "Mastered" : n.days === 1 ? "Tomorrow" : F.shortDays(n.days)} · +${POINTS[r]}</span></button>`; }).join("")}
  </div>
  <div class="kbd-hint hide-mobile"><span><kbd>Space</kbd> reveal</span><span><kbd>1</kbd>-<kbd>4</kbd> rate</span></div>`;
  F.hydrateIcons(root());
  if (ss.revealed) $("#crCard").classList.add("flipped");
  $("#crCard").onclick = () => { if (!ss.revealed) reveal(); else $("#crCard").classList.toggle("flipped"); };
}
function reveal() {
  if (!S.session) return;
  S.session.revealed = true;
  $("#crCard").classList.add("flipped");
  $(".rv-show", root()).hidden = true;
  $(".rate-row", root()).hidden = false;
}
function floatPoints(btn, n) {
  if (!btn || F.reduceMotion) return;
  const r = btn.getBoundingClientRect(), el = document.createElement("div");
  el.className = "float-pts"; el.textContent = n ? `+${n}` : "+0";
  el.style.left = r.left + r.width / 2 + "px"; el.style.top = r.top + "px";
  document.body.appendChild(el); el.addEventListener("animationend", () => el.remove());
}
async function rate(r, btn) {
  const ss = S.session; if (!ss || !ss.revealed) return;
  const inst = curM().inst, c = ss.q[ss.i], p = S.d.progress[c.id];
  const n = nextInst(p, r, inst.default_steps);
  const due = n.done ? null : F.addDaysIso(n.days);
  ss.i++; ss.revealed = false;
  try {
    const rev = check(await sb.from("inst_reviews").insert({ institution_id: S.cur, card_id: c.id, rating: r }).select("points").single());
    const row = { user_id: me(), card_id: c.id, institution_id: S.cur, step: n.done ? inst.default_steps.length : n.step, done: !!n.done, due_at: due, reviews: (p ? p.reviews : 0) + 1, last_review_at: new Date().toISOString() };
    check(await sb.from("inst_progress").upsert(row, { onConflict: "user_id,card_id" }));
    S.d.progress[c.id] = row;
    S.d.today++; S.d.totalReviews++;
    ss.earned += rev.points;
    const mr = myRow(); mr.points_total += rev.points; mr.points_week += rev.points;
    floatPoints(btn, rev.points);
    if (r === "good" || r === "easy") burst(btn, r === "easy" ? "#4aa8ff" : "#2ecc71");
    if (S.d.today >= inst.daily_goal && !S.d.goalToday) {
      const g = await sb.from("inst_reviews").insert({ institution_id: S.cur, rating: "goal" }).select("points").single();
      if (!g.error) {
        S.d.goalToday = true; S.d.goals++; ss.earned += g.data.points; mr.points_total += g.data.points; mr.points_week += g.data.points;
        toast(`Daily goal reached! +${g.data.points} bonus points`);
        burst($(".goal-pill") || btn, "#ffb547"); setTimeout(() => burst($(".pts-pill") || btn, "#ff6fae"), 200);
      }
    }
    const lv = levelOf(mr.points_total);
    if (lv.i > ss.lvl) { ss.lvl = lv.i; setTimeout(() => toast(`Level up! You're now a ${lv.name}`), 600); }
  } catch (err) { toast("Couldn't save: " + (err.message || err), "err"); }
  renderSession();
}
async function endSession(finished) {
  const ss = S.session; S.session = null;
  if (finished && ss) toast(`Class review done · +${ss.earned} points`);
  S.tab = "home";
  render();
  refresh(false);
}

/* ================================================================
   Notifications (bell)
   ================================================================ */
let notes = [];
async function updateNotifications() {
  if (!S.user) return;
  const items = [];
  const pd = F.personalDue();
  if (pd) items.push({ k: "personal", ic: "calendar", t: `${pd} personal card${pd === 1 ? "" : "s"} ready for review`, s: "Your spaced-repetition review", go: () => F.showView("review") });
  let classDue = 0;
  try {
    await Promise.all(S.list.map(async m => {
      const seen = localStorage.getItem(`ffl_ann_${m.inst.id}`) || new Date(Date.now() - 14 * 864e5).toISOString();
      const rm = m.inst.research_mode && Study();
      const [dueR, annR] = await Promise.all([
        rm ? Study().dueCount(m.inst.id).then(count => ({ count })) : sb.from("inst_progress").select("card_id", { count: "exact", head: true }).eq("institution_id", m.inst.id).eq("user_id", me()).eq("done", false).lte("due_at", new Date().toISOString()),
        sb.from("inst_announcements").select("id,title,created_at").eq("institution_id", m.inst.id).gt("created_at", seen).order("created_at", { ascending: false }).limit(5)
      ]);
      const n = dueR.count || 0; classDue += n;
      if (n) items.push({ k: "class", ic: "school", t: `${n} class card${n === 1 ? "" : "s"} due in ${m.inst.name}`, s: rm ? "Today's review" : `Daily goal: ${m.inst.daily_goal}`, go: () => openInst(m.inst.id, "home") });
      (annR.data || []).forEach(a => items.push({ k: "ann", unread: true, ic: "megaphone", t: a.title, s: `${m.inst.name} · ${ago(a.created_at)}`, go: () => openInst(m.inst.id, "news") }));
    }));
  } catch (e) { /* schools tables may not exist yet */ }
  notes = items;
  const dot = $("#bellDot");
  if (dot) { dot.hidden = !items.length; dot.textContent = items.length > 9 ? "9+" : items.length; }
  const sb2 = $("#schoolBadge");
  if (sb2) { sb2.hidden = !classDue; sb2.textContent = classDue > 99 ? "99+" : classDue; }
  if (!$("#notifPanel").hidden) drawNotifications();
}
function drawNotifications() {
  $("#npList").innerHTML = notes.length ? notes.map((n, i) => `<button class="np-item ${n.unread ? "unread" : ""}" data-np="${i}"><span class="np-ic k-${n.k}">${ic(n.ic)}</span><span><b>${esc(n.t)}</b><em>${esc(n.s)}</em></span></button>`).join("")
    : `<div class="np-empty">${ic("check")}<b>You're all caught up</b><span class="muted small">Due reviews and announcements show up here.</span></div>`;
  $$("#npList [data-np]").forEach(b => b.onclick = () => { const n = notes[+b.dataset.np]; closeNotif(); n.go(); });
}
function openNotif() {
  const p = $("#notifPanel"); p.hidden = false;
  drawNotifications();
  requestAnimationFrame(() => p.classList.add("show"));
  updateNotifications();
}
function closeNotif() { const p = $("#notifPanel"); p.classList.remove("show"); setTimeout(() => { if (!p.classList.contains("show")) p.hidden = true; }, 250); }
$("#bellBtn").addEventListener("click", e => { e.stopPropagation(); $("#notifPanel").hidden ? openNotif() : closeNotif(); });
document.addEventListener("click", e => { if (!$("#notifPanel").hidden && !e.target.closest("#notifPanel")) closeNotif(); });
$("#npMarkRead").onclick = () => {
  S.list.forEach(m => localStorage.setItem(`ffl_ann_${m.inst.id}`, new Date().toISOString()));
  updateNotifications();
};
async function openInst(id, tab) {
  S.cur = id; S.tab = tab; S.session = null; S.d = null;
  if (Study()) Study().reset();
  F.showView("schools");
}
setInterval(() => { if (S.user && !document.hidden) updateNotifications(); }, 5 * 60 * 1000);

window.FFL_SCH = { curM, root, render, d: () => S.d || {}, setTab: t => { S.tab = t; render(); } };

/* ================================================================
   Events
   ================================================================ */
root() && root().addEventListener("click", async e => {
  const b = e.target.closest("[data-sa]"); if (!b) return;
  const a = b.dataset.sa;
  if (a === "tab") { S.tab = b.dataset.t; S.editDeck = null; if (S.tab === "new" || !S.d) return render(); renderSpace(); return; }
  if (a === "study") return research() && Study() ? Study().startFree(b.dataset.deck) : startSession(b.dataset.deck || null);
  if (a === "study-more") return startSession(null, 10);
  if (a === "reveal") return reveal();
  if (a === "rate") return rate(b.dataset.r, b);
  if (a === "end") return endSession(false);
  if (a === "board") { S.board = b.dataset.b; return renderSpace(); }
  if (a === "sort") { S.sort = b.dataset.k; return tabDash(); }
  if (a === "edit-deck") { S.editDeck = b.dataset.id; return renderSpace(); }
  if (a === "close-deck") { S.editDeck = null; return renderSpace(); }
  if (a === "csv") {
    const rows = [["Name", "Role", "Points (week)", "Points (total)", "Reviews (week)", "Mastered", "Overdue", "Last active"],
      ...S.d.dash.members.map(m => [m.display_name, m.role, m.points_week, m.points_total, m.reviews_week, m.mastered, m.overdue, m.last_active || ""])];
    const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    link.download = `${curM().inst.name.replace(/[^\w]+/g, "-")}-members.csv`;
    link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 1500);
    return;
  }
  if (a === "copy-code" || a === "copy-link") {
    const code = curM().inst.join_code;
    const text = a === "copy-code" ? code : `${location.origin}${location.pathname}?join=${code}`;
    try { await navigator.clipboard.writeText(text); toast(a === "copy-code" ? "Code copied" : "Invite link copied"); } catch { prompt("Copy this:", text); }
    return;
  }
  if (a === "regen") {
    if (!confirm("Create a new join code? The old code will stop working.")) return;
    try { const code = check(await sb.rpc("regenerate_join_code", { inst: S.cur })); curM().inst.join_code = code; toast("New join code created"); renderSpace(); }
    catch (err) { toast(err.message || String(err), "err"); }
    return;
  }
  if (a === "save-name") {
    const n = $("#myInstName").value.trim();
    try { check(await sb.rpc("set_my_display_name", { inst: S.cur, p_name: n })); curM().display_name = n; toast("Name saved"); refresh(false); }
    catch (err) { toast(err.message || String(err), "err"); }
    return;
  }
  if (a === "remove") {
    const mm = S.d.members.find(x => x.user_id === b.dataset.id);
    if (!confirm(`Remove ${mm ? mm.display_name || "this member" : "this member"} from the institution?`)) return;
    const { error } = await sb.from("institution_members").delete().eq("institution_id", S.cur).eq("user_id", b.dataset.id);
    if (error) return toast(error.message, "err");
    toast("Member removed"); refresh(false);
    return;
  }
  if (a === "leave") {
    if (!confirm(`Leave ${curM().inst.name}? Your class progress there will stay saved if you rejoin.`)) return;
    const { error } = await sb.from("institution_members").delete().eq("institution_id", S.cur).eq("user_id", me());
    if (error) return toast(error.message, "err");
    S.cur = null; S.d = null; S.tab = "home"; toast("You left the institution"); refresh();
    return;
  }
  if (a === "delete-inst") {
    const name = curM().inst.name;
    if (prompt(`This deletes ${name} for everyone: decks, cards, points and members.\nType the name to confirm:`) !== name) return;
    const { error } = await sb.from("institutions").delete().eq("id", S.cur);
    if (error) return toast(error.message, "err");
    S.cur = null; S.d = null; S.tab = "home"; toast("Institution deleted"); refresh();
    return;
  }
  if (a === "del-deck") {
    if (!confirm("Delete this deck and all its cards for everyone?")) return;
    const { error } = await sb.from("inst_decks").delete().eq("id", b.dataset.id);
    if (error) return toast(error.message, "err");
    S.d.decks = S.d.decks.filter(d => d.id !== b.dataset.id); S.d.cards = S.d.cards.filter(c => c.deck_id !== b.dataset.id);
    S.editDeck = null; toast("Deck deleted"); renderSpace();
    return;
  }
  if (a === "del-card") {
    const { error } = await sb.from("inst_cards").delete().eq("id", b.dataset.id);
    if (error) return toast(error.message, "err");
    S.d.cards = S.d.cards.filter(c => c.id !== b.dataset.id); renderSpace();
    return;
  }
  if (a === "del-ann") {
    const { error } = await sb.from("inst_announcements").delete().eq("id", b.dataset.id);
    if (error) return toast(error.message, "err");
    S.d.ann = S.d.ann.filter(x => x.id !== b.dataset.id); renderSpace();
  }
});
document.addEventListener("keydown", e => {
  if (!S.session || F.currentView() !== "schools" || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) || e.metaKey || e.ctrlKey) return;
  if (e.key === " " || e.key === "Enter") { e.preventDefault(); if (!S.session.revealed) reveal(); }
  const r = { "1": "again", "2": "hard", "3": "good", "4": "easy" }[e.key];
  if (r && S.session.revealed) rate(r, $(`.rate.${r}`, root()));
});

document.addEventListener("ffl:view", e => {
  if (e.detail === "schools") { if (!S.session && !(Study() && Study().active())) refresh(!S.d); }
  else closeNotif();
});
document.addEventListener("ffl:session", e => {
  S.user = e.detail; S.list = []; S.cur = null; S.d = null; S.session = null; S.tab = "home";
  if (Study()) Study().reset();
  if (!S.user) { notes = []; const dot = $("#bellDot"); if (dot) dot.hidden = true; return; }
  const join = new URLSearchParams(location.search).get("join");
  loadList().then(() => {
    updateNotifications();
    if (F.currentView() === "schools" && !join) refresh();
    if (join) {
      history.replaceState(null, "", location.pathname);
      const existing = S.list.find(m => m.inst.join_code === join.toUpperCase());
      if (existing) { S.cur = existing.inst.id; F.showView("schools"); }
      else { S.joinPrefill = join.toUpperCase().slice(0, 6); S.tab = "new"; F.showView("schools"); }
    }
  }).catch(() => {});
});
})();
