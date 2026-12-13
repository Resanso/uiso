import { describe, it, expect } from 'vitest';
import { applyOp, applyOps, diffDocs, deepEqual, getNode, parentIdOf, History, clone } from '../../shared/ops.js';

const doc = () => ({
  version: 1,
  name: 'T',
  variables: { 'c.bg': { type: 'color', value: '#fff' } },
  children: [
    { id: 'a', type: 'frame', x: 0, y: 0, width: 100, height: 100, layout: 'none', children: [
      { id: 'a1', type: 'text', content: 'hi', x: 10, y: 10 },
      { id: 'a2', type: 'frame', width: 20, height: 20, children: [{ id: 'a2x', type: 'text', content: 'x' }] },
    ] },
    { id: 'b', type: 'frame', x: 200, y: 0, width: 50, height: 50 },
  ],
});

describe('applyOp', () => {
  it('set changes props immutably and inverts', () => {
    const d = doc();
    const { doc: d2, inverse } = applyOp(d, { op: 'set', id: 'a1', props: { content: 'yo', fill: '#000' } });
    expect(getNode(d2, 'a1').content).toBe('yo');
    expect(getNode(d, 'a1').content).toBe('hi');
    expect(d2.children[1]).toBe(d.children[1]); // structural sharing
    const back = applyOp(d2, inverse).doc;
    expect(deepEqual(back, d)).toBe(true);
  });
  it('set with null removes a key', () => {
    const d2 = applyOp(doc(), { op: 'set', id: 'a', props: { layout: null } }).doc;
    expect('layout' in getNode(d2, 'a')).toBe(false);
  });
  it('refuses to set id or children', () => {
    expect(() => applyOp(doc(), { op: 'set', id: 'a', props: { id: 'z' } })).toThrow();
    expect(() => applyOp(doc(), { op: 'set', id: 'a', props: { children: [] } })).toThrow();
  });
  it('insert / delete round trip', () => {
    const d = doc();
    const r = applyOp(d, { op: 'insert', parent: 'a', index: 1, node: { id: 'n', type: 'text', content: 'n' } });
    expect(getNode(r.doc, 'a').children.map((c) => c.id)).toEqual(['a1', 'n', 'a2']);
    const back = applyOp(r.doc, r.inverse);
    expect(deepEqual(back.doc, d)).toBe(true);
    const re = applyOp(back.doc, back.inverse);
    expect(deepEqual(re.doc, r.doc)).toBe(true);
  });
  it('insert rejects duplicate ids and non-frame parents', () => {
    expect(() => applyOp(doc(), { op: 'insert', parent: null, node: { id: 'a1', type: 'text', content: '' } })).toThrow(/sudah ada/);
    expect(() => applyOp(doc(), { op: 'insert', parent: 'a1', node: { id: 'q', type: 'text', content: '' } })).toThrow(/bukan frame/);
  });
  it('move between parents and back', () => {
    const d = doc();
    const r = applyOp(d, { op: 'move', id: 'a1', parent: 'b', index: 0 });
    expect(parentIdOf(r.doc, 'a1')).toBe('b');
    expect(deepEqual(applyOp(r.doc, r.inverse).doc, d)).toBe(true);
  });
  it('move within the same parent uses the post-removal index', () => {
    const r = applyOp(doc(), { op: 'move', id: 'a1', parent: 'a', index: 1 });
    expect(getNode(r.doc, 'a').children.map((c) => c.id)).toEqual(['a2', 'a1']);
  });
  it('cannot move a node into its own subtree', () => {
    expect(() => applyOp(doc(), { op: 'move', id: 'a', parent: 'a2', index: 0 })).toThrow();
  });
  it('vars and doc ops invert', () => {
    const d = doc();
    const r = applyOps(d, [
      { op: 'vars', vars: { 'c.bg': null, 'c.fg': { type: 'color', value: '#111' } } },
      { op: 'doc', props: { name: 'Baru' } },
    ]);
    expect(r.doc.variables['c.fg'].value).toBe('#111');
    expect(r.doc.variables['c.bg']).toBeUndefined();
    expect(r.doc.name).toBe('Baru');
    expect(deepEqual(applyOps(r.doc, r.inverse).doc, d)).toBe(true);
  });
  it('applyOps is atomic: a failing op leaves the input untouched', () => {
    const d = doc();
    const snapshot = clone(d);
    expect(() => applyOps(d, [{ op: 'set', id: 'a', props: { x: 5 } }, { op: 'delete', id: 'nope' }])).toThrow();
    expect(deepEqual(d, snapshot)).toBe(true);
  });
  it('inserted nodes are copies (later mutation of the op does not leak)', () => {
    const node = { id: 'n', type: 'frame', children: [] };
    const r = applyOp(doc(), { op: 'insert', parent: null, node });
    node.children.push({ id: 'zz' });
    expect(getNode(r.doc, 'zz')).toBeNull();
  });
});

