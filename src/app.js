// Suminagashi UI: washi-paper tray, touch input, controls, prints and sharing.
import {
  createTray, dropInk, stylusStroke, comb, undo, clearTray, canUndo, checkpoint, mulberry32,
} from "./marble.js";

const canvas = document.getElementById("stage");
const ctx = canvas.getContext("2d");
const $ = (id) => document.getElementById(id);

// Traditional pigments. "ink" is the colour on the water.
export const INKS = [
  { id: "sumi", name: "Sumi", ink: "#23201e", rim: "#0c0a09" },
  { id: "ai", name: "Ai (indigo)", ink: "#24406e", rim: "#152a4c" },
  { id: "shu", name: "Shu (vermilion)", ink: "#c2452d", rim: "#96301a" },
  { id: "ki", name: "Yamabuki (ochre)", ink: "#d29a36", rim: "#a8741c" },
  { id: "gofun", name: "Gofun (shell white)", ink: "#f5f0e3", rim: "#bfb294" },
  { id: "tokiwa", name: "Tokiwa (green)", ink: "#4f7a5a", rim: "#365a40" },
];
const SIZES = [
  { id: "S", label: "S", r: 26 },
  { id: "M", label: "M", r: 40 },
  { id: "L", label: "L", r: 58 },
];
const PAPER = "#ebe1cc";

const STORE = "suminagashi.v0";
const settings = Object.assign({ ink: "ai", size: "M" }, loadSettings());
function loadSettings() {
  try { return JSON.parse(localStorage.getItem(STORE) || "{}"); } catch { return {}; }
}
function saveSettings() {
  try { localStorage.setItem(STORE, JSON.stringify(settings)); } catch { /* private mode */ }
}
if (!INKS.some((i) => i.id === settings.ink)) settings.ink = "ai";
if (!SIZES.some((s) => s.id === settings.size)) settings.size = "M";

const tray = createTray({ seed: 7 });

// Model units: the shorter side of the screen is 1000 units, origin at the screen centre.
let W = 0, H = 0, DPR = 1, scale = 1;
let dirty = true;
let combing = false;
let ripples = [];
let paperPattern = null;
let patternIndex = 0;

const toModel = (sx, sy) => [(sx - W / 2) / scale, (sy - H / 2) / scale];

