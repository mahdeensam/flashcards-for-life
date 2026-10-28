(() => {
"use strict";

/* ================================================================
   Setup
   ================================================================ */
const $  = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const CFG = window.FFL_CONFIG || {};
const configured = !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY && window.supabase);

// Read auth errors from the URL (e.g. an expired email link) before the client touches it
const hashParams = new URLSearchParams(location.hash.slice(1));
const hashError = hashParams.get("error_description");
if (hashError) history.replaceState(null, "", location.pathname + location.search);

const sb = configured ? window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY) : null;
const BUCKET = "card-images";
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const isMobile = () => matchMedia("(max-width:760px)").matches;

const TAGS = ["learning", "almost", "learned", "confused", "hard"];
const TYPES = {
  word:     { front: "Word",     back: "Meaning", fph: "Type the word...",                     bph: "Type the meaning..." },
  question: { front: "Question", back: "Answer",  fph: "Type the question...",                 bph: "Type the answer..." },
  other:    { front: "Front",    back: "Back",    fph: "Anything: a term, formula, prompt...", bph: "What should you recall?" }
};
const THEME_KEY = "ffl_theme";
const EXT = { "image/webp": "webp", "image/jpeg": "jpg", "image/png": "png", "image/gif": "gif", "image/svg+xml": "svg" };

/* ================================================================
   Icons
   ================================================================ */
