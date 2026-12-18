import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createTray, dropInk, stylusStroke, comb, undo, clearTray, canUndo,
  polygonArea, totalPoints, allFinite, applyActions,
} from "../src/marble.js";

const area = (d) => Math.abs(polygonArea(d.pts));

test("a lone drop has about the area of a circle of its radius", () => {
  const t = createTray();
  const d = dropInk(t, 0, 0, 50, "sumi", { wobble: 0 });
  assert.ok(Math.abs(area(d) / (Math.PI * 2500) - 1) < 0.01);
});

// Visible area of drop i: its polygon minus whatever later drops paint over it.
// Estimated on a fine grid (the tray is treated as a flat sheet).
function inside(pts, x, y) {
  let c = false; const n = pts.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = pts[2 * i], yi = pts[2 * i + 1], xj = pts[2 * j], yj = pts[2 * j + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
function visibleAreas(tray, step = 0.5, ext = 400) {
  const vis = tray.drops.map(() => 0);
  for (let y = -ext; y < ext; y += step) for (let x = -ext; x < ext; x += step) {
    for (let i = tray.drops.length - 1; i >= 0; i--) {
      if (inside(tray.drops[i].pts, x, y)) { vis[i] += step * step; break; }
    }
  }
  return vis;
}

test("a later drop covers part of an earlier drop, but the earlier ink keeps its area", () => {
  const t = createTray();
  dropInk(t, 0, 0, 80, "ai", { wobble: 0 });
  const alone = visibleAreas(t)[0];
  dropInk(t, 20, 10, 40, "shu", { wobble: 0 });
  const [visA, visB] = visibleAreas(t);
  // The earlier drop's outline now encloses more area, because the new ink sits inside it.
  assert.ok(Math.abs(area(t.drops[0])) > alone * 1.1);
  assert.ok(visA < Math.abs(area(t.drops[0])) * 0.9, "visible area should be less than its outline: " + visA);
  // The earlier ink is still all there, just pushed aside.
  assert.ok(Math.abs(visA / alone - 1) < 0.02, "earlier ink area: " + visA + " vs " + alone);
  // Together the two inks cover the sum of their own areas.
  const both = alone + Math.PI * 1600;
  assert.ok(Math.abs((visA + visB) / both - 1) < 0.02, "total: " + (visA + visB) + " vs " + both);
  assert.ok(Math.abs(visB / (Math.PI * 1600) - 1) < 0.02);
});

test("a drop placed at the centre of an earlier drop turns it into a ring", () => {
  const t = createTray();
  const a = dropInk(t, 0, 0, 60, "ai", { wobble: 0 });
  const b = dropInk(t, 0, 0, 30, "gofun", { wobble: 0 });
  // The earlier boundary is pushed out from radius 60 to sqrt(60^2 + 30^2).
  for (let i = 0; i < a.pts.length; i += 2) {
    assert.ok(Math.abs(Math.hypot(a.pts[i], a.pts[i + 1]) - Math.hypot(60, 30)) < 0.5);
  }
  // The new drop fills the middle, so the earlier ink is only visible outside radius ~30.
  for (let i = 0; i < b.pts.length; i += 2) {
    assert.ok(Math.abs(Math.hypot(b.pts[i], b.pts[i + 1]) - 30) < 1.5);
  }
  const [visA, visB] = visibleAreas(t);
  assert.ok(Math.abs(visA / (Math.PI * 3600) - 1) < 0.02, "ring area " + visA);
  assert.ok(Math.abs(visB / (Math.PI * 900) - 1) < 0.02, "centre area " + visB);
});

test("many drops: total ink area equals the sum of the drop areas", () => {
  const t = createTray();
  let expect = 0;
  for (let i = 0; i < 25; i++) {
    const r = 15 + (i % 5) * 6;
    dropInk(t, Math.sin(i * 2.4) * 200, Math.cos(i * 1.7) * 300, r, i, { wobble: 0 });
    expect += Math.PI * r * r;
  }
  const total = t.drops.reduce((s, d) => s + area(d), 0);
  assert.ok(Math.abs(total / expect - 1) < 0.015, `total ${total} vs ${expect}`);
});

test("a new drop pushes earlier ink outward, never inward", () => {
  const t = createTray();
  const a = dropInk(t, 100, 100, 50, "ai", { wobble: 0 });
  const before = a.pts.slice();
  dropInk(t, -40, 20, 35, "sumi", { wobble: 0 });
  for (let i = 0; i < before.length; i += 2) {
    const d0 = Math.hypot(before[i] + 40, before[i + 1] - 20);
    const d1 = Math.hypot(a.pts[i] + 40, a.pts[i + 1] - 20);
    assert.ok(d1 > d0);
  }
});

test("points stay finite even when a drop lands on an existing boundary point", () => {
  const t = createTray();
  const a = dropInk(t, 0, 0, 50, "ai", { wobble: 0 });
  dropInk(t, a.pts[0], a.pts[1], 20, "shu");
  dropInk(t, 0, 0, 0.001, "sumi");
  stylusStroke(t, -300, 0, 300, 0);
  comb(t, { lambda: 200 });
  assert.ok(allFinite(t));
});

test("stroke displacement decreases with distance from the stroke", () => {
  const t = createTray();
  // A column of small drops at increasing distance from the x axis.
  const ys = [0, 20, 60, 150, 400];
  const drops = ys.map((y) => dropInk(t, 0, y, 3, "ai", { wobble: 0 }));
  const cx = drops.map((d) => centroid(d)[0]);
  stylusStroke(t, -50, 0, 50, 0, { reach: 40 });
  const moved = drops.map((d, i) => centroid(d)[0] - cx[i]);
  for (let i = 1; i < moved.length; i++) assert.ok(moved[i] < moved[i - 1], `moved ${moved}`);
  assert.ok(moved[0] > 50, `on-stroke drop should be carried along, moved ${moved[0]}`);
  assert.ok(moved[moved.length - 1] < 15);
});

function centroid(d) {
  let x = 0, y = 0; const n = d.pts.length / 2;
  for (let i = 0; i < n; i++) { x += d.pts[2 * i]; y += d.pts[2 * i + 1]; }
  return [x / n, y / n];
}

test("strokes stretch boundaries but refinement keeps edges short", () => {
  const t = createTray({ maxEdge: 7 });
  dropInk(t, 0, 0, 120, "ai");
  dropInk(t, 0, 0, 60, "shu");
  stylusStroke(t, 0, -300, 0, 300, { reach: 50 });
  let longest = 0;
  for (const d of t.drops) {
    const p = d.pts, n = p.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      longest = Math.max(longest, Math.hypot(p[2 * j] - p[2 * i], p[2 * j + 1] - p[2 * i + 1]));
    }
  }
  // Edges are refined before each move, so after the move they can be longer than maxEdge but not wildly.
  assert.ok(longest < 7 * 4, `longest edge ${longest}`);
  assert.ok(totalPoints(t) > 200);
});

test("point count stays bounded under the budget", () => {
  const t = createTray({ maxPoints: 6000 });
  for (let i = 0; i < 40; i++) dropInk(t, Math.sin(i) * 150, Math.cos(i * 1.3) * 150, 30, i);
  for (let i = 0; i < 6; i++) stylusStroke(t, -200, i * 30 - 90, 200, 90 - i * 30, { reach: 60 });
  assert.ok(totalPoints(t) < 6000 * 2.5, `points ${totalPoints(t)}`);
  assert.ok(allFinite(t));
});

test("the same sequence gives the same pattern (determinism)", () => {
  const run = () => {
    const t = createTray({ seed: 5 });
    for (let i = 0; i < 12; i++) dropInk(t, i * 17 - 90, (i % 3) * 40, 20 + i, i % 3);
    stylusStroke(t, -100, -50, 120, 80);
    comb(t, { lambda: 150, spacing: 50 });
    return t.drops.map((d) => Array.from(d.pts));
  };
  assert.deepEqual(run(), run());
});

test("undo restores the tray before the last action; clear can be undone", () => {
  const t = createTray();
  assert.equal(undo(t), false);
  dropInk(t, 0, 0, 40, "ai");
  const afterFirst = t.drops.map((d) => Array.from(d.pts));
  dropInk(t, 30, 0, 20, "shu");
  stylusStroke(t, -80, 10, 80, 10);
  assert.ok(undo(t)); // undo stroke
  assert.ok(undo(t)); // undo second drop
  assert.equal(t.drops.length, 1);
  assert.deepEqual(t.drops.map((d) => Array.from(d.pts)), afterFirst);
  assert.ok(clearTray(t));
  assert.equal(t.drops.length, 0);
  assert.ok(canUndo(t));
  assert.ok(undo(t));
  assert.equal(t.drops.length, 1);
  assert.deepEqual(t.drops.map((d) => Array.from(d.pts)), afterFirst);
  assert.equal(clearTray(t) && clearTray(t), false);
});

test("comb pulls ink along the tines and leaves ink between tines mostly behind", () => {
  const t = createTray();
  const onTine = dropInk(t, 0, 0, 3, "ai", { wobble: 0 });
  const between = dropInk(t, 30, 200, 3, "shu", { wobble: 0 });
  const y0 = centroid(onTine)[1], y1 = centroid(between)[1];
  comb(t, { cx: 0, cy: 0, angle: Math.PI / 2, lambda: 200, spacing: 60, span: 600, falloff: 12 });
  const m0 = centroid(onTine)[1] - y0, m1 = centroid(between)[1] - y1;
  assert.ok(m0 > 150, `on tine moved ${m0}`);
  assert.ok(Math.abs(m1) < Math.abs(m0) * 0.3, `between tines moved ${m1}`);
});

test("applyActions replays drops, strokes and combs", () => {
  const t = createTray();
  applyActions(t, [
    { t: "drop", x: 0, y: 0, r: 50, c: 0 },
    { t: "drop", x: 0, y: 0, r: 25, c: 1 },
    { t: "stroke", x0: -100, y0: 0, x1: 100, y1: 20 },
    { t: "comb", lambda: 100, spacing: 40 },
  ]);
  assert.equal(t.drops.length, 2);
  assert.ok(allFinite(t));
});
