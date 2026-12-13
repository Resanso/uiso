import { describe, it, expect } from 'vitest';
import { resizeBox, aabb, rotationFor, pointInBox, union, corners } from '../../shared/geom.js';
import { snapMove, snapResize, measureBetween } from '../../shared/snap.js';

const B = (x, y, w, h, rot = 0) => ({ x, y, w, h, rot });
const near = (a, b) => Object.keys(b).forEach((k) => expect(a[k]).toBeCloseTo(b[k], 6));

describe('resizeBox', () => {
  it('se handle grows width/height, top-left fixed', () => near(resizeBox(B(10, 10, 100, 50), 'se', 20, 10), { x: 10, y: 10, w: 120, h: 60 }));
  it('nw handle moves the origin, bottom-right fixed', () => near(resizeBox(B(10, 10, 100, 50), 'nw', 20, 10), { x: 30, y: 20, w: 80, h: 40 }));
  it('edge handle changes one axis only', () => near(resizeBox(B(0, 0, 100, 50), 'e', 30, 99), { x: 0, y: 0, w: 130, h: 50 }));
  it('n handle', () => near(resizeBox(B(0, 0, 100, 50), 'n', 99, -10), { x: 0, y: -10, w: 100, h: 60 }));
  it('shift keeps aspect ratio on a corner', () => {
    const b = resizeBox(B(0, 0, 100, 50), 'se', 100, 0, { ratio: true });
    near(b, { x: 0, y: 0, w: 200, h: 100 });
  });
  it('shift on an edge scales the other axis around its center', () => {
    const b = resizeBox(B(0, 0, 100, 50), 'e', 100, 0, { ratio: true });
    near(b, { x: 0, y: -25, w: 200, h: 100 });
  });
  it('alt resizes from the center', () => near(resizeBox(B(0, 0, 100, 50), 'e', 10, 0, { center: true }), { x: -10, y: 0, w: 120, h: 50 }));
  it('dragging past the anchor flips (sizes stay positive)', () => near(resizeBox(B(0, 0, 100, 50), 'e', -150, 0), { x: -50, y: 0, w: 50, h: 50 }));
  it('respects a minimum size', () => expect(resizeBox(B(0, 0, 100, 50), 'e', -100, 0).w).toBe(1));
  it('rotated box keeps the opposite corner fixed in world space', () => {
    const start = B(0, 0, 100, 50, 30);
    const fixedBefore = corners(start)[0]; // nw corner is the anchor for se
    const out = resizeBox(start, 'se', 40, 25);
    const fixedAfter = corners(out)[0];
    expect(fixedAfter[0]).toBeCloseTo(fixedBefore[0], 6);
    expect(fixedAfter[1]).toBeCloseTo(fixedBefore[1], 6);
    expect(out.rot).toBe(30);
  });
});

describe('rotation + bounds', () => {
  it('aabb of a 90° rotated box swaps w/h around the center', () => near(aabb(B(0, 0, 100, 50, 90)), { x: 25, y: -25, w: 50, h: 100 }));
  it('rotationFor with 15° steps (shift)', () => {
    const r = rotationFor(B(0, 0, 100, 100), 100, 50, 50 + 50 * Math.cos(0.4), 50 + 50 * Math.sin(0.4), { step: 15 });
    expect(r).toBe(30);
  });
  it('pointInBox respects rotation', () => {
    expect(pointInBox(5, 25, B(0, 0, 100, 50, 0))).toBe(true);
    expect(pointInBox(5, 25, B(0, 0, 100, 50, 90))).toBe(false);
  });
  it('union', () => near(union([B(0, 0, 10, 10), B(20, 5, 10, 10)]), { x: 0, y: 0, w: 30, h: 15 }));
});

describe('snapping', () => {
  const others = [B(0, 0, 100, 100), B(300, 0, 100, 100)];
  it('snaps left edge to a right edge within threshold', () => {
    const s = snapMove(B(103, 200, 50, 50), others, 5, { spacing: false });
    expect(s.dx).toBe(-3);
    expect(s.guides.some((g) => g.type === 'line' && g.axis === 'x' && g.pos === 100)).toBe(true);
  });
  it('snaps centers', () => {
    const s = snapMove(B(26, 300, 50, 50), others, 5, { spacing: false });
    expect(s.dx).toBe(-1); // center 51 -> 50
  });
  it('no snap beyond threshold', () => {
    const s = snapMove(B(130, 200, 50, 50), others, 5);
    expect(s.dx).toBe(0);
    expect(s.dy).toBe(0);
  });
  it('equal spacing: between two neighbours', () => {
    const s = snapMove(B(173, 20, 50, 50), others, 5);
    expect(s.dx).toBe(2); // centered: free 200, box 50 -> x = 175
    const gaps = s.guides.filter((g) => g.type === 'gap');
    expect(gaps.map((g) => g.value)).toEqual([75, 75]);
  });
  it('equal spacing: after the last neighbour with the same gap', () => {
    const s = snapMove(B(598, 20, 50, 50), others, 5);
    expect(s.dx).toBe(2); // 400 + 200 gap = 600
  });
  it('resize snaps the dragged edge only', () => {
    const { box } = snapResize(B(150, 0, 147, 50), 'e', others, 5);
    expect(box.w).toBe(150);
    expect(box.x).toBe(150);
  });
  it('measureBetween: gaps between boxes and insets inside a parent', () => {
    expect(measureBetween(B(0, 0, 100, 100), B(150, 20, 10, 10)).map((s) => s.value)).toEqual([50]);
    expect(measureBetween(B(10, 20, 30, 30), B(0, 0, 100, 100)).map((s) => s.value)).toEqual([10, 60, 20, 50]);
  });
});
