// Screen-space overlay drawn on a <canvas>: frame labels, hover, selection + handles, marquee, smart guides,
// spacing/measurement labels, drop targets, auto-layout insertion line, pixel grid and the AI cursor.
// Redrawn on requestAnimationFrame only when something changed.
import { corners, union, aabb } from '@shared/geom.js';

const BLUE = '#0d99ff';
const RED = '#f24822';
const ORANGE = '#d9734a';
export const HANDLE = 8;

export class Overlay {
  constructor(canvas, editor) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.editor = editor;
    this.dirty = true;
    this.labels = []; // [{id, x, y, w, h}] screen rects of top-level frame labels (for hit testing)
    this.ai = { active: false, x: 0, y: 0, tx: 0, ty: 0, box: null, title: '', shown: false };
    this.flash = null; // { ids, start, color }: nodes a critique flagged / that are being fixed
    this.raf = null;
    this.loop = this.loop.bind(this);
    this.raf = requestAnimationFrame(this.loop);
  }
  destroy() {
    cancelAnimationFrame(this.raf);
  }
  markDirty() {
    this.dirty = true;
  }
  loop() {
    this.raf = requestAnimationFrame(this.loop);
    const animating = this.stepAi() | this.stepFlash();
    if (!this.dirty && !animating) return;
    this.dirty = false;
    this.draw();
  }
  resize() {
    const r = this.canvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(r.width * dpr);
    this.canvas.height = Math.round(r.height * dpr);
    this.canvas.style.width = `${r.width}px`;
    this.canvas.style.height = `${r.height}px`;
    this.dirty = true;
  }

  // world -> screen (canvas-local)
  sx(x) {
    const v = this.editor.view;
    return x * v.z + v.x;
  }
  sy(y) {
    const v = this.editor.view;
    return y * v.z + v.y;
  }
  poly(b) {
    return corners(b).map(([x, y]) => [this.sx(x), this.sy(y)]);
  }
  strokePoly(pts, color, width = 1, dash = null) {
    const c = this.ctx;
    c.save();
    c.strokeStyle = color;
    c.lineWidth = width;
    if (dash) c.setLineDash(dash);
    c.beginPath();
    pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.closePath();
    c.stroke();
    c.restore();
  }

  draw() {
    const c = this.ctx;
    const dpr = window.devicePixelRatio || 1;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const W = this.canvas.width / dpr;
    const H = this.canvas.height / dpr;
    c.clearRect(0, 0, W, H);
    const ed = this.editor;
    const doc = ed.doc;
    if (!doc) return;
    const v = ed.view;
    const g = ed.geometry;
    if (v.z >= 8) this.drawPixelGrid(W, H);

    // frame labels (top-level)
    this.labels = [];
    c.font = '11px Inter, system-ui, sans-serif';
    c.textBaseline = 'bottom';
    for (const n of doc.children) {
      if (n.visible === false) continue;
      const x = this.sx(n.x || 0);
      const y = this.sy(n.y || 0) - 4;
      if (x > W || y < -20 || y > H + 20) {
        if (x > W) continue;
      }
      const sel = ed.selection.includes(n.id);
      const text = `${n.role === 'reference' ? '📎 ' : ''}${n.locked ? '🔒 ' : ''}${n.name || n.id}`;
      const b = g.box(n.id);
      const maxW = b ? Math.max(30, b.w * v.z) : 200;
      const shown = fit(c, text, maxW);
      c.fillStyle = sel ? BLUE : ed.hover === n.id ? '#333' : '#7b7b84';
      c.fillText(shown, x, y);
      this.labels.push({ id: n.id, x, y: y - 14, w: Math.min(c.measureText(shown).width, maxW) + 4, h: 16 });
    }

    // hover
    if (ed.hover && !ed.selection.includes(ed.hover) && !ed.drag) {
      const b = g.box(ed.hover);
      if (b) this.strokePoly(this.poly(b), BLUE, ed.hoverFromLayers ? 2 : 1.5);
    }
    // drop target + insertion line
    if (ed.dropTarget) {
      const b = g.box(ed.dropTarget);
      if (b) this.strokePoly(this.poly(b), BLUE, 2);
    }
    if (ed.insertion) {
      const s = ed.insertion;
      c.save();
      c.strokeStyle = BLUE;
      c.lineWidth = 2;
      c.beginPath();
      if (s.axis === 'x') {
        c.moveTo(this.sx(s.pos), this.sy(s.from));
        c.lineTo(this.sx(s.pos), this.sy(s.to));
      } else {
        c.moveTo(this.sx(s.from), this.sy(s.pos));
        c.lineTo(this.sx(s.to), this.sy(s.pos));
      }
      c.stroke();
      c.restore();
    }
    // ghost of flow items being dragged
    if (ed.ghost) for (const b of ed.ghost) this.strokePoly(this.poly(b), BLUE, 1, [4, 3]);

    // selection
    const sel = ed.selection.map((id) => ({ id, b: g.box(id) })).filter((s) => s.b);
    if (sel.length && !ed.editingTextId) {
      for (const s of sel) this.strokePoly(this.poly(s.b), BLUE, 1.5);
      const frame = sel.length === 1 ? sel[0].b : { ...union(sel.map((s) => s.b)), rot: 0 };
      if (sel.length > 1) this.strokePoly(this.poly(frame), BLUE, 1);
      const showHandles = !ed.drag || ed.drag.kind === 'resize' || ed.drag.kind === 'rotate';
      if (showHandles && ed.tool === 'select') this.drawHandles(frame);
      // size label
      const a = aabb(frame);
      const label = `${fmt(frame.w)} × ${fmt(frame.h)}${frame.rot ? `  ${fmt(frame.rot)}°` : ''}`;
      c.font = '11px Inter, system-ui, sans-serif';
      const tw = c.measureText(label).width + 10;
      const lx = this.sx(a.x + a.w / 2) - tw / 2;
      const ly = this.sy(a.y + a.h) + 8;
      c.fillStyle = BLUE;
      roundRect(c, lx, ly, tw, 18, 3);
      c.fill();
      c.fillStyle = '#fff';
      c.textBaseline = 'middle';
      c.fillText(label, lx + 5, ly + 9.5);
    }

    // marquee
    if (ed.marquee) {
      const m = ed.marquee;
      c.save();
      c.fillStyle = 'rgba(13,153,255,0.08)';
      c.strokeStyle = BLUE;
      c.lineWidth = 1;
      const x = this.sx(m.x);
      const y = this.sy(m.y);
      c.fillRect(x, y, m.w * v.z, m.h * v.z);
      c.strokeRect(x + 0.5, y + 0.5, m.w * v.z, m.h * v.z);
      c.restore();
    }
    // smart guides
    for (const gd of ed.guides || []) this.drawGuide(gd, RED);
    for (const m of ed.measure || []) this.drawGuide({ type: 'gap', ...m }, RED);

    // critique findings, then the AI cursor on top
    if (this.flash) this.drawFlash();
    if (this.ai.shown) this.drawAi();
  }

  drawHandles(b) {
    const c = this.ctx;
    const pts = this.poly(b);
    const mids = pts.map((p, i) => {
      const q = pts[(i + 1) % 4];
      return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    });
    // order: nw, n, ne, e, se, s, sw, w
    const hs = [pts[0], mids[0], pts[1], mids[1], pts[2], mids[2], pts[3], mids[3]];
    const small = b.w * this.editor.view.z < 24 || b.h * this.editor.view.z < 24;
    c.save();
    c.fillStyle = '#fff';
    c.strokeStyle = BLUE;
    c.lineWidth = 1;
    hs.forEach(([x, y], i) => {
      if (small && i % 2 === 1) return; // edge handles hidden on tiny boxes, edges still draggable
      c.fillRect(x - HANDLE / 2, y - HANDLE / 2, HANDLE, HANDLE);
      c.strokeRect(x - HANDLE / 2 + 0.5, y - HANDLE / 2 + 0.5, HANDLE - 1, HANDLE - 1);
    });
    c.restore();
  }

  drawGuide(gd, color) {
    const c = this.ctx;
    c.save();
    c.strokeStyle = color;
    c.fillStyle = color;
    c.lineWidth = 1;
    if (gd.type === 'line') {
      c.beginPath();
      if (gd.axis === 'x') {
        const x = Math.round(this.sx(gd.pos)) + 0.5;
        c.moveTo(x, this.sy(gd.from));
        c.lineTo(x, this.sy(gd.to));
      } else {
        const y = Math.round(this.sy(gd.pos)) + 0.5;
        c.moveTo(this.sx(gd.from), y);
        c.lineTo(this.sx(gd.to), y);
      }
      c.stroke();
    } else {
      // gap / measurement segment with a value label
      const horizontal = gd.axis === 'x';
      const a = horizontal ? [this.sx(gd.from), this.sy(gd.cross)] : [this.sx(gd.cross), this.sy(gd.from)];
      const b = horizontal ? [this.sx(gd.to), this.sy(gd.cross)] : [this.sx(gd.cross), this.sy(gd.to)];
      c.beginPath();
      c.moveTo(a[0], a[1]);
      c.lineTo(b[0], b[1]);
      // end ticks
      const t = 4;
      if (horizontal) {
        c.moveTo(a[0], a[1] - t);
        c.lineTo(a[0], a[1] + t);
        c.moveTo(b[0], b[1] - t);
        c.lineTo(b[0], b[1] + t);
      } else {
        c.moveTo(a[0] - t, a[1]);
        c.lineTo(a[0] + t, a[1]);
        c.moveTo(b[0] - t, b[1]);
        c.lineTo(b[0] + t, b[1]);
      }
      c.stroke();
      const label = String(gd.value);
      c.font = '10px Inter, system-ui, sans-serif';
      const tw = c.measureText(label).width + 8;
      const mx = (a[0] + b[0]) / 2;
      const my = (a[1] + b[1]) / 2;
      roundRect(c, mx - tw / 2, my - 8, tw, 16, 3);
      c.fill();
      c.fillStyle = '#fff';
      c.textBaseline = 'middle';
      c.fillText(label, mx - tw / 2 + 4, my + 0.5);
    }
    c.restore();
  }

  drawPixelGrid(W, H) {
    const c = this.ctx;
    const v = this.editor.view;
    c.save();
    c.strokeStyle = 'rgba(120,120,130,0.18)';
    c.lineWidth = 1;
    c.beginPath();
    const x0 = Math.floor(-v.x / v.z);
    const x1 = Math.ceil((W - v.x) / v.z);
    const y0 = Math.floor(-v.y / v.z);
    const y1 = Math.ceil((H - v.y) / v.z);
    for (let x = x0; x <= x1; x++) {
      const sx = Math.round(this.sx(x)) + 0.5;
      c.moveTo(sx, 0);
      c.lineTo(sx, H);
    }
    for (let y = y0; y <= y1; y++) {
      const sy = Math.round(this.sy(y)) + 0.5;
      c.moveTo(0, sy);
      c.lineTo(W, sy);
    }
    c.stroke();
    c.restore();
  }

  // ---- AI cursor (smoothly follows what Claude is creating) ----
  setAi({ active, id, title }) {
    const a = this.ai;
    a.active = active;
    if (title !== undefined) a.title = title;
    if (id) {
      a.targetId = id;
      a.since = performance.now();
    }
    if (active) a.shown = true;
    this.dirty = true;
  }
  stepAi() {
    const a = this.ai;
    if (!a.shown) return false;
    const box = a.targetId ? this.editor.geometry.box(a.targetId) : null;
    const reduceBox = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (box) {
      // the outline glides to the node being built (eased), instead of jumping
      a.box = !a.box || reduceBox || a.box.rotation !== box.rotation ? box : easeBox(a.box, box, 0.22);
      a.tx = box.x + Math.min(box.w * 0.35, 48 / this.editor.view.z);
      a.ty = box.y + Math.min(box.h * 0.5, 28 / this.editor.view.z);
    }
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const k = reduce ? 1 : 0.18;
    const dx = a.tx - a.x;
    const dy = a.ty - a.y;
    if (!a.init) {
      a.x = a.tx;
      a.y = a.ty;
      a.init = true;
    } else {
      a.x += dx * k;
      a.y += dy * k;
    }
    if (!a.active && performance.now() - (a.since || 0) > 2500) a.shown = false;
    return Math.abs(dx) + Math.abs(dy) > 0.2 || a.shown || !!a.box?.moving;
  }

  // ---- critique findings: flagged nodes pulse briefly on the canvas ----
  setFlash(ids, { color = '#d9483b', ms = 2600 } = {}) {
    const list = (ids || []).filter(Boolean);
    this.flash = list.length ? { ids: list, start: performance.now(), color, ms } : null;
    this.dirty = true;
  }
  stepFlash() {
    if (!this.flash) return false;
    if (performance.now() - this.flash.start > this.flash.ms) {
      this.flash = null;
      this.dirty = true;
      return true;
    }
    return true;
  }
  drawFlash() {
    const f = this.flash;
    const c = this.ctx;
    const t = (performance.now() - f.start) / f.ms;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    // calm: fade in, two soft pulses, fade out (static outline with reduced motion)
    const env = Math.min(1, t * 6, (1 - t) * 4);
    const alpha = reduce ? 0.9 : env * (0.55 + 0.45 * Math.cos(t * Math.PI * 4));
    c.save();
    c.globalAlpha = Math.max(0, alpha);
    for (const id of f.ids) {
      const b = this.editor.geometry.box(id);
      if (!b) continue;
      const pts = this.poly(b);
      c.fillStyle = 'rgba(217, 72, 59, 0.08)';
      c.beginPath();
      pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.closePath();
      c.fill();
      this.strokePoly(pts, f.color, 1.5);
    }
    c.restore();
  }
  drawAi() {
    const c = this.ctx;
    const a = this.ai;
    if (a.box) {
      const pts = this.poly(a.box);
      c.save();
      c.fillStyle = 'rgba(217, 115, 74, 0.07)';
      c.beginPath();
      pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.closePath();
      c.fill();
      c.restore();
      this.strokePoly(pts, ORANGE, 1.5, [5, 3]);
    }
    const x = this.sx(a.x);
    const y = this.sy(a.y);
    c.save();
    c.translate(x, y);
    c.fillStyle = ORANGE;
    c.strokeStyle = '#fff';
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(15, 7);
    c.lineTo(8, 9);
    c.lineTo(5, 16);
    c.closePath();
    c.fill();
    c.stroke();
    const label = `Claude${a.title ? ' · ' + a.title : ''}`;
    c.font = '600 11px Inter, system-ui, sans-serif';
    const tw = Math.min(c.measureText(label).width + 12, 260);
    roundRect(c, 14, 16, tw, 20, 10);
    c.fillStyle = ORANGE;
    c.fill();
    c.fillStyle = '#fff';
    c.textBaseline = 'middle';
    c.fillText(fit(c, label, 248), 20, 26.5);
    c.restore();
  }
}

function easeBox(a, b, k) {
  const out = { ...b };
  let moving = false;
  for (const key of ['x', 'y', 'w', 'h']) {
    const d = b[key] - a[key];
    if (Math.abs(d) > 0.5) moving = true;
    out[key] = Math.abs(d) > 0.5 ? a[key] + d * k : b[key];
  }
  out.moving = moving;
  return out;
}

function fmt(v) {
  return Math.round(v * 100) / 100;
}
function fit(c, text, max) {
  if (c.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && c.measureText(t + '…').width > max) t = t.slice(0, -1);
  return t + '…';
}
function roundRect(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}
