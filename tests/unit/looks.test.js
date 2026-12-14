// Research pool (multi-strategy merge, quality gates) and the taste engine (font pairings + colour worlds).
import { describe, it, expect } from 'vitest';
import { mergeCandidates, preQuality, postQuality, poolStats, productDomain, strategyPrompt, strategiesForCls, normalizeSignature, QUALITY } from '../../server/design/discover.js';
import { FONT_PAIRS, COLOR_WORLDS, scoreLooks, resolveLook, fontClass, tasteSignals, worldFromReferences, clampWeight, lookShortlistText, onAccent } from '../../server/design/looks.js';
import { buildSpec, applyLook, mapFont } from '../../server/design/spec.js';
import { brandSafeSpec, freePrefix } from '../../server/design/brand.js';
import { STYLES, styleText } from '../../server/design/styles.js';
import { fontLinks } from '../../shared/render.js';
import { contrast } from '../../server/design/color.js';

const metrics = (o = {}) => ({
  page: { w: 1440, h: 4000 },
  type: { sizes: [{ size: 64, share: 0.02, weight: 600, lineHeight: 66 }, { size: 32, share: 0.05, weight: 600, lineHeight: 38 }, { size: 16, share: 0.5, weight: 400, lineHeight: 26 }, { size: 14, share: 0.2, weight: 400, lineHeight: 20 }], body: 16, display: 64, displayWeight: 600, displayTracking: -0.03, displayLineHeight: 1.05, families: [{ family: 'Geist', share: 1 }], headingFamily: 'Geist', bodyFamily: 'Geist', distinctSizes: 5, ...o.type },
  color: { theme: 'light', bg: '#ffffff', surface: '#f6f6f6', border: '#e6e6e6', text: '#111111', muted: '#666666', accent: '#2b59c3', textColors: [], accentShare: 3, gradients: 0, gradientText: 0, ...o.color },
  spacing: { values: [{ value: 16, count: 20 }, { value: 24, count: 10 }], grid4: 95, grid8: 85, sectionPad: 120 },
  radius: { values: [{ radius: 8, count: 5 }, { radius: 16, count: 5 }], card: 16 },
  button: { height: 40, radius: 8, pill: false, padX: 16, size: 14, weight: 500, style: 'dark' },
  layout: { contentWidth: 1120, sections: 6, gridColumns: [3], cards: 6, nestedCards: 0, nestedPairs: [], shadows: 0, kickers: 0 },
  a11y: { lowContrastTexts: 0, texts: 120 },
});
const sig = (o = {}) => normalizeSignature({ hero: 'h', color: 'c', imagery: 'product-screens', moves: ['m1', 'm2'], palette: [{ hex: '#0d1020', job: 'latar', area: 'besar' }, { hex: '#ff8a3d', job: 'riset' }, { hex: '#4f7cff', job: 'aksi' }], typePairing: { display: 'serif kontras tinggi', text: 'grotesk rapat', contrast: 'serif besar vs sans kecil', case: 'normal' }, skeleton: [{ kind: 'hero', note: 'judul + jendela produk' }, { kind: 'logos' }, { kind: 'bento', note: 'kemampuan' }, { kind: 'cta' }], focal: 'jendela produk miring di atas medan cahaya', ...o });