// ---------- paper ----------
function makePaper(w, h, dpr) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * dpr));
  c.height = Math.max(1, Math.round(h * dpr));
  const g = c.getContext("2d");
  g.scale(dpr, dpr);
  g.fillStyle = PAPER;
  g.fillRect(0, 0, w, h);
  // Soft uneven tone, like handmade paper.
  const rnd = mulberry32(11);
  for (let i = 0; i < 26; i++) {
    const x = rnd() * w, y = rnd() * h, r = (0.12 + rnd() * 0.25) * Math.max(w, h);
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    const warm = rnd() > 0.5;
    grad.addColorStop(0, warm ? "rgba(214, 190, 150, 0.10)" : "rgba(255, 252, 240, 0.12)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  // Fibres.
  const fibres = Math.round((w * h) / 900);
  for (let i = 0; i < fibres; i++) {
    const x = rnd() * w, y = rnd() * h;
    const len = 6 + rnd() * 26, a = rnd() * Math.PI * 2, bend = (rnd() - 0.5) * 8;
    const dark = rnd() > 0.45;
    g.strokeStyle = dark ? "rgba(120, 92, 55," + (0.05 + rnd() * 0.08) + ")" : "rgba(255, 253, 245," + (0.25 + rnd() * 0.3) + ")";
    g.lineWidth = 0.5 + rnd() * 0.6;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + Math.cos(a) * len * 0.5 - Math.sin(a) * bend, y + Math.sin(a) * len * 0.5 + Math.cos(a) * bend,
      x + Math.cos(a) * len, y + Math.sin(a) * len);
    g.stroke();
  }
  // Fine grain.
  const img = g.getImageData(0, 0, c.width, c.height);
  const px = img.data;
  for (let i = 0; i < px.length; i += 4) {
    const n = (rnd() - 0.5) * 9;
    px[i] += n; px[i + 1] += n; px[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  // Gentle vignette toward the tray edges.
  const vg = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.45, w / 2, h / 2, Math.max(w, h) * 0.75);
  vg.addColorStop(0, "rgba(90, 65, 35, 0)");
  vg.addColorStop(1, "rgba(90, 65, 35, 0.10)");
  g.fillStyle = vg;
  g.fillRect(0, 0, w, h);
  return c;
}

function resize() {
  W = window.innerWidth; H = window.innerHeight;
  DPR = Math.min(window.devicePixelRatio || 1, 3);
  canvas.width = Math.round(W * DPR);
  canvas.height = Math.round(H * DPR);
  scale = Math.min(W, H) / 1000;
  paperPattern = makePaper(W, H, DPR);
  dirty = true;
}

// ---------- drawing ----------
const inkById = Object.fromEntries(INKS.map((i) => [i.id, i]));

function tracePath(g, pts) {
  const n = pts.length / 2;
  g.moveTo(pts[0], pts[1]);
  // Midpoint quadratic curves smooth the polygon without adding points.
  for (let i = 1; i < n; i++) {
    const mx = (pts[2 * i] + pts[2 * i - 2]) / 2, my = (pts[2 * i + 1] + pts[2 * i - 1]) / 2;
    g.quadraticCurveTo(pts[2 * i - 2], pts[2 * i - 1], mx, my);
  }
  const mx = (pts[0] + pts[2 * n - 2]) / 2, my = (pts[1] + pts[2 * n - 1]) / 2;
  g.quadraticCurveTo(pts[2 * n - 2], pts[2 * n - 1], mx, my);
  g.closePath();
}

// Draw the ink in model coordinates onto g, which is already transformed.
function drawInk(g, pxPerUnit) {
  g.lineJoin = "round";
  for (const d of tray.drops) {
    const ink = inkById[d.color] || INKS[0];
    g.beginPath();
    tracePath(g, d.pts);
    g.fillStyle = ink.ink;
    g.fill();
    // A hairline of the same ink softens the edge and hides polygon corners.
    // A hairline rim, slightly darker (or, for pale inks, slightly deeper), so a drop
    // placed inside another drop of the same ink still reads as a ring.
    g.strokeStyle = ink.rim;
    g.lineWidth = 1.6 / pxPerUnit;
    g.stroke();
  }
}

function drawScene(g, w, h, dpr, paper) {
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.drawImage(paper, 0, 0, w * dpr, h * dpr, 0, 0, w * dpr, h * dpr);
  const s = (Math.min(w, h) / 1000) * dpr;
  g.setTransform(s, 0, 0, s, (w / 2) * dpr, (h / 2) * dpr);
  drawInk(g, s / dpr); // CSS pixels per model unit
}

function frame(now) {
  if (ripples.length) dirty = true;
  if (dirty) {
    dirty = false;
    drawScene(ctx, W, H, DPR, paperPattern);
    drawRipples(now);
  }
  requestAnimationFrame(frame);
}

function drawRipples(now) {
  ripples = ripples.filter((r) => now - r.t0 < 650);
  const s = scale * DPR;
  for (const r of ripples) {
    const t = (now - r.t0) / 650;
    const ease = 1 - Math.pow(1 - t, 3);
    const rad = r.r * (1 + 0.55 * ease);
    ctx.setTransform(s, 0, 0, s, (W / 2) * DPR, (H / 2) * DPR);
    ctx.beginPath();
    ctx.arc(r.x, r.y, rad, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(60, 45, 30," + (0.28 * (1 - t)) + ")";
    ctx.lineWidth = 2 / scale;
    ctx.stroke();
  }
}

// ---------- actions ----------
let toastTimer = 0;
function toast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 1800);
}

function hideHint() { $("hint").classList.add("gone"); }

function updateButtons() {
  $("btn-undo").disabled = !canUndo(tray);
  $("btn-clear").disabled = tray.drops.length === 0;
  $("btn-lift").disabled = tray.drops.length === 0;
}

function currentSize() { return SIZES.find((s) => s.id === settings.size) || SIZES[1]; }

function addDrop(mx, my) {
  const base = currentSize().r;
  // Small natural variation in drop size.
  const r = base * (0.92 + Math.random() * 0.16);
  dropInk(tray, mx, my, r, settings.ink);
  ripples.push({ x: mx, y: my, r, t0: performance.now() });
  if (navigator.vibrate) { try { navigator.vibrate(8); } catch { /* ignore */ } }
  dirty = true;
  updateButtons();
}

// ---------- pointer input ----------
const pointers = new Map();
let gesture = null;
const TAP_SLOP = 7; // px

canvas.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  pointers.set(e.pointerId, true);
  if (pointers.size > 1) { gesture = null; return; } // ignore multi-touch (pinch)
  canvas.setPointerCapture(e.pointerId);
  const [mx, my] = toModel(e.clientX, e.clientY);
  gesture = { id: e.pointerId, sx: e.clientX, sy: e.clientY, lx: mx, ly: my, moved: false, combStart: null, recorded: false };
});

