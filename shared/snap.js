// Smart guides: snap a moving/resizing box to edges and centers of nearby boxes, and to equal spacing.
// Pure functions in world units; the caller converts the screen threshold to world (threshold / zoom).

const xs = (b) => [b.x, b.x + b.w / 2, b.x + b.w];
const ys = (b) => [b.y, b.y + b.h / 2, b.y + b.h];

function bestLine(values, targets, threshold) {
  // values: positions on the moving box; targets: [{pos, box}]. Returns {delta, pos} with the smallest |delta|.
  let best = null;
  for (const v of values) {
    for (const t of targets) {
      const d = t.pos - v;
      if (Math.abs(d) <= threshold && (!best || Math.abs(d) < Math.abs(best.delta) - 1e-9)) best = { delta: d, pos: t.pos };
    }
  }
  return best;
}

function overlapY(a, b) {
  return a.y < b.y + b.h && a.y + a.h > b.y;
}
function overlapX(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x;
}

/**
 * Equal-spacing candidates along one axis. Returns [{pos, gap, segments}] where pos is the target start of the
 * moving box (x for axis 'x'), gap the spacing and segments the gaps to draw as markers.
 */
function spacingTargets(moving, boxes, axis) {
  const P = axis === 'x' ? 'x' : 'y';
  const S = axis === 'x' ? 'w' : 'h';
  const inLane = boxes.filter((b) => (axis === 'x' ? overlapY(moving, b) : overlapX(moving, b)));
  const sorted = inLane.slice().sort((a, b) => a[P] - b[P]);
  const out = [];
  const seg = (a, b) => ({ axis, from: a[P] + a[S], to: b[P], cross: axis === 'x' ? mid(a, b, 'y', 'h') : mid(a, b, 'x', 'w') });
  for (let i = 0; i + 1 < sorted.length; i++) {
    const A = sorted[i];
    const B = sorted[i + 1];
    const gap = B[P] - (A[P] + A[S]);
    if (gap < 0) continue;
    // after B, same gap
    out.push({ pos: B[P] + B[S] + gap, gap, pair: [A, B], where: 'after' });
    // before A, same gap
    out.push({ pos: A[P] - gap - moving[S], gap, pair: [A, B], where: 'before' });
  }
  // between two neighbours: centered
  for (let i = 0; i + 1 < sorted.length; i++) {
    const A = sorted[i];
    const B = sorted[i + 1];
    const free = B[P] - (A[P] + A[S]);
    if (free > moving[S]) out.push({ pos: A[P] + A[S] + (free - moving[S]) / 2, gap: (free - moving[S]) / 2, pair: [A, B], where: 'between' });
  }
  return out.map((t) => ({ ...t, seg }));
}

function mid(a, b, P, S) {
  const lo = Math.max(a[P], b[P]);
  const hi = Math.min(a[P] + a[S], b[P] + b[S]);
  return hi > lo ? (lo + hi) / 2 : (a[P] + a[S] / 2 + b[P] + b[S] / 2) / 2;
}

/**
 * Snap a moving box. Returns { dx, dy, guides } where (dx,dy) must be added to the box position.
 * guides: [{type:'line', axis:'x'|'y', pos, from, to}] and [{type:'gap', axis, from, to, cross, value}].
 */
export function snapMove(moving, boxes, threshold, { spacing = true } = {}) {
  const tx = [];
  const ty = [];
  for (const b of boxes) {
    for (const p of xs(b)) tx.push({ pos: p, box: b });
    for (const p of ys(b)) ty.push({ pos: p, box: b });
  }
  let bx = bestLine(xs(moving), tx, threshold);
  let by = bestLine(ys(moving), ty, threshold);
  let gx = null;
  let gy = null;
  if (spacing) {
    for (const t of spacingTargets(moving, boxes, 'x')) {
      const d = t.pos - moving.x;
      if (Math.abs(d) <= threshold && (!bx || Math.abs(d) < Math.abs(bx.delta) - 0.01) && (!gx || Math.abs(d) < Math.abs(gx.delta))) gx = { delta: d, t };
    }
    for (const t of spacingTargets(moving, boxes, 'y')) {
      const d = t.pos - moving.y;
      if (Math.abs(d) <= threshold && (!by || Math.abs(d) < Math.abs(by.delta) - 0.01) && (!gy || Math.abs(d) < Math.abs(gy.delta))) gy = { delta: d, t };
    }
  }
  const dx = gx ? gx.delta : bx ? bx.delta : 0;
  const dy = gy ? gy.delta : by ? by.delta : 0;
  const snapped = { x: moving.x + dx, y: moving.y + dy, w: moving.w, h: moving.h };
  const guides = [];
  if (gx) guides.push(...gapGuides(snapped, gx.t, 'x'));
  else if (bx) guides.push(...lineGuides(snapped, boxes, 'x', threshold));
  if (gy) guides.push(...gapGuides(snapped, gy.t, 'y'));
  else if (by) guides.push(...lineGuides(snapped, boxes, 'y', threshold));
  return { dx, dy, guides };
}