describe('research pool: strategies, merge, quality', () => {
  it('has three search angles for landing and for app briefs, each prompt names its angle and skips known products', () => {
    expect(strategiesForCls({ screenType: 'landing' }).map((s) => s.key)).toEqual(['galleries', 'peers', 'adjacent']);
    expect(strategiesForCls({ screenType: 'dashboard' }).map((s) => s.key)).toEqual(['help', 'changelog', 'galleries']);
    const cls = { productType: 'ai ui design tool', screenType: 'landing', audience: 'developer', tone: 'premium', searchTerms: ['ai design tool'] };
    const p = strategyPrompt(cls, strategiesForCls(cls)[1], { max: 6, skipHosts: ['linear.app'] });
    expect(p).toMatch(/competitors and peers/);
    expect(p).toMatch(/linear\.app/);
    expect(p).toMatch(/templates/);
  });
  it('productDomain folds subdomains into the product', () => {
    expect(productDomain('help.figma.com')).toBe('figma.com');
    expect(productDomain('www.shop.co.uk')).toBe('shop.co.uk');
    expect(productDomain('linear.app')).toBe('linear.app');
  });
  it('preQuality rejects templates, site-builder demos and listicles', () => {
    expect(preQuality({ url: 'https://acme.framer.website/' }).ok).toBe(false);
    expect(preQuality({ url: 'https://foo.webflow.io/' }).ok).toBe(false);
    expect(preQuality({ url: 'https://blog.x.com/blog/best-ai-design-tools' }).ok).toBe(false);
    expect(preQuality({ url: 'https://x.com/templates/saas' }).ok).toBe(false);
    expect(preQuality({ url: 'https://framer.com/', name: 'Framer' }).ok).toBe(true);
    // a help article for an app brief is a source of app screenshots, not a listicle
    expect(preQuality({ url: 'https://help.x.com/articles/123-dashboard', kind: 'help' }, { app: true }).ok).toBe(true);
  });
  it('mergeCandidates dedupes per product across strategies, remembers who found it, and caps the pool', () => {
    const { pool, rejected } = mergeCandidates([
      { strategy: 'galleries', list: [{ url: 'https://linear.app/', name: 'Linear' }, { url: 'https://acme.framer.website/', name: 'Acme template' }, { url: 'https://framer.com/', name: 'Framer' }] },
      { strategy: 'peers', list: [{ url: 'https://www.linear.app/features', name: 'Linear' }, { url: 'https://help.framer.com/x', name: 'Framer help' }, { url: 'https://v0.dev/', name: 'v0' }] },
      { strategy: 'adjacent', list: [{ url: 'https://raycast.com/', name: 'Raycast' }] },
    ]);
    expect(pool.map((c) => c.name)).toEqual(['Linear', 'Framer', 'v0', 'Raycast']);
    expect(pool[0].strategies).toEqual(['galleries', 'peers']);
    expect(rejected.map((c) => c.name)).toEqual(['Acme template']);
    const many = mergeCandidates([{ strategy: 's', list: Array.from({ length: 30 }, (_, i) => ({ url: `https://p${i}.com/`, name: `P${i}` })) }], { max: 16 });
    expect(many.pool).toHaveLength(16);
  });
  it('app galleries keep several products (one page per app screen)', () => {
    const { pool } = mergeCandidates([{ strategy: 'galleries', list: [{ url: 'https://saasinterface.com/a', name: 'Recraft' }, { url: 'https://saasinterface.com/b', name: 'Figma' }] }], { app: true });
    expect(pool.map((c) => c.name)).toEqual(['Recraft', 'Figma']);
  });
  it('skipHosts excludes products already tried (top-up passes)', () => {
    const { pool } = mergeCandidates([{ strategy: 's', list: [{ url: 'https://docs.linear.app/x', name: 'Linear docs' }, { url: 'https://new.com/', name: 'New' }] }], { skipHosts: ['linear.app'] });
    expect(pool.map((c) => c.name)).toEqual(['New']);
  });
  it('postQuality: captured, shipped, relevant, scored; poolStats counts each stage', () => {
    expect(postQuality({ status: 'ok', total: 70, llm: { fit: 8, shipped: true } }).ok).toBe(true);
    expect(postQuality({ status: 'ok', total: 70, llm: { fit: 8, shipped: false } }).reason).toMatch(/bukan produk rilis/);
    expect(postQuality({ status: 'ok', total: 70, llm: { fit: 2 } }).ok).toBe(false);
    expect(postQuality({ status: 'ok', total: QUALITY.minTotal - 1 }).ok).toBe(false);
    expect(postQuality({ status: 'ok', total: 80, ui: 'marketing' }, { app: true }).ok).toBe(false);
    expect(postQuality({ status: 'gagal', note: 'robots' }).ok).toBe(false);
    const st = poolStats([{ status: 'ok', quality: 'lolos', strategies: ['a', 'b'] }, { status: 'ok', quality: 'ditolak', strategies: ['a'] }, { status: 'gagal', strategies: ['b'] }], [{}]);
    expect(st).toEqual({ found: 4, rejected: 1, captured: 2, passed: 1, byStrategy: { a: 2, b: 2 } });
  });
});

