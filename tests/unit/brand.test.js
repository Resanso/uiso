import { describe, it, expect } from 'vitest';
import { brandSafeSpec, usedTokens } from '../../server/design/brand.js';
import { judgePrompt, criteriaFor, CRITERIA, needsConfirm, confirmTaste, TASTE_MIN } from '../../server/design/judge.js';
import { rememberDirection, carryDirection, closeCall, strategiesFor, OWNER_STRATEGIES, planPrompt, normalizeDirections, directionText, continueText, escalationText, pageNameFor, escalateTypeScale, capAppScale, adoptPageScale, APP_TYPE, APP_STRATEGIES, ownerNotesText, continueFrameText, betterRound, shouldRestore } from '../../server/design/explore.js';

// a project that already has a landing using the shared tokens
const landing = { id: 'L', type: 'frame', name: 'uiso — Landing', children: [
  { id: 'h', type: 'text', fontSize: '$size.h1', fill: '$color.text', fontFamily: '$font.heading' },
  { id: 'b', type: 'frame', fill: '$color.void', children: [{ id: 't', type: 'text', fontSize: '$size.body', fill: '$color.role-1' }] },
] };
const doc = { variables: {
  'size.h1': { type: 'number', value: 56 }, 'size.body': { type: 'number', value: 15 },
  'color.text': { type: 'color', value: '#0b0b0f' }, 'color.void': { type: 'color', value: '#05060a' }, 'color.role-1': { type: 'color', value: '#22c55e' },
  'font.heading': { type: 'string', value: 'Inter Display' },
}, children: [landing] };
const dashSpec = {
  surface: 'dashboard',
  markdown: '- Skala tipe (HANYA ukuran ini): h1 24 · body 14. Variabel $size.<role>.\n- Warna (variabel $color.*): text #111111',
  fonts: { heading: 'Geist', body: 'Geist' },
  type: { sizes: [24, 14], scale: [{ role: 'h1', size: 24 }, { role: 'body', size: 14 }] },
  variables: {
    'size.h1': { type: 'number', value: 24 }, 'size.body': { type: 'number', value: 14 },
    'color.text': { type: 'color', value: '#111111' }, 'color.bg': { type: 'color', value: '#ffffff' },
    'font.heading': { type: 'string', value: 'Geist' }, 'space.1': { type: 'number', value: 4 },
  },
};

