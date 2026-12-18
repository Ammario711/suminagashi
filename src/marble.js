// Suminagashi — pure mathematical-marbling model. No DOM.
//
// Ink boundaries are polygons. Two area-preserving moves act on every boundary point:
//   * a new drop of radius r at C pushes a point P out to
//       C + (P - C) * sqrt(1 + r^2 / |P - C|^2)
//   * a stylus stroke moves a point along the stroke by an amount that falls off with
//     its distance from the stroke.
// Both are the classic constructions described by Aubrey Jaffer ("Mathematical Marbling").

export const DEFAULTS = {
  // Largest allowed edge on a boundary, in model units (the shorter screen side is 1000).
  maxEdge: 7,
  // Hard ceiling on total boundary points; maxEdge is relaxed when it would be exceeded.
  maxPoints: 70000,
  // How many points a fresh circular drop starts with.
  circlePoints: 72,
};

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createTray(opts = {}) {
  return {
    drops: [],
    undoStack: [],
    nextId: 1,
    maxEdge: opts.maxEdge ?? DEFAULTS.maxEdge,
    maxPoints: opts.maxPoints ?? DEFAULTS.maxPoints,
    circlePoints: opts.circlePoints ?? DEFAULTS.circlePoints,
    seed: opts.seed ?? 1,
  };
}

function snapshot(tray) {
  return tray.drops.map((d) => ({ id: d.id, color: d.color, r: d.r, cx: d.cx, cy: d.cy, pts: d.pts.slice() }));
}

function pushUndo(tray) {
  tray.undoStack.push({ drops: snapshot(tray), nextId: tray.nextId });
  if (tray.undoStack.length > 60) tray.undoStack.shift();
}

// Save the current state so the next undo returns here (used to group a pattern into one step).
export function checkpoint(tray) {
  pushUndo(tray);
}

export function undo(tray) {
  const s = tray.undoStack.pop();
  if (!s) return false;
  tray.drops = s.drops;
  tray.nextId = s.nextId;
  return true;
}

export function clearTray(tray) {
  if (tray.drops.length === 0) return false;
  pushUndo(tray);
  tray.drops = [];
  return true;
}

export function canUndo(tray) {
  return tray.undoStack.length > 0;
}

// Signed polygon area (shoelace).
export function polygonArea(pts) {
  const n = pts.length / 2;
  let a = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    a += pts[2 * j] * pts[2 * i + 1] - pts[2 * i] * pts[2 * j + 1];
  }
  return a / 2;
}

export function totalPoints(tray) {
  let n = 0;
  for (const d of tray.drops) n += d.pts.length / 2;
  return n;
}

// Make a slightly irregular closed outline so drops don't look machine-perfect.
// wobble is a fraction of the radius.
function makeCircle(cx, cy, r, count, wobble, rnd) {
  const pts = new Float64Array(count * 2);
  const p1 = rnd() * Math.PI * 2, p2 = rnd() * Math.PI * 2, p3 = rnd() * Math.PI * 2;
  const a1 = wobble * (0.5 + rnd() * 0.5), a2 = wobble * (0.3 + rnd() * 0.5), a3 = wobble * 0.25;
  for (let i = 0; i < count; i++) {
    const t = (i / count) * Math.PI * 2;
    const rr = r * (1 + a1 * Math.sin(2 * t + p1) + a2 * Math.sin(3 * t + p2) + a3 * Math.sin(5 * t + p3));
    pts[2 * i] = cx + rr * Math.cos(t);
    pts[2 * i + 1] = cy + rr * Math.sin(t);
  }
  return pts;
}

// Push every existing boundary point away from a new drop centred at (cx, cy) with radius r.
export function pushDrop(drops, cx, cy, r) {
  const r2 = r * r;
  for (const d of drops) {
    const p = d.pts;
    for (let i = 0; i < p.length; i += 2) {
      const dx = p[i] - cx, dy = p[i + 1] - cy;
      const q = dx * dx + dy * dy;
      if (q < 1e-12) {
        // Exactly at the centre: direction is undefined, send it to the rim.
        p[i] = cx + r;
        p[i + 1] = cy;
        continue;
      }
      const f = Math.sqrt(1 + r2 / q);
      p[i] = cx + dx * f;
      p[i + 1] = cy + dy * f;
    }
  }
}

// Insert points on edges longer than maxEdge (linear interpolation, done before a move,
// so newly inserted points are carried along by the move like the rest of the boundary).
export function refine(tray, maxEdge = tray.maxEdge) {
  const max2 = maxEdge * maxEdge;
  for (const d of tray.drops) {
    const p = d.pts;
    const n = p.length / 2;
    let need = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const dx = p[2 * j] - p[2 * i], dy = p[2 * j + 1] - p[2 * i + 1];
      const L2 = dx * dx + dy * dy;
      if (L2 > max2) need += Math.ceil(Math.sqrt(L2) / maxEdge) - 1;
    }
    if (need === 0) continue;
    const out = new Float64Array((n + need) * 2);
    let k = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const x0 = p[2 * i], y0 = p[2 * i + 1], x1 = p[2 * j], y1 = p[2 * j + 1];
      out[k++] = x0; out[k++] = y0;
      const L = Math.hypot(x1 - x0, y1 - y0);
      const parts = L > maxEdge ? Math.ceil(L / maxEdge) : 1;
      for (let s = 1; s < parts; s++) {
        const t = s / parts;
        out[k++] = x0 + (x1 - x0) * t;
        out[k++] = y0 + (y1 - y0) * t;
      }
    }
    d.pts = out;
  }
}

