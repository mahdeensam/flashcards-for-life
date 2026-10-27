// Small visual effects: cursor glow, scroll progress, 3D hover tilt, button ripples.
(() => {
"use strict";
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const finePointer = matchMedia("(pointer: fine)").matches;

/* cursor glow (desktop only) */
const glow = document.getElementById("cursorGlow");
if (glow && finePointer && !reduceMotion) {
  let x = innerWidth / 2, y = innerHeight / 3, tx = x, ty = y, raf = 0;
  const step = () => {
    x += (tx - x) * 0.12; y += (ty - y) * 0.12;
    glow.style.transform = `translate(${x}px, ${y}px)`;
    raf = Math.abs(tx - x) + Math.abs(ty - y) > 0.5 ? requestAnimationFrame(step) : 0;
  };
  addEventListener("pointermove", e => {
    tx = e.clientX; ty = e.clientY;
    glow.classList.add("on");
    if (!raf) raf = requestAnimationFrame(step);
  }, { passive: true });
  document.addEventListener("pointerleave", () => glow.classList.remove("on"));
}

/* scroll progress */
const bar = document.getElementById("scrollProgress");
if (bar) {
  const upd = () => {
    const max = document.documentElement.scrollHeight - innerHeight;
    bar.style.transform = `scaleX(${max > 0 ? Math.min(1, scrollY / max) : 0})`;
  };
  addEventListener("scroll", upd, { passive: true });
  addEventListener("resize", upd);
  upd();
}

/* 3D tilt on hover */
if (finePointer && !reduceMotion) {
  document.addEventListener("pointermove", e => {
    const el = e.target.closest && e.target.closest("[data-tilt]");
    if (!el) return;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5, py = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty("--rx", `${(-py * 8).toFixed(2)}deg`);
    el.style.setProperty("--ry", `${(px * 10).toFixed(2)}deg`);
    el.style.setProperty("--mx", `${(px + 0.5) * 100}%`);
    el.style.setProperty("--my", `${(py + 0.5) * 100}%`);
    el.classList.add("tilting");
  }, { passive: true });
  document.addEventListener("pointerout", e => {
    const el = e.target.closest && e.target.closest("[data-tilt]");
    if (el && !el.contains(e.relatedTarget)) { el.classList.remove("tilting"); el.style.removeProperty("--rx"); el.style.removeProperty("--ry"); }
  });
}

/* ripple on primary buttons */
if (!reduceMotion) {
  document.addEventListener("pointerdown", e => {
    const b = e.target.closest && e.target.closest(".btn-primary, .btn-success, .rate");
    if (!b) return;
    const r = b.getBoundingClientRect(), s = Math.max(r.width, r.height) * 2;
    const rp = document.createElement("span");
    rp.className = "ripple";
    rp.style.cssText = `width:${s}px;height:${s}px;left:${e.clientX - r.left - s / 2}px;top:${e.clientY - r.top - s / 2}px`;
    b.appendChild(rp);
    rp.addEventListener("animationend", () => rp.remove());
  });
}
})();