describe('brand-safe tokens for a second screen in the same project', () => {
  it('finds the tokens the existing screens use', () => {
    expect([...usedTokens([landing])].sort()).toEqual(['color.role-1', 'color.text', 'color.void', 'font.heading', 'size.body', 'size.h1']);
  });
  it('inherits brand colours/fonts, namespaces the conflicting scale, never re-values the landing tokens', () => {
    const { spec, inherited, namespaced } = brandSafeSpec(dashSpec, doc, [landing]);
    expect(inherited.sort()).toEqual(['color.text', 'font.heading']);
    expect(namespaced).toEqual(['size']);
    // applying the new spec leaves every token the landing uses at its old value
    for (const k of usedTokens([landing])) if (spec.variables[k]) expect(spec.variables[k]).toEqual(doc.variables[k]);
    expect(spec.variables['app.size.h1'].value).toBe(24);
    expect(spec.variables['size.h1']).toBeUndefined();
    expect(spec.variables['color.bg'].value).toBe('#ffffff'); // unused by the landing: the new spec's own value
    expect(spec.variables['space.1'].value).toBe(4); // no conflict: no namespace
    expect(spec.fonts.heading).toBe('Inter Display');
    expect(spec.markdown).toContain('$app.size.<role>');
    expect(spec.markdown).toMatch(/TOKEN PROYEK/);
    expect(spec.markdown).toMatch(/\$color\.void #05060a/); // landing brand colours offered for consistency
  });
  it('is a no-op on an empty project and idempotent once applied', () => {
    expect(brandSafeSpec(dashSpec, { variables: {} }, []).spec).toBe(dashSpec);
    const once = brandSafeSpec(dashSpec, doc, [landing]).spec;
    const doc2 = { variables: { ...doc.variables, ...once.variables } };
    expect(brandSafeSpec(once, doc2, [landing]).spec).toBe(once);
  });
  it('type escalation also raises namespaced size tokens', () => {
    const once = brandSafeSpec(dashSpec, doc, [landing]).spec;
    const n = escalateTypeScale({ ...once, type: { ...once.type, scale: [{ role: 'display', size: 32 }, { role: 'h1', size: 24 }] } });
    expect(n.variables['app.size.h1'].value).toBe(APP_TYPE.h1);
  });
});

describe('app screens are judged and explored as apps, not landing pages', () => {
  it('same keys and weights, app bands', () => {
    const app = criteriaFor('dashboard');
    expect(app.map((c) => [c.key, c.w])).toEqual(CRITERIA.map((c) => [c.key, c.w]));
    expect(app.find((c) => c.key === 'completeness').bands[9]).toMatch(/navigation/);
    expect(criteriaFor('landing')).toBe(CRITERIA);
  });
  it('judge prompt: app rubric, landing anchors only as brand reference (no fixed scores)', () => {
    const anchors = [{ verdict: 'like', title: 'uiso landing', imageNote: 'images 5–7', note: 'n', scores: { first_impression: 9 } }];
    const p = judgePrompt({ brief: 'Dashboard', spec: { surface: 'dashboard' }, anchors, resultNote: 'images 1–4' });
    expect(p).toMatch(/APP SCREEN/);
    expect(p).toMatch(/BRAND\/TASTE ANCHORS/);
    expect(p).not.toMatch(/FIXED reference scores/);
    expect(p).not.toMatch(/complete selling page/);
    const l = judgePrompt({ brief: 'Landing', spec: { surface: 'landing' }, anchors, resultNote: 'images 1–4' });
    expect(l).toMatch(/FIXED reference scores/);
  });
  it('three app layout strategies, app direction/continuation/escalation texts without marketing parts', () => {
    expect(planPrompt({ brief: 'b', surface: 'dashboard' })).toMatch(/APP SCREEN/);
    const d = normalizeDirections({ directions: [{ name: 'Pusat' }] }, 'dashboard');
    expect(d.map((x) => x.key)).toEqual(APP_STRATEGIES.map((s) => s.key));
    expect(directionText(d[0], 0, { first: true, surface: 'dashboard' })).toMatch(/tinggi 1000/);
    expect(directionText(d[0], 0, { first: true, surface: 'dashboard' })).toMatch(/tanpa hero, harga, FAQ/);
    const c = continueText({ frameName: 'Arah A — Pusat', score: 80, pageName: 'uiso — Dashboard (Pusat)' }, '', 'dashboard');
    expect(c).toMatch(/layar aplikasi final/);
    expect(c).not.toMatch(/tabel jejak riset/);
    expect(escalationText('first_impression', null, [70, 71], 'dashboard')).toMatch(/FOKUS LAYAR/);
  });
  it('winner name follows the surface', () => {
    expect(pageNameFor('Dashboard aplikasi uiso (layar utama setelah login)', 'dashboard', 'Pusat Status')).toBe('uiso — Dashboard (Pusat Status)');
    expect(pageNameFor('Landing page untuk uiso, alat desain', 'landing', 'Kanvas')).toBe('uiso — Landing (Kanvas)');
    // "aplikasi web untuk merchant": generic words are skipped, the brand is found (AccessBanx dashboard run named "web — Dashboard")
    const abx = 'Halaman utama Dashboard Merchant AccessBanx (layar Ringkasan setelah login), aplikasi web untuk merchant yang menerima pembayaran QRIS dinamis lewat AccessBanx, payment gateway QRIS di Indonesia.';
    expect(pageNameFor(abx, 'dashboard', 'Peta Aliran Uang')).toBe('AccessBanx — Dashboard (Peta Aliran Uang)');
    expect(pageNameFor('Landing page untuk AccessBanx (PT Accessbanx), payment gateway QRIS', 'landing', 'Kasir')).toBe('AccessBanx — Landing (Kasir)');
  });
});

describe('app type scale: no marketing sizes on an app screen', () => {
  const app = { surface: 'dashboard', markdown: 'x', type: { sizes: [32, 24, 14], display: 32, scale: [{ role: 'display', size: 32 }, { role: 'h1', size: 24 }, { role: 'body', size: 14 }] }, variables: { 'app.size.display': { value: 32 }, 'app.size.h1': { value: 24 } } };
  it('typography escalation on an app raises to the app targets, not 96/56', () => {
    const n = escalateTypeScale(app);
    expect(n.type.scale.find((x) => x.role === 'display').size).toBe(APP_TYPE.display);
    expect(n.variables['app.size.h1'].value).toBe(APP_TYPE.h1);
  });
  it('an app spec escalated to landing sizes is clamped back; tokens follow', () => {
    const bad = { ...escalateTypeScale(app, { display: 96, h1: 56 }), surface: 'dashboard' };
    const c = capAppScale(bad);
    expect(c.type.scale.find((x) => x.role === 'h1').size).toBe(APP_TYPE.h1);
    expect(c.variables['app.size.display'].value).toBe(APP_TYPE.display);
    expect(c.type.sizes).not.toContain(96);
    expect(c.markdown).not.toMatch(/SKALA TIPE DINAIKKAN/);
    expect(capAppScale(c)).toBeNull();
    expect(capAppScale({ ...bad, surface: 'landing' })).toBeNull();
  });
  it('a continued app screen does not adopt marketing headings', () => {
    const frame = { type: 'frame', children: [{ type: 'text', fontSize: 56 }] };
    expect(adoptPageScale(app, { variables: {} }, frame)).toBeNull();
  });
});

describe('narrow taste passes are confirmed before the gate holds', () => {
  it('only a narrow, non-heuristic pass needs confirmation', () => {
    expect(needsConfirm({ score: 80, pass: true })).toBe(true);
    expect(needsConfirm({ score: 85, pass: true })).toBe(false);
    expect(needsConfirm({ score: 79, pass: false })).toBe(false);
    expect(needsConfirm({ score: 80, pass: true, heuristic: true })).toBe(false);
  });
  it('the lower of the two judgments decides', () => {
    const c = confirmTaste({ score: 80, pass: true, criteria: {} }, { score: 79 });
    expect(c.pass).toBe(false);
    expect(c.score).toBe(79);
    expect(c.confirm).toEqual({ first: 80, second: 79 });
    expect(confirmTaste({ score: 81, pass: true }, { score: 82 }).pass).toBe(true);
    expect(confirmTaste({ score: 80, pass: true }, null).score).toBe(80);
    expect(TASTE_MIN).toBe(80);
  });
});

import { emptyGaps } from '../../server/design/critique.js';
describe('dead gaps on app screens', () => {
  const page = { w: 1440, h: 2000 };
  const sidebar = { x: 0, y: 0, w: 240, h: 2000 };
  const box = (x, y, w, h) => ({ x, y, w, h });
  it('finds a gap under a short column even when the next column continues', () => {
    const p = { page, texts: [], buttons: [], boxes: [sidebar, box(240, 0, 640, 800), box(920, 0, 480, 1200), box(240, 1000, 1160, 600), box(20, 40, 200, 40)] };
    const g = emptyGaps(p);
    expect(g).toHaveLength(1);
    expect(g[0]).toMatchObject({ y: 800, h: 200 });
    expect(g[0].x).toBeGreaterThanOrEqual(240);
  });
  it('ignores the empty tail of a full-height sidebar and normal gutters', () => {
    const p = { page, texts: [], buttons: [], boxes: [sidebar, box(20, 40, 200, 40), box(240, 0, 1160, 800), box(240, 848, 1160, 600)] };
    expect(emptyGaps(p)).toEqual([]);
  });
});

describe('owner notes reach every round', () => {
  it('formats notes and puts them first in the continuation', () => {
    expect(ownerNotesText('  ')).toBe('');
    const t = continueFrameText({ id: 'F', name: 'Dash' }, [], '', 'Modul fokus gelap');
    expect(t.startsWith('CATATAN PEMILIK')).toBe(true);
    expect(t).toMatch(/Modul fokus gelap/);
  });
});

describe('keep the best round', () => {
  const R = (score, taste, errors = 0) => ({ score, errors, taste: { score: taste } });
  it('ranks 0 errors first, then taste, then rules', () => {
    expect(betterRound(R(85, 79), R(95, 78))).toBe(true);
    expect(betterRound(R(70, 82, 1), R(85, 78))).toBe(false);
    expect(betterRound(R(90, 79), R(85, 79))).toBe(true);
    expect(betterRound(R(85, 79), R(85, 79))).toBe(false);
  });
  it('restores only when the last round is clearly worse', () => {
    const best = { round: 2, report: R(85, 79) };
    expect(shouldRestore(best, { ...R(85, 74), round: 6 })).toBe(true);
    expect(shouldRestore(best, { ...R(85, 78), round: 6 })).toBe(false);
    expect(shouldRestore(best, { ...R(80, 79, 1), round: 6 })).toBe(true);
    expect(shouldRestore(best, { ...R(85, 79), round: 2 })).toBe(false);
  });
});

describe('owner direction reaches the judge', () => {
  it('judge prompt carries the direction and forbids penalising the choice itself', () => {
    const p = judgePrompt({ brief: 'Dashboard', spec: { surface: 'dashboard' }, direction: 'Panel run gelap bercahaya sebagai fokus' });
    expect(p).toMatch(/OWNER DIRECTION FOR THIS SCREEN/);
    expect(p).toMatch(/Panel run gelap bercahaya/);
    expect(p).toMatch(/Do NOT penalise these choices themselves/);
    expect(judgePrompt({ brief: 'Dashboard', spec: { surface: 'dashboard' } })).not.toMatch(/OWNER DIRECTION/);
  });
});

describe('planPrompt owner direction', () => {
  it('carries the notes for app and landing surfaces, binding for every direction', () => {
    for (const surface of ['dashboard', 'landing']) {
      const p = planPrompt({ brief: 'b', surface, notes: 'satu peta perjalanan' });
      expect(p).toContain('OWNER DIRECTION');
      expect(p).toContain('satu peta perjalanan');
    }
    expect(planPrompt({ brief: 'b', surface: 'dashboard' })).not.toContain('OWNER DIRECTION');
  });
});

describe('directions under owner direction', () => {
  it('replace the fixed dashboard strategies with variations inside the owner direction', () => {
    const notes = 'satu peta perjalanan';
    expect(strategiesFor('dashboard', notes)).toBe(OWNER_STRATEGIES);
    expect(strategiesFor('dashboard')).toBe(APP_STRATEGIES);
    const p = planPrompt({ brief: 'b', surface: 'dashboard', notes });
    expect(p).not.toMatch(/data-dense workspace/);
    expect(p).toMatch(/owner's one main device/);
    const dirs = normalizeDirections({ directions: [{ name: 'Peta' }] }, 'dashboard', notes);
    expect(dirs.map((d) => d.key)).toEqual(OWNER_STRATEGIES.map((s) => s.key));
    const msg = directionText(dirs[0], 0, { first: true, surface: 'dashboard', notes });
    expect(msg).toMatch(/IKUTI CATATAN PEMILIK/);
    expect(msg).not.toMatch(/kepadatan seperti aplikasi nyata/);
    expect(directionText(dirs[0], 0, { surface: 'dashboard' })).toMatch(/kepadatan seperti aplikasi nyata/);
  });
});

describe('planPrompt with long notes', () => {
  it('keeps the direction at the end of 7000+ character notes', () => {
    const notes = 'DATA '.repeat(1500) + 'ARAHAN DESAIN TERBARU: satu peta';
    expect(planPrompt({ brief: 'b', surface: 'dashboard', notes })).toContain('ARAHAN DESAIN TERBARU: satu peta');
  });
});

describe('escalation under owner notes', () => {
  it('changes the main device instead of adding modules, and is unchanged without notes', () => {
    const t = escalationText('imagery', { criteria: { imagery: 6 } }, [66, 66, 65], 'dashboard', 'satu peta perjalanan; hindari banyak kartu');
    expect(t).toMatch(/CATATAN PEMILIK MENANG ATAS ESKALASI/);
    expect(t).toMatch(/menghapus atau melebur/);
    expect(escalationText('imagery', null, [66, 66], 'dashboard')).not.toMatch(/CATATAN PEMILIK/);
  });
});

describe('run-to-run stability', () => {
  const d = (key, name) => ({ key, strategy: key, name, composition: 'c', colorWorld: '', imagery: '', hero: '', next: '', risk: '' });
  const dirs = [d('image', 'Baru A'), d('product', 'Baru B'), d('color', 'Baru C')];
  const ctx = { brief: 'b', surface: 'landing' };
  it('carries a remembered winner only when its finished page scored well', () => {
    let mem = rememberDirection({}, { ...ctx, direction: d('image', 'Senja di Meja'), taste: 80, frameId: 'f1' });
    const r = carryDirection(dirs, mem, ctx);
    expect(r.dirs[0].name).toBe('Senja di Meja');
    expect(r.dirs[0].carried.taste).toBe(80);
    expect(r.dirs.slice(1).map((x) => x.name)).toEqual(['Baru B', 'Baru C']); // the other two stay new
    mem = rememberDirection({}, { ...ctx, direction: d('image', 'Lemah'), taste: 70, frameId: 'f2' });
    expect(carryDirection(dirs, mem, ctx).carried).toBeNull();
  });
  it('keeps the best per brief and does not mix briefs or owner notes', () => {
    let mem = rememberDirection({}, { ...ctx, direction: d('product', 'Kanvas'), taste: 79, frameId: 'a' });
    mem = rememberDirection(mem, { ...ctx, direction: d('image', 'Senja'), taste: 82, frameId: 'b' });
    const r = carryDirection(dirs, mem, ctx);
    expect(r.carried.direction.name).toBe('Senja');
    expect(carryDirection(dirs, mem, { brief: 'lain', surface: 'landing' }).carried).toBeNull();
    expect(carryDirection(dirs, mem, { ...ctx, notes: 'arahan baru' }).carried).toBeNull();
  });
  it('re-judges the top two only when they are within the close-call margin', () => {
    expect(closeCall([{ score: 77 }, { score: 75 }, { score: 68 }]).map((x) => x.score)).toEqual([77, 75]);
    expect(closeCall([{ score: 77 }, { score: 72 }])).toEqual([]);
  });
});