const I = {
  cards: '<rect x="3" y="7" width="14" height="14" rx="3"/><path d="M7 3h10a4 4 0 0 1 4 4v10"/>',
  list: '<path d="M9 6h12M9 12h12M9 18h12"/><circle cx="4" cy="6" r="1.2"/><circle cx="4" cy="12" r="1.2"/><circle cx="4" cy="18" r="1.2"/>',
  grid: '<rect x="3" y="3" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="2"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  volume: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
  sliders: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
  upload: '<path d="M12 21V9M7 14l5-5 5 5M5 3h14"/>',
  play: '<path d="M7 4.5v15l12-7.5z" class="ic-fill"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.6-6.4L21 8"/><path d="M21 3v5h-5"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
  cloud: '<path d="M7 18a5 5 0 1 1 .9-9.9A6 6 0 0 1 19 10a4 4 0 0 1 0 8z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 8v4.5M12 16h.01"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  school: '<path d="m2 9 10-5 10 5-10 5z"/><path d="M6 11v5c0 1.6 2.7 3 6 3s6-1.4 6-3v-5"/><path d="M22 9v6"/>',
  flame: '<path d="M12 22c4 0 7-2.8 7-7 0-3.6-2.3-6.1-4-8-.3 2-1.5 3.4-3 4 .3-3.3-1.4-6.4-4-9 0 4-4 6.5-4 11.5C4 18.7 7.6 22 12 22z"/>',
  crown: '<path d="m3 7 4.5 4L12 4l4.5 7L21 7l-2 12H5z"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="3"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6.5 6.5 0 0 1 3.5 6"/>',
  megaphone: '<path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z"/><path d="M15 8a5 5 0 0 1 0 8M18 5a9 9 0 0 1 0 14"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  bell: '<path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
  send: '<path d="M22 2 11 13M22 2l-7 20-4-9-9-4z"/>',
  trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>'
};
const ic = (name, cls = "") => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${I[name] || ""}</svg>`;
function hydrateIcons(root = document) {
  $$("i[data-ic]", root).forEach(el => { el.outerHTML = ic(el.dataset.ic, el.className); });
}

/* ================================================================
   State
   ================================================================ */
let user = null;          // supabase user
let cards = [];           // rows from public.cards
let groups = [];          // group names
let urls = {};            // storage path -> displayable URL
let loaded = false;
let recovery = false;     // true while the user is setting a new password from a reset link

/* ---------- spaced repetition settings ---------- */
const TZ = (Intl.DateTimeFormat().resolvedOptions().timeZone) || "UTC";
const DEFAULT_SETTINGS = { default_steps: [1, 3, 7, 30], after_series: "stop", auto_new: false, email_reminders: false, reminder_hour: 8 };
const PRESETS = [
  { key: "classic", name: "Classic",    steps: [1, 3, 7, 14, 30, 90] },
  { key: "short",   name: "Quick",      steps: [3, 7, 30] },
  { key: "cram",    name: "Exam cram",  steps: [1, 2, 4, 7, 15] },
  { key: "long",    name: "Long term",  steps: [1, 7, 30, 90, 180, 365] }
];
let settings = { ...DEFAULT_SETTINGS };
let settingsTableOk = true;
const startView = new URLSearchParams(location.search).get("view");

/* ================================================================
   Helpers
   ================================================================ */
function esc(s) { return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
function byId(id) { return cards.find(c => c.id === id); }
function tagOf(c) { return c.status || "unmarked"; }
function imgUrl(path) { return path ? (urls[path] || "") : ""; }
function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0; return (c === "x" ? r : (r & 3 | 8)).toString(16);
  });
}
function titleOf(c) { return (c.front || "").split("\n")[0] || (c.front_img ? "Image card" : "Untitled"); }
function previewOf(c) { return (c.back || "").split("\n")[0] || (c.back_img ? "Image" : ""); }
function check(res) { if (res.error) throw res.error; return res.data; }

/* ---------- dates (all review dates are local midnights) ---------- */
const DAY = 864e5;
function startOfDay(d = new Date()) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
function addDaysIso(n) { const d = startOfDay(); d.setDate(d.getDate() + n); return d.toISOString(); }
function dateInputToIso(v) { const [y, m, d] = v.split("-").map(Number); return new Date(y, m - 1, d).toISOString(); }
function toDateInput(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
function daysUntil(iso) { return Math.round((startOfDay(new Date(iso)) - startOfDay()) / DAY); }
function fmtDate(iso, opts = { month: "short", day: "numeric" }) { return new Date(iso).toLocaleDateString(undefined, opts); }
function whenPhrase(iso) {
  const n = daysUntil(iso);
  if (n < 0) return "overdue";
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n < 7) return `in ${n} days`;
  return "on " + fmtDate(iso);
}
function shortDays(n) {
  if (n >= 365 && n % 365 === 0) return (n / 365) + "y";
  if (n >= 30 && n % 30 === 0) return (n / 30) + "mo";
  return n + "d";
}
function plural(n, w) { return `${n} ${w}${n === 1 ? "" : "s"}`; }

/* ---------- spaced repetition ---------- */
function parseSteps(str) {
  const a = String(str || "").split(/[\s,;]+/).filter(Boolean).map(Number);
  if (!a.length || a.some(n => !Number.isInteger(n) || n < 1 || n > 3650)) return null;
  return a.slice(0, 20);
}
function stepsOf(c) { return c.sr_steps && c.sr_steps.length ? c.sr_steps : settings.default_steps; }
function srActive(c) { return !!(c.sr_on && !c.sr_done && c.due_at); }
function isDue(c) { return srActive(c) && new Date(c.due_at) <= new Date(); }
function dueCards() { return cards.filter(isDue).sort((a, b) => new Date(a.due_at) - new Date(b.due_at)); }
// What happens to a card for each answer during a review
function nextFor(c, r) {
  const steps = stepsOf(c), step = Math.min(c.sr_step || 0, steps.length);
  if (r === "again") return { sr_step: 0, days: 1 };
  if (r === "hard") return { sr_step: step, days: steps[Math.min(step, steps.length - 1)] };
  const ns = step + (r === "easy" ? 2 : 1);
  if (ns >= steps.length) return settings.after_series === "repeat" ? { sr_step: steps.length, days: steps[steps.length - 1] } : { done: true };
  return { sr_step: ns, days: steps[ns] };
}
function srLine(c) {
  if (!c.sr_on) return "";
  if (c.sr_done) return "Review series completed";
  const steps = stepsOf(c);
  const pos = `review ${Math.min((c.sr_step || 0) + 1, steps.length)} of ${steps.length}`;
  return isDue(c) ? `Due now · ${pos}` : `Next review ${whenPhrase(c.due_at)} · ${pos}`;
}
function srPill(c) {
  if (!c.sr_on) return "";
  if (c.sr_done) return `<span class="due-pill done">Done</span>`;
  if (isDue(c)) return `<span class="due-pill">Due</span>`;
  if (!c.due_at) return "";
  const n = daysUntil(c.due_at);
  return `<span class="due-pill soon">${n === 1 ? "Tomorrow" : n < 7 ? `In ${n}d` : fmtDate(c.due_at)}</span>`;
}
function stepsPreview(steps, after = settings.after_series) {
  let total = 0;
  return `<div class="tl">` + steps.map((d, i) => {
    total += d;
    return `${i ? `<span class="tl-arrow">${ic("right")}</span>` : ""}<div class="tl-step" style="--i:${i}"><b>+${shortDays(d)}</b><span>Review ${i + 1}<br>day ${total}</span></div>`;
  }).join("") + `<span class="tl-end">${after === "repeat" ? `then every ${shortDays(steps[steps.length - 1])}` : "then done"}</span></div>`;
}

/* ---------- toast ---------- */
let toastTimer;
function toast(text, kind = "ok", sticky = false) {
  const t = $("#toast");
  const icon = kind === "err" ? ic("alert") : kind === "info" ? '<span class="spinner"></span>' : ic("check");
  t.className = "toast show " + kind;
  t.innerHTML = icon + `<span>${esc(text)}</span>`;
  clearTimeout(toastTimer);
  if (!sticky) toastTimer = setTimeout(() => t.classList.remove("show"), kind === "err" ? 4200 : 2600);
}

/* ---------- particles ---------- */
function burst(el, color) {
  if (reduceMotion || !el) return;
  const r = el.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const colors = [color || "#2ecc71", "#7c6cff", "#ff6fae", "#ffb547", "#4aa8ff"];
  for (let i = 0; i < 18; i++) {
    const p = document.createElement("span");
    p.className = "particle" + (i % 3 === 0 ? " sq" : "");
    const a = Math.random() * Math.PI * 2, d = 40 + Math.random() * 70;
    p.style.cssText = `left:${cx}px;top:${cy}px;background:${colors[i % colors.length]};--dx:${Math.cos(a) * d}px;--dy:${Math.sin(a) * d - 20}px;--r:${Math.random() * 360}deg`;
    document.body.appendChild(p);
    p.addEventListener("animationend", () => p.remove());
  }
}

/* ================================================================
   Theme
   ================================================================ */
let theme = localStorage.getItem(THEME_KEY) || "dark";
function applyTheme() {
  document.body.classList.toggle("light", theme === "light");
  $$("[data-theme-icon]").forEach(el => {
    const svg = ic(theme === "light" ? "sun" : "moon");
    if (el.tagName === "SPAN") el.outerHTML = `<span data-theme-icon style="display:grid">${svg}</span>`;
    else el.innerHTML = svg;
  });
  $("#themeColor").content = theme === "light" ? "#f5f6fc" : "#07080d";
}
function toggleTheme() { theme = theme === "light" ? "dark" : "light"; localStorage.setItem(THEME_KEY, theme); applyTheme(); }

/* ================================================================
   Screens
   ================================================================ */
function showScreen(s) {
  if (document.body.dataset.screen === s) return;
  document.body.dataset.screen = s;
  window.scrollTo(0, 0);
  closePopover(); closeModal();
  if (s === "landing") startDemo(); else stopDemo();
  if (s === "app") requestAnimationFrame(moveNavInd);
}

/* reveal-on-scroll */
const revealObs = "IntersectionObserver" in window
  ? new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add("in"); revealObs.unobserve(e.target); } }), { threshold: .12 })
  : null;
$$(".reveal").forEach(el => revealObs ? revealObs.observe(el) : el.classList.add("in"));

/* spotlight on feature cards */
document.addEventListener("pointermove", e => {
  const f = e.target.closest && e.target.closest(".feat");
  if (!f) return;
  const r = f.getBoundingClientRect();
  f.style.setProperty("--mx", (e.clientX - r.left) + "px");
  f.style.setProperty("--my", (e.clientY - r.top) + "px");
});

/* ---------- landing demo card ---------- */
const DEMOS = [
  { t: "Word", f: "ephemeral", b: "lasting a very short time", g: "Vocabulary" },
  { t: "Question", f: "What causes the seasons?", b: "The tilt of Earth's axis as it orbits the Sun", g: "Science" },
  { t: "Formula", f: "Area of a circle", b: "A = πr²", g: "Math" },
  { t: "Word", f: "bonjour", b: "hello (French)", g: "Languages" }
];
let demoTimer = null, demoI = 0;
function startDemo() {
  if (demoTimer) return;
  const card = $("#demoCard");
  const set = (side, d) => {
    if (side === "front") { $("#demoType").textContent = d.t; $("#demoFront").textContent = d.f; }
    else { $("#demoBack").textContent = d.b; $("#demoGroup").textContent = d.g; }
  };
  set("front", DEMOS[demoI]); set("back", DEMOS[demoI]);
  demoTimer = setInterval(() => {
    if (!card.classList.contains("flipped")) {
      card.classList.add("flipped");
      // front is hidden now, so swap in the next card's front
      setTimeout(() => { demoI = (demoI + 1) % DEMOS.length; set("front", DEMOS[demoI]); }, 800);
    } else {
      card.classList.remove("flipped");
      setTimeout(() => set("back", DEMOS[demoI]), 800);
    }
  }, 2800);
}
function stopDemo() { clearInterval(demoTimer); demoTimer = null; }
$("#demoCard").addEventListener("click", () => $("#demoCard").classList.toggle("flipped"));
const demoStack = $("#demoStack");
demoStack.addEventListener("pointermove", e => {
  if (e.pointerType !== "mouse" || reduceMotion) return;
  const r = demoStack.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
  demoStack.style.transform = `rotateX(${-y * 10}deg) rotateY(${x * 12}deg)`;
});
demoStack.addEventListener("pointerleave", () => { demoStack.style.transform = ""; });

/* ================================================================
   Actions (delegated clicks on [data-action])
   ================================================================ */
const actions = {
  "open-login": () => openAuth("login"),
  "open-signup": () => openAuth("signup"),
  "go-landing": () => showScreen("landing"),
  "toggle-theme": toggleTheme,
  "auth-mode": el => setAuthMode(el.dataset.mode),
  "toggle-pass": el => {
    const inp = el.parentElement.querySelector("input");
    const show = inp.type === "password";
    inp.type = show ? "text" : "password";
    $("#authPass2").type = inp.type;
    el.innerHTML = ic(show ? "eyeOff" : "eye");
    el.setAttribute("aria-label", show ? "Hide password" : "Show password");
  },
  "go-add": () => { resetForm(); showView("add"); },
  "reset-filters": resetDeckFilters,
  "open-account": openAccount,
  "edit-profile": openProfile,
  "profile-back": closeProfile,
  "pf-pick": () => $("#pfFile").click(),
  "pf-remove": () => { pfBlob = null; pfRemoved = true; drawPfAvatar(); },
  "close-modal": closeModal,
  "sign-out": signOut,
  "export": exportBackup,
  "import": () => $("#importFile").click(),
  "wipe": wipeAll
};
document.addEventListener("click", e => {
  const el = e.target.closest("[data-action]");
  if (el && actions[el.dataset.action]) { e.preventDefault(); actions[el.dataset.action](el, e); }
});

/* ================================================================
   Auth
   ================================================================ */
let authMode = "login";
const AUTH_TEXT = {
  login:  { title: "Welcome back",          sub: "Log in to keep studying.",                              btn: "Log in" },
  signup: { title: "Create your account",   sub: "Free to use. Your cards sync on every device.",         btn: "Create account" },
  forgot: { title: "Reset your password",   sub: "Enter your email and we will send you a reset link.",   btn: "Send reset link" },
  reset:  { title: "Choose a new password", sub: "Pick a new password for your account.",                 btn: "Update password" }
};

function openAuth(mode) {
  showScreen("auth");
  setAuthMode(mode);
  if (!isMobile()) setTimeout(() => (mode === "reset" ? $("#authPass") : $("#authEmail")).focus(), 350);
}
function setAuthMode(m) {
  authMode = m;
  const T = AUTH_TEXT[m];
  $("#authTitle").textContent = T.title;
  $("#authSub").textContent = T.sub;
  $("#authSubmit .btn-label").textContent = T.btn;
  const tabs = $("#authTabs");
  tabs.hidden = !(m === "login" || m === "signup");
  tabs.dataset.active = m;
  const newPass = m === "signup" || m === "reset";
  $("#fEmail").hidden = m === "reset";
  $("#fPass").hidden = m === "forgot";
  $("#fPass2").hidden = !newPass;
  $("#strength").hidden = !newPass;
  $("#forgotRow").hidden = m !== "login";
  $("#authLegal").hidden = m !== "signup";
  $("#authPass").autocomplete = m === "login" ? "current-password" : "new-password";
  $("#authPass").placeholder = m === "reset" ? "New password" : "Password";
  $("#authForm").hidden = false;
  $("#authDone").hidden = true;
  $("#authFoot").innerHTML =
    m === "login"  ? `New here? <button type="button" class="link" data-action="auth-mode" data-mode="signup">Create an account</button>` :
    m === "signup" ? `Already have an account? <button type="button" class="link" data-action="auth-mode" data-mode="login">Log in</button>` :
    m === "forgot" ? `Remembered it? <button type="button" class="link" data-action="auth-mode" data-mode="login">Back to log in</button>` : "";
  setAuthError("");
  updateStrength();
  const notice = $("#authNotice");
  if (!configured) {
    notice.className = "notice";
    notice.innerHTML = `Almost ready: add your Supabase project URL and anon key in <code>js/config.js</code>. See <code>SETUP.md</code> for the steps.`;
    notice.hidden = false;
  } else if (notice.dataset.keep !== "1") notice.hidden = true;
  notice.dataset.keep = "";
}
function setAuthError(msg, fieldSel) {
  $$(".in-field.invalid").forEach(f => f.classList.remove("invalid"));
  $("#authError").textContent = msg || "";
  if (!msg) return;
  if (fieldSel) { const f = $(fieldSel); f.classList.add("invalid"); f.querySelector("input").focus(); }
  const card = $("#authCard");
  card.classList.remove("shake"); void card.offsetWidth; card.classList.add("shake");
}
function showAuthDone(title, html) {
  $("#doneTitle").textContent = title;
  $("#doneText").innerHTML = html;
  $("#authForm").hidden = true;
  $("#authTabs").hidden = true;
  $("#authFoot").innerHTML = "";
  $("#authDone").hidden = false;
}
function passScore(p) {
  if (!p) return 0;
  let s = 0;
  if (p.length >= 8) s++;
  if (p.length >= 12) s++;
  if (/[a-z]/.test(p) && /[A-Z]/.test(p)) s++;
  if (/\d/.test(p)) s++;
  if (/[^A-Za-z0-9]/.test(p)) s++;
  if (p.length < 8) return 1;
  return Math.max(1, Math.min(4, s));
}
function updateStrength() {
  const p = $("#authPass").value, s = passScore(p);
  $("#strength").dataset.s = s;
  $("#strengthText").textContent = !p ? "Use 8 or more characters" : ["", p.length < 8 ? "Too short" : "Weak", "Fair", "Good", "Strong"][s];
}
$("#authPass").addEventListener("input", () => { updateStrength(); setAuthError(""); });
$("#authEmail").addEventListener("input", () => setAuthError(""));
$("#authPass2").addEventListener("input", () => setAuthError(""));

function friendlyAuthError(err) {
  const m = (err && err.message) || String(err);
  if (/invalid login credentials/i.test(m)) return "Wrong email or password.";
  if (/email not confirmed/i.test(m)) return "Please confirm your email first. Check your inbox for the link.";
  if (/already registered|already exists/i.test(m)) return "An account with this email already exists. Try logging in.";
  if (/rate limit|too many/i.test(m)) return "Too many attempts. Please wait a minute and try again.";
  if (/failed to fetch|network/i.test(m)) return "Can't reach the server. Check your internet connection.";
  if (/should be different/i.test(m)) return "Your new password must be different from the old one.";
  if (/password should be at least/i.test(m)) return m;
  return m;
}
function setBusy(btn, on) { btn.classList.toggle("busy", on); btn.disabled = on; }

$("#authForm").addEventListener("submit", async e => {
  e.preventDefault();
  if (!configured) { setAuthError("Supabase is not connected yet. Add your keys in js/config.js."); return; }
  const email = $("#authEmail").value.trim();
  const pass = $("#authPass").value, pass2 = $("#authPass2").value;
  if (authMode !== "reset" && !/^\S+@\S+\.\S+$/.test(email)) return setAuthError("Enter a valid email address.", "#fEmail");
  if (authMode === "login" && !pass) return setAuthError("Enter your password.", "#fPass");
  if ((authMode === "signup" || authMode === "reset") && pass.length < 8) return setAuthError("Use at least 8 characters for your password.", "#fPass");
  if ((authMode === "signup" || authMode === "reset") && pass !== pass2) return setAuthError("Passwords do not match.", "#fPass2");

  const btn = $("#authSubmit");
  setBusy(btn, true);
  const redirectTo = location.origin + location.pathname;
  try {
    if (authMode === "login") {
      check(await sb.auth.signInWithPassword({ email, password: pass }));
      // onAuthStateChange takes it from here
    } else if (authMode === "signup") {
      const data = check(await sb.auth.signUp({ email, password: pass, options: { emailRedirectTo: redirectTo } }));
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        setAuthError("An account with this email already exists. Try logging in.");
      } else if (!data.session) {
        showAuthDone("Check your email", `We sent a confirmation link to <b>${esc(email)}</b>. Click it to activate your account, then come back here to log in.`);
      }
    } else if (authMode === "forgot") {
      check(await sb.auth.resetPasswordForEmail(email, { redirectTo }));
      showAuthDone("Check your email", `If an account exists for <b>${esc(email)}</b>, a password reset link is on its way.`);
    } else if (authMode === "reset") {
      check(await sb.auth.updateUser({ password: pass }));
      recovery = false;
      $("#authPass").value = ""; $("#authPass2").value = "";
      toast("Password updated");
      const { data } = await sb.auth.getSession();
      if (data.session) startSession(data.session.user);
      else setAuthMode("login");
    }
  } catch (err) {
    setAuthError(friendlyAuthError(err));
  } finally {
    setBusy(btn, false);
  }
});

async function signOut() {
  closeModal();
  try { if (sb) await sb.auth.signOut(); } catch (e) { /* still leave locally */ }
  endSession();
}

/* ---------- session lifecycle ---------- */
async function startSession(u) {
  if (user && user.id === u.id && loaded) { showScreen("app"); return; }
  user = u; loaded = false; cards = []; groups = []; urls = {}; deck = [];
  resetForm();
  renderAccountChip();
  showScreen("app");
  showView("flash");
  updateSubline();
  try {
    await Promise.all([loadData(), loadSettings()]);
  } catch (err) {
    toast("Couldn't load your cards: " + (err.message || err), "err");
  }
  loaded = true;
  if (!editingId) resetForm();
  updateSubline();
  buildDeck();
  if (startView === "schools") {
    history.replaceState(null, "", location.pathname);
    showView("schools");
  } else if (startView === "review" || currentView() === "review") {
    if (startView) history.replaceState(null, "", location.pathname);
    showView("review");
  } else if (currentView() !== "flash") showView(currentView());
  const due = dueCards().length;
  if (due && currentView() !== "review") toast(`${plural(due, "card")} ready for review`);
  document.dispatchEvent(new CustomEvent("ffl:session", { detail: user }));
}
function endSession() {
  user = null; cards = []; groups = []; urls = {}; deck = []; loaded = false;
  settings = { ...DEFAULT_SETTINGS };
  $("#rvSession").hidden = true; $("#rvHome").hidden = false;
  updateDueBadge();
  $("#authPass").value = ""; $("#authPass2").value = "";
  showScreen("landing");
  document.dispatchEvent(new CustomEvent("ffl:session", { detail: null }));
}

if (sb) {
  sb.auth.onAuthStateChange((event, session) => {
    // Defer: calling other supabase methods inside this callback can deadlock
    setTimeout(() => {
      if (event === "PASSWORD_RECOVERY") { recovery = true; openAuth("reset"); return; }
      if (recovery) return;
      if (session && session.user) {
        if (!user || user.id !== session.user.id) startSession(session.user);
        else user = session.user;
      } else if (event === "SIGNED_OUT" || event === "INITIAL_SESSION") {
        if (user) endSession();
        else if (document.body.dataset.screen === "loading") bootLoggedOut();
      }
    }, 0);
  });
  // safety net if the initial event never arrives
  setTimeout(() => { if (document.body.dataset.screen === "loading") bootLoggedOut(); }, 6000);
} else {
  setTimeout(bootLoggedOut, 300);
}
function bootLoggedOut() {
  if (hashError) {
    openAuth("login");
    const n = $("#authNotice");
    n.className = "notice err";
    n.textContent = hashError.replace(/\+/g, " ") + ". Please try again.";
    n.hidden = false;
  } else showScreen("landing");
}

/* ================================================================
   Data (Supabase)
   ================================================================ */
async function loadData() {
  const [c, g] = await Promise.all([
    sb.from("cards").select("*").order("created_at", { ascending: true }),
    sb.from("groups").select("name").order("created_at", { ascending: true })
  ]);
  cards = check(c) || [];
  groups = (check(g) || []).map(x => x.name);
  cards.flatMap(x => x.groups || []).forEach(n => { if (!groups.includes(n)) groups.push(n); });
  await signUrls([...cards.flatMap(x => [x.front_img, x.back_img]), avatarPath()].filter(Boolean));
  renderAccountChip();
}
async function loadSettings() {
  const { data, error } = await sb.from("user_settings").select("*").maybeSingle();
  if (error) {
    // table missing means the spaced repetition part of schema.sql has not been run yet
    settingsTableOk = !/user_settings|42P01|PGRST205/i.test(error.message + " " + error.code);
    console.warn(error);
    return;
  }
  settingsTableOk = true;
  if (!data) return;
  settings = { ...DEFAULT_SETTINGS, ...data };
  if (!settings.default_steps || !settings.default_steps.length) settings.default_steps = DEFAULT_SETTINGS.default_steps;
  // keep the time zone current so emails arrive at the right local hour
  if (data.timezone !== TZ) sb.from("user_settings").update({ timezone: TZ }).eq("user_id", user.id).then(() => {});
}
async function signUrls(paths) {
  paths = [...new Set(paths)].filter(p => !urls[p]);
  for (let i = 0; i < paths.length; i += 500) {
    const chunk = paths.slice(i, i + 500);
    const { data, error } = await sb.storage.from(BUCKET).createSignedUrls(chunk, 60 * 60 * 24);
    if (error) { console.warn(error); continue; }
    (data || []).forEach(d => { if (d.signedUrl) urls[d.path] = d.signedUrl; });
  }
}
// signed links last a day; refresh them for long-open tabs
setInterval(async () => {
  if (!user || !loaded) return;
  const paths = [...cards.flatMap(x => [x.front_img, x.back_img]), avatarPath()].filter(p => p && !String(urls[p]).startsWith("blob:"));
  paths.forEach(p => delete urls[p]);
  await signUrls(paths);
}, 1000 * 60 * 60 * 12);

async function ensureGroups(names) {
  const missing = [...new Set(names)].filter(n => n && !groups.includes(n));
  if (!missing.length) return;
  groups.push(...missing);
  const { error } = await sb.from("groups").upsert(missing.map(name => ({ user_id: user.id, name })), { onConflict: "user_id,name", ignoreDuplicates: true });
  if (error) console.warn(error);
}

function setTag(c, t, btn) {
  const prev = c.status || "";
  c.status = prev === t ? "" : t;
  if (c.status === "learned") burst(btn, getComputedStyle(document.body).getPropertyValue("--green").trim());
  sb.from("cards").update({ status: c.status }).eq("id", c.id).then(({ error }) => {
    if (error) { c.status = prev; toast("Couldn't update: " + error.message, "err"); refreshCurrent(); }
  });
}
function refreshCurrent() {
  const v = currentView();
  if (v === "flash") showCard();
  if (v === "list") renderList();
  if (v === "concepts") renderGroups($("#cgSearch").value);
  if (v === "review" && $("#rvSession").hidden) renderReview();
  updateDueBadge();
}

/* ================================================================
   Navigation
   ================================================================ */
function currentView() { return ($(".view.active") || {}).id || "flash"; }
function showView(v) {
  $$(".nav-btn").forEach(x => x.classList.toggle("active", x.dataset.view === v));
  $$(".view").forEach(x => x.classList.toggle("active", x.id === v));
  closePopover();
  if (v === "flash") showCard();
  if (v === "list") renderList(true);
  if (v === "concepts") renderGroups($("#cgSearch").value, true);
  if (v === "add") renderGroupPicker();
  if (v === "review") { fillSettingsForm(); renderReview(); }
  moveNavInd();
  window.scrollTo(0, 0);
  document.dispatchEvent(new CustomEvent("ffl:view", { detail: v }));
}
function moveNavInd() {
  const a = $(".nav-btn.active"), ind = $("#navInd");
  if (!a || isMobile() || a.classList.contains("add")) { ind.style.width = "0px"; return; }
  ind.style.width = a.offsetWidth + "px";
  ind.style.transform = `translateX(${a.offsetLeft}px)`;
}
window.addEventListener("resize", moveNavInd);
$$(".nav-btn").forEach(b => b.addEventListener("click", () => {
  if (b.dataset.view === "add" && editingId) resetForm();
  showView(b.dataset.view);
  if (b.dataset.view === "add" && !isMobile()) $("#fFront").focus();
}));

function updateSubline() {
  $("#subline").textContent = !loaded ? "Loading your cards" :
    `${profileName() ? "Hi " + profileName().split(/\s+/)[0] + " · " : ""}${cards.length} card${cards.length === 1 ? "" : "s"} · ${groups.length} group${groups.length === 1 ? "" : "s"}`;
  updateDueBadge();
}
function updateDueBadge() {
  const n = loaded ? dueCards().length : 0;
  const b = $("#dueBadge");
  b.textContent = n > 99 ? "99+" : n;
  b.hidden = !n;
  document.title = n ? `(${n}) Flashcards for Life` : "Flashcards for Life";
}
// cards become due at midnight; keep the badge fresh for open tabs
setInterval(() => { if (loaded) { updateDueBadge(); if (currentView() === "review" && $("#rvSession").hidden) renderReview(); } }, 60000);
function profileName() { return ((user && user.user_metadata && user.user_metadata.full_name) || "").trim(); }
function avatarPath() { return (user && user.user_metadata && user.user_metadata.avatar_path) || ""; }
function avatarHTML() {
  const src = imgUrl(avatarPath());
  if (src) return `<img src="${esc(src)}" alt="">`;
  return esc((profileName() || (user && user.email) || "?").charAt(0));
}
function renderAccountChip() {
  const h = avatarHTML();
  $("#avatarBtn").innerHTML = h;
  $("#accAvatar").innerHTML = h;
  $("#avatarBtn").title = profileName() || "Account";
  $("#accName").textContent = profileName();
}

/* ---------- group selects ---------- */
function fillGroupSelect(sel) {
  const cur = sel.value || "all";
  const hasUngrouped = cards.some(c => !(c.groups || []).length);
  sel.innerHTML = `<option value="all">All groups</option>` +
    groups.map(g => `<option value="g:${esc(g)}">${esc(g)}</option>`).join("") +
    (hasUngrouped && groups.length ? `<option value="none">Ungrouped</option>` : "");
  sel.value = [...sel.options].some(o => o.value === cur) ? cur : "all";
}
function inGroup(c, val) {
  if (val === "all") return true;
  if (val === "none") return !(c.groups || []).length;
  return (c.groups || []).includes(val.slice(2));
}

/* ================================================================
   Flashcards
   ================================================================ */
let deck = [], idx = 0;
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function pickSide() { const s = $("#deckSide").value; return s === "back" || (s === "random" && Math.random() < .5); }

function buildDeck() {
  fillGroupSelect($("#deckGroup"));
  const g = $("#deckGroup").value, filt = $("#deckFilter").value, size = $("#deckSize").value;
  let pool = cards.filter(c => inGroup(c, g) && (filt === "all" || tagOf(c) === filt));
  pool = shuffle(pool);
  if (size !== "all") pool = pool.slice(0, parseInt(size, 10));
  deck = pool.map(c => ({ c, rev: pickSide() }));
  idx = 0;
  showCard(deck.length ? 1 : 0);
}
function sideHTML(text, img, big) {
  let h = "";
  if (img) h += `<img class="card-img" src="${esc(imgUrl(img))}" alt="">`;
  if (text) {
    if (big) {
      const cls = text.length <= 30 ? "" : text.length <= 120 ? "md" : "sm";
      h += `<div class="card-word ${cls}">${esc(text)}</div>`;
    } else h += `<div class="pre">${esc(text)}</div>`;
  }
  return h;
}
function faceTop(c, label) {
  const t = tagOf(c);
  const badge = t === "unmarked" ? "" : `<span class="st-pill st-${t}">${t}</span>`;
  return `<div class="face-top"><span class="type-pill">${esc(label)}</span>
    <span class="face-tools">${badge}<button class="edit-btn" data-edit="${esc(c.id)}">${ic("edit")}Edit</button></span></div>`;
}
function showCard(dir) {
  const card = $("#card");
  card.classList.remove("flipped");
  $("#counter").textContent = (deck.length ? idx + 1 : 0) + " / " + deck.length;
  $("#knownCount").textContent = cards.filter(c => tagOf(c) === "learned").length + " Learned";
  $("#learningCount").textContent = cards.filter(c => tagOf(c) === "learning").length + " Learning";
  $("#deckProgress").style.width = (deck.length ? ((idx + 1) / deck.length * 100) : 0) + "%";

  const empty = $("#flashEmpty"), main = $("#flashMain");
  if (!loaded) {
    main.hidden = true; empty.hidden = false;
    empty.innerHTML = `<div class="skeleton sk-card"></div><div class="sk-row">${'<div class="skeleton sk-pill"></div>'.repeat(5)}</div>`;
    return;
  }
  if (!deck.length) {
    main.hidden = true; empty.hidden = false;
    empty.innerHTML = cards.length
      ? `<div class="empty"><h3>No cards match</h3>Try a different group or status filter.<br>
         <button class="btn btn-primary" data-action="reset-filters">Show all cards</button></div>`
      : `<div class="empty"><div class="big">${ic("cards")}</div><h3>Your deck is empty</h3>
         Add your first flashcard: a word, a question, an image, anything you want to remember.<br>
         <button class="btn btn-primary" data-action="go-add">${ic("plus")} Add your first card</button></div>`;
    return;
  }
  main.hidden = false; empty.hidden = true;

  const { c, rev } = deck[idx];
  const T = TYPES[c.type] || TYPES.other;
  const A = { label: T.front, text: c.front, img: c.front_img };
  const B = { label: T.back,  text: c.back,  img: c.back_img };
  const F = rev ? B : A, K = rev ? A : B;

  const canSpeak = !!(window.speechSynthesis && F.text);
  $("#faceFront").innerHTML = faceTop(c, F.label) + `<div class="face-body">` +
    (sideHTML(F.text, F.img, true) || `<div class="muted">Nothing on this side</div>`) +
    (canSpeak ? `<button class="voice" id="voice">${ic("volume")}Listen</button>` : "") +
    `<div class="hint"><span class="d">Click to flip</span><span class="m">Tap to flip · swipe for next</span></div></div>`;

  let back = faceTop(c, rev ? "Front side" : "Answer") + `<div class="face-body">`;
  back += `<div class="sec"><div class="label">${esc(K.label)}</div>${sideHTML(K.text, K.img, false) || '<div class="muted">Nothing on this side</div>'}</div>`;
  if (rev && F.text) back += `<div class="sec"><div class="label">${esc(F.label)}</div><div class="muted pre">${esc(F.text)}</div></div>`;
  if (c.notes) back += `<div class="sec"><div class="label">Notes / Example</div><div class="ital pre">${esc(c.notes)}</div></div>`;
  if ((c.groups || []).length) back += `<div class="sec"><div class="label">Concept Groups</div><div class="gchips">${c.groups.map(g => `<span class="gchip">${esc(g)}</span>`).join("")}</div></div>`;
  if (c.sr_on) back += `<div class="sec"><span class="sr-chip">${ic("calendar")}${esc(srLine(c))}</span></div>`;
  $("#faceBack").innerHTML = back + `</div>`;

  const v = $("#voice");
  if (v) v.onclick = e => { e.stopPropagation(); speak(F.text, v); };
  $$("[data-edit]", card).forEach(b => b.onclick = e => { e.stopPropagation(); startEdit(b.dataset.edit); });
  const t = tagOf(c);
  $$("#tagbar .tag-btn").forEach(b => b.classList.toggle("on", b.dataset.tag === t));

  if (dir && !reduceMotion) {
    const w = $("#fcWrap");
    w.classList.remove("in-next", "in-prev"); void w.offsetWidth;
    w.classList.add(dir > 0 ? "in-next" : "in-prev");
  }
}
function resetDeckFilters() { $("#deckGroup").value = "all"; $("#deckFilter").value = "all"; buildDeck(); }
function speak(text, btn) {
  if (!window.speechSynthesis || !text) return;
  const u = new SpeechSynthesisUtterance(text);
  if (btn) { btn.classList.add("speaking"); u.onend = u.onerror = () => btn.classList.remove("speaking"); }
  speechSynthesis.cancel(); speechSynthesis.speak(u);
}
function go(d) { if (!deck.length) return; idx = (idx + d + deck.length) % deck.length; showCard(d); }
function flip() { if (deck.length) $("#card").classList.toggle("flipped"); }

/* swipe */
let touchStart = null, swiped = false;
const fcWrap = $("#fcWrap");
fcWrap.addEventListener("touchstart", e => { const t = e.touches[0]; touchStart = { x: t.clientX, y: t.clientY }; swiped = false; }, { passive: true });
fcWrap.addEventListener("touchend", e => {
  if (!touchStart) return;
  const t = e.changedTouches[0], dx = t.clientX - touchStart.x, dy = t.clientY - touchStart.y;
  touchStart = null;
  if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3) { swiped = true; go(dx < 0 ? 1 : -1); }
});
/* 3D tilt + glare (mouse only) */
const fcTilt = $("#fcTilt");
fcTilt.addEventListener("pointermove", e => {
  if (e.pointerType !== "mouse" || reduceMotion) return;
  const r = fcTilt.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
  fcTilt.classList.add("tilting");
  fcTilt.style.transform = `rotateX(${(.5 - y) * 7}deg) rotateY(${(x - .5) * 9}deg)`;
  const flipped = $("#card").classList.contains("flipped");
  fcTilt.style.setProperty("--gx", (flipped ? 1 - x : x) * 100 + "%");
  fcTilt.style.setProperty("--gy", y * 100 + "%");
});
fcTilt.addEventListener("pointerleave", () => { fcTilt.classList.remove("tilting"); fcTilt.style.transform = ""; });

$("#card").addEventListener("click", () => { if (swiped) { swiped = false; return; } flip(); });
$("#prev").onclick = () => go(-1);
$("#next").onclick = () => go(1);
$("#mPrev").onclick = () => go(-1);
$("#mNext").onclick = () => go(1);
$("#mFlip").onclick = flip;
$("#newDeck").onclick = () => { buildDeck(); if (isMobile()) $("#deckOpts").classList.remove("show"); };
$("#optsToggle").onclick = () => $("#deckOpts").classList.toggle("show");
["deckGroup", "deckFilter", "deckSize", "deckSide"].forEach(id => $("#" + id).onchange = buildDeck);
$$("#tagbar .tag-btn").forEach(b => b.onclick = () => {
  if (!deck.length) return;
  setTag(deck[idx].c, b.dataset.tag, b);
  showCard();
});
document.addEventListener("keydown", e => {
  if (e.key === "Escape") { closePopover(); closeModal(); }
  if (document.body.dataset.screen !== "app" || currentView() !== "flash") return;
  if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) || e.metaKey || e.ctrlKey) return;
  if (e.key === "ArrowLeft") go(-1);
  else if (e.key === "ArrowRight") go(1);
  else if (e.key === " ") { e.preventDefault(); flip(); }
  else if (/^[1-5]$/.test(e.key) && deck.length) {
    const b = $(`#tagbar [data-tag="${TAGS[+e.key - 1]}"]`);
    setTag(deck[idx].c, b.dataset.tag, b); showCard();
  }
});

