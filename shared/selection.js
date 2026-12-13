// Which node a click selects (Figma rules), given the chain of nodes under the pointer.
import { getNode, parentIdOf, ancestorsOf } from './ops.js';

/** Effective layout of a frame (frames default to vertical auto-layout in this format). */
export function layoutOf(node) {
  if (!node) return 'none';
  if (node.type !== 'frame') return 'none';
  return node.layout || 'vertical';
}

/** True when the node is positioned with x/y (top level, inside a layout:"none" parent, or absolute). */
export function isAbsolute(doc, id) {
  const node = getNode(doc, id);
  if (!node) return false;
  const pid = parentIdOf(doc, id);
  if (pid == null) return true;
  if (node.position === 'absolute') return true;
  return layoutOf(getNode(doc, pid)) === 'none';
}

/** Split "instance/child" ids: returns the real node id that owns it. */
export function ownerId(id) {
  const s = String(id);
  const i = s.indexOf('/');
  return i < 0 ? s : s.slice(0, i);
}

/**
 * chain: node ids under the pointer from the top-level node down to the deepest hit (instance children
 * as "inst/child"). selection: current selected ids. deep: Cmd/Ctrl-click (select the deepest layer).
 * Returns the id to select or null.
 *
 * Rules (as in Figma):
 * - locked or hidden layers (and everything inside them) are skipped;
 * - by default the click selects a direct child of a top-level frame (or the top-level node itself when
 *   nothing else is under the pointer);
 * - once something is selected, its siblings and the children of its ancestors become directly
 *   selectable, so clicking around at the same depth keeps that depth;
 * - deep selects the deepest layer.
 */
export function pickTarget(doc, chain, selection = [], { deep = false } = {}) {
  const usable = [];
  for (const id of chain) {
    const n = getNode(doc, ownerId(id));
    if (!n) break;
    if (!String(id).includes('/') && (n.locked || n.visible === false)) break;
    usable.push(id);
  }
  if (!usable.length) return null;
  if (deep) return usable[usable.length - 1];
  // instances behave as one layer unless deep-selected
  const firstInstanceChild = usable.findIndex((id) => String(id).includes('/'));
  const chainTop = firstInstanceChild > 0 ? usable.slice(0, firstInstanceChild) : usable;
  const scopes = new Set();
  for (const s of selection) {
    const owner = ownerId(s);
    for (const a of ancestorsOf(doc, owner)) scopes.add(a);
    if (String(s).includes('/')) scopes.add(owner);
  }
  let pick = chainTop.length > 1 ? 1 : 0;
  for (let i = 1; i < chainTop.length; i++) if (scopes.has(chainTop[i - 1])) pick = i;
  // a top-level frame whose child is directly under the pointer: select the child, unless the top-level
  // node is a plain image/reference
  return chainTop[pick];
}

/** Double-click on a selected container: select its child under the pointer. */
export function enterTarget(doc, chain, selectedId) {
  const i = chain.indexOf(selectedId);
  if (i < 0 || i + 1 >= chain.length) return null;
  const next = chain[i + 1];
  const n = getNode(doc, ownerId(next));
  if (!n || n.locked) return null;
  return next;
}

/** Remove ids whose ancestor is also in the list (operate on top-most selected layers only). */
export function topMost(doc, ids) {
  const set = new Set(ids);
  return ids.filter((id) => !ancestorsOf(doc, ownerId(id)).some((a) => set.has(a)));
}
