// Editing commands. Each one is a pure function of (document, ids, geometry) that returns
// { ops, select?, label } — the canvas, keyboard shortcuts, panels and tests all use the same functions.
//
// geo: { box(id) -> {x,y,w,h,rot} world box, origin(parentId|null) -> [x,y] world position of the parent's
//        content origin (where child x=0,y=0 sits) }
import { getNode, parentIdOf, childIndexOf, childrenOf, clone, ancestorsOf } from './ops.js';
import { layoutOf, isAbsolute, topMost, ownerId } from './selection.js';
import { union } from './geom.js';
import { newId } from './doc.js';

const r = (v) => Math.round(v);

function allIds(doc) {
  const s = new Set();
  const w = (l) => l.forEach((n) => (s.add(n.id), n.children && w(n.children)));
  w(doc.children);
  return s;
}

export function withFreshIds(node, used) {
  const n = clone(node);
  const visit = (m) => {
    let id = newId();
    while (used.has(id)) id = newId();
    used.add(id);
    m.id = id;
    (m.children || []).forEach(visit);
  };
  visit(n);
  return n;
}

const real = (doc, ids) => topMost(doc, ids.filter((id) => !String(id).includes('/') && getNode(doc, id)));

/** Position props (x,y) that place node `id` (or a new child of parentId) at world box b. */
export function posFor(geo, parentId, b) {
  const [ox, oy] = parentId == null ? [0, 0] : geo.origin(parentId);
  return { x: r(b.x - ox), y: r(b.y - oy) };
}

// ---------- delete / duplicate / clipboard ----------
export function deleteNodes(doc, ids) {
  const list = real(doc, ids);
  return { ops: list.map((id) => ({ op: 'delete', id })), select: [], label: list.length > 1 ? `Hapus ${list.length} layer` : 'Hapus layer' };
}

export function duplicate(doc, ids, geo) {
  const list = real(doc, ids);
  const used = allIds(doc);
  const ops = [];
  const select = [];
  // insert after the original; process from the back so indices stay valid
  for (const id of list.slice().reverse()) {
    const node = getNode(doc, id);
    const copy = withFreshIds(node, used);
    delete copy.reusable;
    const parent = parentIdOf(doc, id);
    if (parent == null) {
      const b = geo.box(id);
      copy.x = r((node.x || 0) + b.w + 80);
      copy.y = node.y || 0;
    }
    ops.push({ op: 'insert', parent, index: childIndexOf(doc, id) + 1, node: copy });
    select.unshift(copy.id);
  }
  return { ops, select, label: 'Duplikat' };
}

/** Clipboard payload: the nodes plus their world boxes, so paste can keep relative positions. */
export function copyNodes(doc, ids, geo) {
  const list = real(doc, ids);
  return {
    kind: 'mini-pen/nodes',
    nodes: list.map((id) => clone(getNode(doc, id))),
    boxes: list.map((id) => geo.box(id)),
    sourceParents: list.map((id) => parentIdOf(doc, id)),
  };
}

/**
 * Paste into `parentId` (null = canvas). Absolute targets keep the copied layout; if the copy would land
 * exactly on its source, it is offset so the result is visible.
 */
export function paste(doc, clip, { parentId = null, index = null, at = null }, geo) {
  if (!clip?.nodes?.length) return { ops: [], select: [], label: 'Tempel' };
  const used = allIds(doc);
  const parent = parentId == null ? null : getNode(doc, parentId);
  const absolute = parentId == null || layoutOf(parent) === 'none';
  const bbox = union(clip.boxes);
  let shiftX = 0;
  let shiftY = 0;
  if (at) {
    shiftX = at[0] - bbox.x;
    shiftY = at[1] - bbox.y;
  } else if (parentId == null) {
    // top level: to the right of the copied bounds if that spot is taken
    const occupied = doc.children.some((n) => clip.boxes.some((b) => Math.abs((n.x || 0) - b.x) < 1 && Math.abs((n.y || 0) - b.y) < 1));
    if (occupied) shiftX = bbox.w + 80;
  }
  const ops = [];
  const select = [];
  clip.nodes.forEach((node, i) => {
    const copy = withFreshIds(node, used);
    delete copy.reusable;
    if (absolute) {
      const b = clip.boxes[i];
      Object.assign(copy, posFor(geo, parentId, { x: b.x + shiftX, y: b.y + shiftY }));
    } else {
      delete copy.x;
      delete copy.y;
    }
    ops.push({ op: 'insert', parent: parentId, index: index == null ? null : index + i, node: copy });
    select.push(copy.id);
  });
  return { ops, select, label: 'Tempel' };
}

