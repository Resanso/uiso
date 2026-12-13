import { describe, it, expect } from 'vitest';
import { applyOps, getNode, parentIdOf, deepEqual } from '../../shared/ops.js';
import * as C from '../../shared/commands.js';
import { pickTarget, enterTarget, isAbsolute } from '../../shared/selection.js';

// geometry provider for a doc where every absolute node's world box = parent origin + x,y and size = width/height
function geoFor(doc, extra = {}) {
  const box = (id) => {
    if (extra[id]) return extra[id];
    const n = getNode(doc, id);
    const p = parentIdOf(doc, id);
    const [ox, oy] = p == null ? [0, 0] : box(p) && [box(p).x, box(p).y];
    return { x: ox + (n.x || 0), y: oy + (n.y || 0), w: typeof n.width === 'number' ? n.width : 10, h: typeof n.height === 'number' ? n.height : 10, rot: 0 };
  };
  return { box, origin: (id) => (id == null ? [0, 0] : [box(id).x, box(id).y]) };
}

const doc0 = () => ({
  version: 1, variables: {},
  children: [
    { id: 'S', type: 'frame', name: 'Layar', x: 100, y: 100, width: 400, height: 300, layout: 'none', children: [
      { id: 'a', type: 'frame', x: 10, y: 10, width: 50, height: 50 },
      { id: 'b', type: 'frame', x: 100, y: 20, width: 50, height: 50 },
      { id: 'c', type: 'frame', x: 200, y: 30, width: 50, height: 50 },
    ] },
    { id: 'L', type: 'frame', x: 600, y: 100, width: 200, height: 'fit_content', layout: 'vertical', gap: 8, children: [
      { id: 'l1', type: 'text', content: 'satu' },
      { id: 'l2', type: 'text', content: 'dua' },
      { id: 'inst', type: 'ref', ref: 'comp' },
    ] },
    { id: 'lock', type: 'frame', x: 0, y: 600, width: 100, height: 100, locked: true, layout: 'none', children: [{ id: 'lk1', type: 'frame', width: 10, height: 10 }] },
  ],
});
const run = (doc, res) => applyOps(doc, res.ops).doc;

describe('selection rules', () => {
  const d = doc0();
  it('click inside a top-level frame selects its direct child', () => expect(pickTarget(d, ['S', 'a'], [])).toBe('a'));
  it('click on the frame background selects the frame', () => expect(pickTarget(d, ['S'], [])).toBe('S'));
  it('deep select (cmd) picks the deepest layer', () => expect(pickTarget(d, ['L', 'inst', 'inst/x'], [], { deep: true })).toBe('inst/x'));
  it('instance children are not selected by a normal click', () => expect(pickTarget(d, ['L', 'inst', 'inst/x'], [])).toBe('inst'));
  it('locked layers are skipped', () => expect(pickTarget(d, ['lock', 'lk1'], [])).toBe(null));
  it('double-click enters the selected container', () => expect(enterTarget(d, ['S', 'a'], 'S')).toBe('a'));
  it('isAbsolute', () => {
    expect(isAbsolute(d, 'a')).toBe(true);
    expect(isAbsolute(d, 'l1')).toBe(false);
    expect(isAbsolute(d, 'S')).toBe(true);
  });
});

