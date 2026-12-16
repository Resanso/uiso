import { describe, it, expect } from 'vitest';
import { contrast, toHex, hexToOklch, deltaE } from '../../server/design/color.js';
import { mapFont, buildSpec } from '../../server/design/spec.js';
import { summarize } from '../../server/design/metrics.js';
import { critique, critiqueText } from '../../server/design/critique.js';

const T = (o) => ({ id: o.id || null, tag: 'DIV', x: 0, y: 0, w: 400, h: 24, text: 'teks', len: 60, size: 15, weight: 400, family: 'Inter', lineHeight: 24, letterSpacing: 0, transform: 'none', align: 'left', italic: false, mono: false, tabular: false, color: '#1a1a1a', bg: '#ffffff', bgUnknown: false, link: false, decoration: 'none', lines: 1, ...o });
function probe(extra = {}) {
  return {
    page: { w: 1440, h: 3000 },
    texts: [T({ id: 'h', size: 56, weight: 600, len: 30, y: 100, lineHeight: 58, letterSpacing: -1.6 }), T({ id: 'p', size: 15, len: 400, y: 200, lines: 3 }), T({ id: 's', size: 13, len: 120, y: 260, color: '#6b6b66' }), T({ id: 'h2', size: 32, len: 40, y: 900 })],
    boxes: [{ id: 'card', x: 100, y: 1000, w: 320, h: 200, radius: 12, bg: '#ffffff', border: [1, 1, 1, 1], shadow: false, pad: [24, 24, 24, 24] }],
    buttons: [{ id: 'b', x: 100, y: 300, w: 140, h: 36, radius: 8, bg: '#2b59c3', border: false, padX: 16, size: 14, weight: 500, text: 'Mulai' }],
    containers: [{ id: 'c', x: 0, y: 0, w: 1120, h: 400, dir: 'row', gap: 24, pad: [0, 32, 0, 32], n: 3, cols: 0 }],
    sections: [{ id: 's1', y: 0, h: 800, bg: '#fbfbfa', contentW: 1056, padTop: 96, padBottom: 64 }],
    bgAreas: [['#fbfbfa', 3000000], ['#ffffff', 200000]],
    borders: [['#e6e6e3', 10]],
    gradients: 0,
    gradientText: 0,
    shadows: 0,
    accentArea: 5040,
    ...extra,
  };
}

describe('design engine: color', () => {
  it('contrast and conversions', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 0);
    expect(toHex('oklch(1 0 0)')).toBe('#ffffff');
    expect(toHex('rgb(43, 89, 195)')).toBe('#2b59c3');
    expect(hexToOklch('#2b59c3').h).toBeGreaterThan(250);
    expect(deltaE('#ffffff', '#fefefe')).toBeLessThan(1);
  });
  it('maps proprietary / variable fonts to loadable Google fonts', () => {
    expect(mapFont('Inter Variable')).toBe('Inter');
    expect(mapFont('GeistSans')).toBe('Geist');
    expect(mapFont('Söhne')).toBe('Inter Tight');
    expect(mapFont('Totally Unknown Grotesk', 'Manrope')).toBe('Manrope');
  });
});