// ---------- move / nudge / reparent ----------
export function nudge(doc, ids, dx, dy) {
  const ops = [];
  for (const id of real(doc, ids)) {
    if (!isAbsolute(doc, id)) continue;
    const n = getNode(doc, id);
    ops.push({ op: 'set', id, props: { x: r((n.x || 0) + dx), y: r((n.y || 0) + dy) } });
  }
  return { ops, label: 'Geser' };
}

/** Move nodes to a new parent/index, keeping their world position when the target is absolute. */
export function reparent(doc, ids, parentId, index, geo, boxes = null) {
  const list = real(doc, ids);
  const target = parentId == null ? null : getNode(doc, parentId);
  const absolute = parentId == null || layoutOf(target) === 'none';
  const ops = [];
  list.forEach((id, i) => {
    const b = boxes ? boxes[i] : geo.box(id);
    ops.push({ op: 'move', id, parent: parentId, index: index == null ? null : index + i });
    const n = getNode(doc, id);
    const props = {};
    if (absolute) Object.assign(props, posFor(geo, parentId, b));
    else {
      if (n.x !== undefined) props.x = null;
      if (n.y !== undefined) props.y = null;
    }
    // leaving an auto-layout parent: "fill" has no meaning on the canvas, freeze the size
    if (absolute && typeof n.width === 'string' && n.width.startsWith('fill')) props.width = r(b.w);
    if (absolute && typeof n.height === 'string' && n.height.startsWith('fill')) props.height = r(b.h);
    if (Object.keys(props).length) ops.push({ op: 'set', id, props });
  });
  return { ops, select: list, label: 'Pindahkan' };
}

/**
 * Index in an auto-layout parent where a dragged item should go, from the pointer position.
 * siblings: [{id, box}] in flow order (excluding the dragged ones). direction: 'horizontal'|'vertical'.
 */
export function flowIndexAt(siblings, px, py, direction) {
  for (let i = 0; i < siblings.length; i++) {
    const b = siblings[i].box;
    const mid = direction === 'horizontal' ? b.x + b.w / 2 : b.y + b.h / 2;
    if ((direction === 'horizontal' ? px : py) < mid) return i;
  }
  return siblings.length;
}

// ---------- z-order ----------
export function zorder(doc, ids, dir) {
  const list = real(doc, ids);
  const ops = [];
  // group by parent
  const byParent = new Map();
  for (const id of list) {
    const p = parentIdOf(doc, id);
    if (!byParent.has(p)) byParent.set(p, []);
    byParent.get(p).push(id);
  }
  for (const [p, group] of byParent) {
    const sibs = childrenOf(doc, p).map((n) => n.id);
    let order = sibs.slice();
    const sel = new Set(group);
    if (dir === 'front') order = [...order.filter((id) => !sel.has(id)), ...order.filter((id) => sel.has(id))];
    else if (dir === 'back') order = [...order.filter((id) => sel.has(id)), ...order.filter((id) => !sel.has(id))];
    else if (dir === 'forward') {
      for (let i = order.length - 2; i >= 0; i--) if (sel.has(order[i]) && !sel.has(order[i + 1])) [order[i], order[i + 1]] = [order[i + 1], order[i]];
    } else if (dir === 'backward') {
      for (let i = 1; i < order.length; i++) if (sel.has(order[i]) && !sel.has(order[i - 1])) [order[i], order[i - 1]] = [order[i - 1], order[i]];
    }
    order.forEach((id, i) => {
      if (sibs[i] !== id) {
        ops.push({ op: 'move', id, parent: p, index: i });
        // keep the local mirror in sync for the next comparison
        sibs.splice(sibs.indexOf(id), 1);
        sibs.splice(i, 0, id);
      }
    });
  }
  return { ops, label: { front: 'Ke paling depan', back: 'Ke paling belakang', forward: 'Maju satu', backward: 'Mundur satu' }[dir] };
}

