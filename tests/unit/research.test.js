// Automatic research: parsing model replies, cleaning candidates, scoring, role selection, spec by role,
// and the critique's fidelity checks against the chosen references.
import { describe, it, expect } from 'vitest';
import { parseJson, cleanCandidates, heuristicScore, combineScore, selectReferences, rolesText, categoryKey } from '../../server/design/discover.js';
import { heuristicClassify } from '../../server/design/engine.js';
import { buildSpec } from '../../server/design/spec.js';
import { critique } from '../../server/design/critique.js';

const metrics = (o = {}) => ({
  page: { w: 1440, h: 4000 },
  type: { sizes: [{ size: 64, share: 0.02, weight: 600, lineHeight: 66 }, { size: 32, share: 0.05, weight: 600, lineHeight: 38 }, { size: 16, share: 0.5, weight: 400, lineHeight: 26 }, { size: 14, share: 0.2, weight: 400, lineHeight: 20 }], body: 16, display: 64, displayWeight: 600, displayTracking: -0.03, displayLineHeight: 1.05, families: [{ family: 'Geist', share: 1 }], headingFamily: 'Geist', bodyFamily: 'Geist', distinctSizes: 5, ...o.type },
  color: { theme: 'light', bg: '#ffffff', surface: '#f6f6f6', border: '#e6e6e6', text: '#111111', muted: '#666666', accent: '#2b59c3', textColors: [], accentShare: 3, gradients: 0, gradientText: 0, ...o.color },
  spacing: { values: [{ value: 16, count: 20 }, { value: 24, count: 10 }], grid4: 95, grid8: 85, sectionPad: 120, ...o.spacing },
  radius: { values: [{ radius: 8, count: 5 }, { radius: 16, count: 5 }], card: 16, ...o.radius },
  button: { height: 40, radius: 8, pill: false, padX: 16, size: 14, weight: 500, style: 'dark', ...o.button },
  layout: { contentWidth: 1120, sections: 6, gridColumns: [3], cards: 6, nestedCards: 0, nestedPairs: [], shadows: 0, kickers: 0, ...o.layout },
  a11y: { lowContrastTexts: 0, texts: 120, ...o.a11y },
});

describe('research: parsing and candidates', () => {
  it('parseJson reads JSON inside prose or fences', () => {
    expect(parseJson('Berikut:\n```json\n{"a":[1,2]}\n```\nselesai')).toEqual({ a: [1, 2] });
    expect(parseJson('ok {"candidates":[{"url":"https://x.com"}]} trailing } text')).toEqual({ candidates: [{ url: 'https://x.com' }] });
    expect(parseJson('tidak ada json')).toBe(null);
  });
  it('cleanCandidates keeps real product URLs: one per domain, no galleries/concepts/login pages', () => {
    const out = cleanCandidates([
      { url: 'https://www.land-book.com/websites/123-acme', name: 'gallery page' },
      { url: 'https://dribbble.com/shots/1', name: 'concept' },
      { url: 'https://acme.com/', name: 'Acme', source: 'land-book' },
      { url: 'https://acme.com/pricing', name: 'Acme dup' },
      { url: 'https://app.beta.io/login', name: 'login' },
      { url: 'ftp://old.example', name: 'ftp' },
      { url: 'not a url' },
      { url: 'https://mobbin.com/apps/x', name: 'mobbin' },
      { url: 'https://beta.io/', name: 'Beta' },
    ]);
    expect(out.map((c) => c.name)).toEqual(['Acme', 'Beta']);
    expect(out[0]).toMatchObject({ host: 'acme.com', source: 'land-book' });
  });
  it('category key and fallback classification', () => {
    expect(categoryKey({ screenType: 'dashboard', productType: 'Game License Store' })).toBe('dashboard-game-license-store');
    expect(heuristicClassify('dashboard admin untuk toko lisensi game').screenType).toBe('dashboard');
    expect(heuristicClassify('landing page aplikasi absensi').screenType).toBe('landing');
  });
});