canvas.addEventListener("pointermove", (e) => {
  if (!gesture || gesture.id !== e.pointerId) return;
  const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
  for (const ev of (events.length ? events : [e])) {
    if (!gesture.moved && Math.hypot(ev.clientX - gesture.sx, ev.clientY - gesture.sy) > TAP_SLOP) gesture.moved = true;
    if (!gesture.moved) continue;
    const [mx, my] = toModel(ev.clientX, ev.clientY);
    if (combing) {
      gesture.combStart = gesture.combStart || [gesture.lx, gesture.ly];
      gesture.combEnd = [mx, my];
      combPreview = { a: gesture.combStart, b: gesture.combEnd };
    } else if (tray.drops.length) {
      stylusStroke(tray, gesture.lx, gesture.ly, mx, my, { reach: 42, record: !gesture.recorded });
      gesture.recorded = true;
      dirty = true;
    }
    gesture.lx = mx; gesture.ly = my;
  }
  if (gesture.moved) hideHint();
});

let combPreview = null;

function endGesture(e) {
  pointers.delete(e.pointerId);
  if (!gesture || gesture.id !== e.pointerId) return;
  const g = gesture;
  gesture = null;
  if (!g.moved) {
    if (e.type !== "pointercancel") {
      const [mx, my] = toModel(g.sx, g.sy);
      addDrop(mx, my);
      hideHint();
    }
  } else if (combing && g.combStart && g.combEnd) {
    applyCombDrag(g.combStart, g.combEnd);
  }
  combPreview = null;
  dirty = true;
  updateButtons();
}
canvas.addEventListener("pointerup", endGesture);
canvas.addEventListener("pointercancel", endGesture);

function applyCombDrag([ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len < 12) return;
  comb(tray, {
    cx: ax, cy: ay, angle: Math.atan2(dy, dx), lambda: len,
    spacing: 64, span: 2600, falloff: 15,
  });
  dirty = true;
}

// ---------- controls ----------
function buildSwatches() {
  const box = $("swatches");
  box.innerHTML = "";
  for (const ink of INKS) {
    const b = document.createElement("button");
    b.className = "swatch";
    b.setAttribute("role", "radio");
    b.setAttribute("aria-label", ink.name);
    b.dataset.ink = ink.id;
    b.style.setProperty("--c", ink.ink);
    b.innerHTML = '<span class="dot"></span>';
    b.addEventListener("click", () => { settings.ink = ink.id; saveSettings(); syncSwatches(); });
    box.appendChild(b);
  }
  syncSwatches();
}
function syncSwatches() {
  for (const b of $("swatches").children) b.setAttribute("aria-checked", String(b.dataset.ink === settings.ink));
  const ink = inkById[settings.ink];
  $("size-dot").style.background = ink.ink;
  const sz = currentSize();
  const px = { S: 10, M: 15, L: 21 }[sz.id];
  $("size-dot").style.width = px + "px";
  $("size-dot").style.height = px + "px";
  $("size-label").textContent = sz.label;
  $("btn-size").setAttribute("aria-label", "Drop size " + sz.label + ". Tap to change.");
}

$("btn-size").addEventListener("click", () => {
  const i = SIZES.findIndex((s) => s.id === settings.size);
  settings.size = SIZES[(i + 1) % SIZES.length].id;
  saveSettings();
  syncSwatches();
});

$("btn-undo").addEventListener("click", () => { if (undo(tray)) { dirty = true; updateButtons(); } });
$("btn-clear").addEventListener("click", () => {
  if (clearTray(tray)) { dirty = true; updateButtons(); toast("Water cleared · Undo brings it back"); }
});

function setCombing(on) {
  combing = on;
  $("btn-comb").setAttribute("aria-pressed", String(on));
  canvas.classList.toggle("combing", on);
  if (on) toast("Comb: drag across the tray");
}
$("btn-comb").addEventListener("click", () => setCombing(!combing));

// ---------- inspiration patterns ----------
// Each pattern is a fixed list of actions in model units (the shorter screen side is 1000).
function bouquet(acts, cx, cy, k, seq) {
  for (const [c, r] of seq) acts.push({ t: "drop", x: cx, y: cy, r: r * k, c });
}
function curve(acts, fn, n, z) {
  let [px, py] = fn(0);
  for (let i = 1; i <= n; i++) {
    const [x, y] = fn(i / n);
    acts.push({ t: "stroke", x0: px, y0: py, x1: x, y1: y, z });
    px = x; py = y;
  }
}
const FULL = [["ai", 150], ["gofun", 134], ["shu", 116], ["gofun", 98], ["ai", 82], ["ki", 64], ["gofun", 48], ["sumi", 32], ["shu", 17]];

