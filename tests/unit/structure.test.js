// App-screen research: arrangement (structure) comparison, app-UI vs marketing classification and its
// ranking effect, app-source discovery prompt, and the fidelity-structure critique check.
import { describe, it, expect } from 'vitest';
import { structureCompare, normalizeStructure, structureText } from '../../server/design/structure.js';
import { discoverAppPrompt, discoverPrompt, rankPrompt, cleanCandidates, guessKind, uiClass, appAdjust, selectReferences, isAppBrief, parseJson } from '../../server/design/discover.js';
import { buildSpec } from '../../server/design/spec.js';
import { critique } from '../../server/design/critique.js';

// what the probe measures on demo/ref-app.html (sidebar + topbar, 4 KPI tiles, table | queue list)
const APP = { screen: 'app', nav: 'sidebar+topbar', columns: 4, rows: [{ kinds: ['kpi', 'kpi', 'kpi', 'kpi'], cols: 4 }, { kinds: ['table', 'list'], cols: 2 }], regions: ['kpi-row', 'table', 'list'], density: 'medium', patterns: ['table', 'list', 'chips', 'status-chips', 'search', 'filters', 'tabs'], navWidth: 232 };
// a result that follows it, with the extra panels the brief asked for
const FOLLOWS = { screen: 'app', nav: 'sidebar+topbar', columns: 2, rows: [{ kinds: ['kpi-row'], cols: 1 }, { kinds: ['table', 'list'], cols: 2 }, { kinds: ['chart', 'list'], cols: 2 }], regions: ['kpi-row', 'table', 'list', 'chart', 'list'], density: 'medium', patterns: ['table', 'chips', 'status-chips', 'search', 'filters', 'tabs'] };
// a marketing-style long page
const LANDING = { screen: 'page', nav: 'topbar', columns: 3, rows: [{ kinds: ['media'], cols: 1 }, { kinds: ['card', 'card', 'card'], cols: 3 }], regions: ['media', 'card', 'card', 'card'], density: 'low', patterns: ['cards'], sections: ['hero', 'grid-3', 'cta', 'footer'] };

describe('structure: arrangement fidelity', () => {
  it('identical structure scores 1 with no mismatches', () => {
    const r = structureCompare(APP, APP);
    expect(r.score).toBe(1);
    expect(r.mismatches).toEqual([]);
  });
  it('a result that keeps nav, columns, order and patterns passes even with extra brief panels', () => {
    const r = structureCompare(APP, FOLLOWS);
    expect(r.score).toBeGreaterThanOrEqual(0.8);
    expect(r.parts.nav).toBe(1);
    expect(r.parts.order).toBe(1);
    expect(r.mismatches.join(' ')).toMatch(/grafik/); // extra panel is named, not hidden
  });
  it('a marketing-style page against an app reference fails and says what to change', () => {
    const r = structureCompare(APP, LANDING);
    expect(r.score).toBeLessThan(0.5);
    expect(r.mismatches.join(' ')).toMatch(/navigasi: hasil bilah atas, referensi sidebar kiri \+ bilah atas/);
    expect(r.mismatches.join(' ')).toMatch(/kepadatan: hasil longgar, referensi sedang/);
    expect(r.fixes.join(' ')).toMatch(/Pindahkan navigasi ke sidebar kiri \+ bilah atas \(lebar ≈ 232px\)/);
    expect(r.fixes.join(' ')).toMatch(/Tambahkan .*baris KPI/);
  });
  it('wrong order is measured (LCS against the reference order)', () => {
    const swapped = { ...APP, rows: [{ kinds: ['table', 'list'], cols: 2 }, { kinds: ['kpi-row'], cols: 1 }], regions: ['table', 'list', 'kpi-row'] };
    const r = structureCompare(APP, swapped);
    expect(r.parts.order).toBeLessThan(0.75);
    expect(r.mismatches.join(' ')).toMatch(/urutan: hasil tabel\/daftar → baris KPI; referensi baris KPI → tabel\/daftar/);
  });
  it('normalizes vision output (synonyms, unknown kinds dropped, nav words)', () => {
    const n = normalizeStructure({ nav: 'left sidebar', columns: '3', rows: [{ kinds: ['stats', 'calendar', 'weird'] }], density: 'dense', patterns: ['Status', 'filter', 'nope'] });
    expect(n.nav).toBe('sidebar');
    expect(n.columns).toBe(3);
    expect(n.rows[0].kinds).toEqual(['kpi-row', 'schedule']);
    expect(n.regions).toEqual(['kpi-row', 'schedule']);
    expect(n.density).toBe('medium');
    expect(n.patterns).toEqual(['status-chips', 'filters']);
    expect(n.screen).toBe('app');
  });
  it('structureText reads like a layout brief', () => {
    expect(structureText(APP)).toBe('navigasi sidebar kiri + bilah atas (232px); 2 kolom isi; urutan: 4× kartu KPI → tabel | daftar; kepadatan sedang; pola: tabel, daftar, chip, chip status, pencarian, filter, tab');
  });
});