describe('reference extraction reaches the spec', () => {
  it('signature keeps palette areas, type pairing, skeleton and focal device', () => {
    const s = sig();
    expect(s.palette[0]).toEqual({ hex: '#0d1020', job: 'latar', area: 'besar' });
    expect(s.typePairing.display).toMatch(/serif/);
    expect(s.skeleton.map((k) => k.kind)).toEqual(['hero', 'logos', 'bento', 'cta']);
    expect(s.focal).toMatch(/jendela produk/);
  });
  it('the spec carries palette, type pairing, skeleton and focal device explicitly (data and markdown)', () => {
    const spec = buildSpec([{ id: 'a', name: 'Linear', metrics: metrics(), signature: sig() }]);
    expect(spec.extract.palette.map((p) => p.hex)).toEqual(['#0d1020', '#ff8a3d', '#4f7cff']);
    expect(spec.extract.type.from).toBe('Linear');
    expect(spec.extract.skeleton).toHaveLength(4);
    expect(spec.markdown).toMatch(/PALET REFERENSI/);
    expect(spec.markdown).toMatch(/PASANGAN TIPE REFERENSI/);
    expect(spec.markdown).toMatch(/KERANGKA HALAMAN .*hero.*→.*cta/);
    expect(spec.markdown).toMatch(/PERANGKAT FOKUS.*jendela produk miring/);
  });
});