describe('research: scoring and selection', () => {
  it('heuristic score rewards hierarchy, rhythm, restraint, distinct type; penalises generic/flat pages', () => {
    const good = heuristicScore(metrics(), { screenType: 'landing' });
    const flat = heuristicScore(metrics({ type: { display: 20, distinctSizes: 14, headingFamily: 'Arial' }, spacing: { grid4: 30, grid8: 10 }, color: { accentShare: 30, gradients: 9 }, a11y: { lowContrastTexts: 40, texts: 120 } }), { screenType: 'landing' });
    expect(good.score).toBeGreaterThan(80);
    expect(flat.score).toBeLessThan(40);
    expect(heuristicScore(null).score).toBe(0);
  });
  it('combineScore mixes model judgement (65%) with the measured score (35%)', () => {
    expect(combineScore(null, 70)).toEqual({ total: 70, llm: null });
    const r = combineScore({ fit: 10, quality: 10, distinct: 10, generic: 0 }, 50);
    expect(r.llm).toBe(100);
    expect(r.total).toBe(Math.round(100 * 0.65 + 50 * 0.35));
  });
  it('selectReferences assigns roles by aspect, honours swaps and pins, max 3 refs', () => {
    const c = [
      { id: 'A', ok: true, total: 80, llm: { layout: 9, typography: 5, details: 5 } },
      { id: 'B', ok: true, total: 75, llm: { layout: 4, typography: 10, details: 6 } },
      { id: 'C', ok: true, total: 70, llm: { layout: 3, typography: 4, details: 10 } },
      { id: 'D', ok: true, total: 30, llm: { layout: 10, typography: 10, details: 10 } },
      { id: 'E', ok: false, total: 0 },
    ];
    const s = selectReferences(c);
    expect(s.roles).toEqual({ layout: 'A', type: 'B', details: 'C' });
    expect(s.ids).toEqual(['A', 'B', 'C']);
    const swap = selectReferences(c, { forced: { type: 'C' } });
    expect(swap.roles.type).toBe('C');
    const pinned = selectReferences(c.map((x) => (x.id === 'D' ? { ...x, pinned: true } : x)));
    expect(pinned.ids).toContain('D');
    expect(Object.values(pinned.roles)).toContain('D');
    expect(pinned.ids.length).toBeLessThanOrEqual(3);
    expect(rolesText(s.roles, (id) => `Ref${id}`)).toBe('layout & ritme dari RefA; tipografi dari RefB; detail komponen dari RefC');
    // one product strong everywhere: a nearly-as-good other product still gets the typography (learn from several)
    const dom = selectReferences([
      { id: 'Q', ok: true, total: 80, llm: { layout: 9, typography: 7, details: 7 } },
      { id: 'W', ok: true, total: 73, llm: { layout: 5, typography: 8, details: 5 } },
      { id: 'X', ok: true, total: 50, llm: { layout: 5, typography: 5, details: 5 } },
    ]);
    expect(dom.roles).toEqual({ layout: 'Q', type: 'W', details: 'Q' });
    // only weak candidates: still pick the best one rather than nothing
    expect(selectReferences([{ id: 'W', ok: true, total: 20 }]).ids).toEqual(['W']);
  });
});