describe('design engine: metrics + spec', () => {
  it('content width spans a product visual beside a narrow heading, not past the page column', () => {
    // AccessBanx landing: headings 560px wide on the left, product visuals across the 1152px column
    const texts = [T({ id: 'a', x: 144, w: 560, y: 100 }), T({ id: 'b', x: 144, w: 520, y: 180 })];
    const secs = (cw) => [{ id: 's1', y: 0, h: 800, bg: '#fbfbfa', contentW: cw, padTop: 96, padBottom: 64 }];
    expect(summarize(probe({ texts, sections: secs(1152) })).layout.contentWidth).toBe(1152);
    // an edge-to-edge bleed (photo to the page edge) does not count as the column
    expect(summarize(probe({ texts, sections: secs(1400) })).layout.contentWidth).toBe(560);
    // no box: the text extent as before
    expect(summarize(probe({ texts, sections: secs(null) })).layout.contentWidth).toBe(560);
  });
  it('summarizes a probe into comparable numbers', () => {
    const m = summarize(probe());
    expect(m.type.body).toBe(15);
    expect(m.type.display).toBe(56);
    expect(m.color.text).toBe('#1a1a1a');
    expect(m.color.muted).toBe('#6b6b66');
    expect(m.color.theme).toBe('light');
    expect(m.button.height).toBe(36);
    expect(m.spacing.grid8).toBeGreaterThan(70);
  });
  it('builds a spec with tokens, scale and Mini Pen variables', () => {
    const refs = [{ id: 'a', name: 'A', url: 'https://a.test', metrics: summarize(probe()) }];
    const spec = buildSpec(refs, { surface: 'landing' });
    expect(spec.type.sizes).toContain(15);
    expect(spec.type.sizes).toContain(56);
    expect(spec.spacing.base).toBe(8);
    expect(spec.color.tokens.accent.light).toMatch(/^oklch/);
    expect(spec.variables['color.bg'].value.dark).toMatch(/^oklch/);
    expect(spec.variables['size.body'].value).toBe(15);
    expect(spec.components.button.height).toBe(36);
    expect(spec.markdown).toContain('Skala tipe');
    // product screens cap the display size
    expect(buildSpec(refs, { surface: 'dashboard' }).type.display).toBeLessThanOrEqual(32);
    // brand accent overrides the reference accent
    const b = buildSpec(refs, { brand: { accent: '#e5533d' } });
    expect(deltaE(toHex(b.color.tokens.accent.light), '#e5533d')).toBeLessThan(1);
  });
});

describe('design engine: critique', () => {
  const doc = { variables: {}, children: [] };
  const top = {
    id: 'S', type: 'frame', name: 'Layar', children: [
      { id: 'h', type: 'text', content: 'Revolusioner! 🚀 Unlock produktivitas 10k+ tim' },
      { id: 'p', type: 'text', content: 'Isi' },
      { id: 'row', type: 'frame', gap: 13, children: [1, 2, 3].map((i) => ({ id: 'f' + i, type: 'frame', width: 300, fill: '#fff', children: [{ id: 'i' + i, type: 'icon', icon: 'star' }] })) },
    ],
  };
  it('flags anti-slop, tokens and contrast with node ids', () => {
    const refs = [{ id: 'a', name: 'A', url: 'https://a.test', metrics: summarize(probe()) }];
    const spec = buildSpec(refs, {});
    const bad = probe({ gradientText: 1, texts: [...probe().texts, T({ id: 'low', color: '#d0d0d0', size: 17 })] });
    const r = critique({ doc, top, probe: bad, problems: { p: ['teks meluap'] }, spec });
    const by = Object.fromEntries(r.checks.map((c) => [c.id, c]));
    expect(by['gradient-text'].pass).toBe(false);
    expect(by.emoji.nodes).toEqual(['h']);
    expect(by['copy-filler'].pass).toBe(false);
    expect(by['fake-stats'].nodes).toEqual(['h']);
    expect(by['feature-cards'].nodes).toEqual(['row']);
    expect(by['spacing-grid'].nodes).toContain('row');
    expect(by['color-tokens'].nodes).toEqual(expect.arrayContaining(['f1', 'f2', 'f3']));
    expect(by.contrast.nodes).toContain('low');
    expect(by['type-scale'].nodes).toContain('low');
    expect(by.overflow.nodes).toEqual(['p']);
    expect(r.pass).toBe(false);
    expect(r.score).toBeLessThan(60);
    expect(critiqueText(r)).toContain('BELUM LULUS');
  });
  it('passes a clean screen', () => {
    const refs = [{ id: 'a', name: 'A', url: 'https://a.test', metrics: summarize(probe()) }];
    const spec = buildSpec(refs, {});
    const clean = { id: 'S', type: 'frame', name: 'Bersih', children: [{ id: 'h', type: 'text', content: 'Pembukuan yang rapi', fill: '$color.text' }, { id: 'p', type: 'text', content: 'Catat transaksi harian.', fill: '$color.muted' }] };
    const pr = probe();
    pr.texts = pr.texts.map((t) => ({ ...t, family: spec.fonts.heading, size: spec.type.sizes.includes(t.size) ? t.size : spec.type.body }));
    const r = critique({ doc, top: clean, probe: pr, problems: {}, spec });
    const failed = r.checks.filter((c) => !c.pass).map((c) => c.id);
    expect(failed.filter((id) => ['type-scale', 'fonts', 'emoji', 'contrast', 'gradient-text', 'nested-cards', 'overflow'].includes(id))).toEqual([]);
    expect(r.score).toBeGreaterThanOrEqual(85);
  });
});

