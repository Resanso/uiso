import { describe, it, expect } from 'vitest';
import { polishChecks } from '../../server/design/critique.js';
import { headingOptics, fillTypeGaps } from '../../server/design/spec.js';

const T = (o) => ({ id: o.id || 't' + Math.random().toString(36).slice(2, 7), size: 16, lineHeight: 24, letterSpacing: 0, transform: 'none', mono: false, ...o });
const get = (probe, id) => polishChecks({ texts: [], boxes: [], buttons: [], ...probe }).find((c) => c.id === id);

describe('polish checks', () => {
  it('flags loose big headings and passes tight ones', () => {
    expect(get({ texts: [T({ id: 'a', size: 40, lineHeight: 56, letterSpacing: 0 })] }, 'heading-optics').pass).toBe(false);
    expect(get({ texts: [T({ id: 'b', size: 64, lineHeight: 64, letterSpacing: -2 })] }, 'heading-optics').pass).toBe(true);
    expect(get({ texts: [T({ id: 'c', size: 56, lineHeight: 67, letterSpacing: -2 })] }, 'heading-optics').pass).toBe(false); // lh 1.2 at ≥ 48
  });
  it('wants tracking on small capitals', () => {
    expect(get({ texts: [T({ id: 'k', size: 12, transform: 'uppercase', letterSpacing: 0 })] }, 'caps-tracking').pass).toBe(false);
    expect(get({ texts: [T({ id: 'k', size: 12, transform: 'uppercase', letterSpacing: 0.72 })] }, 'caps-tracking').pass).toBe(true);
  });
  it('checks concentric corners only where the inset sits inside the curve', () => {
    const outer = { id: 'o', x: 0, y: 0, w: 400, h: 300, radius: 20 };
    const bad = { id: 'i', x: 8, y: 8, w: 200, h: 120, radius: 20 };
    const good = { id: 'g', x: 8, y: 8, w: 200, h: 120, radius: 12 };
    const far = { id: 'f', x: 40, y: 40, w: 200, h: 120, radius: 20 };
    expect(get({ boxes: [outer, bad] }, 'concentric-radius').nodes).toEqual(['i']);
    expect(get({ boxes: [outer, good] }, 'concentric-radius').pass).toBe(true);
    expect(get({ boxes: [outer, far] }, 'concentric-radius').pass).toBe(true);
  });
  it('allows one glow and flags the second', () => {
    expect(get({ glows: ['a'] }, 'single-glow').pass).toBe(true);
    expect(get({ glows: ['a', 'b'] }, 'single-glow').pass).toBe(false);
  });
  it('wants 1px hairlines and no 1.5px', () => {
    expect(get({ boxes: [{ id: 'a', x: 0, y: 0, w: 50, h: 50, radius: 0, border: [1, 1, 1, 1] }, { id: 'b', x: 0, y: 0, w: 50, h: 50, radius: 0, border: [2, 2, 2, 2] }] }, 'stroke-weights').pass).toBe(true);
    expect(get({ boxes: [{ id: 'c', x: 0, y: 0, w: 50, h: 50, radius: 0, border: [1.5, 1.5, 1.5, 1.5] }] }, 'stroke-weights').nodes).toEqual(['c']);
  });
  it('keeps text inside product visuals legible', () => {
    const many = (size, n) => Array.from({ length: n }, (_, i) => ({ illus: 'v', id: `x${size}-${i}`, size, len: 10 }));
    expect(get({ illusTexts: [...many(12, 10), ...many(11, 1)] }, 'illustration-text').pass).toBe(true);
    // at page scale 11px reads as ≈ 6px: more than 20% below 12px fails (uiso v10: 44 of 156)
    expect(get({ illusTexts: [...many(12, 7), ...many(11, 3)] }, 'illustration-text').pass).toBe(false);
    expect(get({ illusTexts: [...many(12, 10), ...many(10, 2)] }, 'illustration-text').pass).toBe(false);
    expect(get({ illusTexts: [...many(12, 10), ...many(9, 1)] }, 'illustration-text').pass).toBe(false);
    expect(get({ illusTexts: [...many(12, 6), ...many(10, 6)] }, 'illustration-text').pass).toBe(false);
    expect(get({ illusTexts: many(9, 3) }, 'illustration-text')).toBeUndefined(); // too few to judge
  });
});

