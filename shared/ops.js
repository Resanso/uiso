// Document operations: small, id-based, invertible edits applied immutably (structural sharing).
// One op vocabulary is used by everything that edits a document: canvas gestures, the layers/properties
// panels, keyboard commands and the AI executor (whose in-place edits are turned into ops by diffDocs).
// Because ops address nodes by id (not by array path), a client's pending ops still apply after the
// server has applied someone else's ops first, which is what lets user edits and AI edits share one history.
//
// Op shapes:
//   { op:'set',    id, props:{ key: value | null } }      null removes the key
//   { op:'insert', parent: id|null, index, node }         node is a full subtree with unique ids
//   { op:'delete', id }
//   { op:'move',   id, parent: id|null, index }           index = position in the new parent after removal
//   { op:'vars',   vars:{ name: definition | null } }
//   { op:'doc',    props:{ key: value | null } }           document-level fields (name, themes, …)

export function clone(v) {
  return v === undefined ? undefined : structuredCloneSafe(v);
}
function structuredCloneSafe(v) {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(structuredCloneSafe);
  const o = {};
  for (const k in v) if (v[k] !== undefined) o[k] = structuredCloneSafe(v[k]);
  return o;
}

export function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
    return true;
  }
  // an empty children array and a missing one mean the same thing (a frame without children)
  const keep = (o) => (k) => o[k] !== undefined && !(k === 'children' && Array.isArray(o[k]) && o[k].length === 0);
  const ka = Object.keys(a).filter(keep(a));
  const kb = Object.keys(b).filter(keep(b));
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (!deepEqual(a[k], b[k])) return false;
  return true;
}

// ---------- index: id -> path of child indices ----------
const INDEX = new WeakMap();

export function indexOf(doc) {
  let idx = INDEX.get(doc);
  if (idx) return idx;
  idx = new Map();
  const visit = (list, parentId, base) => {
    for (let i = 0; i < list.length; i++) {
      const n = list[i];
      const path = base.concat(i);
      idx.set(n.id, { path, parent: parentId });
      if (n.children) visit(n.children, n.id, path);
    }
  };
  visit(doc.children || [], null, []);
  INDEX.set(doc, idx);
  return idx;
}

export function getNode(doc, id) {
  const e = indexOf(doc).get(id);
  if (!e) return null;
  let n = null;
  let list = doc.children;
  for (const i of e.path) {
    n = list[i];
    list = n.children;
  }
  return n;
}

export function parentIdOf(doc, id) {
  const e = indexOf(doc).get(id);
  return e ? e.parent : undefined;
}

export function childIndexOf(doc, id) {
  const e = indexOf(doc).get(id);
  return e ? e.path[e.path.length - 1] : -1;
}

export function childrenOf(doc, parentId) {
  if (parentId == null) return doc.children;
  const p = getNode(doc, parentId);
  return p ? p.children || [] : null;
}

export function ancestorsOf(doc, id) {
  const out = [];
  let p = parentIdOf(doc, id);
  while (p) {
    out.push(p);
    p = parentIdOf(doc, p);
  }
  return out; // nearest first
}

export function isAncestor(doc, ancestorId, id) {
  return ancestorsOf(doc, id).includes(ancestorId);
}

// Copy the spine from the root to the node at `path`, then let fn return the replacement node.
function updateAt(doc, path, fn) {
  const rec = (list, depth) => {
    const i = path[depth];
    const copy = list.slice();
    if (depth === path.length - 1) copy[i] = fn(list[i]);
    else copy[i] = { ...list[i], children: rec(list[i].children, depth + 1) };
    return copy;
  };
  return { ...doc, children: rec(doc.children, 0) };
}

// Replace the children array of parentId (null = top level).
function updateChildren(doc, parentId, fn) {
  if (parentId == null) return { ...doc, children: fn(doc.children || []) };
  const e = indexOf(doc).get(parentId);
  if (!e) throw new Error(`node "${parentId}" tidak ditemukan`);
  return updateAt(doc, e.path, (n) => ({ ...n, children: fn(n.children || []) }));
}

function collectIds(node, set = new Set()) {
  set.add(node.id);
  for (const c of node.children || []) collectIds(c, set);
  return set;
}