describe('taste engine: library, scoring, applying', () => {
  it('library: 15+ pairings and 12+ worlds; every world has readable text and a contrast-safe accent label', () => {
    expect(FONT_PAIRS.length).toBeGreaterThanOrEqual(15);
    expect(COLOR_WORLDS.length).toBeGreaterThanOrEqual(12);
    for (const c of COLOR_WORLDS) {
      expect(contrast(c.text, c.bg)).toBeGreaterThanOrEqual(7);
      expect(contrast(c.muted, c.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(onAccent(c.accent, c.bg), c.accent)).toBeGreaterThanOrEqual(4.5);
    }
    expect(new Set(FONT_PAIRS.map((p) => p.id)).size).toBe(FONT_PAIRS.length);
  });
  it('font classes from measured (often proprietary) families', () => {
    expect(fontClass('Tiempos Headline')).toBe('serif');
    expect(fontClass('Söhne')).toBe('grotesk');
    expect(fontClass('Berkeley Mono')).toBe('mono');
    expect(fontClass('Circular')).toBe('geometric');
    expect(fontClass('IBM Plex Sans')).toBe('grotesk');
  });
  it('mapFont keeps a measured family that is itself a library Google font', () => {
    expect(mapFont('Bricolage Grotesque')).toBe('Bricolage Grotesque');
    expect(mapFont('Instrument Serif')).toBe('Instrument Serif');
    expect(mapFont('Figma Sans')).toBe('Inter');
  });
  it('owner taste steers the colour world: monochrome disliked, one-job colours and liked hues rewarded', () => {
    const taste = [
      { verdict: 'dislike', note: 'flat, monochrome, near-black + one grey accent, generic' },
      { verdict: 'like', note: 'every colour one job (blue action, orange research)' },
    ];
    const t = tasteSignals(taste);
    expect(t).toMatchObject({ monoDislike: true, rolesLike: true, genericDislike: true });
    const { worlds, pairs } = scoreLooks({ cls: { productType: 'ai ui design tool', tone: 'premium creative' }, brief: 'alat desain UI berbasis AI', taste });
    // blue action + orange research worlds lead (light or dark)
    expect(worlds.slice(0, 2).map((c) => c.id).sort()).toEqual(['porcelain-signal', 'studio-dusk']);
    expect(worlds.find((c) => c.id === 'swiss-red').score).toBeLessThan(worlds[0].score - 10);
    expect(pairs.findIndex((p) => p.id === 'inter-tight')).toBeGreaterThan(5);
  });
  it('references steer the pairing class and add a world derived from their palette', () => {
    const refs = [{ id: 'a', name: 'Ref', metrics: metrics({ type: { headingFamily: 'Tiempos Headline', bodyFamily: 'Söhne' }, color: { theme: 'dark', bg: '#0d1020', text: '#eef0f7', accent: '#4f7cff' } }), signature: sig() }];
    const { pairs, worlds } = scoreLooks({ cls: { productType: 'design tool', tone: 'editorial' }, brief: 'x', refs });
    expect(pairs[0].cls).toContain('serif');
    const w = worldFromReferences(refs);
    expect(w).toMatchObject({ theme: 'dark', accent: '#4f7cff', derived: true });
    expect(w.roles.map((r) => r.hex)).toContain('#ff8a3d');
    expect(worlds.some((c) => c.id === 'ref:a')).toBe(true);
  });
  it('app screens avoid display-only faces', () => {
    const { pairs } = scoreLooks({ cls: { productType: 'creative art tool', tone: 'bold creative' }, brief: 'dashboard', surface: 'dashboard' });
    expect(pairs[0].cls.some((c) => ['display', 'luxury', 'poster'].includes(c))).toBe(false);
  });
  it('resolveLook uses the model pick when valid, else the best score', () => {
    const scored = scoreLooks({ cls: { productType: 'x' }, brief: 'x' });
    expect(resolveLook(scored, { pair: 'syne-inter', world: 'ember-night', reason: 'r' })).toMatchObject({ by: 'model', pair: { id: 'syne-inter' }, world: { id: 'ember-night' }, reason: 'r' });
    expect(resolveLook(scored, { pair: 'nope', world: 'ember-night' }).by).toBe('skor');
    expect(lookShortlistText(scored)).toMatch(/PASANGAN HURUF[\s\S]*DUNIA WARNA/);
  });
  it('applyLook sets fonts, display weight/tracking and the colour world (tokens, roles, theme) and keeps sizes/spacing', () => {
    const base = buildSpec([{ id: 'a', name: 'Ref', metrics: metrics(), signature: sig() }], { roles: { layout: 'a', type: 'a', details: 'a' } });
    const pair = FONT_PAIRS.find((p) => p.id === 'instrument-serif-inter');
    const world = COLOR_WORLDS.find((c) => c.id === 'studio-dusk');
    const s = applyLook(base, { pair, world, reason: 'cocok', by: 'model' });
    expect(s.fonts).toMatchObject({ heading: 'Instrument Serif', body: 'Inter Tight' });
    const disp = s.type.scale.find((x) => x.role === 'display');
    expect(disp.weight).toBe(400); // single-weight family: clamped
    expect(disp.letterSpacing).toBeLessThan(0);
    // sizes below the headline stay; the headline follows the pairing (Instrument Serif ≈ 6× body)
    expect(s.type.sizes.slice(-3)).toEqual(base.type.sizes.slice(-3));
    expect(s.type.display).toBe(96);
    expect(s.spacing).toEqual(base.spacing);
    expect(s.theme).toBe('dark');
    expect(s.color.roles.map((r) => r.hex)).toEqual(['#ff8a3d', '#b18cff']);
    expect(s.variables['font.heading'].value).toBe('Instrument Serif');
    expect(s.variables['color.role-2']).toBeTruthy();
    expect(s.fidelity.type.displayWeight).toBe(400);
    expect(s.markdown).toMatch(/LOOK DARI PUSTAKA SELERA/);
    // a brand still wins
    const b = applyLook(base, { pair, world }, { brand: { heading: 'Geist', accent: '#ff0000' } });
    expect(b.fonts.heading).toBe('Geist');
    expect(b.look.world.accent).toBe('#ff0000');
    // a brand mono binds too, and the spec says the fonts are binding
    const m = applyLook(base, { pair, world }, { brand: { heading: 'Geist', body: 'Geist', mono: 'Geist Mono' } });
    expect(m.fonts).toMatchObject({ heading: 'Geist', body: 'Geist', mono: 'Geist Mono', brand: true });
    expect(m.markdown).toMatch(/FONT BRAND, mengikat/);
    expect(buildSpec([{ id: 'a', name: 'Ref', metrics: metrics() }], { brand: { heading: 'Geist', body: 'Geist', mono: 'Geist Mono' } }).fonts.mono).toBe('Geist Mono');
  });
  it('landing: the pairing sets a confident headline scale (display ≈ ratio × body) and a one-family pairing ranks lower', () => {
    const base = buildSpec([{ id: 'a', name: 'Ref', metrics: metrics({ type: { display: 44, body: 15, sizes: [{ size: 44, share: 0.02, weight: 600, lineHeight: 48 }, { size: 32, share: 0.05, weight: 600, lineHeight: 38 }, { size: 15, share: 0.5, weight: 400, lineHeight: 24 }, { size: 13, share: 0.2, weight: 400, lineHeight: 20 }] } }) }], { roles: { layout: 'a', type: 'a', details: 'a' } });
    expect(base.type.display).toBe(44);
    const pair = FONT_PAIRS.find((p) => p.id === 'schibsted-hanken');
    const s = applyLook(base, { pair, world: COLOR_WORLDS[0] });
    expect(s.type.display).toBe(96);
    expect(s.type.scale.find((x) => x.role === 'display').size).toBe(96);
    expect(s.type.scale.find((x) => x.role === 'h1').size).toBeGreaterThanOrEqual(48);
    expect(s.variables['size.display'].value).toBe(96);
    expect(s.fidelity.type.ratio).toBeCloseTo(96 / 15, 1);
    expect(s.markdown).toMatch(/display 96px/);
    expect(s.markdown).toMatch(/Disiplin dunia warna/);
    // app screens keep their capped scale
    const app = applyLook(buildSpec([{ id: 'a', name: 'Ref', metrics: metrics() }], { surface: 'dashboard' }), { pair, world: COLOR_WORLDS[0] });
    expect(app.type.display).toBeLessThanOrEqual(32);
    const { pairs } = scoreLooks({ cls: { productType: 'developer tool', tone: 'minimal developer' }, brief: 'x' });
    const geist = pairs.find((p) => p.id === 'geist-mono');
    expect(geist.why).toMatch(/satu keluarga/);
  });
  it('the renderer only requests weights a family has', () => {
    const links = fontLinks(new Map([['Instrument Serif', new Set(['400', '700'])], ['Space Grotesk', new Set(['800'])], ['Inter', new Set(['400', '600'])]]));
    expect(links[0]).toMatch(/Instrument\+Serif:wght@400&/);
    expect(links[1]).toMatch(/Space\+Grotesk:wght@700&/);
    expect(links[2]).toMatch(/Inter:wght@400;600&/);
    expect(clampWeight('Syne', 900)).toBe(800);
  });
});

describe('a fresh landing with its own look keeps the old screens intact', () => {
  it('brand tokens are namespaced instead of inherited when inheritBrand is false', () => {
    const doc = { variables: { 'color.bg': { type: 'color', value: '#000000' }, 'font.heading': { type: 'string', value: 'Geist' }, 'size.display': { type: 'number', value: 96 } } };
    const frames = [{ id: 'old', fill: '$color.bg', children: [{ id: 't', fontFamily: '$font.heading', fontSize: '$size.display' }] }];
    const spec = { variables: { 'color.bg': { type: 'color', value: '#ffffff' }, 'font.heading': { type: 'string', value: 'Fraunces' }, 'size.display': { type: 'number', value: 72 } }, fonts: { heading: 'Fraunces', body: 'Manrope' }, markdown: 'pakai $color.bg, $font.heading, $size.display' };
    const inherit = brandSafeSpec(spec, doc, frames);
    expect(inherit.spec.fonts.heading).toBe('Geist');
    const own = brandSafeSpec(spec, doc, frames, { prefix: freePrefix(doc, 'look'), inheritBrand: false });
    expect(own.inherited).toEqual([]);
    expect(own.namespaced.sort()).toEqual(['color', 'font', 'size']);
    expect(own.spec.variables['look.color.bg'].value).toBe('#ffffff');
    expect(own.spec.variables['look.font.heading'].value).toBe('Fraunces');
    expect(own.spec.variables['color.bg']).toBeUndefined();
    expect(own.spec.fonts.heading).toBe('Fraunces');
    expect(own.spec.markdown).toMatch(/\$look\.color\.bg, \$look\.font\.heading, \$look\.size\.display/);
    expect(freePrefix({ variables: { 'look.color.bg': {} } }, 'look')).toBe('look2');
  });
});

describe('style archetypes', () => {
  it('18 archetypes, new ones linked to library looks that exist', () => {
    expect(STYLES.length).toBe(18);
    for (const s of STYLES.filter((x) => x.looks)) {
      for (const id of s.looks.pairs) expect(FONT_PAIRS.some((p) => p.id === id)).toBe(true);
      for (const id of s.looks.worlds) expect(COLOR_WORLDS.some((c) => c.id === id)).toBe(true);
    }
    expect(styleText('Gallery Wall')).toMatch(/Matching looks/);
  });
});