describe('app-screen sources', () => {
  const cls = { productType: 'veterinary clinic management', screenType: 'dashboard', audience: 'resepsionis klinik', tone: 'tenang', searchTerms: ['vet practice software'] };
  it('app briefs search help centers, changelogs, demos, galleries and tours, and ask for a kind', () => {
    const p = discoverAppPrompt(cls);
    for (const w of ['help center', 'changelog', 'public live demos', 'product tours', 'saasinterface.com', 'login', '"kind"', 'VERIFY before returning: WebFetch', '"image"']) expect(p).toContain(w);
    const p2 = discoverAppPrompt(cls, { max: 6, second: true, skipHosts: ['shepherd.vet', 'support.provet.com'] });
    expect(p2).toContain('SECOND pass');
    expect(p2).toContain('shepherd.vet, support.provet.com');
    expect(cleanCandidates([{ url: 'https://help.x.com/a', kind: 'help', image: 'https://cdn.x.com/cal.png' }], { app: true })[0].image).toBe('https://cdn.x.com/cal.png');
    expect(isAppBrief(cls)).toBe(true);
    expect(isAppBrief({ screenType: 'landing' })).toBe(false);
    expect(discoverPrompt({ ...cls, screenType: 'landing' })).not.toContain('help center');
  });
  it('rank prompt asks app briefs to classify app UI vs marketing and read the structure', () => {
    const list = [{ name: 'A', url: 'https://help.a.com/x', kind: 'help', metricsLine: 'm', imageNote: 'gambar 1 = halaman, gambar 2 = crop UI' }];
    const p = rankPrompt(cls, 'dasbor klinik', list);
    expect(p).toContain('"ui":"app|marketing"');
    expect(p).toContain('uiWhere');
    expect(p).toContain('[sumber: pusat bantuan]');
    expect(p).toContain('gambar 2 = crop UI');
    expect(rankPrompt({ ...cls, screenType: 'landing' }, 'x', list)).not.toContain('uiWhere');
    const reply = parseJson('```json\n{"scores":[{"i":1,"fit":8,"ui":"app","uiWhere":"image","structure":{"nav":"sidebar","rows":[{"kinds":["kpi-row"]},{"kinds":["table","detail"]}]}}]}\n```');
    expect(normalizeStructure(reply.scores[0].structure).regions).toEqual(['kpi-row', 'table', 'detail']);
  });
  it('app galleries are allowed only for app briefs; kinds come from the model or the URL', () => {
    const list = [{ url: 'https://saasinterface.com/pages/vet-dashboard' }, { url: 'https://help.ezyvet.com/hc/articles/1' }, { url: 'https://ezyvet.com/' }, { url: 'https://acme.com/changelog' }];
    expect(cleanCandidates(list, { app: false }).map((c) => c.host)).not.toContain('saasinterface.com');
    const app = cleanCandidates(list, { app: true });
    expect(app.map((c) => c.kind)).toEqual(['gallery', 'help', 'marketing', 'changelog']);
    expect(cleanCandidates([{ url: 'https://acme.com/wp-content/uploads/User-Guide.pdf' }], { app: true })).toEqual([]);
    expect(guessKind(new URL('https://demo.acme.io/'))).toBe('demo');
    expect(guessKind(new URL('https://docs.acme.io/calendar'))).toBe('help');
  });
  it('uiClass: model verdict first, else measured DOM app screen or a cropped screenshot on a help page', () => {
    expect(uiClass({ llm: { ui: 'app', uiWhere: 'image' } }, {})).toEqual({ ui: 'app', where: 'image', by: 'model' });
    expect(uiClass({}, { metrics: { structure: { screen: 'app' } } })).toEqual({ ui: 'app', where: 'page', by: 'terukur' });
    expect(uiClass({ kind: 'help' }, { files: { ui: 'ui.jpg' }, metrics: { structure: { screen: 'page' } } })).toEqual({ ui: 'app', where: 'image', by: 'terukur' });
    expect(uiClass({ kind: 'marketing' }, { metrics: { structure: { screen: 'page' } } }).ui).toBe('marketing');
    // a help article without any app screenshot is not "marketing": it has no app screen
    expect(uiClass({ kind: 'help', llm: { ui: 'marketing' } }, {})).toEqual({ ui: 'none', where: 'none', by: 'model' });
    expect(appAdjust(cls, { ui: 'none', where: 'none' })).toBeLessThan(0);
  });
  it('app briefs rank real app UI above marketing; landing briefs are unaffected', () => {
    expect(appAdjust(cls, { ui: 'app', where: 'page' })).toBeGreaterThan(0);
    expect(appAdjust(cls, { ui: 'app', where: 'image' })).toBeGreaterThan(0);
    expect(appAdjust(cls, { ui: 'marketing', where: 'none' })).toBeLessThan(0);
    expect(appAdjust({ screenType: 'landing' }, { ui: 'marketing' })).toBe(0);
  });
  it('layout role goes to the app screen even when a marketing page totals slightly higher', () => {
    const cands = [
      { id: 'mkt', ok: true, total: 74, llm: { layout: 7, typography: 8, details: 8 }, boost: { layout: -12 } },
      { id: 'help', ok: true, total: 70, llm: { layout: 8, typography: 5, details: 5 }, boost: { layout: 8, type: -12, details: -12 } },
    ];
    const { roles } = selectReferences(cands);
    expect(roles.layout).toBe('help');
    expect(roles.type).toBe('mkt');
  });
});