// ---------- group / ungroup ----------
export function group(doc, ids, geo) {
  const list = real(doc, ids);
  if (!list.length) return { ops: [] };
  const parent = parentIdOf(doc, list[0]);
  if (list.some((id) => parentIdOf(doc, id) !== parent)) {
    return { ops: [], error: 'Grup hanya untuk layer dengan induk yang sama.' };
  }
  const sibs = childrenOf(doc, parent).map((n) => n.id);
  const sorted = list.slice().sort((a, b) => sibs.indexOf(a) - sibs.indexOf(b));
  const boxes = sorted.map((id) => geo.box(id));
  const bb = union(boxes);
  const gid = newIdNotIn(doc);
  const parentNode = parent == null ? null : getNode(doc, parent);
  const absParent = parent == null || layoutOf(parentNode) === 'none';
  const g = { id: gid, type: 'frame', name: 'Grup', group: true, layout: 'none', width: r(bb.w), height: r(bb.h), clip: false };
  if (absParent) Object.assign(g, posFor(geo, parent, bb));
  // insert right above the top-most selected layer; moving the layers in then lands the group there
  const ops = [{ op: 'insert', parent, index: sibs.indexOf(sorted[sorted.length - 1]) + 1, node: g }];
  sorted.forEach((id, i) => {
    const b = boxes[i];
    const n = getNode(doc, id);
    ops.push({ op: 'move', id, parent: gid, index: i });
    const props = { x: r(b.x - bb.x), y: r(b.y - bb.y) };
    if (typeof n.width === 'string' && n.width.startsWith('fill')) props.width = r(b.w);
    if (typeof n.height === 'string' && n.height.startsWith('fill')) props.height = r(b.h);
    ops.push({ op: 'set', id, props });
  });
  return { ops, select: [gid], label: 'Grupkan' };
}

function newIdNotIn(doc) {
  const used = allIds(doc);
  let id = newId();
  while (used.has(id)) id = newId();
  return id;
}

/** Ungroup groups and frames: children move to the parent at the same world position. */
export function ungroup(doc, ids, geo) {
  const ops = [];
  const select = [];
  for (const id of real(doc, ids)) {
    const g = getNode(doc, id);
    if (g.type !== 'frame' || !(g.children || []).length) continue;
    const parent = parentIdOf(doc, id);
    const parentNode = parent == null ? null : getNode(doc, parent);
    const absParent = parent == null || layoutOf(parentNode) === 'none';
    let index = childIndexOf(doc, id);
    for (const c of g.children) {
      const b = geo.box(c.id);
      ops.push({ op: 'move', id: c.id, parent, index: index++ });
      if (absParent) ops.push({ op: 'set', id: c.id, props: posFor(geo, parent, b) });
      else if (c.x !== undefined || c.y !== undefined) ops.push({ op: 'set', id: c.id, props: { x: null, y: null } });
      select.push(c.id);
    }
    ops.push({ op: 'delete', id });
  }
  return { ops, select, label: 'Pisahkan grup' };
}

// ---------- auto layout ----------
/** Guess direction, gap, padding and order of children from their current positions. */
export function inferAutoLayout(frameBox, childBoxes) {
  if (!childBoxes.length) return { layout: 'vertical', gap: 0, padding: 0, order: [] };
  const idx = childBoxes.map((b, i) => i);
  const spanX = Math.max(...childBoxes.map((b) => b.x + b.w / 2)) - Math.min(...childBoxes.map((b) => b.x + b.w / 2));
  const spanY = Math.max(...childBoxes.map((b) => b.y + b.h / 2)) - Math.min(...childBoxes.map((b) => b.y + b.h / 2));
  const horizontal = spanX > spanY;
  const order = idx.sort((a, b) => (horizontal ? childBoxes[a].x - childBoxes[b].x : childBoxes[a].y - childBoxes[b].y));
  const gaps = [];
  for (let i = 1; i < order.length; i++) {
    const p = childBoxes[order[i - 1]];
    const c = childBoxes[order[i]];
    gaps.push(horizontal ? c.x - (p.x + p.w) : c.y - (p.y + p.h));
  }
  const gap = gaps.length ? Math.max(0, r(gaps.reduce((a, b) => a + b, 0) / gaps.length)) : 0;
  const bb = union(childBoxes);
  const padding = frameBox
    ? [bb.y - frameBox.y, frameBox.x + frameBox.w - (bb.x + bb.w), frameBox.y + frameBox.h - (bb.y + bb.h), bb.x - frameBox.x].map((v) => Math.max(0, r(v)))
    : [0, 0, 0, 0];
  return { layout: horizontal ? 'horizontal' : 'vertical', gap, padding, order };
}