/* ================================================================
   Card list
   ================================================================ */
let listFilter = "all", listSort = "default", listQuery = "", compactMode = false;
function updateCounts(pool) {
  const c = { all: pool.length, learning: 0, almost: 0, learned: 0, confused: 0, hard: 0, unmarked: 0 };
  pool.forEach(x => { c[tagOf(x)]++; });
  for (const k in c) { const el = $("#f-" + k); if (el) el.textContent = c[k]; }
}
function tagButtons(c) {
  const t = tagOf(c);
  return TAGS.map(tg => `<button class="tag-btn st-${tg} ${t === tg ? "on" : ""}" data-id="${esc(c.id)}" data-t="${tg}">${cap(tg)}</button>`).join("");
}
function renderList(animate) {
  const box = $("#wordList");
  box.classList.toggle("stagger", !!animate && !reduceMotion);
  if (!loaded) { box.classList.remove("compact"); box.innerHTML = '<div class="skeleton sk-item"></div>'.repeat(4); return; }
  const gsel = $("#listGroup");
  fillGroupSelect(gsel);
  const inG = cards.filter(c => inGroup(c, gsel.value));
  updateCounts(inG);
  let items = inG.filter(c => {
    if (listFilter !== "all" && tagOf(c) !== listFilter) return false;
    if (listQuery) {
      const hay = [c.front, c.back, c.notes, (c.groups || []).join(" ")].join(" ").toLowerCase();
      if (!hay.includes(listQuery.toLowerCase())) return false;
    }
    return true;
  });
  if (listSort === "alpha") items = items.slice().sort((a, b) => titleOf(a).localeCompare(titleOf(b)));
  if (listSort === "newest") items = items.slice().reverse();
  $("#listCount").textContent = items.length + (items.length === 1 ? " card" : " cards");

  if (!items.length) {
    box.classList.remove("compact");
    box.innerHTML = cards.length ? '<div class="empty"><h3>No cards match</h3>Try another search or filter.</div>'
      : `<div class="empty"><div class="big">${ic("list")}</div><h3>No cards yet</h3>Everything you add will show up here.<br>
         <button class="btn btn-primary" data-action="go-add">${ic("plus")} Add Card</button></div>`;
    return;
  }
  if (compactMode) {
    box.classList.add("compact");
    box.innerHTML = items.map((c, i) => `<div class="chip st-${tagOf(c)}" style="--i:${Math.min(i, 30)}" data-id="${esc(c.id)}">${esc(titleOf(c))}</div>`).join("");
    $$(".chip", box).forEach(ch => ch.onclick = e => { e.stopPropagation(); openPopover(ch); });
    return;
  }
  box.classList.remove("compact");
  box.innerHTML = items.map((c, i) => {
    const T = TYPES[c.type] || TYPES.other;
    const thumb = c.front_img ? `<img class="wi-thumb" src="${esc(imgUrl(c.front_img))}" alt="" loading="lazy">` : "";
    const showFront = c.front_img || (c.front || "").includes("\n");
    return `<div class="word-item st-${tagOf(c)}" style="--i:${Math.min(i, 15)}" data-card="${esc(c.id)}">
      <div class="wi-head"><div class="wi-left">${thumb}<div class="wi-text"><div class="wi-word">${esc(titleOf(c))}</div><div class="wi-meaning">${esc(previewOf(c))}</div></div></div><span class="wi-right">${srPill(c)}<span class="wi-chev">${ic("right")}</span></span></div>
      <div class="wi-detail"><div><div class="wi-detail-in">
        ${showFront ? `<div class="sec"><div class="label">${esc(T.front)}</div>${sideHTML(c.front, c.front_img, false)}</div>` : ""}
        <div class="sec"><div class="label">${esc(T.back)}</div>${sideHTML(c.back, c.back_img, false) || '<div class="muted">Nothing on this side</div>'}</div>
        ${c.notes ? `<div class="sec"><div class="label">Notes / Example</div><div class="ital pre">${esc(c.notes)}</div></div>` : ""}
        ${(c.groups || []).length ? `<div class="sec"><div class="label">Concept Groups</div><div class="gchips">${c.groups.map(g => `<span class="gchip">${esc(g)}</span>`).join("")}</div></div>` : ""}
        ${c.sr_on ? `<div class="sec"><span class="sr-chip">${ic("calendar")}${esc(srLine(c))}</span></div>` : ""}
        <div class="wi-tags">${tagButtons(c)}</div>
        <div class="wi-actions">
          <button class="btn btn-ghost btn-sm" data-edit="${esc(c.id)}">${ic("edit")} Edit</button>
          <button class="btn btn-danger btn-sm" data-del="${esc(c.id)}">${ic("trash")} Delete</button>
        </div>
      </div></div></div></div>`;
  }).join("");
  $$(".wi-head", box).forEach(h => h.onclick = () => h.parentElement.classList.toggle("open"));
  $$(".wi-tags .tag-btn", box).forEach(b => b.onclick = e => {
    e.stopPropagation();
    const c = byId(b.dataset.id);
    setTag(c, b.dataset.t, b);
    const item = b.closest(".word-item");
    item.className = `word-item st-${tagOf(c)} open`;
    $$(".tag-btn", item).forEach(x => x.classList.toggle("on", x.dataset.t === tagOf(c)));
    updateCounts(cards.filter(x => inGroup(x, gsel.value)));
  });
  $$("[data-edit]", box).forEach(b => b.onclick = () => startEdit(b.dataset.edit));
  $$("[data-del]", box).forEach(b => b.onclick = () => deleteCard(b.dataset.del));
}