describe('type optics in the spec', () => {
  it('tightens leading and tracking as size grows', () => {
    const a = headingOptics(18, -0.04);
    const b = headingOptics(56, -0.04);
    const c = headingOptics(96, -0.04);
    expect(a.lineHeight).toBeGreaterThan(b.lineHeight);
    expect(b.lineHeight).toBeGreaterThanOrEqual(c.lineHeight);
    expect(b.letterSpacing / 56).toBeLessThan(a.letterSpacing / 18);
    expect(c.letterSpacing).toBeCloseTo(-4.3, 1);
    // optical floor: a loosely tracked pairing still sets a 48px section title at ≤ −0.04em (pen.dev ≈ −0.045em)
    const d = headingOptics(48, -0.02);
    expect(d.letterSpacing / 48).toBeLessThanOrEqual(-0.04 + 0.002);
    expect(d.lineHeight).toBeLessThanOrEqual(1.02);
  });
  it('fills a hole between the section title and the small headings', () => {
    const scale = [
      { role: 'display', size: 80 }, { role: 'h1', size: 48 }, { role: 'h2', size: 18 },
      { role: 'body', size: 15 }, { role: 'small', size: 13 }, { role: 'caption', size: 12 },
    ];
    const r = fillTypeGaps(scale, -0.035);
    expect(r.map((x) => x.size)).toEqual([80, 48, 28, 18, 15, 13, 12]);
    expect(r.map((x) => x.role)).toEqual(['display', 'h1', 'h2', 'h3', 'body', 'small', 'caption']);
    expect(r.find((x) => x.size === 28).letterSpacing).toBeLessThan(0);
  });
  it('does not grow past 7 sizes', () => {
    const scale = [80, 48, 18, 15, 14, 13, 12].map((size, i) => ({ role: ['display', 'h1', 'h2', 'body', 'lead', 'small', 'caption'][i], size }));
    expect(fillTypeGaps(scale).length).toBe(7);
  });
});

describe('spec version', () => {
  it('a spec from an older derivation is stale once references exist', async () => {
    const fsx = await import('node:fs');
    const os = await import('node:os');
    const pathx = await import('node:path');
    const { DesignEngine } = await import('../../server/design/engine.js');
    const { SPEC_VERSION } = await import('../../server/design/spec.js');
    const de = new DesignEngine({ dir: fsx.mkdtempSync(pathx.join(os.tmpdir(), 'de-spec-')) });
    expect(de.specStale()).toBe(false);
    de.s.spec = { type: {} };
    de.s.selected = ['r1'];
    expect(de.specStale()).toBe(true);
    de.s.spec = { v: SPEC_VERSION, type: {} };
    expect(de.specStale()).toBe(false);
  });
});

describe('photo credits per screen', () => {
  it('a screen credits only its own photos, not every photo in the project', async () => {
    const fsx = await import('node:fs');
    const os = await import('node:os');
    const pathx = await import('node:path');
    const { photosInDoc } = await import('../../server/design/assets.js');
    const dir = fsx.mkdtempSync(pathx.join(os.tmpdir(), 'mp-cred-'));
    fsx.writeFileSync(pathx.join(dir, 'credits.json'), JSON.stringify({ 'ov-aaaaaaaaaaaa.jpg': { creator: 'Ana', license: 'by' }, 'ov-bbbbbbbbbbbb.jpg': { creator: 'Budi', license: 'by' } }));
    const doc = { children: [{ id: 'old', fill: { type: 'image', url: '/assets/ov-aaaaaaaaaaaa.jpg' } }, { id: 'new', children: [{ id: 'img', fill: { type: 'image', url: '/assets/ov-bbbbbbbbbbbb.jpg' } }] }] };
    expect(photosInDoc(doc, dir).map((c) => c.creator)).toEqual(['Ana', 'Budi']);
    expect(photosInDoc(doc.children[1], dir).map((c) => c.creator)).toEqual(['Budi']);
  });
});