function lineGuides(m, boxes, axis, eps) {
  const out = [];
  const mine = axis === 'x' ? xs(m) : ys(m);
  for (const p of mine) {
    const hits = boxes.filter((b) => (axis === 'x' ? xs(b) : ys(b)).some((q) => Math.abs(q - p) < 0.5));
    if (!hits.length) continue;
    const all = [m, ...hits];
    const from = Math.min(...all.map((b) => (axis === 'x' ? b.y : b.x)));
    const to = Math.max(...all.map((b) => (axis === 'x' ? b.y + b.h : b.x + b.w)));
    out.push({ type: 'line', axis, pos: p, from, to });
  }
  return dedupe(out);
}

function gapGuides(m, t, axis) {
  const [A, B] = t.pair;
  const P = axis === 'x' ? 'x' : 'y';
  const S = axis === 'x' ? 'w' : 'h';
  const g = (a, b) => ({ type: 'gap', axis, from: a[P] + a[S], to: b[P], cross: axis === 'x' ? mid(a, b, 'y', 'h') : mid(a, b, 'x', 'w'), value: Math.round(b[P] - (a[P] + a[S])) });
  if (t.where === 'after') return [g(A, B), g(B, m)];
  if (t.where === 'before') return [g(m, A), g(A, B)];
  return [g(A, m), g(m, B)];
}

function dedupe(list) {
  const seen = new Set();
  return list.filter((g) => {
    const k = `${g.axis}:${Math.round(g.pos * 10)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * Snap the dragged edges of a resized (unrotated) box. handle: 'nw'|'n'|… Returns the adjusted box and guides.
 */
export function snapResize(box, handle, boxes, threshold) {
  const tx = [];
  const ty = [];
  for (const b of boxes) {
    for (const p of xs(b)) tx.push({ pos: p, box: b });
    for (const p of ys(b)) ty.push({ pos: p, box: b });
  }
  const out = { ...box };
  const guides = [];
  if (handle.includes('e') || handle.includes('w')) {
    const edge = handle.includes('e') ? box.x + box.w : box.x;
    const s = bestLine([edge], tx, threshold);
    if (s) {
      if (handle.includes('e')) out.w = Math.max(1, box.w + s.delta);
      else {
        out.x = box.x + s.delta;
        out.w = Math.max(1, box.w - s.delta);
      }
    }
  }
  if (handle.includes('n') || handle.includes('s')) {
    const edge = handle.includes('s') ? box.y + box.h : box.y;
    const s = bestLine([edge], ty, threshold);
    if (s) {
      if (handle.includes('s')) out.h = Math.max(1, box.h + s.delta);
      else {
        out.y = box.y + s.delta;
        out.h = Math.max(1, box.h - s.delta);
      }
    }
  }
  guides.push(...lineGuides(out, boxes, 'x', threshold).filter((g) => (handle.includes('e') && Math.abs(g.pos - (out.x + out.w)) < 0.5) || (handle.includes('w') && Math.abs(g.pos - out.x) < 0.5)));
  guides.push(...lineGuides(out, boxes, 'y', threshold).filter((g) => (handle.includes('s') && Math.abs(g.pos - (out.y + out.h)) < 0.5) || (handle.includes('n') && Math.abs(g.pos - out.y) < 0.5)));
  return { box: out, guides };
}

/**
 * Distance measurement between a selected box and another box (Alt+hover in Figma).
 * Returns [{axis, from, to, cross, value}] segments: horizontal ('x') and vertical ('y') gaps, or the
 * inner distances to the edges when one box contains the other.
 */
export function measureBetween(a, b) {
  const out = [];
  const inside = a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
  const cyA = a.y + a.h / 2;
  const cxA = a.x + a.w / 2;
  if (inside) {
    out.push({ axis: 'x', from: b.x, to: a.x, cross: cyA, value: a.x - b.x });
    out.push({ axis: 'x', from: a.x + a.w, to: b.x + b.w, cross: cyA, value: b.x + b.w - (a.x + a.w) });
    out.push({ axis: 'y', from: b.y, to: a.y, cross: cxA, value: a.y - b.y });
    out.push({ axis: 'y', from: a.y + a.h, to: b.y + b.h, cross: cxA, value: b.y + b.h - (a.y + a.h) });
    return out.filter((s) => s.value > 0).map((s) => ({ ...s, value: Math.round(s.value) }));
  }
  if (b.x >= a.x + a.w) out.push({ axis: 'x', from: a.x + a.w, to: b.x, cross: cyA, value: b.x - (a.x + a.w) });
  else if (b.x + b.w <= a.x) out.push({ axis: 'x', from: b.x + b.w, to: a.x, cross: cyA, value: a.x - (b.x + b.w) });
  if (b.y >= a.y + a.h) out.push({ axis: 'y', from: a.y + a.h, to: b.y, cross: cxA, value: b.y - (a.y + a.h) });
  else if (b.y + b.h <= a.y) out.push({ axis: 'y', from: b.y + b.h, to: a.y, cross: cxA, value: a.y - (b.y + b.h) });
  return out.map((s) => ({ ...s, value: Math.round(s.value) }));
}
