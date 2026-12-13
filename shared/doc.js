// Document model: a JSON node tree + variables + components.
// Shared by the server (sandbox executor) and the browser (renderer/props panel).

export const NODE_TYPES = ['frame', 'text', 'icon', 'image', 'ref', 'rectangle', 'path'];
// SVG path data: commands, numbers, separators only (no markup can slip into the inline <svg>)
export const PATH_D = /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\-\s]*$/;

export function emptyDoc() {
  return {
    version: 1,
    name: 'Tanpa judul',
    themes: ['light', 'dark'],
    variables: {},
    children: [],
  };
}

let counter = 0;
export function newId() {
  counter = (counter + 1) % 1e6;
  return (
    Math.random().toString(36).slice(2, 6) + counter.toString(36)
  );
}

export function clone(v) {
  return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
}

// ---------- traversal ----------
export function walk(nodes, fn, parent = null, depth = 0) {
  for (const n of nodes || []) {
    if (fn(n, parent, depth) === false) return false;
    if (n.children && walk(n.children, fn, n, depth + 1) === false) return false;
  }
  return true;
}

export function buildIndex(doc) {
  const byId = new Map();
  const parentOf = new Map();
  walk(doc.children, (n, p) => {
    byId.set(n.id, n);
    parentOf.set(n.id, p ? p.id : null);
  });
  return { byId, parentOf };
}

export function findNode(doc, id) {
  let found = null;
  walk(doc.children, (n) => {
    if (n.id === id) {
      found = n;
      return false;
    }
  });
  return found;
}

export function findParent(doc, id) {
  let parent = undefined;
  walk(doc.children, (n, p) => {
    if (n.id === id) {
      parent = p;
      return false;
    }
  });
  return parent; // null => top level; undefined => not found
}

export function siblingsOf(doc, id) {
  const p = findParent(doc, id);
  if (p === undefined) return null;
  return p === null ? doc.children : p.children;
}

export function topLevelOf(doc, id) {
  for (const t of doc.children) {
    if (t.id === id) return t;
    let hit = false;
    walk(t.children, (n) => {
      if (n.id === id) {
        hit = true;
        return false;
      }
    });
    if (hit) return t;
  }
  return null;
}

export function components(doc) {
  const out = {};
  walk(doc.children, (n) => {
    if (n.reusable) out[n.id] = n;
  });
  return out;
}

// ---------- ids ----------
function allIds(doc) {
  const s = new Set();
  walk(doc.children, (n) => s.add(n.id));
  return s;
}

