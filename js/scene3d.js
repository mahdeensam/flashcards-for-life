// 3D background for the landing and login screens: glossy floating flashcards,
// a glass "knowledge orb" with orbit rings, and drifting particles.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

const canvas = document.getElementById("scene3d");
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const isNarrow = () => innerWidth < 900;
const lowPower = matchMedia("(pointer: coarse)").matches;

function webglOK() {
  try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); }
  catch { return false; }
}
if (canvas && webglOK()) init();

function init() {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !lowPower, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, lowPower ? 1.5 : 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
  camera.position.set(0, 0, 14);

  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.fog = new THREE.Fog(0x07080d, 13, 28);

  scene.add(new THREE.HemisphereLight(0xb8a8ff, 0x1a0f2e, 0.6));
  const lightA = new THREE.PointLight(0x9d8cff, 60, 30); lightA.position.set(-4, 4, 6); scene.add(lightA);
  const lightB = new THREE.PointLight(0xff6fae, 50, 30); lightB.position.set(5, -3, 5); scene.add(lightB);

  const world = new THREE.Group();
  scene.add(world);

  /* ---------- flashcards ---------- */
  const PALETTE = [0x7c6cff, 0xb46cff, 0xff6fae, 0x4aa8ff, 0x8b5cf6, 0xffb547, 0x2ecc71];
  const WORDS = [
    ["WORD", "ephemeral"], ["MEMORY", "HBM4"], ["MARKET", "Capitulation"], ["IDEA", "Jevons\nparadox"],
    ["SERIES", "3 · 7 · 30"], ["RECALL", "Test\nyourself"], ["SYSTEM", "NVL72"], ["VALUATION", "PEG"]
  ];
  function faceTexture(label, word, hex) {
    const W = 512, H = 704, cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    const g = cv.getContext("2d");
    const base = new THREE.Color(hex);
    const grad = g.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, `#${base.clone().offsetHSL(0, 0, 0.12).getHexString()}`);
    grad.addColorStop(1, `#${base.clone().offsetHSL(0.06, 0, -0.12).getHexString()}`);
    g.fillStyle = grad; g.fillRect(0, 0, W, H);
    const shine = g.createRadialGradient(W * 0.2, H * 0.05, 10, W * 0.2, H * 0.05, W * 0.9);
    shine.addColorStop(0, "rgba(255,255,255,.45)"); shine.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = shine; g.fillRect(0, 0, W, H);
    g.fillStyle = "rgba(255,255,255,.22)";
    g.beginPath(); g.roundRect(40, 44, 40 + label.length * 22, 52, 26); g.fill();
    g.fillStyle = "#fff";
    g.font = "800 26px -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif";
    g.textBaseline = "middle";
    g.fillText(label, 60, 71);
    const lines = word.split("\n");
    const size = Math.min(110, Math.floor(820 / Math.max(...lines.map(l => l.length)) ));
    g.font = `850 ${size}px -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif`;
    g.textAlign = "center";
    g.shadowColor = "rgba(0,0,0,.25)"; g.shadowBlur = 18; g.shadowOffsetY = 6;
    lines.forEach((l, i) => g.fillText(l, W / 2, H / 2 + (i - (lines.length - 1) / 2) * size * 1.08));
    g.shadowColor = "transparent";
    g.fillStyle = "rgba(255,255,255,.35)";
    g.beginPath(); g.roundRect(W / 2 - 70, H - 80, 140, 8, 4); g.fill();
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  const cardGeo = new RoundedBoxGeometry(1.6, 2.2, 0.07, 5, 0.14);
  const faceGeo = new THREE.PlaneGeometry(1.42, 1.96);
  const cards = WORDS.map(([label, word], i) => {
    const hex = PALETTE[i % PALETTE.length];
    const body = new THREE.Mesh(cardGeo, new THREE.MeshPhysicalMaterial({
      color: hex, metalness: 0.15, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.08,
      iridescence: 0.7, iridescenceIOR: 1.35, sheen: 0.5, sheenColor: new THREE.Color(0xffffff)
    }));
    const face = new THREE.Mesh(faceGeo, new THREE.MeshBasicMaterial({ map: faceTexture(label, word, hex), transparent: true, opacity: 0.96, toneMapped: false }));
    face.position.z = 0.04;
    const back = face.clone(); back.rotation.y = Math.PI; back.position.z = -0.04;
    const g = new THREE.Group();
    g.add(body, face, back);
    g.userData = { phase: Math.random() * Math.PI * 2, speed: 0.35 + Math.random() * 0.35, spin: (Math.random() - 0.5) * 0.25, target: new THREE.Vector3(), scale: 1 };
    world.add(g);
    return g;
  });

  /* ---------- glass orb with rings ---------- */
  const orb = new THREE.Group();
  const glass = new THREE.Mesh(new THREE.SphereGeometry(1.25, 64, 64), lowPower
    ? new THREE.MeshPhysicalMaterial({ color: 0x9b8cff, metalness: 0.2, roughness: 0.08, clearcoat: 1, iridescence: 1, iridescenceIOR: 1.5, transparent: true, opacity: 0.85 })
    : new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0, roughness: 0.04, transmission: 1, thickness: 1.4, ior: 1.45, iridescence: 1, iridescenceIOR: 1.6, clearcoat: 1, attenuationColor: new THREE.Color(0xb46cff), attenuationDistance: 2.2 }));
  orb.add(glass);
  const coreGeo = new THREE.IcosahedronGeometry(0.72, 1);
  const core = new THREE.LineSegments(new THREE.EdgesGeometry(coreGeo), new THREE.LineBasicMaterial({ color: 0xffb3ec, transparent: true, opacity: 0.9 }));
  const coreFill = new THREE.Mesh(coreGeo, new THREE.MeshBasicMaterial({ color: 0x7c6cff, transparent: true, opacity: 0.35 }));
  orb.add(core, coreFill);
  const ringMat = c => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.85, toneMapped: false });
  const ring1 = new THREE.Mesh(new THREE.TorusGeometry(1.95, 0.022, 16, 200), ringMat(0xff6fae)); ring1.rotation.set(1.2, 0.3, 0);
  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(2.35, 0.016, 16, 200), ringMat(0x4aa8ff)); ring2.rotation.set(1.7, -0.5, 0.4);
  const ring3 = new THREE.Mesh(new THREE.TorusGeometry(2.7, 0.012, 16, 200), ringMat(0xb46cff)); ring3.rotation.set(0.6, 0.9, 0.2);
  orb.add(ring1, ring2, ring3);
  // satellites riding the rings
  const sats = [ring1, ring2, ring3].map((r, i) => {
    const s = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 16), ringMat([0xff6fae, 0x4aa8ff, 0xffb547][i]));
    r.add(s); s.userData.r = r.geometry.parameters.radius; s.userData.speed = 0.6 + i * 0.25;
    return s;
  });
  // soft glow sprite
  const glowCv = document.createElement("canvas"); glowCv.width = glowCv.height = 256;
  const gg = glowCv.getContext("2d"), rg = gg.createRadialGradient(128, 128, 0, 128, 128, 128);
  rg.addColorStop(0, "rgba(180,108,255,.75)"); rg.addColorStop(0.4, "rgba(124,108,255,.28)"); rg.addColorStop(1, "rgba(124,108,255,0)");
  gg.fillStyle = rg; gg.fillRect(0, 0, 256, 256);
  const glowTex = new THREE.CanvasTexture(glowCv);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  glow.scale.set(7, 7, 1); glow.position.z = -0.6;
  orb.add(glow);
  orb.userData = { target: new THREE.Vector3(), scale: 1 };
  world.add(orb);

  /* ---------- particles ---------- */
  const N = lowPower ? 350 : 800;
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
  const pc = [new THREE.Color(0x7c6cff), new THREE.Color(0xff6fae), new THREE.Color(0x4aa8ff), new THREE.Color(0xffb547)];
  for (let i = 0; i < N; i++) {
    pos[i * 3] = (Math.random() - 0.5) * 34; pos[i * 3 + 1] = (Math.random() - 0.5) * 22; pos[i * 3 + 2] = -Math.random() * 16 + 2;
    const c = pc[i % pc.length]; col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  pGeo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const dotCv = document.createElement("canvas"); dotCv.width = dotCv.height = 64;
  const dg = dotCv.getContext("2d"), drg = dg.createRadialGradient(32, 32, 0, 32, 32, 32);
  drg.addColorStop(0, "rgba(255,255,255,1)"); drg.addColorStop(1, "rgba(255,255,255,0)");
  dg.fillStyle = drg; dg.fillRect(0, 0, 64, 64);
  const pMat = new THREE.PointsMaterial({ size: 0.09, map: new THREE.CanvasTexture(dotCv), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.9 });
  const points = new THREE.Points(pGeo, pMat);
  scene.add(points);

  /* ---------- layouts (normalized x/y in -1..1 of the visible area at that depth) ---------- */
  const LAYOUTS = {
    wide: {
      orb: [0.55, 0.06, -3, 1.05],
      cards: [[-0.95, 0.8, -5, 0.85], [0.95, -0.62, -1.5, 0.9], [0.2, -0.82, -3.5, 0.75], [0.9, 0.72, -5, 0.9],
              [-0.42, -0.98, -6, 0.75], [-0.08, -0.95, -10, 0.75], [-0.98, -0.3, -8, 0.9], [0.1, 0.8, -11, 0.7]]
    },
    narrow: {
      orb: [0.95, 0.78, -8, 0.75],
      cards: [[-1.0, 0.86, -8, 0.7], [1.02, 0.05, -9, 0.7], [-1.02, -0.4, -9, 0.7], [0.98, -0.86, -8, 0.7],
              [-0.6, -1.0, -11, 0.6], [0.35, 1.0, -12, 0.6], [-1.0, 0.25, -13, 0.6], [0.7, -0.5, -14, 0.6]]
    },
    auth: {
      orb: [0, 0.05, -4, 1.35],
      cards: [[-0.82, 0.62, -3, 0.95], [0.84, -0.6, -2.5, 0.95], [-0.7, -0.72, -5, 0.85], [0.78, 0.72, -5.5, 0.85],
              [-0.95, 0.0, -8, 0.8], [0.98, 0.1, -8, 0.8], [0.3, 0.92, -9, 0.7], [-0.25, -0.95, -9, 0.7]]
    }
  };
  let layoutName = "";
  function place(name) {
    layoutName = name;
    const L = LAYOUTS[name];
    const halfH = z => Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * (camera.position.z - z);
    const toWorld = ([nx, ny, z]) => new THREE.Vector3(nx * halfH(z) * camera.aspect, ny * halfH(z), z);
    orb.userData.target.copy(toWorld(L.orb)); orb.userData.scale = L.orb[3];
    cards.forEach((c, i) => { const p = L.cards[i]; c.userData.target.copy(toWorld(p)); c.userData.scale = p[3]; });
  }
  function currentLayout() {
    if (document.body.dataset.screen === "auth") return "auth";
    return isNarrow() ? "narrow" : "wide";
  }

  /* ---------- theme ---------- */
  function applyTheme() {
    const light = document.body.classList.contains("light");
    scene.fog.color.set(light ? 0xf5f6fc : 0x07080d);
    pMat.blending = light ? THREE.NormalBlending : THREE.AdditiveBlending;
    pMat.opacity = light ? 0.55 : 0.9;
    pMat.needsUpdate = true;
    glow.material.opacity = light ? 0.55 : 1;
    renderer.toneMappingExposure = light ? 1.15 : 1.05;
  }

  /* ---------- size ---------- */
  function resize() {
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    place(currentLayout());
  }
  addEventListener("resize", resize);
  resize();
  // snap objects into place on first frame
  orb.position.copy(orb.userData.target);
  cards.forEach(c => c.position.copy(c.userData.target));
  applyTheme();

  /* ---------- interaction ---------- */
  const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
  addEventListener("pointermove", e => { mouse.tx = e.clientX / innerWidth * 2 - 1; mouse.ty = e.clientY / innerHeight * 2 - 1; }, { passive: true });
  let scrollY = 0;
  addEventListener("scroll", () => { scrollY = window.scrollY; }, { passive: true });

  /* ---------- run only where visible ---------- */
  let running = false, raf = 0;
  const shouldRun = () => ["landing", "auth"].includes(document.body.dataset.screen) && !document.hidden;
  function sync() {
    const on = shouldRun();
    canvas.classList.toggle("on", on);
    if (on) { const want = currentLayout(); if (want !== layoutName) place(want); }
    if (on && !running) { running = true; clock.getDelta(); raf = requestAnimationFrame(tick); }
    if (!on && running) { running = false; cancelAnimationFrame(raf); }
  }
  new MutationObserver(() => { applyTheme(); sync(); }).observe(document.body, { attributes: true, attributeFilter: ["data-screen", "class"] });
  document.addEventListener("visibilitychange", sync);

  const clock = new THREE.Clock();
  let t = 0;
  function tick() {
    if (!running) return;
    const dt = Math.min(clock.getDelta(), 0.05);
    t += reduceMotion ? 0 : dt;
    const k = 1 - Math.pow(0.95, dt * 60), k2 = 1 - Math.pow(0.92, dt * 60);
    mouse.x += (mouse.tx - mouse.x) * 0.05;
    mouse.y += (mouse.ty - mouse.y) * 0.05;

    // scroll drift (landing only): objects rise and the scene dims behind content
    const vh = innerHeight, s = document.body.dataset.screen === "landing" ? Math.min(scrollY / vh, 3) : 0;
    world.position.y += ((s * 2.2) - world.position.y) * k2;
    world.rotation.y += ((mouse.x * 0.1 + s * 0.15) - world.rotation.y) * k;
    world.rotation.x += ((mouse.y * 0.06) - world.rotation.x) * k;
    canvas.style.opacity = String((isNarrow() && layoutName !== "auth" ? 0.55 : 1) * (1 - Math.min(s, 1) * 0.55));

    cards.forEach(c => {
      const u = c.userData;
      c.position.lerp(u.target, k);
      c.position.y += Math.sin(t * u.speed + u.phase) * 0.004;
      const sc = c.scale.x + (u.scale - c.scale.x) * k; c.scale.setScalar(sc);
      c.rotation.y = Math.sin(t * u.speed * 0.6 + u.phase) * 0.55 + u.spin * t;
      c.rotation.x = Math.cos(t * u.speed * 0.5 + u.phase) * 0.18;
      c.rotation.z = Math.sin(t * 0.3 + u.phase) * 0.12;
    });
    orb.position.lerp(orb.userData.target, k);
    orb.position.y += Math.sin(t * 0.8) * 0.003;
    const os = orb.scale.x + (orb.userData.scale - orb.scale.x) * k; orb.scale.setScalar(os);
    core.rotation.set(t * 0.35, t * 0.5, 0); coreFill.rotation.copy(core.rotation);
    ring1.rotation.z = t * 0.25; ring2.rotation.z = -t * 0.2; ring3.rotation.z = t * 0.15;
    sats.forEach(s2 => { const a = t * s2.userData.speed; s2.position.set(Math.cos(a) * s2.userData.r, Math.sin(a) * s2.userData.r, 0); });
    points.rotation.y = t * 0.015; points.rotation.x = Math.sin(t * 0.1) * 0.05;
    lightA.position.x = -4 + Math.sin(t * 0.5) * 3;
    lightB.position.y = -3 + Math.cos(t * 0.4) * 3;

    renderer.render(scene, camera);
    if (reduceMotion) { running = false; return; }
    raf = requestAnimationFrame(tick);
  }
  sync();
}
