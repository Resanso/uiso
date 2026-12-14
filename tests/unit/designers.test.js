import { describe, it, expect } from 'vitest';
import { loadDesigners, screensFor, scoreDesigners, choosePanel, resolvePicks, designerSpecText, designerSpec, designerJudgePrompt, normalizeDesignerVerdict, rubricScore, runDesignerPanel, designerPanelText, designerHints } from '../../server/design/designers.js';
import { withDesigners } from '../../server/design/spec.js';
import { scoreLooks } from '../../server/design/looks.js';
import { critiqueText } from '../../server/design/critique.js';

const UISO = 'Landing page untuk uiso, alat desain UI berbasis AI yang meriset UI nyata dulu sebelum mendesain, supaya hasilnya tidak generik. Kanvas ala Figma, desain langsung dibuat Claude di kanvas, ekspor HTML/Tailwind. Target: developer dan founder yang butuh UI premium tanpa desainer.';
const CLS = { productType: 'AI UI design tool', screenType: 'landing', audience: 'developers and founders', tone: 'premium, confident, technical', searchTerms: ['AI design tool landing', 'dev tools landing'] };

describe('designer profiles', () => {
  it('loads verified profiles only, every full profile has a judge with weights summing to 1', () => {
    const d = loadDesigners();
    expect(d.people.length).toBe(18);
    expect(d.people.map((p) => p.id)).not.toContain('ryo-lu');
    expect(d.roster.skipped).toEqual(['joey-banks', 'jordan-singer', 'ryo-lu']);
    const full = d.people.filter((p) => p.depth === 'full');
    expect(full.length).toBe(10);
    for (const p of full) {
      const j = d.profiles[p.id].judge;
      for (const r of [j.ui, j.ux]) expect(r.criteria.reduce((s, c) => s + c.weight, 0)).toBeCloseTo(1, 5);
      expect(j.persona).toMatch(/not .* speak|not [A-Z]/);
    }
  });

  it('screen types come from the class and the brief words', () => {
    expect(screensFor(UISO, CLS)).toEqual(['landing']);
    expect(screensFor('Halaman pendaftaran dengan formulir dan animasi halus di HP', { screenType: 'app' })).toEqual(expect.arrayContaining(['app', 'mobile', 'motion', 'forms']));
  });

  it('scores the uiso landing with the roster formula: landing designers on top, light profiles discounted', () => {
    const s = scoreDesigners({ brief: UISO, cls: CLS });
    const top = s.slice(0, 4).map((d) => d.id);
    expect(top).toEqual(expect.arrayContaining(['paco-coursey', 'jakub-krehel']));
    const paco = s.find((d) => d.id === 'paco-coursey');
    expect(paco.why).toMatch(/landing 0.9/);
    expect(paco.product).toContain('dev tools');
    const adam = s.find((d) => d.id === 'adam-wathan');
    expect(adam.depth).toBe('light');
    expect(adam.score).toBeLessThan(0.6 * 1.0 + 0.01);
  });

  it('panel: 3 full judges, model preference kept, UX judge forced for forms, motion judge for motion', () => {
    const s = scoreDesigners({ brief: UISO, cls: CLS });
    const p = choosePanel(s, { prefer: ['steve-schoger', 'not-a-designer'] });
    expect(p).toHaveLength(3);
    expect(p[0].id).toBe('steve-schoger');
    expect(p.every((d) => d.depth === 'full')).toBe(true);
    const forms = scoreDesigners({ brief: 'Landing dengan formulir pendaftaran', cls: { screenType: 'landing' } });
    expect(choosePanel(forms).map((d) => d.id)).toContain('luke-wroblewski');
    const motion = scoreDesigners({ brief: 'Landing dashboard dengan animasi', cls: { screenType: 'dashboard' } });
    expect(choosePanel(motion).some((d) => ['emil-kowalski', 'rauno-freiberg'].includes(d.id))).toBe(true);
  });

  it('resolves picks with the model reason, else the matched tags', () => {
    const s = scoreDesigners({ brief: UISO, cls: CLS });
    const withModel = resolvePicks(s, { picks: [{ id: 'karri-saarinen', why: 'Produk sebagai hero untuk developer.' }] });
    expect(withModel[0]).toMatchObject({ id: 'karri-saarinen', by: 'model', why: 'Produk sebagai hero untuk developer.' });
    expect(withModel).toHaveLength(3);
    const noModel = resolvePicks(s, null);
    expect(noModel[0].by).toBe('skor');
    expect(noModel[0].why).toMatch(/^Cocok: landing/);
  });

  it('spec block: framed as principles from public work, colour rules left out under a look, rule ids kept', () => {
    const picks = resolvePicks(scoreDesigners({ brief: UISO, cls: CLS }), { picks: [{ id: 'paco-coursey', why: 'x' }] });
    const t = designerSpecText(picks, { look: true });
    expect(t).toMatch(/ditarik dari karya publik/);
    expect(t).toMatch(/LOOK dan KOMPOSISI PER SECTION menang/);
    expect(t).toMatch(/\[pc-/);
    expect(t).not.toMatch(/, color\]/);
    const spec = designerSpec(picks, { look: true });
    expect(spec.picks[0].rules.length).toBeGreaterThan(0);
    expect(spec.picks[0].sources[0].url).toMatch(/^https?:/);
    const base = { surface: 'landing', theme: 'dark', sources: [], markdown: '' };
    // withDesigners regenerates markdown from the spec; use a real spec shape via a light stub check
    expect(typeof withDesigners).toBe('function');
    expect(withDesigners(null, picks)).toBe(null);
    expect(withDesigners(base, [])).toBe(base);
  });

  it('look scorer: a picked profile nudges its suggested pairing', () => {
    const picks = [{ id: 'paco-coursey', name: 'Paco Coursey' }];
    const h = designerHints(picks);
    expect(h.pairs['newsreader-geist']).toEqual(['Paco Coursey']);
    const a = scoreLooks({ cls: CLS, brief: UISO, surface: 'landing' }).pairs.find((p) => p.id === 'newsreader-geist');
    const b = scoreLooks({ cls: CLS, brief: UISO, surface: 'landing', hints: h }).pairs.find((p) => p.id === 'newsreader-geist');
    expect(b.score).toBe(a.score + 6);
    expect(b.why).toMatch(/disarankan prinsip Paco Coursey/);
  });
});