describe('fidelity-structure critique check', () => {
  const metrics = {
    page: { w: 1440, h: 1000 },
    type: { sizes: [{ size: 28, share: 0.05, weight: 600, lineHeight: 34 }, { size: 14, share: 0.8, weight: 400, lineHeight: 20 }], body: 14, display: 28, displayWeight: 600, displayTracking: 0, displayLineHeight: 1.2, families: [{ family: 'Inter', share: 1 }], headingFamily: 'Inter', bodyFamily: 'Inter', distinctSizes: 3 },
    color: { theme: 'light', bg: '#f5f6f8', surface: '#ffffff', border: '#e4e7ec', text: '#1c2430', muted: '#667085', accent: '#1d4ed8', textColors: [], accentShare: 2, gradients: 0, gradientText: 0 },
    spacing: { values: [{ value: 16, count: 20 }], grid4: 95, grid8: 85, sectionPad: 24 },
    radius: { values: [{ radius: 8, count: 9 }], card: 8 },
    button: { height: 34, radius: 6, pill: false, padX: 12, size: 14, weight: 500, style: 'accent' },
    layout: { contentWidth: 1160, sections: 0, gridColumns: [4], cards: 6, nestedCards: 0, nestedPairs: [], shadows: 0, kickers: 0 },
    a11y: { lowContrastTexts: 0, texts: 90 },
    structure: APP,
  };
  const ref = { id: 'A', name: 'Klinik Demo', url: 'http://x/ref-app.html', metrics, structure: APP, structureSource: 'dom' };
  const spec = buildSpec([ref], { surface: 'dashboard', roles: { layout: 'A', type: 'A', details: 'A' } });
  const probe = (structure) => ({ page: { w: 1440, h: 1000 }, texts: [], boxes: [], buttons: [], containers: [], sections: [], bgAreas: [['#f5f6f8', 1440000]], borders: [], gradients: 0, gradientText: 0, shadows: 0, accentArea: 0, structure });
  const run = (st) => critique({ doc: { variables: {}, children: [] }, top: { id: 'S', type: 'frame', name: 'D', children: [] }, probe: probe(st), problems: {}, spec }).checks.find((c) => c.id === 'fidelity-structure');
  it('the spec carries the layout reference structure and states it', () => {
    expect(spec.fidelity.structure.nav).toBe('sidebar+topbar');
    expect(spec.markdown).toContain('Struktur layout (ikuti susunannya, dari Klinik Demo): navigasi sidebar kiri + bilah atas');
  });
  it('a screenshot-only reference is held to by structure, not by numbers measured on its help page', () => {
    const shot = { ...ref, id: 'H', name: 'HelpShot', uiWhere: 'image', structureSource: 'vision', metrics: { ...metrics, radius: { values: [{ radius: 0, count: 9 }], card: 0 }, layout: { ...metrics.layout, contentWidth: 720 } } };
    const sp = buildSpec([shot, ref], { surface: 'dashboard', roles: { layout: 'H', type: 'A', details: 'H' } });
    expect(sp.fidelity.details.fromScreenshot).toBe(true);
    expect(sp.fidelity.type.fromScreenshot).toBeUndefined();
    const checks = critique({ doc: { variables: {}, children: [] }, top: { id: 'S', type: 'frame', name: 'D', children: [] }, probe: probe(FOLLOWS), problems: {}, spec: sp }).checks.map((c) => c.id);
    expect(checks).toContain('fidelity-structure');
    expect(checks).toContain('fidelity-type');
    expect(checks).not.toContain('fidelity-details');
    expect(checks).not.toContain('content-width'); // app screens fill the width; centred column is a page rule
  });
  it('passes when the arrangement follows, warns/errs with the mismatches and fixes when it does not', () => {
    const ok = run(FOLLOWS);
    expect(ok.pass).toBe(true);
    expect(ok.group).toBe('Kesetiaan referensi');
    const bad = run(LANDING);
    expect(bad.pass).toBe(false);
    expect(bad.severity).toBe('error');
    expect(bad.detail).toMatch(/Kemiripan struktur \d+%/);
    expect(bad.fix).toMatch(/sidebar kiri/);
    // with a researched section composition the layout comes from stage 2: the reference arrangement only warns
    const composed = critique({ doc: { variables: {}, children: [] }, top: { id: 'S', type: 'frame', name: 'D', children: [] }, probe: probe(LANDING), problems: {}, spec: { ...spec, composition: { sections: [{ key: 'primary' }] } } }).checks.find((c) => c.id === 'fidelity-structure');
    expect(composed.pass).toBe(false);
    expect(composed.severity).toBe('warn');
    const mid = run({ ...FOLLOWS, nav: 'topbar', density: 'high', patterns: ['table'], rows: [{ kinds: ['kpi-row'], cols: 1 }, { kinds: ['table'], cols: 1 }, { kinds: ['chart'], cols: 1 }], regions: ['kpi-row', 'table', 'chart'] });
    expect(mid.score).toBeGreaterThanOrEqual(0.5);
    expect(mid.score).toBeLessThan(0.7);
    expect(mid.severity).toBe('warn');
  });
});