describe('credit lines', () => {
  it('drop the licence boilerplate from creator names', async () => {
    const { creditLine, cleanCreator } = await import('../../server/design/assets.js');
    expect(cleanCreator('কুউ পুলক This work was made by কুউ পুলক and released under the license(s) stated')).toBe('কুউ পুলক');
    expect(cleanCreator('U.S. Forest Service (source)')).toBe('U.S. Forest Service');
    expect(creditLine({ title: 'Bowl', creator: 'Ana (source)', license: 'cc0' })).toMatch(/oleh Ana \(/);
  });
});

describe('owner direction and the stored section composition', () => {
  it('a composition planned without the direction, under other direction, or under the old cut is re-planned', async () => {
    const fsx = await import('node:fs');
    const os = await import('node:os');
    const pathx = await import('node:path');
    const { DesignEngine, DIRECTION_V } = await import('../../server/design/engine.js');
    const de = new DesignEngine({ dir: fsx.mkdtempSync(pathx.join(os.tmpdir(), 'de-dir-')) });
    de.setDirection('satu peta perjalanan');
    expect(de.direction()).toBe('satu peta perjalanan');
    de.s.composition = { brief: 'b' };
    expect(de.compositionStale()).toBe(true);
    de.s.composition = { brief: 'b', direction: 'satu peta perjalanan' }; // planned before DIRECTION_V 2 (notes cut)
    expect(de.compositionStale()).toBe(true);
    de.s.composition = { brief: 'b', direction: 'satu peta perjalanan', directionV: DIRECTION_V };
    expect(de.compositionStale()).toBe(false);
    de.setDirection('');
    expect(de.compositionStale()).toBe(true);
  });
});

describe('page rhythm (landing)', () => {
  const sec = (id, y, h, contentW) => ({ id, y, h, contentW });
  const base = (over = {}) => ({
    page: { w: 1440, h: 6000 },
    sections: [sec('hero', 0, 1000, 1312), sec('a', 1000, 1000, 960), sec('b', 2000, 1000, 960), sec('c', 3000, 1000, 960), sec('foot', 4000, 500, 960)],
    structure: { screen: 'page', panels: [] },
    ...over,
  });
  it('wants a wide content column (uiso v10: 960 of 1440)', () => {
    expect(get(base(), 'content-column').pass).toBe(false);
    const wide = base({ sections: base().sections.map((x) => ({ ...x, contentW: 1216 })) });
    expect(get(wide, 'content-column').pass).toBe(true);
  });
  it('flags a crowded mosaic: more than 4 tiles or narrow tiles in one section', () => {
    const tiles = [600, 344, 400, 272, 256].map((w, i) => ({ kind: 'media', name: 't' + i, x: 0, y: 1100 + i, w, h: 400 }));
    expect(get(base({ structure: { screen: 'page', panels: tiles } }), 'mosaic-density').pass).toBe(false);
    const two = [560, 720].map((w, i) => ({ kind: 'media', name: 't' + i, x: 0, y: 1100, w, h: 400 }));
    expect(get(base({ structure: { screen: 'page', panels: two } }), 'mosaic-density').pass).toBe(true);
  });
  it('allows one full-width row list/table section, not two', () => {
    const rows = [{ kind: 'list', y: 1200, w: 960 }, { kind: 'table', y: 2200, w: 960 }].map((p) => ({ ...p, name: '', x: 240, h: 300 }));
    expect(get(base({ structure: { screen: 'page', panels: rows } }), 'repeated-rows').pass).toBe(false);
    expect(get(base({ structure: { screen: 'page', panels: rows.slice(0, 1) } }), 'repeated-rows').pass).toBe(true);
  });
  it('does not apply to app screens', () => {
    expect(get(base({ structure: { screen: 'app', panels: [] } }), 'content-column')).toBeUndefined();
  });
});

describe('direction memory seeded from stored state', () => {
  it('learns the last winner and its finished taste, then carries it into the next pool', async () => {
    const fsx = await import('node:fs');
    const os = await import('node:os');
    const pathx = await import('node:path');
    const { DesignEngine } = await import('../../server/design/engine.js');
    const de = new DesignEngine({ dir: fsx.mkdtempSync(pathx.join(os.tmpdir(), 'de-mem-')) });
    const dir = (key, name) => ({ key, strategy: key, name, composition: 'c' });
    de.s.directions = { brief: 'b', winner: 'A', items: [{ letter: 'A', frameId: 'q', ...dir('image', 'Senja di Meja') }] };
    de.s.runs = [{ rounds: [[{ id: 'q', taste: 76 }], [{ id: 'q', taste: 80 }]] }];
    const out = de.carry([dir('image', 'Baru A'), dir('product', 'Baru B'), dir('color', 'Baru C')], 'b', 'landing');
    expect(out[0].name).toBe('Senja di Meja');
    expect(de.lastCarried.taste).toBe(80);
    expect(out[1].name).toBe('Baru B');
  });
});