const compactPadding = (p) => (p.every((v) => v === p[0]) ? p[0] : p[0] === p[2] && p[1] === p[3] ? [p[0], p[1]] : p);

/**
 * Shift+A. A single frame without auto layout gets auto layout (children ordered by position).
 * Anything else (several layers, or a non-frame) is wrapped in a new auto-layout frame.
 */
export function addAutoLayout(doc, ids, geo) {
  const list = real(doc, ids);
  if (!list.length) return { ops: [] };
  if (list.length === 1) {
    const n = getNode(doc, list[0]);
    if (n.type === 'frame' && layoutOf(n) === 'none' && !n.group) {
      const kids = n.children || [];
      const inf = inferAutoLayout(geo.box(n.id), kids.map((c) => geo.box(c.id)));
      const ops = [{ op: 'set', id: n.id, props: { layout: inf.layout, gap: inf.gap, padding: compactPadding(inf.padding), width: 'fit_content', height: 'fit_content' } }];
      inf.order.forEach((ci, i) => {
        const c = kids[ci];
        ops.push({ op: 'move', id: c.id, parent: n.id, index: i });
        if (c.x !== undefined || c.y !== undefined) ops.push({ op: 'set', id: c.id, props: { x: null, y: null } });
      });
      return { ops, select: [n.id], label: 'Tambah auto layout' };
    }
  }
  // wrap
  const parent = parentIdOf(doc, list[0]);
  if (list.some((id) => parentIdOf(doc, id) !== parent)) return { ops: [], error: 'Pilih layer dengan induk yang sama.' };
  const boxes = list.map((id) => geo.box(id));
  const inf = inferAutoLayout(null, boxes);
  const bb = union(boxes);
  const fid = newIdNotIn(doc);
  const parentNode = parent == null ? null : getNode(doc, parent);
  const absParent = parent == null || layoutOf(parentNode) === 'none';
  const sibs = childrenOf(doc, parent).map((n) => n.id);
  const first = Math.min(...list.map((id) => sibs.indexOf(id)));
  const frame = { id: fid, type: 'frame', name: 'Auto layout', layout: inf.layout, gap: inf.gap, width: 'fit_content', height: 'fit_content' };
  if (absParent) Object.assign(frame, posFor(geo, parent, bb));
  const ops = [{ op: 'insert', parent, index: first, node: frame }];
  inf.order.forEach((bi, i) => {
    const id = list[bi];
    ops.push({ op: 'move', id, parent: fid, index: i });
    const n = getNode(doc, id);
    if (n.x !== undefined || n.y !== undefined) ops.push({ op: 'set', id, props: { x: null, y: null } });
  });
  return { ops, select: [fid], label: 'Bungkus dengan auto layout' };
}

/** Turn auto layout off but keep everything exactly where it is now. */
export function removeAutoLayout(doc, id, geo) {
  const n = getNode(doc, id);
  if (!n || n.type !== 'frame' || layoutOf(n) === 'none') return { ops: [] };
  const fb = geo.box(id);
  const ops = [{ op: 'set', id, props: { layout: 'none', width: r(fb.w), height: r(fb.h) } }];
  const [ox, oy] = geo.origin(id);
  for (const c of n.children || []) {
    const b = geo.box(c.id);
    const props = { x: r(b.x - ox), y: r(b.y - oy) };
    if (c.type !== 'icon') {
      if (typeof c.width !== 'number' && !(c.type === 'text' && c.width === undefined)) props.width = r(b.w);
      if (typeof c.height !== 'number' && c.type !== 'text') props.height = r(b.h);
    }
    ops.push({ op: 'set', id: c.id, props });
  }
  return { ops, select: [id], label: 'Hapus auto layout' };
}

/** Sizing mode for one axis: 'fixed' | 'hug' | 'fill'. */
export function sizingOf(node, axis) {
  const v = node[axis === 'x' ? 'width' : 'height'];
  if (typeof v === 'number') return 'fixed';
  if (typeof v === 'string' && v.startsWith('fill')) return 'fill';
  return 'hug';
}