/* popover (bottom sheet on phones) */
const pop = $("#popover"), scrim = $("#scrim");
function closePopover() { pop.classList.remove("show"); if (!$("#accModal").classList.contains("show")) scrim.classList.remove("show"); }
function openPopover(chip) {
  const c = byId(chip.dataset.id); if (!c) return;
  const T = TYPES[c.type] || TYPES.other;
  pop.innerHTML = `<div class="grabber"></div>${c.front_img ? `<img class="card-img" src="${esc(imgUrl(c.front_img))}" alt="">` : ""}
    <div class="pw">${esc(c.front || "")}</div>
    <div class="label">${esc(T.back)}</div>
    <div style="margin-bottom:10px">${sideHTML(c.back, c.back_img, false) || '<span class="muted">Nothing on this side</span>'}</div>
    ${c.notes ? `<div class="ital pre" style="font-size:.86rem;margin-bottom:10px">${esc(c.notes)}</div>` : ""}
    <div class="wi-tags">${tagButtons(c)}</div>
    <div class="wi-actions"><button class="btn btn-ghost btn-sm" data-edit="${esc(c.id)}">${ic("edit")} Edit</button></div>`;
  $$(".tag-btn", pop).forEach(b => b.onclick = e => {
    e.stopPropagation();
    setTag(c, b.dataset.t, b);
    chip.className = "chip st-" + tagOf(c);
    $$(".tag-btn", pop).forEach(x => x.classList.toggle("on", x.dataset.t === tagOf(c)));
    updateCounts(cards.filter(x => inGroup(x, $("#listGroup").value)));
  });
  $("[data-edit]", pop).onclick = () => { closePopover(); startEdit(c.id); };
  if (isMobile()) {
    pop.classList.add("sheet"); pop.style.left = ""; pop.style.top = "";
    scrim.classList.add("show");
    requestAnimationFrame(() => pop.classList.add("show"));
    return;
  }
  pop.classList.remove("sheet");
  const r = chip.getBoundingClientRect();
  pop.classList.add("show");
  let left = r.left, top = r.bottom + 8;
  if (left + pop.offsetWidth > innerWidth - 10) left = innerWidth - pop.offsetWidth - 10;
  if (top + pop.offsetHeight > innerHeight - 10) top = r.top - pop.offsetHeight - 8;
  pop.style.left = Math.max(10, left) + "px"; pop.style.top = Math.max(10, top) + "px";
}
document.addEventListener("click", e => {
  if (pop.classList.contains("show") && !pop.contains(e.target) && !e.target.classList.contains("chip")) closePopover();
});
scrim.addEventListener("click", () => { closePopover(); closeModal(); });
$("#search").oninput = e => { listQuery = e.target.value; renderList(); };
$("#sortSel").onchange = e => { listSort = e.target.value; renderList(true); };
$("#listGroup").onchange = () => renderList(true);
$$("#filters .filter-btn").forEach(b => b.onclick = () => {
  $$("#filters .filter-btn").forEach(x => x.classList.remove("active"));
  b.classList.add("active"); listFilter = b.dataset.filter; renderList(true);
});
$("#compactBtn").onclick = function () {
  compactMode = !compactMode;
  this.textContent = compactMode ? "Full View" : "Compact";
  this.classList.toggle("active", compactMode);
  $("#list").classList.toggle("wide", compactMode);
  renderList(true);
};

