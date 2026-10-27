// Research section on the landing page: animated charts built from published study data.
(() => {
"use strict";
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const NS = "http://www.w3.org/2000/svg";

/* ---------- data (rounded from the original papers) ---------- */
// Ebbinghaus (1885): savings after a delay, in minutes
const CURVE = [
  { t: 20,    tick: "20m", label: "20 minutes", v: 58.2 },
  { t: 60,    tick: "1h",  label: "1 hour",     v: 44.2 },
  { t: 526,   tick: "9h",  label: "9 hours",    v: 35.8 },
  { t: 1440,  tick: "1d",  label: "1 day",      v: 33.7 },
  { t: 2880,  tick: "2d",  label: "2 days",     v: 27.8 },
  { t: 8640,  tick: "6d",  label: "6 days",     v: 25.4 },
  { t: 44640, tick: "31d", label: "31 days",    v: 21.1 }
];
// Roediger & Karpicke (2006), Experiment 1: proportion of idea units recalled
const BARS = [
  { g: "5 minutes", reread: 81, tested: 75 },
  { g: "2 days",    reread: 54, tested: 68 },
  { g: "1 week",    reread: 42, tested: 56 }
];
// Dunlosky et al. (2013): utility ratings (3 high, 2 moderate, 1 low)
const DUNLOSKY = [
  ["Practice testing", 3], ["Distributed practice", 3],
  ["Elaborative interrogation", 2], ["Self-explanation", 2], ["Interleaved practice", 2],
  ["Summarization", 1], ["Highlighting", 1], ["Keyword mnemonic", 1], ["Imagery for text", 1], ["Rereading", 1]
];
const LEVEL = ["", "Low", "Moderate", "High"];

/* ---------- helpers ---------- */
function svgEl(tag, attrs, parent) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}
function text(parent, x, y, str, cls, anchor = "middle") {
  const t = svgEl("text", { x, y, class: cls, "text-anchor": anchor }, parent);
  t.textContent = str;
  return t;
}
const tip = document.createElement("div");
tip.className = "viz-tip";
tip.setAttribute("role", "status");
document.body.appendChild(tip);
function showTip(html, x, y) {
  tip.innerHTML = html;
  tip.classList.add("show");
  const r = tip.getBoundingClientRect();
  let left = x + 14, top = y - r.height - 12;
  if (left + r.width > innerWidth - 8) left = x - r.width - 14;
  if (top < 8) top = y + 18;
  tip.style.left = left + "px";
  tip.style.top = top + "px";
}
function hideTip() { tip.classList.remove("show"); }
function barPath(x, y, w, h, r = 4) {
  r = Math.min(r, h, w / 2);
  return `M${x} ${y + h}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h}Z`;
}

/* ---------- chart 1: forgetting curve (line, log time axis) ---------- */
function drawCurve(box) {
  const W = box.clientWidth; if (!W) return false;
  const H = Math.round(Math.max(220, Math.min(300, W * 0.56)));
  box.innerHTML = "";
  const m = { l: 42, r: 18, t: 22, b: 30 }, iw = W - m.l - m.r, ih = H - m.t - m.b;
  const lg = Math.log10, x0 = lg(CURVE[0].t), x1 = lg(CURVE[CURVE.length - 1].t);
  const X = t => m.l + (lg(t) - x0) / (x1 - x0) * iw;
  const Y = v => m.t + ih - v / 100 * ih;
  const svg = svgEl("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, box);

  [0, 25, 50, 75, 100].forEach(v => {
    svgEl("line", { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v), class: v ? "grid" : "base" }, svg);
    text(svg, m.l - 8, Y(v) + 4, v + "%", "ax", "end");
  });
  CURVE.forEach(d => text(svg, X(d.t), H - 9, d.tick, "ax"));

  const pts = CURVE.map(d => [X(d.t), Y(d.v)]);
  const d = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join("");
  const grad = svgEl("linearGradient", { id: "curveFill", x1: 0, y1: 0, x2: 0, y2: 1 }, svgEl("defs", {}, svg));
  svgEl("stop", { offset: "0%", class: "area-top" }, grad);
  svgEl("stop", { offset: "100%", class: "area-bot" }, grad);
  svgEl("path", { d: `${d}L${pts[pts.length - 1][0]} ${Y(0)}L${pts[0][0]} ${Y(0)}Z`, class: "area", fill: "url(#curveFill)" }, svg);
  const line = svgEl("path", { d, class: "line" }, svg);
  line.style.setProperty("--len", Math.ceil(line.getTotalLength()));
  const cross = svgEl("line", { y1: m.t, y2: m.t + ih, class: "cross" }, svg);
  const dots = pts.map((p, i) => svgEl("circle", { cx: p[0], cy: p[1], r: 4.5, class: "pt", style: `--i:${i}` }, svg));
  text(svg, pts[0][0] + 8, pts[0][1] - 10, "58%", "dl", "start");
  text(svg, pts[pts.length - 1][0] - 2, pts[pts.length - 1][1] - 12, "21%", "dl", "end");

  const hit = svgEl("rect", { x: m.l - 10, y: 0, width: iw + 20, height: H, fill: "transparent" }, svg);
  hit.addEventListener("pointermove", e => {
    const r = svg.getBoundingClientRect(), mx = e.clientX - r.left;
    let bi = 0;
    pts.forEach((p, i) => { if (Math.abs(p[0] - mx) < Math.abs(pts[bi][0] - mx)) bi = i; });
    cross.setAttribute("x1", pts[bi][0]); cross.setAttribute("x2", pts[bi][0]);
    cross.classList.add("on");
    dots.forEach((c, i) => c.classList.toggle("hl", i === bi));
    showTip(`<b>${CURVE[bi].label} later</b><span>${Math.round(CURVE[bi].v)}% retained</span>`, r.left + pts[bi][0], r.top + pts[bi][1]);
  });
  hit.addEventListener("pointerleave", () => { cross.classList.remove("on"); dots.forEach(c => c.classList.remove("hl")); hideTip(); });
  return true;
}

/* ---------- chart 2: grouped bars ---------- */
function drawBars(box) {
  const W = box.clientWidth; if (!W) return false;
  const H = Math.round(Math.max(230, Math.min(290, W * 0.52)));
  box.innerHTML = "";
  const m = { l: 42, r: 8, t: 24, b: 30 }, iw = W - m.l - m.r, ih = H - m.t - m.b;
  const Y = v => m.t + ih - v / 100 * ih;
  const svg = svgEl("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}` }, box);
  [25, 50, 75, 100].forEach(v => {
    svgEl("line", { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v), class: "grid" }, svg);
    text(svg, m.l - 8, Y(v) + 4, v + "%", "ax", "end");
  });
  text(svg, m.l - 8, Y(0) + 4, "0%", "ax", "end");
  const gw = iw / BARS.length, bw = Math.min(54, (gw * 0.66 - 2) / 2);
  BARS.forEach((d, gi) => {
    const cx = m.l + gw * gi + gw / 2;
    text(svg, cx, H - 9, d.g, "ax");
    [["reread", "s1", "Reread", cx - bw - 1], ["tested", "s2", "Tested themselves", cx + 1]].forEach(([k, cls, name, x], j) => {
      const v = d[k], y = Y(v), h = Y(0) - y;
      const g = svgEl("g", { class: "bar-g", style: `--i:${gi * 2 + j}` }, svg);
      svgEl("path", { d: barPath(x, y, bw, h), class: "bar " + cls }, g);
      text(g, x + bw / 2, y - 7, v + "%", "dl bar-dl");
      const hit = svgEl("rect", { x: x - 1, y: m.t, width: bw + 2, height: ih, fill: "transparent" }, g);
      hit.addEventListener("pointermove", e => {
        g.classList.add("hl");
        showTip(`<b>${name}</b><span>Tested after ${d.g}: ${v}% recalled</span>`, e.clientX, e.clientY);
      });
      hit.addEventListener("pointerleave", () => { g.classList.remove("hl"); hideTip(); });
    });
  });
  svgEl("line", { x1: m.l, x2: W - m.r, y1: Y(0), y2: Y(0), class: "base" }, svg);
  return true;
}

/* ---------- Dunlosky ratings (HTML) ---------- */
function drawDunlosky(box) {
  box.innerHTML = DUNLOSKY.map(([name, lvl], i) => `
    <div class="dl-row lvl-${lvl}" style="--i:${i}">
      <span class="dl-name">${name}</span>
      <span class="dl-pips" aria-hidden="true">${[1, 2, 3].map(n => `<i class="${n <= lvl ? "on" : ""}"></i>`).join("")}</span>
      <span class="dl-lvl">${LEVEL[lvl]}</span>
    </div>`).join("");
}

/* ---------- spacing schedule demo ---------- */
function drawSchedule(box) {
  const stops = [[0, "Learn it", "Day 0", ""], [3, "Review 1", "Day 3", "+3 days"], [10, "Review 2", "Day 10", "+7 days"], [40, "Review 3", "Day 40", "+30 days"]];
  box.innerHTML = `<div class="sl-track"><div class="sl-fill"></div></div>` + stops.map(([d, a, b, gap], i) =>
    `<div class="sl-stop" style="--x:${d / 40 * 100}%;--i:${i}"><span class="sl-dot"></span><b>${a}</b><em>${b}${gap ? `<span class="sl-gap-m"> · ${gap}</span>` : ""}</em></div>`).join("") +
    `<div class="sl-gaps">${[["+3 days", 0, 3], ["+7 days", 3, 10], ["+30 days", 10, 40]].map(([t, a, b]) =>
      `<span style="--a:${a / 40 * 100}%;--b:${b / 40 * 100}%">${t}</span>`).join("")}</div>`;
}

/* ---------- count up ---------- */
function countUp(el) {
  const end = parseFloat(el.dataset.count), dec = +(el.dataset.dec || 0);
  if (reduceMotion) { el.textContent = end.toFixed(dec); return; }
  const dur = 1600, t0 = performance.now();
  const step = now => {
    const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3);
    el.textContent = (end * e).toFixed(dec);
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/* ---------- reveal and draw on scroll ---------- */
const DRAW = { curve: drawCurve, bars: drawBars };
const drawn = new Set();
function activate(el) {
  if (el.dataset.viz) {
    if (!DRAW[el.dataset.viz](el)) return false;
    drawn.add(el);
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add("in")));
  } else el.classList.add("in");
  $$("[data-count]", el).forEach(countUp);
  if (el.matches("[data-count]")) countUp(el);
  return true;
}
drawDunlosky($("#dlList"));
drawSchedule($("#schedLine"));
const targets = [...$$(".viz[data-viz]"), $(".big-compare"), $("#dlList"), $("#schedLine"), ...$$(".stat b")];
if ("IntersectionObserver" in window) {
  const io = new IntersectionObserver(entries => entries.forEach(e => {
    if (e.isIntersecting && activate(e.target)) io.unobserve(e.target);
  }), { threshold: 0.35 });
  targets.forEach(t => io.observe(t));
} else targets.forEach(activate);

let lastW = innerWidth, rt;
addEventListener("resize", () => {
  clearTimeout(rt);
  rt = setTimeout(() => {
    if (innerWidth === lastW) return;
    lastW = innerWidth;
    drawn.forEach(el => DRAW[el.dataset.viz](el));
  }, 150);
});
})();