export function setSizing(doc, ids, axis, mode, geo) {
  const key = axis === 'x' ? 'width' : 'height';
  const ops = [];
  for (const id of real(doc, ids)) {
    const n = getNode(doc, id);
    const b = geo.box(id);
    let v;
    if (mode === 'fixed') v = r(axis === 'x' ? b.w : b.h);
    else if (mode === 'fill') v = 'fill_container';
    else v = n.type === 'text' ? null : 'fit_content';
    const props = { [key]: v };
    if (n.type === 'text' && axis === 'x') props.textGrowth = mode === 'hug' ? 'auto' : 'fixed-width';
    ops.push({ op: 'set', id, props });
  }
  return { ops, label: 'Ukuran ' + { fixed: 'tetap', fill: 'isi', hug: 'peluk' }[mode] };
}

// ---------- create / align ----------
export function createNode(doc, kind, parentId, box, geo, extra = {}) {
  const id = newIdNotIn(doc);
  const parent = parentId == null ? null : getNode(doc, parentId);
  const absolute = parentId == null || layoutOf(parent) === 'none';
  let node;
  if (kind === 'frame') node = { id, type: 'frame', name: 'Frame', layout: 'none', width: Math.max(1, r(box.w)), height: Math.max(1, r(box.h)), fill: '#ffffff' };
  else if (kind === 'rect') node = { id, type: 'frame', name: 'Persegi', layout: 'none', width: Math.max(1, r(box.w)), height: Math.max(1, r(box.h)), fill: '#d9d9d9' };
  else if (kind === 'text') node = { id, type: 'text', name: 'Teks', content: '', fontFamily: 'Inter', fontSize: 16, fill: '#111111' };
  else throw new Error(`jenis "${kind}" tidak dikenal`);
  if (parentId == null && kind === 'frame') node.clip = true;
  Object.assign(node, extra);
  if (absolute) Object.assign(node, posFor(geo, parentId, box));
  return { ops: [{ op: 'insert', parent: parentId, index: null, node }], select: [id], label: { frame: 'Buat frame', rect: 'Buat persegi', text: 'Buat teks' }[kind] };
}

export function alignNodes(doc, ids, how, geo) {
  const list = real(doc, ids).filter((id) => isAbsolute(doc, id));
  if (!list.length) return { ops: [] };
  let ref;
  if (list.length === 1) {
    const p = parentIdOf(doc, list[0]);
    if (p == null) return { ops: [] };
    ref = geo.box(p);
  } else ref = union(list.map((id) => geo.box(id)));
  const ops = [];
  for (const id of list) {
    const b = geo.box(id);
    const nb = { ...b };
    if (how === 'left') nb.x = ref.x;
    if (how === 'hcenter') nb.x = ref.x + (ref.w - b.w) / 2;
    if (how === 'right') nb.x = ref.x + ref.w - b.w;
    if (how === 'top') nb.y = ref.y;
    if (how === 'vcenter') nb.y = ref.y + (ref.h - b.h) / 2;
    if (how === 'bottom') nb.y = ref.y + ref.h - b.h;
    const n = getNode(doc, id);
    ops.push({ op: 'set', id, props: { x: r((n.x || 0) + nb.x - b.x), y: r((n.y || 0) + nb.y - b.y) } });
  }
  return { ops, label: 'Ratakan' };
}

/** Distribute horizontal/vertical spacing evenly between 3+ absolute siblings. */
export function distribute(doc, ids, axis, geo) {
  const list = real(doc, ids).filter((id) => isAbsolute(doc, id));
  if (list.length < 3) return { ops: [] };
  const P = axis === 'x' ? 'x' : 'y';
  const S = axis === 'x' ? 'w' : 'h';
  const items = list.map((id) => ({ id, b: geo.box(id) })).sort((a, b) => a.b[P] - b.b[P]);
  const total = items[items.length - 1].b[P] + items[items.length - 1].b[S] - items[0].b[P];
  const sizes = items.reduce((a, i) => a + i.b[S], 0);
  const gap = (total - sizes) / (items.length - 1);
  let cur = items[0].b[P];
  const ops = [];
  for (const it of items) {
    const n = getNode(doc, it.id);
    const d = cur - it.b[P];
    if (Math.abs(d) > 0.01) ops.push({ op: 'set', id: it.id, props: { [P]: r((n[P] || 0) + d) } });
    cur += it.b[S] + gap;
  }
  return { ops, label: 'Distribusikan' };
}

export { ownerId, ancestorsOf };