// ---------- apply ----------
export function applyOp(doc, op) {
  switch (op.op) {
    case 'set': {
      const e = indexOf(doc).get(op.id);
      if (!e) throw new Error(`set: node "${op.id}" tidak ditemukan`);
      const prev = {};
      let next;
      const out = updateAt(doc, e.path, (n) => {
        next = { ...n };
        for (const [k, v] of Object.entries(op.props || {})) {
          if (k === 'id' || k === 'children') throw new Error(`set: properti "${k}" tidak bisa diubah`);
          prev[k] = n[k] === undefined ? null : n[k];
          if (v === null || v === undefined) delete next[k];
          else next[k] = clone(v);
        }
        return next;
      });
      INDEX.set(out, indexOf(doc)); // structure unchanged: reuse the index
      return { doc: out, inverse: { op: 'set', id: op.id, props: prev } };
    }
    case 'insert': {
      const node = clone(op.node);
      if (!node || !node.id) throw new Error('insert: node butuh id');
      const idx = indexOf(doc);
      for (const id of collectIds(node)) if (idx.has(id)) throw new Error(`insert: id "${id}" sudah ada`);
      const parent = op.parent ?? null;
      if (parent != null) {
        const p = getNode(doc, parent);
        if (!p) throw new Error(`insert: induk "${parent}" tidak ditemukan`);
        if (p.type !== 'frame') throw new Error(`insert: induk "${parent}" bukan frame`);
      }
      const out = updateChildren(doc, parent, (list) => {
        const copy = list.slice();
        const i = op.index == null || op.index > copy.length ? copy.length : Math.max(0, op.index);
        copy.splice(i, 0, node);
        return copy;
      });
      return { doc: out, inverse: { op: 'delete', id: node.id } };
    }
    case 'delete': {
      const e = indexOf(doc).get(op.id);
      if (!e) throw new Error(`delete: node "${op.id}" tidak ditemukan`);
      const node = getNode(doc, op.id);
      const index = e.path[e.path.length - 1];
      const out = updateChildren(doc, e.parent, (list) => list.filter((_, i) => i !== index));
      return { doc: out, inverse: { op: 'insert', parent: e.parent, index, node } };
    }
    case 'move': {
      const e = indexOf(doc).get(op.id);
      if (!e) throw new Error(`move: node "${op.id}" tidak ditemukan`);
      const parent = op.parent ?? null;
      if (parent != null) {
        if (parent === op.id || isAncestor(doc, op.id, parent)) throw new Error('move: tidak bisa memindahkan node ke dalam dirinya sendiri');
        const p = getNode(doc, parent);
        if (!p) throw new Error(`move: induk "${parent}" tidak ditemukan`);
        if (p.type !== 'frame') throw new Error(`move: induk "${parent}" bukan frame`);
      }
      const node = getNode(doc, op.id);
      const oldIndex = e.path[e.path.length - 1];
      let out = updateChildren(doc, e.parent, (list) => list.filter((_, i) => i !== oldIndex));
      out = updateChildren(out, parent, (list) => {
        const copy = list.slice();
        const i = op.index == null || op.index > copy.length ? copy.length : Math.max(0, op.index);
        copy.splice(i, 0, node);
        return copy;
      });
      return { doc: out, inverse: { op: 'move', id: op.id, parent: e.parent, index: oldIndex } };
    }
    case 'vars': {
      const vars = { ...(doc.variables || {}) };
      const prev = {};
      for (const [k, v] of Object.entries(op.vars || {})) {
        prev[k] = vars[k] === undefined ? null : vars[k];
        if (v === null || v === undefined) delete vars[k];
        else vars[k] = clone(v);
      }
      const out = { ...doc, variables: vars };
      INDEX.set(out, indexOf(doc));
      return { doc: out, inverse: { op: 'vars', vars: prev } };
    }
    case 'doc': {
      const out = { ...doc };
      const prev = {};
      for (const [k, v] of Object.entries(op.props || {})) {
        if (k === 'children' || k === 'variables') throw new Error(`doc: "${k}" tidak bisa diubah lewat op doc`);
        prev[k] = doc[k] === undefined ? null : doc[k];
        if (v === null || v === undefined) delete out[k];
        else out[k] = clone(v);
      }
      INDEX.set(out, indexOf(doc));
      return { doc: out, inverse: { op: 'doc', props: prev } };
    }
    default:
      throw new Error(`op tidak dikenal: ${op.op}`);
  }
}