describe('design engine: coba-design fixes', () => {
  it('a phone frame from a desktop landing spec is not held to the desktop column or display ratio (AccessBanx mobile)', () => {
    const refs = [{ id: 'a', name: 'A', url: 'https://a.test', metrics: summarize(probe()) }];
    const spec = buildSpec(refs, { surface: 'landing' });
    const texts = [T({ id: 'h', x: 24, w: 342, size: 40, weight: 600, len: 30, y: 100, lineHeight: 42, letterSpacing: -1.2 }), T({ id: 'p', x: 24, w: 342, size: 15, len: 200, y: 200, lines: 5 })];
    const phone = probe({ page: { w: 390, h: 3000 }, texts, sections: [{ id: 's1', y: 0, h: 800, bg: '#fbfbfa', contentW: 342, padTop: 48, padBottom: 48 }], containers: [] });
    const ids = (pr) => critique({ doc: { variables: {}, children: [] }, top: { id: 'S', type: 'frame', name: 'M', children: [] }, probe: pr, problems: {}, spec }).checks.filter((c) => !c.pass).map((c) => c.id);
    const failed = ids(phone);
    expect(failed).not.toContain('content-width');
    expect(failed).not.toContain('fidelity-layout');
    // the same narrow column on a desktop frame is still flagged
    expect(ids({ ...phone, page: { w: 1440, h: 3000 } })).toContain('content-width');
  });
  it('nested-cards names the inner card and its innermost outer card (counted once)', () => {
    const box = (id, x, y, w, h) => ({ id, x, y, w, h, radius: 8, bg: '#111', border: [1, 1, 1, 1], shadow: false, pad: [16, 16, 16, 16] });
    // panel > card > tile: tile is inside both, but is reported once, against "card"
    const pr = probe({ boxes: [box('panel', 0, 0, 900, 600), box('card', 20, 20, 400, 300), box('tile', 40, 40, 200, 100)] });
    const m = summarize(pr);
    expect(m.layout.nestedCards).toBe(2);
    expect(m.layout.nestedPairs).toEqual([{ inner: 'card', outer: 'panel' }, { inner: 'tile', outer: 'card' }]);
    const refs = [{ id: 'a', name: 'A', url: 'https://a.test', metrics: summarize(probe()) }];
    const r = critique({ doc: { variables: {}, children: [] }, top: { id: 'S', type: 'frame', name: 'L', children: [] }, probe: pr, problems: {}, spec: buildSpec(refs, {}) });
    const c = r.checks.find((x) => x.id === 'nested-cards');
    expect(c.pass).toBe(false);
    expect(c.nodes).toEqual(['card', 'tile']);
    expect(c.detail).toContain('tile di dalam card');
    expect(critiqueText(r)).toMatch(/kartu bersarang[^\n]*node: card, tile/);
  });
  it('run summary shows Claude critique progression and the server pass', async () => {
    const { runSummary } = await import('../../shared/runSummary.js');
    const r = { at: '', screens: ['S'], rounds: [[{ id: 'S', score: 100 }]], history: { S: [51, 76, 88, 88, 100].map((score, i) => ({ source: 'ai', round: i + 1, score })).concat([{ source: 'server', round: 1, score: 100 }]) } };
    expect(runSummary(r)).toBe('Claude 51 → 76 → 88 → 100 · server 100');
    expect(runSummary({ rounds: [[{ score: 63 }], [{ score: 95 }]] })).toBe('P1: 63 → P2: 95');
  });
  it('dashboard spec uses a content padding, not the landing section padding of the references', () => {
    const refs = [{ id: 'a', name: 'A', url: 'https://a.test', metrics: summarize(probe()) }];
    const landing = buildSpec(refs, { surface: 'landing' });
    const dash = buildSpec(refs, { surface: 'dashboard' });
    expect(landing.spacing.sectionPad).toBeGreaterThanOrEqual(64);
    expect(dash.spacing.sectionPad).toBeGreaterThanOrEqual(24);
    expect(dash.spacing.sectionPad).toBeLessThanOrEqual(40);
    expect(dash.variables['space.section'].value).toBe(dash.spacing.sectionPad);
  });
  it('type-roles: body below the spec body (12 vs 14) fails and names the nodes; literal sizes warn', () => {
    const refs = [{ id: 'a', name: 'A', url: 'https://a.test', metrics: summarize(probe()) }];
    const spec = buildSpec(refs, { surface: 'dashboard' });
    const body = spec.type.body;
    const fam = spec.fonts.body;
    const pr = probe();
    pr.texts = [
      T({ id: 'title', size: spec.type.display, len: 20, family: fam }),
      T({ id: 'desc', size: 12, len: 120, family: fam }),
      T({ id: 'cell1', size: 12, len: 60, family: fam }),
      T({ id: 'cell2', size: 12, len: 50, family: fam }),
      T({ id: 'tiny', size: 9, len: 6, family: fam }),
    ];
    const top = { id: 'S', type: 'frame', name: 'Dash', children: [{ id: 'desc', type: 'text', content: 'Kunci lisensi terkirim', fontSize: 12 }, { id: 'title', type: 'text', content: 'Ringkasan', fontSize: '$size.h1' }] };
    const r = critique({ doc: { variables: {}, children: [] }, top, probe: pr, problems: {}, spec });
    const c = r.checks.find((x) => x.id === 'type-roles');
    expect(body).toBeGreaterThan(12);
    expect(c.pass).toBe(false);
    expect(c.severity).toBe('error');
    expect(c.nodes).toEqual(expect.arrayContaining(['desc', 'cell1', 'cell2', 'tiny']));
    expect(c.nodes).not.toContain('title');
    expect(c.detail).toContain(`body 12px < spek body ${body}px`);
    expect(r.pass).toBe(false);
    const st = r.checks.find((x) => x.id === 'size-tokens');
    expect(st.nodes).toEqual(['desc']);
    // the same screen at the spec body passes the role check
    pr.texts = pr.texts.filter((t) => t.id !== 'tiny').map((t) => (t.id === 'title' ? t : { ...t, size: body }));
    const ok = critique({ doc: { variables: {}, children: [] }, top, probe: pr, problems: {}, spec });
    expect(ok.checks.find((x) => x.id === 'type-roles').pass).toBe(true);
  });
  it('typography escalation: a 96px heading breaks the type-scale rule before, passes after the scale is raised', async () => {
    const { escalateTypeScale } = await import('../../server/design/explore.js');
    const spec = buildSpec([{ id: 'a', name: 'A', url: 'https://a.test', metrics: summarize(probe()) }], { surface: 'landing' });
    const fam = spec.fonts.body;
    const pr = probe();
    pr.texts = [T({ id: 'hero', size: 96, len: 20, family: fam })];
    const top = { id: 'S', type: 'frame', name: 'L', children: [{ id: 'hero', type: 'text', content: 'Riset jadi desain', fontSize: '$size.display' }] };
    const before = critique({ doc: { variables: {}, children: [] }, top, probe: pr, problems: {}, spec });
    expect(before.checks.find((x) => x.id === 'type-scale').pass).toBe(false);
    const after = critique({ doc: { variables: {}, children: [] }, top, probe: pr, problems: {}, spec: escalateTypeScale(spec) });
    expect(after.checks.find((x) => x.id === 'type-scale').pass).toBe(true);
  });
  it('judge coverage reaches the end of long landing pages', async () => {
    const { JUDGE_MAX_PX, JUDGE_MAX_SLICES } = await import('../../server/design/engine.js');
    expect(JUDGE_MAX_PX).toBeGreaterThanOrEqual(16000);
    // 800 px wide slices of 1500 px from a 1440 px page: the slice budget must cover the screenshot cap
    expect(JUDGE_MAX_SLICES * 1500 / (800 / 1440)).toBeGreaterThanOrEqual(JUDGE_MAX_PX);
  });
  it('sectionOutline: sections in order, overlays skipped, geometry and cards without copy text', async () => {
    const { sectionOutline } = await import('../../server/design/engine.js');
    const pr = probe({
      page: { w: 1440, h: 2000 },
      sections: [
        { y: 0, h: 800, bg: '#ffffff', padTop: 200, padBottom: 100 },
        { y: 60, h: 700, bg: '#141414', padTop: 0, padBottom: 0 }, // overlay inside the hero
        { y: 800, h: 900, bg: '#f4f4f4', padTop: 160, padBottom: 160 },
      ],
      texts: [T({ id: 'h', text: 'Rahasia judul asli', size: 80, weight: 700, x: 420, w: 600, y: 300 }), T({ id: 'k', text: 'Kartu', size: 20, y: 1000 })],
      boxes: [0, 1, 2].map((i) => ({ x: 200 + i * 360, y: 1000, w: 335, h: 330, radius: 24, bg: '#ffffff', border: null, shadow: false })),
      buttons: [{ x: 600, y: 500, w: 122, h: 44, radius: 9999, bg: '#141414' }],
    });
    const out = sectionOutline(pr, { name: 'Ref' });
    expect(out).toContain('2 section');
    expect(out).toMatch(/1\. y 0, tinggi 800px, latar #ffffff, padding atas 200 bawah 100; judul terbesar 80px\/700 1 baris rata tengah \(3 kata\)/);
    expect(out).toMatch(/2\. y 800, .*3 kartu ~335×330px radius 24 latar #ffffff/);
    expect(out).toContain('1 tombol (122×44 r9999 #141414)');
    expect(out).not.toContain('Rahasia');
    expect(out).not.toContain('#141414, padding');
  });
  it('spec from a Mobbin-like page: small = the used 14px (not an invented 13), border = the light hairline, not a dark outline', () => {
    const pr = probe({
      texts: [
        T({ id: 'h', size: 80, weight: 700, len: 30, y: 100 }),
        ...[0, 1, 2, 3, 4].map((i) => T({ id: 'b' + i, size: 16, len: 120, y: 300 + i * 40 })),
        ...[0, 1, 2].map((i) => T({ id: 's' + i, size: 14, len: 80, y: 600 + i * 30 })),
        T({ id: 'c', size: 12, len: 20, y: 800 }),
      ],
      borders: [['#141414', 1], ['#ececec', 1]],
    });
    const m = summarize(pr);
    expect(m.color.border).toBe('#ececec');
    const spec = buildSpec([{ id: 'a', name: 'A', url: 'https://a.test', metrics: m }], {});
    expect(spec.type.scale.find((x) => x.role === 'small').size).toBe(14);
    expect(spec.type.sizes).not.toContain(13);
    // only a dark outline: no border measured, the token is derived from bg/text instead of copying the outline
    expect(summarize(probe({ borders: [['#141414', 3]] })).color.border).toBe(null);
  });
});