describe('research: spec by role and fidelity critique', () => {
  const refs = [
    { id: 'L', name: 'LayoutCo', url: 'https://l.test', metrics: metrics({ spacing: { sectionPad: 160 }, layout: { contentWidth: 1000 }, type: { headingFamily: 'Arial', bodyFamily: 'Arial', display: 40 } }) },
    { id: 'T', name: 'TypeCo', url: 'https://t.test', metrics: metrics({ type: { headingFamily: 'Instrument Sans', bodyFamily: 'Instrument Sans', display: 80, displayWeight: 500 }, spacing: { sectionPad: 64 } }) },
    { id: 'D', name: 'DetailCo', url: 'https://d.test', metrics: metrics({ radius: { card: 24, values: [{ radius: 24, count: 9 }] }, button: { height: 48, pill: true, radius: 999 } }) },
  ];
  it('typography from the type ref, rhythm from the layout ref, radius/buttons from the details ref', () => {
    const spec = buildSpec(refs, { surface: 'landing', roles: { layout: 'L', type: 'T', details: 'D' } });
    expect(spec.fonts.heading).toBe('Instrument Sans');
    expect(spec.type.display).toBe(80);
    expect(spec.spacing.sectionPad).toBe(160);
    expect(spec.layout.contentWidth).toBe(1152); // reference 1000 → landing floor 1152 (pen.dev ≈ 1310)
    expect(spec.radius.md).toBe(24);
    expect(spec.components.button.radius).toBe(999);
    expect(spec.roles).toEqual({ layout: { id: 'L', name: 'LayoutCo' }, type: { id: 'T', name: 'TypeCo' }, details: { id: 'D', name: 'DetailCo' } });
    expect(spec.markdown).toContain('Peran referensi: layout & ritme dari LayoutCo; tipografi dari TypeCo; detail komponen dari DetailCo');
    // without roles: unchanged behaviour (first = primary, all contribute)
    expect(buildSpec(refs, { surface: 'landing' }).roles).toBeUndefined();
  });
  it('critique: fidelity checks pass near the references and name the drift otherwise', () => {
    const spec = buildSpec(refs, { surface: 'landing', roles: { layout: 'L', type: 'T', details: 'D' } });
    const T = (o) => ({ id: o.id, tag: 'P', x: 170, y: o.y, w: 1100, h: o.size * 1.2, text: 'x', len: o.len || 40, size: o.size, weight: o.weight || 400, family: 'Instrument Sans', lineHeight: o.size * 1.2, letterSpacing: o.ls || 0, transform: 'none', align: 'left', italic: false, mono: false, tabular: false, color: '#111111', bg: '#ffffff', bgUnknown: false, link: false, decoration: 'none', lines: 1 });
    const probe = (o) => ({
      page: { w: 1440, h: 2000 },
      texts: [T({ id: 'h', y: 200, size: o.display, weight: o.weight, ls: o.ls, len: 20 }), T({ id: 'p', y: 300, size: 16, len: 200 }), T({ id: 'p2', y: 1200, size: 16, len: 200 }), T({ id: 'p3', y: 1300, size: 16, len: 120 })],
      boxes: [{ id: 'card', x: 220, y: 1100, w: 300, h: 200, radius: o.radius, bg: '#f6f6f6', border: null, shadow: false, pad: [24, 24, 24, 24] }],
      buttons: [{ id: 'b', x: 220, y: 400, w: 140, h: o.btnH, radius: o.pill ? 999 : 8, bg: '#111111', border: false, padX: 16, size: 14, weight: 500, text: 'Mulai' }],
      containers: [],
      sections: [{ id: 's1', y: 0, h: 1000, bg: '#ffffff', contentW: 1152, padTop: o.pad, padBottom: o.pad }, { id: 's2', y: 1000, h: 1000, bg: '#ffffff', contentW: 1152, padTop: o.pad, padBottom: o.pad }],
      bgAreas: [['#ffffff', 2880000]], borders: [], gradients: 0, gradientText: 0, shadows: 0, accentArea: 0,
    });
    const top = { id: 'S', type: 'frame', name: 'L', children: [] };
    const doc = { variables: {}, children: [] };
    const good = critique({ doc, top, probe: probe({ display: 80, weight: 500, ls: -2.4, radius: 24, btnH: 48, pill: true, pad: 160 }), problems: {}, spec });
    const g = (r, id) => r.checks.find((c) => c.id === id);
    expect(g(good, 'fidelity-type').pass).toBe(true);
    expect(g(good, 'fidelity-details').pass).toBe(true);
    expect(g(good, 'fidelity-layout').pass).toBe(true);
    const bad = critique({ doc, top, probe: probe({ display: 40, weight: 800, ls: 0, radius: 6, btnH: 36, pill: false, pad: 48 }), problems: {}, spec });
    expect(g(bad, 'fidelity-type').detail).toMatch(/rasio judul\/body 2\.50 vs 5/);
    expect(g(bad, 'fidelity-type').detail).toMatch(/tracking judul/);
    expect(g(bad, 'fidelity-details').detail).toMatch(/radius kartu 6 vs 24.*tinggi tombol 36 vs 48.*bersudut, referensi pill/);
    expect(g(bad, 'fidelity-layout').detail).toMatch(/padding section 48 vs 160/);
    expect(g(bad, 'fidelity-layout').group).toBe('Kesetiaan referensi');
  });
});