/** Apply a list of ops atomically. Returns { doc, inverse } where inverse undoes the whole list. */
export function applyOps(doc, ops) {
  let cur = doc;
  const inv = [];
  for (const op of ops) {
    const r = applyOp(cur, op);
    cur = r.doc;
    inv.push(r.inverse);
  }
  return { doc: cur, inverse: inv.reverse() };
}

// ---------- diff ----------
const OWN_SKIP = new Set(['children']);

function ownDiff(a, b) {
  const props = {};
  let any = false;
  for (const k of Object.keys(b)) {
    if (OWN_SKIP.has(k) || b[k] === undefined) continue;
    if (!deepEqual(a[k], b[k])) {
      props[k] = clone(b[k]);
      any = true;
    }
  }
  for (const k of Object.keys(a)) {
    if (OWN_SKIP.has(k) || a[k] === undefined) continue;
    if (b[k] === undefined) {
      props[k] = null;
      any = true;
    }
  }
  return any ? props : null;
}

function allNew(node, idxA) {
  if (idxA.has(node.id)) return false;
  return (node.children || []).every((c) => allNew(c, idxA));
}

/**
 * Ops that turn document a into document b. applyOps(a, diffDocs(a, b)).doc deep-equals b.
 * Shared subtrees (same object in a and b) are skipped cheaply.
 */
export function diffDocs(a, b) {
  const ops = [];
  // document-level props
  const dp = {};
  let dpAny = false;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (k === 'children' || k === 'variables') continue;
    if (!deepEqual(a[k], b[k])) {
      dp[k] = b[k] === undefined ? null : clone(b[k]);
      dpAny = true;
    }
  }
  if (dpAny) ops.push({ op: 'doc', props: dp });
  // variables
  if (a.variables !== b.variables) {
    const va = a.variables || {};
    const vb = b.variables || {};
    const vars = {};
    let any = false;
    for (const k of new Set([...Object.keys(va), ...Object.keys(vb)])) {
      if (!deepEqual(va[k], vb[k])) {
        vars[k] = vb[k] === undefined ? null : clone(vb[k]);
        any = true;
      }
    }
    if (any) ops.push({ op: 'vars', vars });
  }
  if (a.children === b.children) return ops;

  const idxA = indexOf(a);
  const idxB = indexOf(b);
  // 1. deletions (top-most deleted nodes only)
  for (const [id, e] of idxA) {
    if (idxB.has(id)) continue;
    if (e.parent != null && !idxB.has(e.parent)) {
      // parent also gone -> deleting the parent covers it, unless this node was moved out
      continue;
    }
    ops.push({ op: 'delete', id });
  }
  // nodes whose parent was deleted but which survive in b must be moved out first
  const rescued = [];
  for (const [id, e] of idxA) {
    if (!idxB.has(id) || e.parent == null) continue;
    if (!idxB.has(e.parent)) rescued.push(id);
  }
  // rescue before deleting: move them temporarily to the top level end
  const pre = rescued.map((id) => ({ op: 'move', id, parent: null, index: null }));
  const deletes = ops.splice(ops.findIndex((o) => o.op === 'delete') >= 0 ? ops.findIndex((o) => o.op === 'delete') : ops.length);
  // deletes of nodes containing rescued ones must run after the rescue
  ops.push(...pre, ...deletes.filter((o) => o.op === 'delete'));

  let work = applyOps(a, ops.filter((o) => o.op !== 'doc' && o.op !== 'vars')).doc;

  // 2. structure + props, pre-order over b
  const placeChildren = (parentId, listB, listA) => {
    if (listA === listB) return; // shared subtree, nothing changed below
    for (let i = 0; i < listB.length; i++) {
      const nb = listB[i];
      const ew = indexOf(work).get(nb.id);
      if (!ew) {
        if (allNew(nb, idxA)) {
          const op = { op: 'insert', parent: parentId, index: i, node: clone(nb) };
          ops.push(op);
          work = applyOp(work, op).doc;
          continue;
        }
        const { children, ...shallow } = nb;
        const op = { op: 'insert', parent: parentId, index: i, node: children ? { ...clone(shallow), children: [] } : clone(shallow) };
        ops.push(op);
        work = applyOp(work, op).doc;
        if (children) placeChildren(nb.id, children, []);
        continue;
      }
      const curIndex = ew.path[ew.path.length - 1];
      if (ew.parent !== parentId || curIndex !== i) {
        const op = { op: 'move', id: nb.id, parent: parentId, index: i };
        ops.push(op);
        work = applyOp(work, op).doc;
      }
      const na = getNode(a, nb.id);
      if (na !== nb) {
        const props = ownDiff(na, nb);
        if (props) {
          const op = { op: 'set', id: nb.id, props };
          ops.push(op);
          work = applyOp(work, op).doc;
        }
        if (nb.children || na.children) placeChildren(nb.id, nb.children || [], na.children || null);
      }
    }
  };
  placeChildren(null, b.children || [], null);
  return ops;
}

