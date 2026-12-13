// Pure geometry for the canvas. A Box is { x, y, w, h, rot } in world units: x,y is the top-left of the
// UNROTATED box, rot (degrees) rotates it around its center (same convention as CSS rotate()).

export const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const DIR = { nw: [-1, -1], n: [0, -1], ne: [1, -1], e: [1, 0], se: [1, 1], s: [0, 1], sw: [-1, 1], w: [-1, 0] };

export function handleDir(h) {
  return DIR[h];
}

export function rad(deg) {
  return (deg * Math.PI) / 180;
}

export function rotate(px, py, deg) {
  if (!deg) return [px, py];
  const r = rad(deg);
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [px * c - py * s, px * s + py * c];
}

export function center(b) {
  return [b.x + b.w / 2, b.y + b.h / 2];
}

/** The four corners of a (possibly rotated) box, clockwise from top-left. */
export function corners(b) {
  const [cx, cy] = center(b);
  return [
    [-b.w / 2, -b.h / 2],
    [b.w / 2, -b.h / 2],
    [b.w / 2, b.h / 2],
    [-b.w / 2, b.h / 2],
  ].map(([x, y]) => {
    const [rx, ry] = rotate(x, y, b.rot || 0);
    return [cx + rx, cy + ry];
  });
}

/** Axis-aligned bounds of a box (rotation applied). */
export function aabb(b) {
  if (!b.rot) return { x: b.x, y: b.y, w: b.w, h: b.h };
  const cs = corners(b);
  const xs = cs.map((c) => c[0]);
  const ys = cs.map((c) => c[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

export function union(boxes) {
  if (!boxes.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b0 of boxes) {
    const b = aabb(b0);
    x0 = Math.min(x0, b.x);
    y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.w);
    y1 = Math.max(y1, b.y + b.h);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function intersects(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function contains(outer, inner) {
  return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;
}

export function pointInBox(px, py, b) {
  const [cx, cy] = center(b);
  const [lx, ly] = rotate(px - cx, py - cy, -(b.rot || 0));
  return Math.abs(lx) <= b.w / 2 && Math.abs(ly) <= b.h / 2;
}

/** Rectangle from two drag points (any direction). */
export function rectFromPoints(ax, ay, bx, by) {
  return { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) };
}

/**
 * Resize a box by dragging a handle.
 * start: Box at gesture start. handle: one of HANDLES. dx,dy: pointer delta in world units.
 * opts.ratio: keep aspect ratio (Shift). opts.center: resize from center (Alt). opts.min: minimum size.
 * The opposite handle (or the center with Alt) stays fixed in world space, also for rotated boxes.
 * Dragging past the anchor flips the box to the other side (sizes stay positive).
 */
export function resizeBox(start, handle, dx, dy, { ratio = false, center: fromCenter = false, min = 1 } = {}) {
  const [hx, hy] = DIR[handle];
  const rot = start.rot || 0;
  const [lx, ly] = rotate(dx, dy, -rot); // pointer delta in the box's own frame
  const k = fromCenter ? 2 : 1;
  let w = hx ? start.w + hx * lx * k : start.w;
  let h = hy ? start.h + hy * ly * k : start.h;
  if (ratio && start.w > 0 && start.h > 0) {
    const ar = start.w / start.h;
    if (hx && hy) {
      // corner: follow the axis that moved relatively more
      const sx = w / start.w;
      const sy = h / start.h;
      if (Math.abs(sx) >= Math.abs(sy)) h = Math.sign(sy || 1) * Math.abs(w / ar);
      else w = Math.sign(sx || 1) * Math.abs(h * ar);
      if (Math.sign(sx) !== Math.sign(sy)) {
        // keep both flips consistent with the dominant axis
        if (Math.abs(sx) >= Math.abs(sy)) h = Math.sign(sx) * Math.abs(h);
        else w = Math.sign(sy) * Math.abs(w);
      }
    } else if (hx) h = Math.abs(w / ar) * Math.sign(w || 1);
    else w = Math.abs(h * ar) * Math.sign(h || 1);
  }
  // keep a minimum size (but allow flipping through the anchor)
  const clampSize = (v) => (Math.abs(v) < min ? (v < 0 ? -min : min) : v);
  w = clampSize(w);
  h = clampSize(h);
  // local rect, origin = start top-left in the box frame
  let x0, x1, y0, y1;
  if (fromCenter) {
    x0 = start.w / 2 - Math.abs(w) / 2;
    x1 = x0 + Math.abs(w);
    y0 = start.h / 2 - Math.abs(h) / 2;
    y1 = y0 + Math.abs(h);
  } else {
    if (hx === 1) [x0, x1] = order(0, w);
    else if (hx === -1) [x0, x1] = order(start.w - w, start.w);
    else [x0, x1] = [start.w / 2 - Math.abs(w) / 2, start.w / 2 + Math.abs(w) / 2];
    if (hy === 1) [y0, y1] = order(0, h);
    else if (hy === -1) [y0, y1] = order(start.h - h, start.h);
    else [y0, y1] = [start.h / 2 - Math.abs(h) / 2, start.h / 2 + Math.abs(h) / 2];
    // edge handles without ratio keep the other axis exactly
    if (!hx && !ratio) [x0, x1] = [0, start.w];
    if (!hy && !ratio) [y0, y1] = [0, start.h];
  }
  const nw = x1 - x0;
  const nh = y1 - y0;
  // new center: local offset from the old center, rotated back into world space
  const [ox, oy] = rotate((x0 + x1) / 2 - start.w / 2, (y0 + y1) / 2 - start.h / 2, rot);
  const [cx, cy] = center(start);
  return { x: cx + ox - nw / 2, y: cy + oy - nh / 2, w: nw, h: nh, rot };
}

function order(a, b) {
  return a <= b ? [a, b] : [b, a];
}

/** Rotation angle (degrees) for a pointer at (px,py) when the gesture started at (sx,sy) around box center. */
export function rotationFor(box, sx, sy, px, py, { step = 0 } = {}) {
  const [cx, cy] = center(box);
  const a0 = Math.atan2(sy - cy, sx - cx);
  const a1 = Math.atan2(py - cy, px - cx);
  let deg = (box.rot || 0) + ((a1 - a0) * 180) / Math.PI;
  deg = ((deg % 360) + 540) % 360 - 180; // -180..180
  if (step) deg = Math.round(deg / step) * step;
  return Math.round(deg * 100) / 100;
}

export function round(v, p = 100) {
  return Math.round(v * p) / p;
}