describe('designer judge panel', () => {
  const prof = loadDesigners().profiles['paco-coursey'];
  it('prompt carries the persona (not the person), both rubrics and the null rule for unseen criteria', () => {
    const p = designerJudgePrompt(prof, { brief: UISO, resultNote: 'images 1–3' });
    expect(p).toMatch(/You are a panel judge applying principles drawn from Paco Coursey/);
    expect(p).toMatch(/UI RUBRIC/);
    expect(p).toMatch(/UX RUBRIC/);
    expect(p).toMatch(/score such criteria null/);
    expect(p).toMatch(/"speed":\{"score"/);
  });

  it('weighted score renormalises over visible criteria', () => {
    const r = rubricScore(prof.judge.ux, { speed: { score: null }, keyboard: null, a11y: { score: 8 }, content: { score: 6 } });
    expect(r.coverage).toBeCloseTo(0.4, 5);
    expect(r.score).toBeCloseTo((8 * 0.25 + 6 * 0.15) / 0.4, 1);
  });

  it('normalises a verdict with the weakest fixes, and the panel averages judges', async () => {
    const reply = { ui: { type: { score: 8 }, simplicity: { score: 5, flag: 'dekorasi', fix: 'Hapus pita kedua' }, mono: { score: 6, fix: 'Kurangi oranye' }, dark: { score: null } }, ux: { speed: { score: null }, keyboard: { score: null }, a11y: { score: 7 }, content: { score: 9 } }, verdict: 'Rapi.' };
    const v = normalizeDesignerVerdict(prof, reply);
    expect(v.ui.score).toBeCloseTo((8 * 0.3 + 5 * 0.25 + 6 * 0.2) / 0.75, 1);
    expect(v.fixes[0]).toMatchObject({ score: 5, fix: 'Hapus pita kedua' });
    expect(normalizeDesignerVerdict(prof, { ui: {}, ux: {} })).toBe(null);
    let calls = 0;
    const call = async () => {
      calls++;
      return JSON.stringify(reply);
    };
    const picks = [{ id: 'paco-coursey' }, { id: 'steve-schoger' }];
    const panel = await runDesignerPanel({ call, picks, images: ['aaa'], brief: 'b' });
    expect(panel.judges.length).toBeGreaterThanOrEqual(1);
    expect(panel.advisory).toBe(true);
    const again = await runDesignerPanel({ call, picks, images: ['aaa'], brief: 'b' });
    expect(again.judges[0].cached).toBe(true);
    expect(calls).toBe(3); // Paco from cache; Steve (unreadable for his rubric) is asked again
    const text = designerPanelText(panel);
    expect(text).toMatch(/PANEL DESAINER \(prinsip dari karya publik; saran, bukan gerbang\)/);
    expect(text).toMatch(/Prinsip Paco Coursey/);
    expect(critiqueText({ name: 'x', round: 1, score: 90, pass: true, checks: [], designerPanel: panel })).toMatch(/PANEL DESAINER/);
  });
});

import { judgePrompt } from '../../server/design/judge.js';
import { DesignEngine } from '../../server/design/engine.js';
import os from 'node:os';
import fsx from 'node:fs';
import pathx from 'node:path';

describe('judge context for composed screens and fresh-run notes', () => {
  it('reference moves are mood, not required, once a section composition exists', () => {
    const spec = { surface: 'app', signature: { moves: [{ move: 'zigzag path of nodes' }] } };
    expect(judgePrompt({ spec })).toMatch(/REQUIRED SIGNATURE MOVES/);
    const p = judgePrompt({ spec: { ...spec, composition: { sections: [] } } });
    expect(p).toMatch(/REFERENCE MOOD \(context only, NOT required/);
    expect(p).not.toMatch(/REQUIRED SIGNATURE MOVES/);
  });
  it('a fresh run\'s notes reach the judge for every screen it draws; per-screen notes still win', () => {
    const dir = fsx.mkdtempSync(pathx.join(os.tmpdir(), 'de-notes-'));
    const de = new DesignEngine({ dir });
    de.s.research = { brief: 'B' };
    expect(de.ownerNotes('x')).toBe('');
    de.setRunNotes('aset wajib: logo asli');
    expect(de.ownerNotes('any-frame')).toBe('aset wajib: logo asli');
    de.setOwnerNotes('f1', 'arah khusus');
    expect(de.ownerNotes('f1')).toBe('arah khusus');
    de.s.research = { brief: 'brief lain' };
    expect(de.ownerNotes('any-frame')).toBe('');
    de.setRunNotes('');
    expect(de.s.runNotes).toBe(null);
  });
});