/* ================================================================
   Concept groups
   ================================================================ */
function renderGroups(q, animate) {
  q = (q || "").toLowerCase();
  const box = $("#groupList");
  box.classList.toggle("stagger", !!animate && !reduceMotion);
  if (!loaded) { box.innerHTML = '<div class="skeleton sk-item"></div>'.repeat(3); return; }
  const all = groups.map(n => ({ name: n, list: cards.filter(c => (c.groups || []).includes(n)), real: true }));
  const ung = cards.filter(c => !(c.groups || []).length);
  if (ung.length && groups.length) all.push({ name: "Ungrouped", list: ung, real: false });
  const shown = all.filter(g => !q || g.name.toLowerCase().includes(q) || g.list.some(c => [c.front, c.back].join(" ").toLowerCase().includes(q)));
  if (!groups.length) {
    box.innerHTML = `<div class="empty"><div class="big">${ic("grid")}</div><h3>No concept groups yet</h3>Create one above, or add groups while adding a card.</div>`;
    return;
  }
  if (!shown.length) { box.innerHTML = '<div class="empty"><h3>No groups match</h3>Try another search.</div>'; return; }
  box.innerHTML = shown.map((g, i) => {
    const words = g.list.map(c => {
      const thumb = c.front_img ? `<img class="wi-thumb" src="${esc(imgUrl(c.front_img))}" alt="" loading="lazy">` : "";
      const b = previewOf(c);
      return `<div class="cg-word" data-edit="${esc(c.id)}">${thumb}<div><div class="cg-w">${esc(titleOf(c))}</div>${b ? `<div class="cg-b">${esc(b)}</div>` : ""}</div></div>`;
    }).join("") || '<div class="muted small" style="padding:10px 0">No cards in this group yet.</div>';
    const tools = `<button class="btn btn-primary btn-sm" data-study="${i}" ${g.list.length ? "" : "disabled"}>${ic("play")} Study</button>` +
      (g.real ? `<button class="btn btn-ghost btn-sm" data-ren="${i}">${ic("edit")} Rename</button><button class="btn btn-danger btn-sm" data-delg="${i}">${ic("trash")}</button>` : "");
    return `<div class="group ${q ? "open" : ""}" style="--i:${Math.min(i, 15)}"><div class="group-head">
      <div class="gh-left"><div class="gh-icon ${g.real ? "" : "plain"}">${esc([...g.name][0] || "#")}</div><div><div class="gh-name">${esc(g.name)}</div><div class="gh-count">${g.list.length} card${g.list.length === 1 ? "" : "s"}</div></div></div>
      <span class="gh-right">${tools}</span></div><div class="group-body"><div>${words}</div></div></div>`;
  }).join("");
  $$(".group-head", box).forEach(h => h.onclick = () => h.parentElement.classList.toggle("open"));
  $$("[data-edit]", box).forEach(el => el.onclick = () => startEdit(el.dataset.edit));
  $$("[data-study]", box).forEach(b => b.onclick = e => {
    e.stopPropagation();
    const g = shown[b.dataset.study];
    showView("flash");
    fillGroupSelect($("#deckGroup"));
    $("#deckGroup").value = g.real ? "g:" + g.name : "none";
    $("#deckFilter").value = "all";
    buildDeck();
  });
  $$("[data-ren]", box).forEach(b => b.onclick = async e => {
    e.stopPropagation();
    const old = shown[b.dataset.ren].name;
    const nn = (prompt("Rename group:", old) || "").trim();
    if (!nn || nn === old) return;
    const { error } = await sb.rpc("rename_group", { old_name: old, new_name: nn });
    if (error) return toast("Couldn't rename: " + error.message, "err");
    cards.forEach(c => { if ((c.groups || []).includes(old)) c.groups = [...new Set(c.groups.map(x => x === old ? nn : x))]; });
    groups = [...new Set(groups.map(x => x === old ? nn : x))];
    renderGroups($("#cgSearch").value); updateSubline(); toast("Group renamed");
  });
  $$("[data-delg]", box).forEach(b => b.onclick = async e => {
    e.stopPropagation();
    const g = shown[b.dataset.delg];
    if (!confirm(`Delete the group "${g.name}"?\nThe ${g.list.length} card(s) inside are kept. They just won't be in this group anymore.`)) return;
    const { error } = await sb.rpc("delete_group", { group_name: g.name });
    if (error) return toast("Couldn't delete: " + error.message, "err");
    g.list.forEach(c => { c.groups = c.groups.filter(x => x !== g.name); });
    groups = groups.filter(x => x !== g.name);
    renderGroups($("#cgSearch").value); updateSubline(); toast("Group deleted");
  });
}
$("#cgSearch").oninput = e => renderGroups(e.target.value);
async function addGroupFromInput() {
  const inp = $("#newGroupName"), n = inp.value.trim();
  if (!n) return;
  if (groups.includes(n)) return toast("That group already exists", "err");
  groups.push(n);
  inp.value = "";
  renderGroups($("#cgSearch").value); updateSubline();
  const { error } = await sb.from("groups").insert({ user_id: user.id, name: n });
  if (error && error.code !== "23505") {
    groups = groups.filter(x => x !== n);
    renderGroups($("#cgSearch").value); updateSubline();
    return toast("Couldn't create group: " + error.message, "err");
  }
  toast("Group created");
}
$("#addGroupBtn").onclick = addGroupFromInput;
$("#newGroupName").onkeydown = e => { if (e.key === "Enter") addGroupFromInput(); };

/* ================================================================
   Add / edit form
   ================================================================ */
let editingId = null, formType = "word", formGroups = [], lastSide = "front", returnView = "flash", saving = false;
const emptyImg = () => ({ path: "", blob: null, url: "" });
const formImgs = { front: emptyImg(), back: emptyImg() };

function setType(t) {
  formType = t;
  const btns = $$("#typeSeg button");
  btns.forEach(b => b.classList.toggle("on", b.dataset.type === t));
  $("#typeSeg").dataset.i = btns.findIndex(b => b.dataset.type === t);
  const T = TYPES[t];
  $("#frontLabel").textContent = "Front · " + T.front;
  $("#backLabel").textContent = "Back · " + T.back;
  $("#fFront").placeholder = T.fph;
  $("#fBack").placeholder = T.bph;
}
$$("#typeSeg button").forEach(b => b.onclick = () => setType(b.dataset.type));

function drawDrop(side) {
  const z = $("#drop-" + side), im = $("img", z), f = formImgs[side];
  const src = f.url || imgUrl(f.path);
  z.classList.toggle("has", !!src);
  if (src) im.src = src; else im.removeAttribute("src");
}
function compressImage(file) {
  return new Promise((res, rej) => {
    if (file.type === "image/gif" || file.type === "image/svg+xml") return res(file);
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => {
      const MAX = 1400, s = Math.min(1, MAX / Math.max(im.naturalWidth, im.naturalHeight));
      const w = Math.round(im.naturalWidth * s), h = Math.round(im.naturalHeight * s);
      const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
      cv.getContext("2d").drawImage(im, 0, 0, w, h);
      URL.revokeObjectURL(url);
      const finish = blob => res(blob && blob.size < file.size || s < 1 ? (blob || file) : file);
      cv.toBlob(b => {
        if (b && b.type === "image/webp") return finish(b);
        if (file.type === "image/png") cv.toBlob(finish, "image/png");
        else cv.toBlob(finish, "image/jpeg", .85);
      }, "image/webp", .85);
    };
    im.onerror = () => { URL.revokeObjectURL(url); rej(new Error("This image format can't be read by your browser.")); };
    im.src = url;
  });
}
async function setImg(side, file) {
  if (!file || !file.type.startsWith("image/")) return;
  try {
    const blob = await compressImage(file);
    if (blob.size > 5 * 1024 * 1024) return toast("That image is too large (max 5 MB).", "err");
    formImgs[side] = { path: "", blob, url: URL.createObjectURL(blob) };
    drawDrop(side);
  } catch (e) { toast(e.message || "Couldn't load image", "err"); }
}
["front", "back"].forEach(side => {
  const z = $("#drop-" + side), inp = $("input", z), box = z.parentElement;
  z.onclick = e => { if (e.target.closest(".rm")) return; lastSide = side; inp.click(); };
  inp.onchange = async () => { if (inp.files[0]) await setImg(side, inp.files[0]); inp.value = ""; };
  z.ondragover = e => { e.preventDefault(); z.classList.add("over"); };
  z.ondragleave = () => z.classList.remove("over");
  z.ondrop = async e => {
    e.preventDefault(); z.classList.remove("over");
    await setImg(side, [...e.dataTransfer.files].find(f => f.type.startsWith("image/")));
  };
  $(".rm", z).onclick = e => { e.stopPropagation(); formImgs[side] = emptyImg(); drawDrop(side); };
  box.addEventListener("focusin", () => { lastSide = side; markSide(); });
  box.addEventListener("mousedown", () => { lastSide = side; markSide(); });
});
function markSide() { $$(".side-box").forEach(b => b.classList.toggle("focus", b.dataset.side === lastSide)); }
document.addEventListener("paste", async e => {
  if (document.body.dataset.screen !== "app" || currentView() !== "add") return;
  const item = [...((e.clipboardData && e.clipboardData.items) || [])].find(i => i.type.startsWith("image/"));
  if (!item) return;
  e.preventDefault();
  await setImg(lastSide, item.getAsFile());
});

/* groups picker */
function renderGroupPicker() {
  $("#gchosen").innerHTML = formGroups.map((g, i) => `<span class="gchip">${esc(g)}<span class="x" data-i="${i}" title="Remove">${ic("x")}</span></span>`).join("");
  $$("#gchosen .x").forEach(x => x.onclick = e => { e.stopPropagation(); formGroups.splice(+x.dataset.i, 1); renderGroupPicker(); });
  $("#groupDatalist").innerHTML = groups.filter(g => !formGroups.includes(g)).map(g => `<option value="${esc(g)}">`).join("");
  const sug = $("#gsuggest");
  sug.innerHTML = groups.length ? `<span class="muted small">Tap to add:</span>` +
    groups.map(g => `<button type="button" class="${formGroups.includes(g) ? "on" : ""}" data-g="${esc(g)}">${formGroups.includes(g) ? ic("check") : ""}${esc(g)}</button>`).join("") : "";
  $$("button", sug).forEach(b => b.onclick = () => {
    const g = b.dataset.g;
    formGroups = formGroups.includes(g) ? formGroups.filter(x => x !== g) : [...formGroups, g];
    renderGroupPicker();
  });
}
function commitGroupText() {
  const inp = $("#gtext");
  inp.value.split(",").map(s => s.trim()).filter(Boolean).forEach(g => { if (!formGroups.includes(g)) formGroups.push(g); });
  inp.value = ""; renderGroupPicker();
}
$("#ginput").onclick = () => $("#gtext").focus();
$("#gtext").onkeydown = e => {
  if (e.key === "Enter" || e.key === ",") { e.preventDefault(); commitGroupText(); }
  if (e.key === "Backspace" && !e.target.value && formGroups.length) { formGroups.pop(); renderGroupPicker(); }
};
$("#gtext").onchange = e => { if (groups.includes(e.target.value.trim())) commitGroupText(); };
$("#gtext").onblur = commitGroupText;