describe('diffDocs', () => {
  it('produces no ops for equal docs', () => {
    expect(diffDocs(doc(), doc())).toEqual([]);
  });
  it('handles props, insert, delete, move, reparent into a new node', () => {
    const a = doc();
    const b = clone(a);
    b.children[0].children[0].content = 'changed';
    b.children[1].children = [{ id: 'new', type: 'text', content: 'n' }];
    // group a1 + a2 into a new frame g
    const [a1, a2] = b.children[0].children;
    b.children[0].children = [{ id: 'g', type: 'frame', layout: 'none', children: [a2, a1] }];
    b.children.reverse();
    const ops = diffDocs(a, b);
    expect(deepEqual(applyOps(a, ops).doc, b)).toBe(true);
  });
  it('rescues nodes whose old parent is deleted', () => {
    const a = doc();
    const b = clone(a);
    const a2x = b.children[0].children[1].children[0];
    b.children[0].children.splice(1, 1); // delete a2
    b.children[1].children = [a2x]; // but keep its child under b
    const ops = diffDocs(a, b);
    expect(deepEqual(applyOps(a, ops).doc, b)).toBe(true);
  });
  it('random trees: apply(diff) equals target and inverse restores source', () => {
    let seed = 42;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const randomDoc = (ids) => {
      const pool = ids.slice();
      const make = (depth) => {
        const id = pool.splice(Math.floor(rnd() * pool.length), 1)[0];
        const n = { id, type: 'frame', w: Math.floor(rnd() * 3) };
        if (rnd() < 0.5) n.fill = rnd() < 0.5 ? '#000' : { type: 'gradient', stops: [{ color: '#f00' }] };
        if (depth < 3 && pool.length && rnd() < 0.7) {
          n.children = [];
          const k = Math.floor(rnd() * 4);
          for (let i = 0; i < k && pool.length; i++) n.children.push(make(depth + 1));
        }
        return n;
      };
      const children = [];
      while (pool.length && rnd() < 0.9) children.push(make(0));
      return { version: 1, variables: {}, children };
    };
    const ids = Array.from({ length: 30 }, (_, i) => 'n' + i);
    for (let t = 0; t < 300; t++) {
      const a = randomDoc(ids);
      const b = randomDoc(ids.slice(Math.floor(rnd() * 10)));
      const ops = diffDocs(a, b);
      const r = applyOps(a, ops);
      expect(deepEqual(r.doc, b)).toBe(true);
      expect(deepEqual(applyOps(r.doc, r.inverse).doc, a)).toBe(true);
    }
  });
});

describe('History', () => {
  it('undo/redo transactions in order, redo cleared by a new push', () => {
    const h = new History();
    let d = doc();
    const t1 = applyOps(d, [{ op: 'set', id: 'a', props: { x: 50 } }]);
    h.push({ label: 'geser', ops: [{ op: 'set', id: 'a', props: { x: 50 } }], inverse: t1.inverse, origin: 'user' });
    d = t1.doc;
    const t2 = applyOps(d, [{ op: 'delete', id: 'b' }]);
    h.push({ label: 'hapus', ops: [{ op: 'delete', id: 'b' }], inverse: t2.inverse, origin: 'ai' });
    d = t2.doc;
    d = h.undo(d).doc;
    expect(getNode(d, 'b')).not.toBeNull();
    d = h.undo(d).doc;
    expect(getNode(d, 'a').x).toBe(0);
    expect(h.undo(d)).toBeNull();
    d = h.redo(d).doc;
    expect(getNode(d, 'a').x).toBe(50);
    h.push({ label: 'x', ops: [], inverse: [], origin: 'user' });
    expect(h.canRedo()).toBe(false);
  });
});