// ---------- history ----------
/** Apply ops one by one, skipping those that no longer apply. Returns the ops that did apply and their inverse. */
export function applyOpsTolerant(doc, ops) {
  let cur = doc;
  const applied = [];
  const inv = [];
  for (const op of ops) {
    try {
      const r = applyOp(cur, op);
      cur = r.doc;
      applied.push(op);
      inv.push(r.inverse);
    } catch {}
  }
  return { doc: cur, ops: applied, inverse: inv.reverse() };
}

/**
 * Linear undo/redo stack of transactions. Used by the server: user and AI edits share it.
 * While an AI run is active (`scope` set), undo/redo reach only the entries made during that run (the
 * user's own edits: the AI's edits are collected by the DocStore and pushed as one grouped entry at the end).
 * Entries with `tolerant: true` (a grouped AI run) skip ops that the user's later edits made impossible.
 */
export class History {
  constructor(limit = 300) {
    this.limit = limit;
    this.undoStack = [];
    this.redoStack = [];
    this.scope = null; // { id } while an AI run is active
  }
  push(entry) {
    // entry: { label, ops, inverse, origin }. Stored as copies: later in-place edits must not leak in.
    this.undoStack.push({ ...entry, ops: clone(entry.ops), inverse: clone(entry.inverse), at: Date.now(), scope: this.scope?.id ?? null });
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack = [];
  }
  inScope(entry) {
    return !!entry && (!this.scope || entry.scope === this.scope.id);
  }
  canUndo() {
    return this.inScope(this.undoStack[this.undoStack.length - 1]);
  }
  canRedo() {
    return this.inScope(this.redoStack[this.redoStack.length - 1]);
  }
  /** Returns { doc, ops, entry }, null when empty, or { blocked: true } when the top entry is outside the run scope. */
  undo(doc) {
    if (!this.canUndo()) return this.scope ? { blocked: true } : null;
    const entry = this.undoStack.pop();
    if (entry.tolerant) {
      const r = applyOpsTolerant(doc, entry.inverse);
      this.redoStack.push(entry);
      return { doc: r.doc, ops: r.ops, entry };
    }
    const r = applyOps(doc, entry.inverse);
    this.redoStack.push(entry);
    return { doc: r.doc, ops: entry.inverse, entry };
  }
  redo(doc) {
    if (!this.canRedo()) return this.scope ? { blocked: true } : null;
    const entry = this.redoStack.pop();
    if (entry.tolerant) {
      const r = applyOpsTolerant(doc, entry.ops);
      this.undoStack.push({ ...entry, inverse: r.inverse });
      return { doc: r.doc, ops: r.ops, entry };
    }
    const r = applyOps(doc, entry.ops);
    this.undoStack.push({ ...entry, inverse: r.inverse });
    return { doc: r.doc, ops: entry.ops, entry };
  }
  summary() {
    return {
      canUndo: this.canUndo(),
      canRedo: this.canRedo(),
      scoped: !!this.scope,
      undoLabel: this.canUndo() ? this.undoStack[this.undoStack.length - 1].label : null,
      redoLabel: this.canRedo() ? this.redoStack[this.redoStack.length - 1].label : null,
      entries: this.undoStack.slice(-30).map((e) => ({ label: e.label, origin: e.origin })),
    };
  }
}

/** Forget the cached id index of a document object that was mutated in place. */
export function invalidateIndex(doc) {
  INDEX.delete(doc);
}