function setNavAddLabel(editing) {
  $("#navAddLong").textContent = editing ? "Edit Card" : "Add Card";
  $("#navAddShort").textContent = editing ? "Edit" : "Add";
}
function resetForm(keepTypeAndGroups) {
  editingId = null;
  $("#fFront").value = ""; $("#fBack").value = ""; $("#fNotes").value = "";
  formImgs.front = emptyImg(); formImgs.back = emptyImg();
  drawDrop("front"); drawDrop("back");
  if (!keepTypeAndGroups) { formGroups = []; setType("word"); }
  $("#formTitle").textContent = "Add a new card";
  $("#formSub").textContent = "Text, images, or both on each side.";
  $("#cancelEdit").hidden = true;
  $("#deleteEdit").hidden = true;
  $("#saveAnother").hidden = false;
  $("#saveCard .btn-label").textContent = "Save Card";
  setNavAddLabel(false);
  lastSide = "front"; markSide();
  if (keepTypeAndGroups) {
    // "Save + Next": keep the same review choice for the next card
    const on = $("#srOn").checked, sched = $("#srSched").value, custom = $("#srCustom").value;
    srFormInit(null);
    $("#srOn").checked = on; $("#srSched").value = sched; $("#srCustom").value = custom;
    srRefresh(true);
  } else srFormInit(null);
  renderGroupPicker();
}

/* ---------- spaced repetition section of the form ---------- */
let srEditCard = null;
function srFormInit(c) {
  srEditCard = c;
  $("#srOn").checked = c ? !!c.sr_on : !!settings.auto_new;
  const sel = $("#srSched");
  sel.innerHTML = `<option value="default">My series (${settings.default_steps.join(", ")} days)</option>` +
    PRESETS.map(p => `<option value="${p.key}">${p.name} (${p.steps.join(", ")})</option>`).join("") +
    `<option value="custom">Custom...</option>`;
  let val = "default";
  if (c && c.sr_steps && c.sr_steps.length) {
    const p = PRESETS.find(p => p.steps.join() === c.sr_steps.join());
    val = p ? p.key : "custom";
    $("#srCustom").value = c.sr_steps.join(", ");
  } else $("#srCustom").value = "";
  sel.value = val;
  $("#srDate").value = "";
  $("#srDate").min = toDateInput(new Date());
  srRefresh(true);
}
function srFormSteps() {
  const v = $("#srSched").value;
  if (v === "default") return { steps: null, list: settings.default_steps };
  if (v === "custom") { const s = parseSteps($("#srCustom").value); return { steps: s, list: s, custom: true }; }
  const p = PRESETS.find(p => p.key === v);
  return { steps: p.steps, list: p.steps };
}
function srRefresh(resetStart) {
  const on = $("#srOn").checked, c = srEditCard;
  $("#srOpts").hidden = !on;
  $(".sr-field").classList.toggle("on", on);
  if (!on) return;
  $("#srCustomWrap").hidden = $("#srSched").value !== "custom";
  const { list } = srFormSteps();
  const startSel = $("#srStart"), prev = startSel.value;
  const opts = [];
  if (c && srActive(c)) opts.push(["keep", `Keep current (${whenPhrase(c.due_at)})`]);
  if (c && c.sr_on && c.sr_done) opts.push(["keep", "Keep as completed"]);
  opts.push(["schedule", list ? `Follow the series (${whenPhrase(addDaysIso(list[0]))})` : "Follow the series"]);
  opts.push(["today", "Today"], ["date", "Pick a date"]);
  startSel.innerHTML = opts.map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join("");
  startSel.value = !resetStart && opts.some(o => o[0] === prev) ? prev : opts[0][0];
  $("#srDateWrap").hidden = startSel.value !== "date";
  $("#srStatus").textContent = c && c.sr_on ? (c.review_count ? `${srLine(c)} · reviewed ${plural(c.review_count, "time")}` : srLine(c)) : "";
  $("#srPreview").innerHTML = list ? stepsPreview(list) : `<div class="muted small" style="margin-top:10px">Enter days separated by commas, for example 3, 7, 30</div>`;
}
$("#srOn").addEventListener("change", () => srRefresh(true));
$("#srSched").addEventListener("change", () => srRefresh(false));
$("#srCustom").addEventListener("input", () => srRefresh(false));
$("#srStart").addEventListener("change", () => {
  $("#srDateWrap").hidden = $("#srStart").value !== "date";
  if ($("#srStart").value === "date" && !$("#srDate").value) $("#srDate").value = toDateInput(new Date(addDaysIso(1)));
});
// returns the fields to save, {} when nothing changes, or {error}
function srFormFields(old) {
  const on = $("#srOn").checked;
  if (!on) return old && old.sr_on ? { sr_on: false, sr_done: false, sr_step: 0, due_at: null } : {};
  const { steps, list, custom } = srFormSteps();
  if (custom && !steps) return { error: "Enter your custom series as whole days, like 3, 7, 30" };
  const start = $("#srStart").value;
  const f = { sr_on: true, sr_steps: steps };
  if (start === "keep") return f;
  if (start === "date") {
    if (!$("#srDate").value) return { error: "Pick a date for the next review" };
    Object.assign(f, { due_at: dateInputToIso($("#srDate").value), sr_done: false, sr_step: old && old.sr_on && !old.sr_done ? (old.sr_step || 0) : 0 });
  } else {
    Object.assign(f, { sr_done: false, sr_step: 0, due_at: start === "today" ? startOfDay().toISOString() : addDaysIso(list[0]) });
  }
  return f;
}
function startEdit(id) {
  const c = byId(id); if (!c) return;
  returnView = currentView() === "add" ? "flash" : currentView();
  editingId = id;
  setType(c.type || "other");
  $("#fFront").value = c.front || "";
  $("#fBack").value = c.back || "";
  $("#fNotes").value = c.notes || "";
  formImgs.front = { path: c.front_img || "", blob: null, url: "" };
  formImgs.back = { path: c.back_img || "", blob: null, url: "" };
  drawDrop("front"); drawDrop("back");
  formGroups = [...(c.groups || [])];
  srFormInit(c);
  $("#formTitle").textContent = "Edit card";
  $("#formSub").textContent = "Changes are saved when you press Save.";
  $("#cancelEdit").hidden = false;
  $("#deleteEdit").hidden = false;
  $("#saveAnother").hidden = true;
  $("#saveCard .btn-label").textContent = "Save Changes";
  setNavAddLabel(true);
  showView("add");
}
async function uploadSide(side, uploaded) {
  const f = formImgs[side];
  if (!f.blob) return f.path || null;
  const path = `${user.id}/${uuid()}.${EXT[f.blob.type] || "img"}`;
  check(await sb.storage.from(BUCKET).upload(path, f.blob, { contentType: f.blob.type, cacheControl: "31536000", upsert: false }));
  urls[path] = f.url;
  uploaded.push(path);
  return path;
}
async function saveCard(addAnother) {
  if (saving) return;
  commitGroupText();
  const front = $("#fFront").value.trim(), back = $("#fBack").value.trim(), notes = $("#fNotes").value.trim();
  const hasImg = s => !!(formImgs[s].blob || formImgs[s].path);
  if (!front && !hasImg("front")) { toast("Add text or an image to the front side", "err"); $("#fFront").focus(); return; }
  if (!back && !hasImg("back")) { toast("Add text or an image to the back side", "err"); $("#fBack").focus(); return; }
  const srFields = srFormFields(editingId ? byId(editingId) : null);
  if (srFields.error) { toast(srFields.error, "err"); return; }

  saving = true;
  const btn = addAnother ? $("#saveAnother") : $("#saveCard");
  setBusy(btn, true);
  const uploaded = [];
  try {
    const row = {
      type: formType, front, back, notes, groups: [...formGroups],
      front_img: await uploadSide("front", uploaded),
      back_img: await uploadSide("back", uploaded),
      ...srFields
    };
    await ensureGroups(formGroups);
    if (editingId) {
      const old = byId(editingId);
      const data = check(await sb.from("cards").update({ ...row, updated_at: new Date().toISOString() }).eq("id", editingId).select().single());
      const stale = [old.front_img, old.back_img].filter(p => p && p !== data.front_img && p !== data.back_img);
      Object.assign(old, data);
      if (stale.length) sb.storage.from(BUCKET).remove(stale).catch(() => {});
      resetForm();
      updateSubline();
      showView(returnView);
      toast("Changes saved");
    } else {
      const data = check(await sb.from("cards").insert({ ...row, user_id: user.id, status: "" }).select().single());
      cards.push(data);
      if (inGroup(data, $("#deckGroup").value) && ["all", "unmarked"].includes($("#deckFilter").value)) deck.push({ c: data, rev: pickSide() });
      updateSubline();
      resetForm(true);
      burst(btn, "#7c6cff");
      toast(addAnother ? "Saved. Add the next one" : "Card saved");
      if (addAnother && !isMobile()) $("#fFront").focus();
      else window.scrollTo({ top: 0, behavior: "smooth" });
    }
  } catch (err) {
    if (uploaded.length) sb.storage.from(BUCKET).remove(uploaded).catch(() => {});
    toast("Couldn't save: " + (err.message || err), "err");
  } finally {
    saving = false;
    setBusy(btn, false);
  }
}
async function deleteCard(id) {
  const c = byId(id); if (!c) return;
  if (!confirm(`Delete this card?\n\n"${titleOf(c)}"`)) return;
  const { error } = await sb.from("cards").delete().eq("id", id);
  if (error) return toast("Couldn't delete: " + error.message, "err");
  const imgs = [c.front_img, c.back_img].filter(Boolean);
  if (imgs.length) sb.storage.from(BUCKET).remove(imgs).catch(() => {});
  cards = cards.filter(x => x.id !== id);
  deck = deck.filter(d => d.c.id !== id);
  if (idx >= deck.length) idx = Math.max(0, deck.length - 1);
  updateSubline();
  toast("Card deleted");
  if (editingId === id) { resetForm(); showView(returnView); return; }
  refreshCurrent();
}
$("#saveCard").onclick = () => saveCard(false);
$("#saveAnother").onclick = () => saveCard(true);
$("#cancelEdit").onclick = () => { resetForm(); showView(returnView); };
$("#deleteEdit").onclick = () => deleteCard(editingId);
$("#add").addEventListener("keydown", e => {
  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); saveCard(!editingId); }
});

/* ================================================================
   Review (spaced repetition)
   ================================================================ */