export function assignIds(node, used) {
  if (!node.id || used.has(node.id) || String(node.id).includes('/')) {
    // keep a requested-but-taken id as the node's name so component overrides can still target it
    if (node.id && !node.slot) node.slot = String(node.id).replace(/\//g, '-');
    node.id = newId();
    while (used.has(node.id)) node.id = newId();
  }
  used.add(node.id);
  for (const c of node.children || []) assignIds(c, used);
  return node;
}

function freshIds(node, used) {
  node.id = newId();
  while (used.has(node.id)) node.id = newId();
  used.add(node.id);
  for (const c of node.children || []) freshIds(c, used);
}

// ---------- validation ----------
const SIZE_OK = (v) =>
  v === undefined || typeof v === 'number' || v === 'fill_container' || v === 'fit_content' ||
  (typeof v === 'string' && /^(fill_container|fit_content)\(\d+\)$/.test(v));

export function validateNode(n, path = 'node') {
  if (!n || typeof n !== 'object') throw new Error(`${path}: node harus objek`);
  if (!n.type) n.type = n.children ? 'frame' : n.content !== undefined ? 'text' : 'frame';
  if (!NODE_TYPES.includes(n.type)) throw new Error(`${path}: type "${n.type}" tidak dikenal (pakai ${NODE_TYPES.join('|')})`);
  if (n.type === 'rectangle') n.type = 'frame';
  if (!SIZE_OK(n.width)) throw new Error(`${path}.width tidak valid: ${JSON.stringify(n.width)}`);
  if (!SIZE_OK(n.height)) throw new Error(`${path}.height tidak valid: ${JSON.stringify(n.height)}`);
  if (n.layout && !['none', 'horizontal', 'vertical'].includes(n.layout))
    throw new Error(`${path}.layout harus none|horizontal|vertical`);
  if (n.type === 'text' && typeof n.content !== 'string') n.content = String(n.content ?? '');
  if (n.type === 'icon' && !n.name) throw new Error(`${path}: icon butuh "name" (nama Lucide, mis. "arrow-right")`);
  if (n.type === 'ref' && !n.ref) throw new Error(`${path}: ref butuh "ref" (id komponen)`);
  if (n.type === 'path') {
    const ps = n.paths || (n.d ? [{ d: n.d }] : []);
    if (!ps.length) throw new Error(`${path}: path butuh "d" (data path SVG) atau "paths":[{d, fill, stroke}]`);
    ps.forEach((q, i) => {
      if (!q || typeof q.d !== 'string' || !q.d.trim()) throw new Error(`${path}.paths[${i}]: butuh "d"`);
      if (!PATH_D.test(q.d)) throw new Error(`${path}.paths[${i}].d berisi karakter yang bukan data path SVG`);
    });
    if (n.viewBox !== undefined && !/^-?[\d.]+(\s+-?[\d.]+){3}$/.test(String(n.viewBox).trim())) throw new Error(`${path}.viewBox harus "minX minY w h"`);
  }
  if (n.children && n.type !== 'frame') throw new Error(`${path}: hanya frame yang boleh punya children`);
  (n.children || []).forEach((c, i) => validateNode(c, `${path}.children[${i}]`));
  return n;
}

// ---------- instance (ref) paths ----------
// An instance child is addressed as "<instanceId>/<componentChildId>".
function splitPath(id) {
  const i = String(id).indexOf('/');
  return i < 0 ? null : [id.slice(0, i), id.slice(i + 1)];
}

// ---------- operations (mutate doc in place) ----------
export function insert(doc, parentId, node, index) {
  validateNode(node);
  const used = allIds(doc);
  assignIds(node, used);
  if (parentId == null || parentId === 'document') {
    if (node.x === undefined || node.y === undefined) {
      const s = findEmptySpace(doc, numericSize(node.width, 1440), numericSize(node.height, 900));
      if (node.x === undefined) node.x = s.x;
      if (node.y === undefined) node.y = s.y;
    }
    insertAt(doc.children, node, index);
  } else {
    const p = findNode(doc, parentId);
    if (!p) throw new Error(`Insert: parent "${parentId}" tidak ditemukan`);
    if (p.type !== 'frame') throw new Error(`Insert: parent "${parentId}" bertipe ${p.type}, bukan frame`);
    p.children = p.children || [];
    insertAt(p.children, node, index);
  }
  return node.id;
}

function insertAt(arr, node, index) {
  if (index === undefined || index === null || index >= arr.length) arr.push(node);
  else arr.splice(Math.max(0, index), 0, node);
}

const IMMUTABLE = new Set(['id', 'children', 'type']);

export function update(doc, id, props) {
  if (!props || typeof props !== 'object') throw new Error('Update: props harus objek');
  const path = splitPath(id);
  if (path) {
    const inst = findNode(doc, path[0]);
    if (!inst || inst.type !== 'ref') throw new Error(`Update: instance "${path[0]}" tidak ditemukan`);
    inst.overrides = inst.overrides || {};
    inst.overrides[path[1]] = { ...(inst.overrides[path[1]] || {}), ...props };
    return id;
  }
  const n = findNode(doc, id);
  if (!n) throw new Error(`Update: node "${id}" tidak ditemukan`);
  for (const [k, v] of Object.entries(props)) {
    if (IMMUTABLE.has(k)) {
      if (k === 'children') throw new Error('Update: jangan set children lewat Update; pakai Insert/Replace');
      continue;
    }
    if (v === null) delete n[k];
    else n[k] = v;
  }
  validateNode(n, id);
  return id;
}

export function replace(doc, id, node) {
  validateNode(node);
  const sibs = siblingsOf(doc, id);
  if (!sibs) throw new Error(`Replace: node "${id}" tidak ditemukan`);
  const i = sibs.findIndex((n) => n.id === id);
  const old = sibs[i];
  const used = allIds(doc);
  // remove old subtree ids from used set
  walk([old], (n) => used.delete(n.id));
  node.id = node.id && !used.has(node.id) ? node.id : old.id;
  used.add(node.id);
  for (const c of node.children || []) assignIds(c, used);
  if (findParent(doc, id) === null) {
    if (node.x === undefined) node.x = old.x;
    if (node.y === undefined) node.y = old.y;
  }
  sibs[i] = node;
  return node.id;
}

export function copy(doc, id, parentId, overrides = {}) {
  const src = findNode(doc, id);
  if (!src) throw new Error(`Copy: node "${id}" tidak ditemukan`);
  const c = clone(src);
  freshIds(c, allIds(doc));
  Object.assign(c, overrides);
  delete c.reusable;
  if (parentId === undefined) parentId = findParent(doc, id)?.id ?? null;
  if (parentId === null || parentId === 'document') {
    delete c.x;
    delete c.y;
    if (overrides.x !== undefined) c.x = overrides.x;
    if (overrides.y !== undefined) c.y = overrides.y;
  }
  return insert(doc, parentId, c);
}

export function move(doc, id, parentId, index) {
  const sibs = siblingsOf(doc, id);
  if (!sibs) throw new Error(`Move: node "${id}" tidak ditemukan`);
  const node = sibs.find((n) => n.id === id);
  if (parentId && parentId !== 'document') {
    let inside = false;
    walk([node], (n) => {
      if (n.id === parentId) inside = true;
    });
    if (inside) throw new Error('Move: tidak bisa memindahkan node ke dalam dirinya sendiri');
  }
  sibs.splice(sibs.indexOf(node), 1);
  if (parentId == null || parentId === 'document') insertAt(doc.children, node, index);
  else {
    const p = findNode(doc, parentId);
    if (!p || p.type !== 'frame') throw new Error(`Move: parent "${parentId}" tidak ditemukan / bukan frame`);
    p.children = p.children || [];
    insertAt(p.children, node, index);
  }
  return id;
}

export function remove(doc, id) {
  const sibs = siblingsOf(doc, id);
  if (!sibs) throw new Error(`Delete: node "${id}" tidak ditemukan`);
  sibs.splice(
    sibs.findIndex((n) => n.id === id),
    1,
  );
  return true;
}

export function numericSize(v, fallback) {
  if (typeof v === 'number') return v;
  const m = typeof v === 'string' && v.match(/\((\d+)\)/);
  return m ? Number(m[1]) : fallback;
}

// Space to the right of all top-level nodes. `heights` (optional) maps id -> measured height.
export function findEmptySpace(doc, width = 1440, height = 900, { padding = 120, heights = {} } = {}) {
  if (!doc.children.length) return { x: 0, y: 0 };
  let maxRight = -Infinity;
  let minY = Infinity;
  for (const n of doc.children) {
    const w = numericSize(n.width, 1440);
    maxRight = Math.max(maxRight, (n.x || 0) + w);
    minY = Math.min(minY, n.y || 0);
  }
  return { x: Math.round(maxRight + padding), y: Math.round(minY === Infinity ? 0 : minY) };
}

// ---------- variables ----------
// doc.variables = { "color.bg": { type:"color", value: "#fff" | { light:"...", dark:"..." } } }
export function resolveValue(doc, v, theme = 'light', seen = 0) {
  if (typeof v === 'string' && v.startsWith('$')) {
    const def = doc.variables?.[v.slice(1)];
    if (!def) return v; // unresolved; renderer flags it
    let val = def.value;
    if (val && typeof val === 'object' && !Array.isArray(val)) val = val[theme] ?? val.light ?? Object.values(val)[0];
    if (seen > 5) return val;
    return resolveValue(doc, val, theme, seen + 1);
  }
  return v;
}

export function setVariables(doc, vars, { replace: rep = false } = {}) {
  if (!vars || typeof vars !== 'object') throw new Error('SetVariables: argumen harus objek');
  if (rep) doc.variables = {};
  for (const [k, def] of Object.entries(vars)) {
    const name = k.replace(/^\$/, '');
    if (def === null) {
      delete doc.variables[name];
      continue;
    }
    if (typeof def !== 'object' || Array.isArray(def) || !('value' in def)) {
      doc.variables[name] = { type: guessType(def), value: def };
    } else doc.variables[name] = { type: def.type || guessType(def.value), value: def.value };
  }
  return Object.keys(doc.variables).length;
}

function guessType(v) {
  const s = typeof v === 'object' && v ? Object.values(v)[0] : v;
  if (typeof s === 'number') return 'number';
  if (typeof s === 'string' && /^(#|oklch|rgb|hsl)/.test(s)) return 'color';
  return 'string';
}

// Expand a ref (instance) into a concrete subtree with path ids.
export function expandRef(doc, inst, comps) {
  const comp = (comps || components(doc))[inst.ref];
  if (!comp) return null;
  const c = clone(comp);
  delete c.reusable;
  const ov = inst.overrides || {};
  const rewrite = (n, isRoot) => {
    const localId = n.id;
    if (!isRoot) {
      const o = ov[localId] || (n.slot && ov[n.slot]);
      if (o) Object.assign(n, o);
      n.id = `${inst.id}/${localId}`;
    }
    for (const ch of n.children || []) rewrite(ch, false);
  };
  rewrite(c, true);
  const { id, type, ref, overrides, ...own } = inst;
  Object.assign(c, own);
  c.id = inst.id;
  c.__instanceOf = inst.ref;
  return c;
}

// Compact outline for the model: id, type, name, a few props, depth-limited.
export function outline(doc, rootId = null, maxDepth = 3) {
  const lines = [];
  const roots = rootId ? [findNode(doc, rootId)].filter(Boolean) : doc.children;
  walk(roots, (n, p, d) => {
    if (d > maxDepth) return;
    const bits = [`${'  '.repeat(d)}- ${n.id} ${n.type}`];
    if (n.name) bits.push(`"${n.name}"`);
    if (n.reusable) bits.push('[komponen]');
    if (n.type === 'ref') bits.push(`→${n.ref}`);
    if (n.type === 'text') bits.push(JSON.stringify(n.content.slice(0, 40)));
    if (d === 0 && n.x !== undefined) bits.push(`@${n.x},${n.y}`);
    if (n.width !== undefined) bits.push(`w=${n.width}`);
    if (n.height !== undefined) bits.push(`h=${n.height}`);
    if (n.layout) bits.push(n.layout);
    lines.push(bits.join(' '));
  });
  return lines.join('\n');
}