function buildPattern(kind) {
  const acts = [];
  if (kind === 0) {
    // Concentric rings: drops of alternating ink into the same spot.
    bouquet(acts, 0, -110, 1.25, [["ai", 160], ["gofun", 142], ["ai", 124], ["shu", 106], ["gofun", 90],
      ["sumi", 74], ["gofun", 60], ["ki", 46], ["ai", 34], ["gofun", 23], ["shu", 12]]);
    acts.push({ t: "drop", x: -320, y: 560, r: 70, c: "tokiwa" });
    acts.push({ t: "drop", x: 320, y: 560, r: 70, c: "shu" });
  } else if (kind === 1) {
    // Ring clusters drawn out into hearts and petals by one wavy stylus stroke.
    bouquet(acts, -170, -430, 0.62, FULL); bouquet(acts, 180, -400, 0.62, FULL);
    bouquet(acts, -10, -40, 0.75, FULL); bouquet(acts, -200, 320, 0.55, FULL); bouquet(acts, 210, 340, 0.55, FULL);
    curve(acts, (t) => [Math.sin(t * Math.PI * 3) * 150, -900 + t * 1600], 90, 55);
  } else {
    // Ring clusters combed left and right into chevrons.
    bouquet(acts, -160, -420, 0.7, FULL); bouquet(acts, 170, -380, 0.7, FULL);
    bouquet(acts, 0, 20, 0.8, FULL); bouquet(acts, -190, 420, 0.62, FULL); bouquet(acts, 200, 440, 0.62, FULL);
    acts.push({ t: "comb", cx: 0, cy: 0, angle: 0, lambda: 260, spacing: 80, span: 2600, falloff: 18 });
    acts.push({ t: "comb", cx: 0, cy: 40, angle: Math.PI, lambda: 260, spacing: 80, span: 2600, falloff: 18 });
  }
  return acts;
}

$("btn-pattern").addEventListener("click", () => {
  const acts = buildPattern(patternIndex % 3);
  patternIndex++;
  checkpoint(tray);
  tray.drops = [];
  for (const a of acts) {
    if (a.t === "drop") dropInk(tray, a.x, a.y, a.r, a.c, { record: false });
    else if (a.t === "stroke") stylusStroke(tray, a.x0, a.y0, a.x1, a.y1, { record: false, reach: a.z });
    else if (a.t === "comb") comb(tray, { ...a, record: false });
  }
  hideHint();
  dirty = true;
  updateButtons();
});

// ---------- lift a print ----------
async function liftPrint() {
  if (!tray.drops.length) return;
  // Render the tray at a good resolution, without the controls.
  const long = Math.max(W, H), short = Math.min(W, H);
  const outLong = 2400;
  const k = outLong / long;
  const w = Math.round(W * k), h = Math.round(H * k);
  void short;
  const out = document.createElement("canvas");
  out.width = w; out.height = h;
  const g = out.getContext("2d");
  const paper = makePaper(W, H, k);
  drawScene(g, W, H, k, paper);
  const blob = await new Promise((res) => out.toBlob(res, "image/png"));
  if (!blob) { toast("Could not make the print"); return; }
  const file = new File([blob], "suminagashi-print.png", { type: "image/png" });
  if (navigator.canShare && navigator.canShare({ files: [file] }) && navigator.share) {
    try {
      await navigator.share({ files: [file], title: "Suminagashi print" });
      return;
    } catch (err) {
      if (err && err.name === "AbortError") return;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "suminagashi-print.png";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  toast("Print saved");
}
$("btn-lift").addEventListener("click", liftPrint);

// Stop Safari gestures that would bounce or zoom the page.
document.addEventListener("gesturestart", (e) => e.preventDefault());
document.addEventListener("dblclick", (e) => e.preventDefault());
document.addEventListener("touchmove", (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });

window.addEventListener("resize", resize);
window.addEventListener("orientationchange", () => setTimeout(resize, 50));

buildSwatches();
resize();
updateButtons();
requestAnimationFrame(frame);

// Debug / preview hook: lets a script lay down a pattern and read stats.
window.suminagashi = {
  tray,
  drop: (x, y, r, c) => { dropInk(tray, x, y, r, c); dirty = true; updateButtons(); },
  stroke: (x0, y0, x1, y1, z) => { stylusStroke(tray, x0, y0, x1, y1, { reach: z ?? 42 }); dirty = true; updateButtons(); },
  comb: (o) => { comb(tray, o); dirty = true; updateButtons(); },
  pattern: (k) => { patternIndex = k; $("btn-pattern").click(); },
  clear: () => { clearTray(tray); dirty = true; updateButtons(); },
};