function renderReview() {
  if (!loaded) {
    $("#rvHero").innerHTML = `<div class="skeleton" style="height:86px;width:100%;border-radius:16px"></div>`;
    $("#rvUpcoming").innerHTML = '<div class="skeleton sk-item"></div>'.repeat(2);
    return;
  }
  const due = dueCards(), active = cards.filter(srActive), done = cards.filter(c => c.sr_on && c.sr_done);
  const week = active.filter(c => { const n = daysUntil(c.due_at); return n >= 1 && n <= 7; }).length;
  $("#rvDue").textContent = due.length;
  $("#rvWeek").textContent = week;
  $("#rvActive").textContent = active.length;
  $("#rvDone").textContent = done.length;

  const hero = $("#rvHero");
  if (due.length) {
    const groupsDue = [...new Set(due.flatMap(c => c.groups || []))].slice(0, 3);
    hero.innerHTML = `<div class="rv-ring"><b>${due.length}</b></div>
      <div><h2>${plural(due.length, "card")} ready for review</h2>
      <p>${groupsDue.length ? "From " + groupsDue.map(esc).join(", ") + ". " : ""}A few minutes now keeps them in your memory.</p></div>
      <button class="btn btn-primary btn-lg" id="rvStart">${ic("play")} Start review</button>`;
    $("#rvStart").onclick = startReview;
  } else if (active.length) {
    const next = active.slice().sort((a, b) => new Date(a.due_at) - new Date(b.due_at))[0];
    hero.innerHTML = `<div class="rv-ring calm">${ic("check")}</div>
      <div><h2>All caught up</h2><p>Your next review is ${whenPhrase(next.due_at)}. Nice work.</p></div>`;
  } else {
    hero.innerHTML = `<div class="rv-ring calm">${ic("calendar")}</div>
      <div><h2>No cards on a schedule yet</h2><p>Turn on spaced repetition for a card in the editor, or schedule a whole group below. Cards then come back on your series, like 3, 7 and 30 days.</p></div>`;
  }

  // upcoming, grouped by day
  const byDay = new Map();
  active.filter(c => daysUntil(c.due_at) >= 1).sort((a, b) => new Date(a.due_at) - new Date(b.due_at)).forEach(c => {
    const k = toDateInput(new Date(c.due_at));
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k).push(c);
  });
  const days = [...byDay.entries()].slice(0, 10);
  $("#rvUpcoming").innerHTML = days.length ? days.map(([k, list], i) => {
    const iso = list[0].due_at, n = daysUntil(iso);
    const head = n === 1 ? "Tomorrow" : fmtDate(iso, { weekday: "short", month: "short", day: "numeric" });
    const chips = list.slice(0, 12).map(c => `<span class="up-chip" data-edit="${esc(c.id)}">${esc(titleOf(c))}</span>`).join("") +
      (list.length > 12 ? `<span class="muted small">+${list.length - 12} more</span>` : "");
    return `<div class="up-day" style="--i:${i}"><div class="up-date">${head}<span>${plural(list.length, "card")} · ${n === 1 ? "1 day" : n + " days"}</span></div><div class="up-cards">${chips}</div></div>`;
  }).join("") : `<div class="up-empty">Nothing scheduled after today yet.</div>`;
  $$("#rvUpcoming [data-edit]").forEach(el => el.onclick = () => startEdit(el.dataset.edit));

  fillGroupSelect($("#bulkGroup"));
  updateBulkBtn();
}

/* ---------- bulk scheduling ---------- */
function bulkPool() { const g = $("#bulkGroup").value; return cards.filter(c => inGroup(c, g) && !srActive(c)); }
function updateBulkBtn() {
  const n = bulkPool().length;
  $("#bulkBtn").textContent = n ? `Schedule ${plural(n, "card")}` : "All scheduled";
  $("#bulkBtn").disabled = !n;
}
$("#bulkGroup").onchange = updateBulkBtn;
$("#bulkStart").onchange = () => {
  const d = $("#bulkStart").value === "date";
  $("#bulkDateWrap").hidden = !d;
  if (d && !$("#bulkDate").value) { $("#bulkDate").min = toDateInput(new Date()); $("#bulkDate").value = toDateInput(new Date(addDaysIso(1))); }
};
$("#bulkBtn").onclick = async () => {
  const pool = bulkPool();
  if (!pool.length) return;
  const start = $("#bulkStart").value;
  let due;
  if (start === "date") { if (!$("#bulkDate").value) return toast("Pick a date first", "err"); due = dateInputToIso($("#bulkDate").value); }
  else due = start === "today" ? startOfDay().toISOString() : addDaysIso(settings.default_steps[0]);
  const patch = { sr_on: true, sr_steps: null, sr_step: 0, sr_done: false, due_at: due };
  const btn = $("#bulkBtn");
  setBusy(btn, true);
  try {
    const ids = pool.map(c => c.id);
    for (let i = 0; i < ids.length; i += 200) check(await sb.from("cards").update(patch).in("id", ids.slice(i, i + 200)));
    pool.forEach(c => Object.assign(c, patch));
    burst(btn, "#7c6cff");
    toast(`${plural(pool.length, "card")} scheduled · first review ${whenPhrase(due)}`);
  } catch (err) { toast("Couldn't schedule: " + (err.message || err), "err"); }
  setBusy(btn, false);
  renderReview(); updateDueBadge();
};

/* ---------- review session ---------- */
let rvQueue = [], rvIdx = 0, rvRevealed = false, rvCount = 0;
function startReview() {
  rvQueue = dueCards();
  if (!rvQueue.length) return;
  rvIdx = 0; rvCount = 0;
  $("#rvHome").hidden = true;
  $("#rvSession").hidden = false;
  window.scrollTo(0, 0);
  showRv();
}
function endReview() {
  $("#rvSession").hidden = true;
  $("#rvHome").hidden = false;
  renderReview(); updateDueBadge();
}
function showRv(dir) {
  if (rvIdx >= rvQueue.length) {
    if (rvCount) {
      burst($("#rvCounter"), "#2ecc71"); setTimeout(() => burst($("#rvCounter"), "#ff6fae"), 180);
      toast(`Review done · ${plural(rvCount, "card")} reviewed`);
    }
    endReview();
    return;
  }
  const c = rvQueue[rvIdx], T = TYPES[c.type] || TYPES.other, steps = stepsOf(c);
  rvRevealed = false;
  $("#rvCard").classList.remove("flipped");
  $("#rvShowRow").hidden = false;
  $("#rvRate").hidden = true;
  $("#rvPickWrap").hidden = true;
  $("#rvCounter").textContent = `${rvIdx + 1} / ${rvQueue.length}`;
  $("#rvStep").textContent = `Review ${Math.min((c.sr_step || 0) + 1, steps.length)} of ${steps.length}`;
  $("#rvStep").className = "badge sr-chip";
  $("#rvProgress").style.width = (rvIdx / rvQueue.length * 100) + "%";
  const top = label => `<div class="face-top"><span class="type-pill">${esc(label)}</span><span class="face-tools">${daysUntil(c.due_at) < 0 ? '<span class="due-pill">Overdue</span>' : ""}</span></div>`;
  $("#rvFront").innerHTML = top(T.front) + `<div class="face-body">${sideHTML(c.front, c.front_img, true) || '<div class="muted">Nothing on this side</div>'}
    <div class="hint">Try to remember the answer, then reveal it</div></div>`;
  $("#rvBack").innerHTML = top("Answer") + `<div class="face-body">
    <div class="sec"><div class="label">${esc(T.back)}</div>${sideHTML(c.back, c.back_img, false) || '<div class="muted">Nothing on this side</div>'}</div>
    ${c.notes ? `<div class="sec"><div class="label">Notes / Example</div><div class="ital pre">${esc(c.notes)}</div></div>` : ""}</div>`;
  ["again", "hard", "good", "easy"].forEach(r => {
    const n = nextFor(c, r);
    $("#rl-" + r).textContent = n.done ? "Finish" : n.days === 1 ? "Tomorrow" : shortDays(n.days);
  });
  $("#rvPickDate").min = toDateInput(new Date(addDaysIso(1)));
  $("#rvPickDate").value = toDateInput(new Date(addDaysIso(nextFor(c, "good").days || 1)));
  if (dir && !reduceMotion) {
    const w = $("#rvWrap");
    w.classList.remove("in-next"); void w.offsetWidth; w.classList.add("in-next");
  }
}
function revealRv() {
  if (rvIdx >= rvQueue.length) return;
  $("#rvCard").classList.add("flipped");
  if (rvRevealed) return;
  rvRevealed = true;
  $("#rvShowRow").hidden = true;
  $("#rvRate").hidden = false;
}
async function applyReview(c, patch, btn, color) {
  const prev = { ...c };
  Object.assign(c, patch);
  rvCount++;
  if (btn && color) burst(btn, color);
  rvIdx++;
  showRv(1);
  updateDueBadge();
  const { error } = await sb.from("cards").update(patch).eq("id", c.id);
  if (error) { Object.assign(c, prev); toast("Couldn't save that review: " + error.message, "err"); updateDueBadge(); }
}
function rate(r, btn) {
  if (!rvRevealed || rvIdx >= rvQueue.length) return;
  const c = rvQueue[rvIdx], n = nextFor(c, r);
  const patch = { last_review_at: new Date().toISOString(), review_count: (c.review_count || 0) + 1 };
  if (n.done) Object.assign(patch, { sr_done: true, due_at: null, sr_step: stepsOf(c).length, status: "learned" });
  else Object.assign(patch, { sr_step: n.sr_step, due_at: addDaysIso(n.days) });
  if (n.done) toast("Series complete. Card marked Learned");
  const colors = { good: "#2ecc71", easy: "#4aa8ff" };
  applyReview(c, patch, btn, colors[r]);
}
$("#rvCard").addEventListener("click", () => rvRevealed ? $("#rvCard").classList.toggle("flipped") : revealRv());
$("#rvShow").onclick = revealRv;
$$("#rvRate .rate").forEach(b => b.onclick = () => rate(b.dataset.r, b));
$("#rvExit").onclick = endReview;
$("#rvPickBtn").onclick = () => { $("#rvPickWrap").hidden = !$("#rvPickWrap").hidden; };
$("#rvPickSet").onclick = () => {
  const v = $("#rvPickDate").value;
  if (!v) return toast("Pick a date first", "err");
  const c = rvQueue[rvIdx];
  if (!c) return;
  applyReview(c, { due_at: dateInputToIso(v), sr_done: false, last_review_at: new Date().toISOString(), review_count: (c.review_count || 0) + 1 }, $("#rvPickSet"), "#7c6cff");
  toast(`Next review ${whenPhrase(dateInputToIso(v))}`);
};
document.addEventListener("keydown", e => {
  if (document.body.dataset.screen !== "app" || currentView() !== "review" || $("#rvSession").hidden) return;
  if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) || e.metaKey || e.ctrlKey) return;
  if (e.key === " " || e.key === "Enter") { e.preventDefault(); revealRv(); }
  const r = { "1": "again", "2": "hard", "3": "good", "4": "easy" }[e.key];
  if (r && rvRevealed) rate(r, $(`#rvRate [data-r="${r}"]`));
});
/* swipe in review: left = Good, right = Again (after revealing) */
(() => {
  let s = null;
  const w = $("#rvWrap");
  w.addEventListener("touchstart", e => { s = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }, { passive: true });
  w.addEventListener("touchend", e => {
    if (!s || !rvRevealed) { s = null; return; }
    const dx = e.changedTouches[0].clientX - s.x, dy = e.changedTouches[0].clientY - s.y;
    s = null;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.4) rate(dx < 0 ? "good" : "again", $(`#rvRate [data-r="${dx < 0 ? "good" : "again"}"]`));
  });
})();

/* ---------- settings ---------- */
function fillSettingsForm() {
  $("#setSteps").value = settings.default_steps.join(", ");
  $("#setAfter").value = settings.after_series;
  $("#setAuto").checked = !!settings.auto_new;
  $("#setEmail").checked = !!settings.email_reminders;
  $("#setHour").innerHTML = Array.from({ length: 24 }, (_, h) =>
    `<option value="${h}">${new Date(2000, 0, 1, h).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</option>`).join("");
  $("#setHour").value = settings.reminder_hour;
  $("#setTz").textContent = "Your time zone: " + TZ.replace(/_/g, " ");
  $("#setEmailOpts").hidden = !settings.email_reminders;
  const n = $("#setNotice");
  n.hidden = settingsTableOk;
  if (!settingsTableOk) n.innerHTML = `Settings can't be saved yet. Run the latest <code>supabase/schema.sql</code> in the Supabase SQL Editor (see SETUP.md).`;
  renderPresets();
}
function renderPresets() {
  const cur = parseSteps($("#setSteps").value);
  $("#setPresets").innerHTML = PRESETS.map(p =>
    `<button type="button" class="preset ${cur && cur.join() === p.steps.join() ? "on" : ""}" data-p="${p.key}">${p.name}<em>${p.steps.join(", ")}</em></button>`).join("");
  $$("#setPresets .preset").forEach(b => b.onclick = () => {
    $("#setSteps").value = PRESETS.find(p => p.key === b.dataset.p).steps.join(", ");
    renderPresets();
  });
  $("#setPreview").innerHTML = cur ? stepsPreview(cur, $("#setAfter").value)
    : `<div class="muted small" style="margin-top:10px">Enter whole days separated by commas, for example 3, 7, 30</div>`;
}
$("#setSteps").addEventListener("input", renderPresets);
$("#setAfter").addEventListener("change", renderPresets);
$("#setEmail").addEventListener("change", () => { $("#setEmailOpts").hidden = !$("#setEmail").checked; });
async function persistSettings() {
  const steps = parseSteps($("#setSteps").value);
  if (!steps) throw new Error("Enter your series as whole days, like 3, 7, 30");
  const row = {
    user_id: user.id, default_steps: steps, after_series: $("#setAfter").value, auto_new: $("#setAuto").checked,
    email_reminders: $("#setEmail").checked, reminder_hour: +$("#setHour").value, timezone: TZ, updated_at: new Date().toISOString()
  };
  check(await sb.from("user_settings").upsert(row, { onConflict: "user_id" }));
  settings = { ...settings, ...row };
  settingsTableOk = true;
}
$("#saveSettings").onclick = async () => {
  const btn = $("#saveSettings");
  setBusy(btn, true);
  try {
    await persistSettings();
    fillSettingsForm();
    if (!editingId) resetForm();
    renderReview();
    toast(settings.email_reminders ? `Saved. Reminders at ${$("#setHour").selectedOptions[0].text} on days with reviews` : "Settings saved");
  } catch (err) { toast("Couldn't save: " + (err.message || err), "err"); }
  setBusy(btn, false);
};
$("#testEmail").onclick = async () => {
  const btn = $("#testEmail");
  setBusy(btn, true);
  try {
    const { data, error } = await sb.functions.invoke("review-reminders", { body: { test: true } });
    if (error) throw error;
    if (data && data.error) throw new Error(data.error);
    toast(`Test email sent to ${user.email}`);
  } catch (err) {
    toast("Couldn't send the email. The reminder server is not set up yet (SETUP.md, section 8).", "err");
    console.warn(err);
  }
  setBusy(btn, false);
};

