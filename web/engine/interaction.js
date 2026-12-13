// Pointer input state machine for the canvas. It never touches the DOM of the design: it reads geometry,
// asks the editor to preview ops while a gesture runs and commits one transaction when it ends.
// Gestures: pan, marquee, move (absolute + auto-layout reorder/reparent, Alt = duplicate), resize (8 handles,
// Shift = ratio, Alt = from center), rotate, create (frame/rect/text).
import { getNode, parentIdOf, childrenOf, applyOps } from '@shared/ops.js';
import { pickTarget, enterTarget, layoutOf, isAbsolute, topMost, ownerId } from '@shared/selection.js';
import { resizeBox, rotationFor, union, aabb, intersects, rectFromPoints, corners, HANDLES } from '@shared/geom.js';
import { snapMove, snapResize, measureBetween } from '@shared/snap.js';
import * as C from '@shared/commands.js';
import { HANDLE } from './overlay.js';

const DRAG_THRESHOLD = 3;
const SNAP_PX = 6;
const CURSORS = { n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', ne: 'nesw-resize', sw: 'nesw-resize', nw: 'nwse-resize', se: 'nwse-resize' };

export class Interaction {
  constructor(editor, el) {
    this.ed = editor;
    this.el = el; // canvas container (receives events)
    this.g = null; // active gesture
    this.lastMove = null;
    this.keys = { space: false, alt: false, shift: false, meta: false };
    this.onDown = this.onDown.bind(this);
    this.onMove = this.onMove.bind(this);
    this.onUp = this.onUp.bind(this);
    this.onDbl = this.onDbl.bind(this);
    this.onLeave = this.onLeave.bind(this);
    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('pointermove', this.onMove);
    el.addEventListener('pointerup', this.onUp);
    el.addEventListener('pointercancel', this.onUp);
    el.addEventListener('dblclick', this.onDbl);
    el.addEventListener('pointerleave', this.onLeave);
    el.addEventListener('auxclick', (e) => e.button === 1 && e.preventDefault());
  }
  destroy() {
    const el = this.el;
    el.removeEventListener('pointerdown', this.onDown);
    el.removeEventListener('pointermove', this.onMove);
    el.removeEventListener('pointerup', this.onUp);
    el.removeEventListener('pointercancel', this.onUp);
    el.removeEventListener('dblclick', this.onDbl);
    el.removeEventListener('pointerleave', this.onLeave);
  }

  get doc() {
    return this.ed.doc;
  }
  world(e) {
    return this.ed.screenToWorld(e.clientX, e.clientY);
  }
  local(e) {
    const r = this.el.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }
  setCursor(c) {
    if (this.el.style.cursor !== c) this.el.style.cursor = c;
  }
  modifiers(e) {
    this.keys.alt = e.altKey;
    this.keys.shift = e.shiftKey;
    this.keys.meta = e.metaKey || e.ctrlKey;
  }

  // ---------- hit testing on overlay things ----------
  selectionFrame() {
    const sel = this.ed.selection.map((id) => this.ed.geometry.box(id)).filter(Boolean);
    if (!sel.length) return null;
    return sel.length === 1 ? sel[0] : { ...union(sel), rot: 0 };
  }
  handleAt(e) {
    if (this.ed.tool !== 'select' || !this.ed.selection.length || this.ed.editingTextId) return null;
    const ids = this.movable(this.ed.selection);
    if (!ids.length) return null;
    const b = this.selectionFrame();
    if (!b) return null;
    const [px, py] = this.local(e);
    const ov = this.ed.overlay;
    const pts = ov.poly(b);
    const mids = pts.map((p, i) => [(p[0] + pts[(i + 1) % 4][0]) / 2, (p[1] + pts[(i + 1) % 4][1]) / 2]);
    const hs = [pts[0], mids[0], pts[1], mids[1], pts[2], mids[2], pts[3], mids[3]];
    const r = HANDLE / 2 + 3;
    for (let i = 0; i < 8; i++) if (Math.abs(px - hs[i][0]) <= r && Math.abs(py - hs[i][1]) <= r) return { kind: 'resize', handle: HANDLES[i], box: b };
    // edges
    for (let i = 0; i < 4; i++) {
      const a = pts[i];
      const c = pts[(i + 1) % 4];
      if (distToSeg(px, py, a, c) <= 4) return { kind: 'resize', handle: ['n', 'e', 's', 'w'][i], box: b };
    }
    // rotation zone just outside the corners (single absolute layer)
    if (ids.length === 1 && isAbsolute(this.doc, ids[0]) && getNode(this.doc, ids[0])?.type !== 'icon') {
      for (let i = 0; i < 4; i++) {
        const d = Math.hypot(px - pts[i][0], py - pts[i][1]);
        if (d > r && d <= 18 && !pointInPoly(px, py, pts)) return { kind: 'rotate', box: b };
      }
    }
    return null;
  }
  labelAt(e) {
    const [px, py] = this.local(e);
    for (let i = this.ed.overlay.labels.length - 1; i >= 0; i--) {
      const l = this.ed.overlay.labels[i];
      if (px >= l.x && px <= l.x + l.w && py >= l.y && py <= l.y + l.h) return l.id;
    }
    return null;
  }
  /** Layers that can be moved/resized directly (not locked, not inside an instance). */
  movable(ids) {
    return topMost(this.doc, ids).filter((id) => !String(id).includes('/') && getNode(this.doc, id) && !this.isLocked(id));
  }
  isLocked(id) {
    let cur = id;
    while (cur) {
      if (getNode(this.doc, cur)?.locked) return true;
      cur = parentIdOf(this.doc, cur);
    }
    return false;
  }
  chain(e, exclude) {
    return this.ed.geometry.chainAt(e.clientX, e.clientY, exclude);
  }

  // ---------- events ----------
  onDown(e) {
    if (this.ed.editingTextId) {
      // clicking outside the text being edited ends the edit
      const el = this.ed.renderer.elementFor(this.ed.editingTextId);
      if (el && el.contains(e.target)) return;
      this.ed.endTextEdit(true);
    }
    this.modifiers(e);
    this.ed.flushRender();
    this.el.focus({ preventScroll: true });
    const [wx, wy] = this.world(e);
    const base = { sx: e.clientX, sy: e.clientY, wx, wy, moved: false, pointerId: e.pointerId };
    if (e.button === 1 || (e.button === 0 && (this.keys.space || this.ed.tool === 'hand'))) {
      e.preventDefault();
      this.g = { ...base, kind: 'pan', view: { ...this.ed.view } };
      this.setCursor('grabbing');
      this.capture(e);
      return;
    }
    if (e.button !== 0) return;
    const tool = this.ed.tool;
    if (tool === 'frame' || tool === 'rect' || tool === 'text') {
      const chain = this.chain(e);
      const parent = this.containerFromChain(chain, []);
      this.g = { ...base, kind: 'create', tool, parent };
      this.capture(e);
      return;
    }
    const h = this.handleAt(e);
    if (h) {
      const ids = this.movable(this.ed.selection);
      this.g = { ...base, kind: h.kind, handle: h.handle, ids, startFrame: h.box, starts: ids.map((id) => ({ id, box: this.ed.geometry.box(id), node: getNode(this.doc, id) })) };
      this.capture(e);
      return;
    }
    const label = this.labelAt(e);
    if (label) {
      if (this.keys.shift) this.ed.toggleSelect(label);
      else if (!this.ed.selection.includes(label)) this.ed.select([label]);
      this.g = { ...base, kind: 'press', target: label, fromLabel: true };
      this.capture(e);
      return;
    }
    const chain = this.chain(e);
    const target = pickTarget(this.doc, chain, this.ed.selection, { deep: this.keys.meta });
    if (!target) {
      this.g = { ...base, kind: 'press-empty', scope: null };
      this.capture(e);
      return;
    }
    const node = getNode(this.doc, ownerId(target));
    // top-level frame background: drag = marquee among its children (unless the frame is already selected)
    if (chain.length === 1 && target === chain[0] && (node.children || []).length && !this.ed.selection.includes(target) && node.role !== 'reference') {
      this.g = { ...base, kind: 'press-empty', scope: target, clickSelect: target };
      this.capture(e);
      return;
    }
    if (this.keys.shift) {
      this.ed.toggleSelect(target);
    } else if (!this.ed.selection.includes(target)) {
      this.ed.select([target]);
    }
    this.g = { ...base, kind: 'press', target, chain };
    this.capture(e);
  }

  capture(e) {
    try {
      this.el.setPointerCapture(e.pointerId);
    } catch {}
  }

  onMove(e) {
    this.modifiers(e);
    this.lastMove = e;
    const g = this.g;
    if (!g) return this.hover(e);
    const dist = Math.abs(e.clientX - g.sx) + Math.abs(e.clientY - g.sy);
    if (!g.moved && dist < DRAG_THRESHOLD) return;
    const first = !g.moved;
    g.moved = true;
    const [wx, wy] = this.world(e);
    switch (g.kind) {
      case 'pan':
        this.ed.setView({ ...g.view, x: g.view.x + (e.clientX - g.sx), y: g.view.y + (e.clientY - g.sy) });
        break;
      case 'press-empty':
        g.kind = 'marquee';
        g.base = this.keys.shift ? this.ed.selection.slice() : [];
        this.marquee(g, wx, wy);
        break;
      case 'marquee':
        this.marquee(g, wx, wy);
        break;
      case 'press':
        if (first) this.startMove(g, e);
        if (g.kind === 'move' || g.kind === 'flow') this.move(g, e, wx, wy);
        break;
      case 'move':
      case 'flow':
        this.move(g, e, wx, wy);
        break;
      case 'resize':
        this.resize(g, wx, wy);
        break;
      case 'rotate':
        this.rotate(g, e, wx, wy);
        break;
      case 'create':
        g.rect = rectFromPoints(g.wx, g.wy, wx, wy);
        if (this.keys.shift) g.rect.w = g.rect.h = Math.max(g.rect.w, g.rect.h);
        this.ed.marquee = g.tool === 'text' ? null : g.rect;
        this.ed.overlay.markDirty();
        break;
    }
  }

  onUp(e) {
    const g = this.g;
    this.g = null;
    try {
      this.el.releasePointerCapture(e.pointerId);
    } catch {}
    if (!g) return;
    this.ed.guides = [];
    this.ed.marquee = null;
    this.ed.dropTarget = null;
    this.ed.insertion = null;
    this.ed.ghost = null;
    this.ed.drag = null;
    this.ed.overlay.markDirty();
    switch (g.kind) {
      case 'pan':
        this.setCursor(this.keys.space || this.ed.tool === 'hand' ? 'grab' : '');
        break;
      case 'press-empty':
        if (g.clickSelect) this.ed.select([g.clickSelect]);
        else if (!this.keys.shift) this.ed.select([]);
        break;
      case 'marquee':
        break;
      case 'press':
        // plain click on an already-selected layer inside a multi-selection selects just that layer
        if (!g.moved && !this.keys.shift && this.ed.selection.length > 1 && this.ed.selection.includes(g.target) && !g.fromLabel) this.ed.select([g.target]);
        break;
      case 'move':
        this.endMove(g);
        break;
      case 'flow':
        this.endFlow(g);
        break;
      case 'resize':
      case 'rotate':
        this.ed.commitPreview(g.kind === 'resize' ? 'Ubah ukuran' : 'Putar');
        break;
      case 'create':
        this.endCreate(g);
        break;
    }
    this.hover(e);
  }

  onLeave() {
    if (!this.g && this.ed.hover) this.ed.setHover(null);
  }

  onDbl(e) {
    this.ed.flushRender();
    if (this.ed.tool !== 'select') return;
    const label = this.labelAt(e);
    if (label) return this.ed.renameRequest(label);
    const chain = this.chain(e);
    const sel = this.ed.selection;
    // a text layer under the pointer is edited right away, however deep it is nested (Figma: double-click
    // on text = edit); anything else drills one level into the selected container as before
    const deepest = chain[chain.length - 1];
    if (deepest != null) {
      const dn = String(deepest).includes('/') ? this.ed.expandedNode(deepest) : getNode(this.doc, deepest);
      const locked = chain.some((id) => getNode(this.doc, ownerId(id))?.locked);
      if (dn?.type === 'text' && !locked) {
        this.ed.select([deepest]);
        return this.ed.startTextEdit(deepest);
      }
    }
    // text: edit in place
    const target = pickTarget(this.doc, chain, sel, { deep: this.keys.meta });
    const tNode = target && getNode(this.doc, ownerId(target));
    if (target && sel.includes(target) && (tNode?.type === 'text' || (String(target).includes('/') && this.ed.expandedNode(target)?.type === 'text'))) {
      return this.ed.startTextEdit(target);
    }
    // enter the selected container
    if (sel.length === 1) {
      const next = enterTarget(this.doc, chain, sel[0]);
      if (next) {
        this.ed.select([next]);
        const n = String(next).includes('/') ? this.ed.expandedNode(next) : getNode(this.doc, next);
        if (n?.type === 'text' && chain[chain.length - 1] === next) this.ed.startTextEdit(next);
        return;
      }
    }
    if (target && tNode?.type === 'text') {
      this.ed.select([target]);
      this.ed.startTextEdit(target);
    }
  }

  hover(e) {
    if (!e || this.ed.editingTextId) return;
    const h = this.handleAt(e);
    if (h) {
      this.setCursor(h.kind === 'rotate' ? 'crosshair' : CURSORS[h.handle]);
      return;
    }
    if (this.keys.space || this.ed.tool === 'hand') this.setCursor('grab');
    else if (this.ed.tool === 'text') this.setCursor('text');
    else if (this.ed.tool !== 'select') this.setCursor('crosshair');
    else this.setCursor('');
    const label = this.labelAt(e);
    let target = label;
    if (!target) {
      const chain = this.chain(e);
      target = pickTarget(this.doc, chain, this.ed.selection, { deep: this.keys.meta });
    }
    this.ed.setHover(target || null);
    // Alt: measure distances from the selection to the hovered layer (or its parent)
    if (this.keys.alt && this.ed.selection.length) {
      const sb = this.selectionFrame();
      let other = target && !this.ed.selection.includes(target) ? target : null;
      if (!other) {
        const p = parentIdOf(this.doc, ownerId(this.ed.selection[0]));
        other = p ?? null;
      }
      const ob = other ? this.ed.geometry.box(other) : null;
      this.ed.measure = sb && ob ? measureBetween(aabb(sb), aabb(ob)) : [];
    } else this.ed.measure = [];
    this.ed.overlay.markDirty();
  }

  // ---------- marquee ----------
  marquee(g, wx, wy) {
    const m = rectFromPoints(g.wx, g.wy, wx, wy);
    this.ed.marquee = m;
    const doc = this.doc;
    const candidates = g.scope ? (getNode(doc, g.scope)?.children || []).map((n) => n.id) : doc.children.map((n) => n.id);
    const hits = candidates.filter((id) => {
      const n = getNode(doc, id);
      if (!n || n.locked || n.visible === false) return false;
      const b = this.ed.geometry.box(id);
      return b && intersects(m, aabb(b));
    });
    const next = [...new Set([...(g.base || []), ...hits])];
    this.ed.select(next, { silent: true });
    this.ed.overlay.markDirty();
  }

  // ---------- move ----------
  startMove(g, e) {
    let ids = this.movable(this.ed.selection);
    if (!ids.length) {
      g.kind = 'none';
      return;
    }
    const doc = this.doc;
    // screens (top-level frames) are never reparented by dragging; other layers may move between frames
    const flowIds = ids.filter((id) => !isAbsolute(doc, id));
    if (flowIds.length) {
      // all must share one auto-layout parent
      const p = parentIdOf(doc, flowIds[0]);
      ids = flowIds.filter((id) => parentIdOf(doc, id) === p);
      g.kind = 'flow';
      g.ids = ids;
      g.parent = p;
      g.starts = ids.map((id) => this.ed.geometry.box(id));
      g.els = ids.map((id) => this.ed.renderer.elementFor(id)).filter(Boolean);
      this.ed.drag = { kind: 'flow' };
      return;
    }
    g.kind = 'move';
    g.alt = this.keys.alt;
    let base = [];
    if (g.alt) {
      // Alt-drag: duplicate in place and move the copies
      const used = new Set();
      const walkIds = (l) => l.forEach((n) => (used.add(n.id), n.children && walkIds(n.children)));
      walkIds(doc.children);
      const copies = [];
      for (const id of ids.slice().reverse()) {
        const node = getNode(doc, id);
        const copy = C.withFreshIds(node, used);
        delete copy.reusable;
        base.push({ op: 'insert', parent: parentIdOf(doc, id), index: childrenOf(doc, parentIdOf(doc, id)).findIndex((n) => n.id === id) + 1, node: copy });
        copies.unshift({ id: copy.id, from: id });
      }
      g.copyOf = new Map(copies.map((c) => [c.id, c.from]));
      ids = copies.map((c) => c.id);
    }
    g.ids = ids;
    g.baseOps = base;
    const src = (id) => (g.copyOf ? g.copyOf.get(id) : id);
    g.starts = ids.map((id) => {
      const n = getNode(doc, src(id));
      return { id, x: n.x || 0, y: n.y || 0, box: this.ed.geometry.box(src(id)), parent: parentIdOf(doc, src(id)) };
    });
    g.startUnion = union(g.starts.map((s) => s.box));
    g.isTopScreen = ids.every((id) => parentIdOf(doc, src(id)) == null);
    // snapping candidates: siblings + parent (or other top-level nodes)
    const parents = new Set(g.starts.map((s) => s.parent));
    const excluded = new Set(ids.map(src));
    const cands = [];
    for (const p of parents) {
      for (const n of childrenOf(doc, p) || []) {
        if (excluded.has(n.id) || n.visible === false) continue;
        const b = this.ed.geometry.box(n.id);
        if (b) cands.push(aabb(b));
      }
      if (p != null) {
        const pb = this.ed.geometry.box(p);
        if (pb) cands.push(aabb(pb));
      }
    }
    g.cands = cands;
    g.els = ids.map((id) => this.ed.renderer.elementFor(src(id))).filter(Boolean);
    this.ed.drag = { kind: 'move' };
    if (g.alt) this.ed.select(ids, { silent: true });
  }

  move(g, e, wx, wy) {
    let dx = wx - g.wx;
    let dy = wy - g.wy;
    if (this.keys.shift) {
      if (Math.abs(dx) > Math.abs(dy)) dy = 0;
      else dx = 0;
    }
    if (g.kind === 'flow') return this.moveFlow(g, e, dx, dy);
    const z = this.ed.view.z;
    let guides = [];
    if (!this.keys.meta) {
      const moving = { x: g.startUnion.x + dx, y: g.startUnion.y + dy, w: g.startUnion.w, h: g.startUnion.h };
      // round first so snapping targets whole pixels
      moving.x = Math.round(moving.x);
      moving.y = Math.round(moving.y);
      const s = snapMove(moving, g.cands, SNAP_PX / z);
      dx = moving.x + s.dx - g.startUnion.x;
      dy = moving.y + s.dy - g.startUnion.y;
      guides = s.guides;
    }
    dx = Math.round(dx);
    dy = Math.round(dy);
    g.dx = dx;
    g.dy = dy;
    const ops = [...g.baseOps];
    for (const s of g.starts) ops.push({ op: 'set', id: s.id, props: { x: Math.round(s.x + dx), y: Math.round(s.y + dy) } });
    this.ed.preview(ops);
    this.ed.guides = guides;
    // where would it drop? (not for whole screens)
    g.drop = undefined;
    if (!g.isTopScreen || g.starts.some((s) => !getNode(this.doc, s.id)?.children?.length)) {
      const chain = this.chain(e, g.els);
      const container = this.containerFromChain(chain, g.ids.map((id) => (g.copyOf ? id : id)));
      const currentParent = g.starts[0].parent;
      const sameParent = g.starts.every((s) => s.parent === currentParent);
      if (sameParent && container !== currentParent && !(container == null && g.isTopScreen)) {
        g.drop = container;
        this.ed.dropTarget = container;
        this.flowInsertion(g, container, wx, wy);
      } else {
        this.ed.dropTarget = null;
        this.ed.insertion = null;
      }
    }
    this.ed.overlay.markDirty();
  }

  endMove(g) {
    if (g.drop !== undefined) {
      // reparent: commit the move first (keeps the preview), then move into the new parent at the same place
      const geo = this.ed.geometry.geo();
      const boxes = g.starts.map((s) => ({ ...s.box, x: s.box.x + (g.dx || 0), y: s.box.y + (g.dy || 0) }));
      const after = applyOps(this.ed.client.confirmedPlusPending(), g.baseOps).doc;
      const parentNode = g.drop == null ? null : getNode(after, g.drop);
      const index = parentNode && layoutOf(parentNode) !== 'none' ? g.flowIndex ?? null : null;
      const res = C.reparent(after, g.ids, g.drop, index, geo, boxes);
      this.ed.commit([...g.baseOps, ...res.ops], g.alt ? 'Duplikat ke frame' : 'Pindahkan ke frame');
      this.ed.select(g.ids);
      return;
    }
    this.ed.commitPreview(g.alt ? 'Duplikat' : 'Geser');
  }

  /** Deepest frame under the pointer that can take children (not a moving layer, instance, group or locked). */
  containerFromChain(chain, movingIds) {
    const doc = this.doc;
    const moving = new Set(movingIds);
    let found = null;
    for (const id of chain) {
      if (String(id).includes('/')) break;
      if (moving.has(id)) break;
      const n = getNode(doc, id);
      if (!n || n.locked || n.visible === false) break;
      if (n.type === 'ref') break;
      if (n.type === 'frame' && n.role !== 'reference' && !n.group) found = id;
    }
    return found;
  }

  flowInsertion(g, container, wx, wy) {
    this.ed.insertion = null;
    g.flowIndex = null;
    if (container == null) return;
    const node = getNode(this.doc, container);
    const layout = layoutOf(node);
    if (layout === 'none') return;
    const moving = new Set(g.ids);
    const sibs = (node.children || []).filter((c) => !moving.has(c.id) && c.visible !== false).map((c) => ({ id: c.id, box: this.ed.geometry.box(c.id) })).filter((s) => s.box);
    const idx = C.flowIndexAt(sibs, wx, wy, layout);
    // convert to an index among all children (including hidden / moving ones)
    const all = (node.children || []).filter((c) => !moving.has(c.id)).map((c) => c.id);
    g.flowIndex = idx < sibs.length ? all.indexOf(sibs[idx].id) : all.length;
    const pb = this.ed.geometry.box(container);
    if (!pb) return;
    const horizontal = layout === 'horizontal';
    let pos;
    if (!sibs.length) pos = horizontal ? pb.x + 4 : pb.y + 4;
    else if (idx < sibs.length) {
      const b = sibs[idx].box;
      const prev = sibs[idx - 1]?.box;
      pos = horizontal ? (prev ? (prev.x + prev.w + b.x) / 2 : b.x - 2) : prev ? (prev.y + prev.h + b.y) / 2 : b.y - 2;
    } else {
      const b = sibs[sibs.length - 1].box;
      pos = horizontal ? b.x + b.w + 2 : b.y + b.h + 2;
    }
    const cross = sibs.length ? union(sibs.map((s) => s.box)) : pb;
    this.ed.insertion = horizontal ? { axis: 'x', pos, from: cross.y, to: cross.y + cross.h } : { axis: 'y', pos, from: cross.x, to: cross.x + cross.w };
  }

  moveFlow(g, e, dx, dy) {
    this.ed.ghost = g.starts.map((b) => ({ ...b, x: b.x + dx, y: b.y + dy }));
    const [wx, wy] = this.world(e);
    const chain = this.chain(e, g.els);
    let container = this.containerFromChain(chain, g.ids);
    g.drop = container;
    this.ed.dropTarget = container !== g.parent ? container : null;
    this.flowInsertion(g, container, wx, wy);
    this.ed.overlay.markDirty();
  }

  endFlow(g) {
    const doc = this.doc;
    const geo = this.ed.geometry.geo();
    const target = g.drop;
    const boxes = this.ed.ghost || g.starts;
    const tNode = target == null ? null : getNode(doc, target);
    if (target != null && layoutOf(tNode) !== 'none') {
      const res = C.reparent(doc, g.ids, target, g.flowIndex ?? null, geo, boxes);
      // no-op when dropped back at the same place
      const same = target === g.parent && g.ids.every((id, i) => childrenOf(doc, target).findIndex((n) => n.id === id) === (g.flowIndex ?? 0) + i);
      if (!same) this.ed.commit(res.ops, target === g.parent ? 'Ubah urutan' : 'Pindahkan ke frame');
    } else {
      const res = C.reparent(doc, g.ids, target, null, geo, boxes.map((b) => ({ ...b, x: Math.round(b.x), y: Math.round(b.y) })));
      this.ed.commit(res.ops, 'Keluarkan dari auto layout');
    }
    this.ed.select(g.ids);
  }

  // ---------- resize / rotate ----------
  resize(g, wx, wy) {
    const dx = wx - g.wx;
    const dy = wy - g.wy;
    const opts = { ratio: this.keys.shift, center: this.keys.alt, min: 1 };
    const z = this.ed.view.z;
    let frame = resizeBox(g.startFrame, g.handle, dx, dy, opts);
    let guides = [];
    if (!frame.rot && !this.keys.meta) {
      if (!g.cands) g.cands = this.siblingBoxes(g.ids);
      const s = snapResize(frame, g.handle, g.cands, SNAP_PX / z);
      if (!opts.ratio) frame = { ...s.box, rot: frame.rot };
      guides = opts.ratio ? [] : s.guides;
    }
    const ops = [];
    const doc = this.doc;
    const single = g.starts.length === 1;
    for (const s of g.starts) {
      let nb;
      if (single) nb = frame;
      else {
        // scale each layer inside the selection bounds
        const sx = frame.w / g.startFrame.w;
        const sy = frame.h / g.startFrame.h;
        nb = { x: frame.x + (s.box.x - g.startFrame.x) * sx, y: frame.y + (s.box.y - g.startFrame.y) * sy, w: s.box.w * sx, h: s.box.h * sy, rot: s.box.rot };
      }
      const n = s.node;
      const props = {};
      const hx = g.handle.includes('e') || g.handle.includes('w') || opts.ratio || !single;
      const hy = g.handle.includes('n') || g.handle.includes('s') || opts.ratio || !single;
      if (n.type === 'icon') props.size = Math.max(1, Math.round(Math.max(nb.w, nb.h)));
      else {
        if (hx) props.width = Math.max(1, Math.round(nb.w));
        if (hy && !(n.type === 'text' && !g.handle.match(/[ns]/))) props.height = Math.max(1, Math.round(nb.h));
        if (n.type === 'text') {
          if (props.width !== undefined) props.textGrowth = props.height !== undefined || n.textGrowth === 'fixed-width-height' ? 'fixed-width-height' : 'fixed-width';
          else if (props.height !== undefined) props.textGrowth = 'fixed-width-height';
          if (props.height !== undefined && props.width === undefined && typeof n.width !== 'number') props.width = Math.round(nb.w);
        }
      }
      if (isAbsolute(doc, s.id)) {
        props.x = Math.round((n.x || 0) + nb.x - s.box.x);
        props.y = Math.round((n.y || 0) + nb.y - s.box.y);
      }
      ops.push({ op: 'set', id: s.id, props });
    }
    this.ed.drag = { kind: 'resize' };
    this.ed.guides = guides;
    this.ed.preview(ops);
  }

  siblingBoxes(ids) {
    const doc = this.doc;
    const ex = new Set(ids);
    const out = [];
    const parents = new Set(ids.map((id) => parentIdOf(doc, id)));
    for (const p of parents) {
      for (const n of childrenOf(doc, p) || []) {
        if (ex.has(n.id) || n.visible === false) continue;
        const b = this.ed.geometry.box(n.id);
        if (b) out.push(aabb(b));
      }
      if (p != null) {
        const pb = this.ed.geometry.box(p);
        if (pb) out.push(aabb(pb));
      }
    }
    return out;
  }

  rotate(g, e, wx, wy) {
    const s = g.starts[0];
    const deg = rotationFor(s.box, g.wx, g.wy, wx, wy, { step: this.keys.shift ? 15 : 0 });
    this.ed.drag = { kind: 'rotate' };
    this.ed.preview([{ op: 'set', id: s.id, props: { rotation: Math.abs(deg) < 0.01 ? null : Math.round(deg * 10) / 10 } }]);
  }

  // ---------- create ----------
  endCreate(g) {
    const geo = this.ed.geometry.geo();
    let rect = g.rect;
    if (!rect || (rect.w < 2 && rect.h < 2)) rect = g.tool === 'text' ? { x: g.wx, y: g.wy, w: 0, h: 0 } : { x: g.wx - 50, y: g.wy - 50, w: 100, h: 100 };
    if (g.tool === 'frame' && g.parent == null && !g.rect) rect = { x: g.wx, y: g.wy, w: 400, h: 300 };
    const extra = g.tool === 'text' && g.rect && g.rect.w > 8 ? { width: Math.round(g.rect.w), textGrowth: 'fixed-width' } : {};
    const res = C.createNode(this.doc, g.tool, g.parent, { ...rect, x: Math.round(rect.x), y: Math.round(rect.y) }, geo, extra);
    this.ed.commit(res.ops, res.label);
    this.ed.select(res.select);
    this.ed.setTool('select');
    if (g.tool === 'text') this.ed.startTextEdit(res.select[0], { created: true });
  }
}

function distToSeg(px, py, a, b) {
  const vx = b[0] - a[0];
  const vy = b[1] - a[1];
  const l2 = vx * vx + vy * vy || 1;
  let t = ((px - a[0]) * vx + (py - a[1]) * vy) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (a[0] + t * vx), py - (a[1] + t * vy));
}
function pointInPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
export { corners };