// Keep the point budget bounded: if refining at the preferred edge length would blow the
// budget, allow longer edges.
function budgetEdge(tray, wanted) {
  const total = totalPoints(tray);
  if (total < tray.maxPoints * 0.8) return wanted;
  return wanted * Math.max(1, total / (tray.maxPoints * 0.6));
}

export function dropInk(tray, cx, cy, r, color, opts = {}) {
  if (!(r > 0)) return null;
  if (opts.record !== false) pushUndo(tray);
  refine(tray, budgetEdge(tray, tray.maxEdge));
  pushDrop(tray.drops, cx, cy, r);
  const rnd = mulberry32((tray.seed * 7919 + tray.nextId * 104729) >>> 0);
  const wobble = opts.wobble ?? 0.025;
  const count = Math.max(24, Math.min(240, Math.round(tray.circlePoints * Math.max(0.6, r / 40))));
  const drop = { id: tray.nextId++, color, r, cx, cy, pts: makeCircle(cx, cy, r, count, wobble, rnd) };
  tray.drops.push(drop);
  return drop;
}

// Stylus stroke from A to B: each point moves parallel to the stroke by
//   |B - A| * z / (z + d)
// where d is its distance from the segment A-B and z sets how far the pull reaches.
// Points on the stroke move with the stylus; points far away barely move.
export function strokeSegment(drops, ax, ay, bx, by, z) {
  const sx = bx - ax, sy = by - ay;
  const len = Math.hypot(sx, sy);
  if (len === 0) return;
  const ux = sx / len, uy = sy / len;
  for (const d of drops) {
    const p = d.pts;
    for (let i = 0; i < p.length; i += 2) {
      const px = p[i] - ax, py = p[i + 1] - ay;
      let t = px * ux + py * uy;
      if (t < 0) t = 0; else if (t > len) t = len;
      const qx = px - ux * t, qy = py - uy * t;
      const dist = Math.sqrt(qx * qx + qy * qy);
      const m = (len * z) / (z + dist);
      p[i] += ux * m;
      p[i + 1] += uy * m;
    }
  }
}

// Apply a stylus stroke as a sequence of short segments.
export function stylusStroke(tray, ax, ay, bx, by, opts = {}) {
  const z = opts.reach ?? 45;
  const len = Math.hypot(bx - ax, by - ay);
  if (len === 0 || tray.drops.length === 0) return;
  if (opts.record !== false) pushUndo(tray);
  const step = Math.max(4, Math.min(z * 0.5, 18));
  const n = Math.max(1, Math.ceil(len / step));
  for (let s = 0; s < n; s++) {
    refine(tray, budgetEdge(tray, tray.maxEdge));
    strokeSegment(tray.drops, ax + ((bx - ax) * s) / n, ay + ((by - ay) * s) / n,
      ax + ((bx - ax) * (s + 1)) / n, ay + ((by - ay) * (s + 1)) / n, z);
  }
}

// A rake (comb): many parallel tine lines, spacing apart, all dragged in the same
// direction. Tine lines use the laminar falloff exp(-d / L): a point at perpendicular
// distance d from a tine is carried along the tine by lambda * exp(-d / L).
// (cx, cy) is the middle of the rake; angle is the direction the rake is dragged (radians);
// span is how wide the rake is (perpendicular to the drag).
export function comb(tray, opts = {}) {
  const {
    cx = 0, cy = 0, angle = Math.PI / 2, lambda = 300, spacing = 60, span = 2000,
    falloff = 18, alternate = false, record = true,
  } = opts;
  if (tray.drops.length === 0) return;
  if (record) pushUndo(tray);
  const ux = Math.cos(angle), uy = Math.sin(angle); // drag direction
  const nx = -uy, ny = ux; // across the rake
  const count = Math.max(1, Math.floor(span / spacing));
  const tines = [];
  for (let k = 0; k <= count; k++) {
    const off = (k - count / 2) * spacing;
    tines.push({ x: cx + nx * off, y: cy + ny * off, sign: alternate && k % 2 ? -1 : 1 });
  }
  // Split long moves into pieces so refinement can keep up with the stretching.
  const pieces = Math.max(1, Math.ceil(Math.abs(lambda) / Math.max(8, falloff * 1.5)));
  for (let s = 0; s < pieces; s++) {
    refine(tray, budgetEdge(tray, Math.min(tray.maxEdge, falloff * 0.6)));
    const lam = lambda / pieces;
    for (const d of tray.drops) {
      const p = d.pts;
      for (let i = 0; i < p.length; i += 2) {
        let mv = 0;
        for (const t of tines) {
          const dist = Math.abs((p[i] - t.x) * nx + (p[i + 1] - t.y) * ny);
          mv += t.sign * lam * Math.exp(-dist / falloff);
        }
        p[i] += ux * mv;
        p[i + 1] += uy * mv;
      }
    }
  }
}

export function allFinite(tray) {
  for (const d of tray.drops) for (let i = 0; i < d.pts.length; i++) if (!Number.isFinite(d.pts[i])) return false;
  return true;
}

// Replay a list of recorded actions onto a fresh tray (used by presets).
export function applyActions(tray, actions) {
  for (const a of actions) {
    if (a.t === "drop") dropInk(tray, a.x, a.y, a.r, a.c, { record: false, wobble: a.w });
    else if (a.t === "stroke") stylusStroke(tray, a.x0, a.y0, a.x1, a.y1, { record: false, reach: a.z });
    else if (a.t === "comb") comb(tray, { ...a, record: false });
  }
}