/* ================================================================
   Account modal, backup, import, erase
   ================================================================ */
function openAccount() {
  if (!user) return;
  $("#accEmail").textContent = user.email || "";
  const since = user.created_at ? new Date(user.created_at).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }) : "";
  $("#accSince").textContent = since ? "Member since " + since : "";
  const learned = cards.filter(c => tagOf(c) === "learned").length;
  $("#accStats").innerHTML = [["Cards", cards.length], ["Learned", learned], ["Groups", groups.length]]
    .map(([k, v]) => `<div class="acc-stat"><b>${v}</b><span>${k}</span></div>`).join("");
  renderAccountChip();
  $("#accProfile").hidden = true;
  $("#accMain").hidden = false;
  $("#accModal").classList.add("show");
  scrim.classList.add("show");
}
function closeModal() {
  $("#accModal").classList.remove("show");
  pfBlob = null;
  if (!pop.classList.contains("show")) scrim.classList.remove("show");
}


/* ---------- edit profile ---------- */
let pfBlob = null, pfPreview = "", pfRemoved = false;
function openProfile() {
  if (!user) return;
  if (!$("#accModal").classList.contains("show")) openAccount();
  $("#accMain").hidden = true;
  $("#accProfile").hidden = false;
  $("#pfName").value = profileName();
  $("#pfEmail").value = user.email || "";
  pfBlob = null; pfRemoved = false;
  drawPfAvatar();
  if (!isMobile()) setTimeout(() => $("#pfName").focus(), 120);
}
function closeProfile() {
  pfBlob = null;
  $("#accProfile").hidden = true;
  $("#accMain").hidden = false;
  renderAccountChip();
}
function drawPfAvatar() {
  const src = pfBlob ? pfPreview : (!pfRemoved && imgUrl(avatarPath()));
  $("#pfAvatar").innerHTML = src ? `<img src="${esc(src)}" alt="">` : esc(($("#pfName").value.trim() || user.email || "?").charAt(0));
  $("#pfRemove").hidden = !src;
}
// center-crop to a square and shrink to 320px
function squareAvatar(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = () => {
      const side = Math.min(im.naturalWidth, im.naturalHeight);
      const cv = document.createElement("canvas"); cv.width = cv.height = 320;
      cv.getContext("2d").drawImage(im, (im.naturalWidth - side) / 2, (im.naturalHeight - side) / 2, side, side, 0, 0, 320, 320);
      URL.revokeObjectURL(url);
      cv.toBlob(b => {
        if (b && b.type === "image/webp") return res(b);
        cv.toBlob(b2 => b2 ? res(b2) : rej(new Error("Couldn't process that image.")), "image/jpeg", 0.9);
      }, "image/webp", 0.9);
    };
    im.onerror = () => { URL.revokeObjectURL(url); rej(new Error("This image format can't be read by your browser.")); };
    im.src = url;
  });
}
async function pickAvatar(file) {
  if (!file || !file.type.startsWith("image/")) return toast("Choose an image file", "err");
  try {
    pfBlob = await squareAvatar(file);
    pfPreview = URL.createObjectURL(pfBlob);
    pfRemoved = false;
    drawPfAvatar();
  } catch (e) { toast(e.message || "Couldn't load image", "err"); }
}
$("#pfFile").onchange = e => { const f = e.target.files[0]; e.target.value = ""; if (f) pickAvatar(f); };
$("#pfName").addEventListener("input", () => { if (!pfBlob && (pfRemoved || !avatarPath())) drawPfAvatar(); });
$("#pfName").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); $("#pfSave").click(); } });
const pfAv = $("#pfAvatar");
pfAv.addEventListener("dragover", e => { e.preventDefault(); pfAv.classList.add("drag"); });
pfAv.addEventListener("dragleave", () => pfAv.classList.remove("drag"));
pfAv.addEventListener("drop", e => {
  e.preventDefault(); pfAv.classList.remove("drag");
  pickAvatar([...e.dataTransfer.files].find(f => f.type.startsWith("image/")));
});
$("#pfSave").onclick = async () => {
  const name = $("#pfName").value.trim().slice(0, 60);
  const btn = $("#pfSave"), old = avatarPath();
  let path = old, uploaded = null;
  setBusy(btn, true);
  try {
    if (pfBlob) {
      path = `${user.id}/avatar-${uuid()}.${EXT[pfBlob.type] || "img"}`;
      check(await sb.storage.from(BUCKET).upload(path, pfBlob, { contentType: pfBlob.type, cacheControl: "31536000" }));
      uploaded = path;
      urls[path] = pfPreview;
    } else if (pfRemoved) path = "";
    const data = check(await sb.auth.updateUser({ data: { full_name: name, avatar_path: path || null } }));
    if (data && data.user) user = data.user;
    if (old && old !== path) sb.storage.from(BUCKET).remove([old]).catch(() => {});
    pfBlob = null; pfRemoved = false;
    closeProfile();
    updateSubline();
    burst($("#accAvatar"), "#ff6fae");
    toast("Profile updated");
  } catch (err) {
    if (uploaded) sb.storage.from(BUCKET).remove([uploaded]).catch(() => {});
    toast("Couldn't save profile: " + (err.message || err), "err");
  }
  setBusy(btn, false);
};

function blobToDataUrl(b) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(b); }); }
async function pathToDataUrl(path) {
  if (!path) return "";
  try { const { data, error } = await sb.storage.from(BUCKET).download(path); if (error) throw error; return await blobToDataUrl(data); }
  catch (e) { console.warn(e); return ""; }
}
async function exportBackup() {
  closeModal();
  if (!cards.length) return toast("No cards to export yet", "err");
  try {
    const out = [];
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i];
      if (c.front_img || c.back_img) toast(`Preparing backup ${i + 1} / ${cards.length}`, "info", true);
      out.push({
        id: c.id, type: c.type, front: c.front, back: c.back, notes: c.notes, groups: c.groups, status: c.status,
        created: Date.parse(c.created_at) || Date.now(),
        sr_on: c.sr_on, sr_steps: c.sr_steps, sr_step: c.sr_step, sr_done: c.sr_done, due_at: c.due_at,
        review_count: c.review_count, last_review_at: c.last_review_at,
        frontImg: await pathToDataUrl(c.front_img), backImg: await pathToDataUrl(c.back_img)
      });
    }
    const data = { app: "flashcards-for-life", version: 1, exported: new Date().toISOString(), groups, cards: out };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
    a.download = "flashcards-backup-" + new Date().toISOString().slice(0, 10) + ".json";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast(`Exported ${out.length} card${out.length === 1 ? "" : "s"}`);
  } catch (err) { toast("Export failed: " + (err.message || err), "err"); }
}
async function uploadDataUrl(dataUrl) {
  if (!dataUrl || !dataUrl.startsWith("data:image/")) return null;
  const blob = await (await fetch(dataUrl)).blob();
  const path = `${user.id}/${uuid()}.${EXT[blob.type] || "img"}`;
  check(await sb.storage.from(BUCKET).upload(path, blob, { contentType: blob.type, cacheControl: "31536000" }));
  urls[path] = URL.createObjectURL(blob);
  return path;
}
$("#importFile").onchange = async e => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  closeModal();
  try {
    const data = JSON.parse(await f.text());
    const list = (Array.isArray(data) ? data : data.cards) || [];
    const valid = list.filter(c => c && (c.front || c.frontImg));
    if (!valid.length) throw new Error("No cards found in that file.");
    if (!confirm(`Import ${valid.length} card(s) into your account? They will be added as new cards.`)) return;
    const rows = [];
    for (let i = 0; i < valid.length; i++) {
      const c = valid[i];
      toast(`Importing ${i + 1} / ${valid.length}`, "info", true);
      rows.push({
        user_id: user.id,
        type: TYPES[c.type] ? c.type : "other",
        front: c.front || "", back: c.back || "", notes: c.notes || "",
        groups: Array.isArray(c.groups) ? c.groups.filter(g => typeof g === "string" && g) : [],
        status: TAGS.includes(c.status) ? c.status : "",
        ...(c.sr_on ? { sr_on: true, sr_steps: Array.isArray(c.sr_steps) ? c.sr_steps : null, sr_step: c.sr_step || 0,
          sr_done: !!c.sr_done, due_at: c.due_at || null, review_count: c.review_count || 0, last_review_at: c.last_review_at || null } : {}),
        front_img: await uploadDataUrl(c.frontImg),
        back_img: await uploadDataUrl(c.backImg)
      });
    }
    await ensureGroups([...(Array.isArray(data.groups) ? data.groups : []), ...rows.flatMap(r => r.groups)]);
    for (let i = 0; i < rows.length; i += 100) {
      const inserted = check(await sb.from("cards").insert(rows.slice(i, i + 100)).select());
      cards.push(...inserted);
    }
    updateSubline(); buildDeck(); refreshCurrent();
    toast(`Imported ${rows.length} card${rows.length === 1 ? "" : "s"}`);
  } catch (err) { toast("Import failed: " + (err.message || err), "err"); }
};
async function wipeAll() {
  closeModal();
  if (!cards.length && !groups.length) return toast("Nothing to erase", "err");
  if (!confirm(`Erase ALL ${cards.length} cards and ${groups.length} groups from your account?\nThis cannot be undone. Export a backup first if unsure.`)) return;
  if (prompt('Type "erase" to confirm') !== "erase") return;
  try {
    toast("Erasing...", "info", true);
    const imgs = cards.flatMap(c => [c.front_img, c.back_img]).filter(Boolean);
    check(await sb.from("cards").delete().eq("user_id", user.id));
    check(await sb.from("groups").delete().eq("user_id", user.id));
    for (let i = 0; i < imgs.length; i += 100) await sb.storage.from(BUCKET).remove(imgs.slice(i, i + 100));
    cards = []; groups = []; deck = [];
    resetForm(); updateSubline(); buildDeck(); refreshCurrent();
    toast("Everything erased");
  } catch (err) { toast("Couldn't erase: " + (err.message || err), "err"); }
}

/* ================================================================
   Boot
   ================================================================ */
// Shared helpers for the separate Schools module (js/schools.js)
window.FFL = {
  sb, $, $$, ic, esc, toast, burst, setBusy, check, uuid, plural, shortDays, whenPhrase, addDaysIso, startOfDay,
  daysUntil, fmtDate, parseSteps, PRESETS, TZ, reduceMotion, isMobile, hydrateIcons, showView, currentView,
  user: () => user, profileName, personalDue: () => (loaded ? dueCards().length : 0)
};

hydrateIcons();
applyTheme();
setType("word");
setAuthMode("login");
})();