describe('commands', () => {
  it('group keeps world positions and z-position of the top-most layer', () => {
    const d = doc0();
    const geo = geoFor(d);
    const res = C.group(d, ['a', 'c'], geo);
    const out = run(d, res);
    const g = getNode(out, res.select[0]);
    expect(getNode(out, 'S').children.map((n) => n.id)).toEqual(['b', g.id]);
    expect([g.x, g.y, g.width, g.height]).toEqual([10, 10, 240, 70]);
    expect([getNode(out, 'c').x, getNode(out, 'c').y]).toEqual([190, 20]);
    // ungroup restores the same positions
    const back = run(out, C.ungroup(out, [g.id], geoFor(out)));
    expect([getNode(back, 'c').x, getNode(back, 'c').y]).toEqual([200, 30]);
    expect(getNode(back, g.id)).toBeNull();
  });
  it('group across different parents is refused', () => {
    const d = doc0();
    expect(C.group(d, ['a', 'l1'], geoFor(d)).error).toBeTruthy();
  });
  it('duplicate inserts after the original with fresh ids; top level goes to the right', () => {
    const d = doc0();
    const res = C.duplicate(d, ['L', 'S'], geoFor(d));
    const out = run(d, res);
    expect(res.select.length).toBe(2);
    const sIdx = out.children.findIndex((n) => n.id === 'S');
    const copyS = out.children[sIdx + 1];
    expect(copyS.x).toBe(100 + 400 + 80);
    expect(new Set(copyS.children.map((c) => c.id)).has('a')).toBe(false);
  });
  it('copy/paste into the same absolute parent offsets nothing, into canvas keeps world position', () => {
    const d = doc0();
    const geo = geoFor(d);
    const clip = C.copyNodes(d, ['a'], geo);
    const out = run(d, C.paste(d, clip, { parentId: 'S' }, geo));
    const pasted = getNode(out, 'S').children[3];
    expect([pasted.x, pasted.y]).toEqual([10, 10]);
    const out2 = run(d, C.paste(d, clip, { parentId: null }, geo));
    const top = out2.children[out2.children.length - 1];
    expect([top.x, top.y]).toEqual([110, 110]);
  });
  it('paste into an auto-layout parent drops x/y', () => {
    const d = doc0();
    const geo = geoFor(d);
    const out = run(d, C.paste(d, C.copyNodes(d, ['a'], geo), { parentId: 'L' }, geo));
    const p = getNode(out, 'L').children[3];
    expect(p.x).toBeUndefined();
  });
  it('z-order', () => {
    const d = doc0();
    const ids = (o) => getNode(o, 'S').children.map((n) => n.id);
    expect(ids(run(d, C.zorder(d, ['a'], 'front')))).toEqual(['b', 'c', 'a']);
    expect(ids(run(d, C.zorder(d, ['c'], 'back')))).toEqual(['c', 'a', 'b']);
    expect(ids(run(d, C.zorder(d, ['a'], 'forward')))).toEqual(['b', 'a', 'c']);
    expect(ids(run(d, C.zorder(d, ['b', 'c'], 'backward')))).toEqual(['b', 'c', 'a']);
  });
  it('nudge only moves absolute layers', () => {
    const d = doc0();
    const out = run(d, C.nudge(d, ['a', 'l1'], 10, -1));
    expect([getNode(out, 'a').x, getNode(out, 'a').y]).toEqual([20, 9]);
    expect(getNode(out, 'l1').x).toBeUndefined();
  });
  it('delete removes top-most selected layers only', () => {
    const d = doc0();
    const res = C.deleteNodes(d, ['S', 'a']);
    expect(res.ops).toEqual([{ op: 'delete', id: 'S' }]);
  });
  it('Shift+A on a frame infers direction, gap, padding and order', () => {
    const d = doc0();
    const geo = geoFor(d, { a: { x: 120, y: 120, w: 50, h: 50, rot: 0 }, b: { x: 180, y: 120, w: 50, h: 50, rot: 0 }, c: { x: 240, y: 120, w: 50, h: 50, rot: 0 } });
    const out = run(d, C.addAutoLayout(d, ['S'], geo));
    const s = getNode(out, 'S');
    expect(s.layout).toBe('horizontal');
    expect(s.gap).toBe(10);
    expect(s.padding).toEqual([20, 210, 230, 20]);
    expect(s.children.map((c) => c.x)).toEqual([undefined, undefined, undefined]);
  });
  it('Shift+A on several layers wraps them in an auto-layout frame', () => {
    const d = doc0();
    const geo = geoFor(d);
    const res = C.addAutoLayout(d, ['c', 'a'], geo);
    const out = run(d, res);
    const f = getNode(out, res.select[0]);
    expect(f.layout).toBe('horizontal');
    expect(f.children.map((c) => c.id)).toEqual(['a', 'c']);
    expect([f.x, f.y]).toEqual([10, 10]);
  });
  it('remove auto layout freezes positions and sizes', () => {
    const d = doc0();
    const geo = geoFor(d, { L: { x: 600, y: 100, w: 200, h: 80, rot: 0 }, l1: { x: 600, y: 100, w: 30, h: 20, rot: 0 }, l2: { x: 600, y: 128, w: 25, h: 20, rot: 0 }, inst: { x: 600, y: 156, w: 100, h: 24, rot: 0 } });
    const out = run(d, C.removeAutoLayout(d, 'L', geo));
    expect(getNode(out, 'L').layout).toBe('none');
    expect([getNode(out, 'l2').x, getNode(out, 'l2').y]).toEqual([0, 28]);
    expect(getNode(out, 'L').height).toBe(80);
  });
  it('sizing modes', () => {
    const d = doc0();
    const geo = geoFor(d);
    let out = run(d, C.setSizing(d, ['l1'], 'x', 'fill', geo));
    expect(getNode(out, 'l1').width).toBe('fill_container');
    expect(getNode(out, 'l1').textGrowth).toBe('fixed-width');
    out = run(out, C.setSizing(out, ['l1'], 'x', 'hug', geo));
    expect(getNode(out, 'l1').width).toBeUndefined();
    expect(C.sizingOf({ width: 120 }, 'x')).toBe('fixed');
  });
  it('reparent into an absolute frame keeps the world position; into auto layout drops x/y', () => {
    const d = doc0();
    const geo = geoFor(d);
    let out = run(d, C.reparent(d, ['a'], null, null, geo));
    expect([out.children[out.children.length - 1].x, out.children[out.children.length - 1].y]).toEqual([110, 110]);
    out = run(d, C.reparent(d, ['a'], 'L', 1, geo));
    expect(getNode(out, 'L').children.map((c) => c.id)).toEqual(['l1', 'a', 'l2', 'inst']);
    expect(getNode(out, 'a').x).toBeUndefined();
  });
  it('flowIndexAt', () => {
    const sibs = [{ box: { x: 0, y: 0, w: 10, h: 10 } }, { box: { x: 0, y: 20, w: 10, h: 10 } }];
    expect(C.flowIndexAt(sibs, 0, 2, 'vertical')).toBe(0);
    expect(C.flowIndexAt(sibs, 0, 18, 'vertical')).toBe(1);
    expect(C.flowIndexAt(sibs, 0, 40, 'vertical')).toBe(2);
  });
  it('create frame/text inside an absolute parent uses parent-relative coordinates', () => {
    const d = doc0();
    const res = C.createNode(d, 'frame', 'S', { x: 150, y: 160, w: 40, h: 30 }, geoFor(d));
    const n = res.ops[0].node;
    expect([n.x, n.y, n.width, n.height]).toEqual([50, 60, 40, 30]);
  });
  it('align and distribute', () => {
    const d = doc0();
    const geo = geoFor(d);
    let out = run(d, C.alignNodes(d, ['a', 'b', 'c'], 'top', geo));
    expect(['a', 'b', 'c'].map((id) => getNode(out, id).y)).toEqual([10, 10, 10]);
    const d2 = run(d, [{ op: 'set', id: 'b', props: { x: 60 } }].length ? { ops: [{ op: 'set', id: 'b', props: { x: 60 } }] } : {});
    out = run(d2, C.distribute(d2, ['a', 'b', 'c'], 'x', geoFor(d2)));
    expect(getNode(out, 'b').x).toBe(105);
  });
  it('every command result is undoable as one transaction', () => {
    const d = doc0();
    const geo = geoFor(d);
    for (const res of [C.group(d, ['a', 'b'], geo), C.addAutoLayout(d, ['a', 'b'], geo), C.duplicate(d, ['S'], geo), C.zorder(d, ['a'], 'front')]) {
      const r = applyOps(d, res.ops);
      expect(deepEqual(applyOps(r.doc, r.inverse).doc, d)).toBe(true);
    }
  });
});
