// Design engine HTTP API.
//   GET  /api/design                 state (refs, selected, spec, settings, critiques, runs)
//   POST /api/design/refs            { url, mobile, name, note }   capture + measure a reference
//   DELETE /api/design/refs/:id
//   POST /api/design/select          { ids }
//   POST /api/design/settings        { surface, theme, brand:{accent,heading,body}, maxRounds }
//   GET  /api/design/looks           font pairings + colour worlds; POST /api/design/look { pair, world }
//   POST /api/design/spec            extract the spec from the selected references
//   POST /api/design/apply-tokens    write the spec's variables into the document (one undoable transaction)
//   POST /api/design/critique        { topId }  automatic critique of one screen
//   GET  /api/design/ref-file/:id/:file   reference screenshots
import path from 'node:path';
import fs from 'node:fs';
import { DesignEngine } from './engine.js';
import * as D from '../../shared/doc.js';
import { makeLlm } from './llm.js';
import { brandSafeSpec } from './brand.js';
import { FONT_PAIRS, COLOR_WORLDS } from './looks.js';

export function mountDesignEngine(app, { session, store, projectsDir, broadcast, mutate, baseUrl, provider }) {
  const engine = new DesignEngine({ dir: path.join(projectsDir, '.design'), broadcast, log: (m) => console.log('  ' + m) });
  session.designEngine = engine;
  // model calls follow the active provider (decided at start); mock mode researches the local demo pages
  engine.setProvider = (p) => {
    engine.llm = makeLlm(p);
    // mock mode: local demo pages; app briefs also get a live app screen and a help article with a screenshot
    engine.mockCandidates = engine.llm
      ? null
      : (cls) =>
          [...(cls && (cls.screenType === 'dashboard' || cls.screenType === 'app') ? [['ref-app', 'demo'], ['ref-help', 'help']] : []), ['ref-saas', 'marketing'], ['halaman-lama', 'marketing'], ['ref-translucent', 'marketing']].map(([f, kind]) => ({ url: `${baseUrl}/demo/${f}.html`, name: f, source: 'demo lokal', kind, why: 'kandidat contoh (mode mock)' }));
  };
  if (provider) engine.setProvider(provider);
  const wrap = (fn) => async (req, res) => {
    try {
      res.json({ ok: true, ...(await fn(req)) });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  };
  app.get('/api/design', (_req, res) => res.json(engine.publicState()));
  app.post('/api/design/refs', wrap(async (req) => {
    const { url, mobile = false, name = '', note = '' } = req.body || {};
    if (!url) throw new Error('Isi URL referensi.');
    const ref = await engine.addReference({ url: String(url).trim(), mobile: !!mobile, name, note });
    return { ref };
  }));
  app.delete('/api/design/refs/:id', wrap(async (req) => engine.removeReference(req.params.id) || {}));
  app.post('/api/design/select', wrap(async (req) => engine.select(req.body?.ids || []) || {}));
  app.post('/api/design/research', wrap(async (req) => {
    const { brief = '', force = false, candidates = null } = req.body || {};
    // injected candidates (no web search) are a test hook only
    const injected = process.env.MINI_PEN_TEST_HOOKS === '1' && Array.isArray(candidates) ? candidates : null;
    return { research: await engine.research(brief, { force: !!force, candidates: injected }) };
  }));
  app.post('/api/design/research/choose', wrap(async (req) => engine.chooseRole(req.body?.role, req.body?.id) || {}));
  app.post('/api/design/pin', wrap(async (req) => engine.pin(req.body?.id, !!req.body?.on) || {}));
  app.post('/api/design/settings', wrap(async (req) => engine.settings(req.body || {}) || {}));
  // taste engine: the library, and the owner's override of the chosen look ({pair, world}; both empty clears it)
  app.get('/api/design/looks', (_req, res) => res.json({ pairs: FONT_PAIRS, worlds: COLOR_WORLDS, look: engine.s.look || null }));
  app.post('/api/design/look', wrap(async (req) => {
    const look = engine.setLook(req.body || {});
    engine.emit();
    return { look };
  }));
  app.post('/api/design/spec', wrap(async () => ({ spec: engine.buildSpec() })));
  app.post('/api/design/apply-tokens', wrap(async () => {
    const spec = engine.s.spec;
    if (!spec) throw new Error('Belum ada spesifikasi.');
    const safe = brandSafeSpec(spec, store.doc, store.doc.children.filter((t) => t.type === 'frame' && t.role !== 'reference' && !t.reusable));
    if (safe.spec !== spec) {
      engine.s.spec = safe.spec;
      engine.save();
    }
    await mutate('Design engine: terapkan token', (d) => D.setVariables(d, safe.spec.variables));
    return { count: Object.keys(safe.spec.variables).length, inherited: safe.inherited, namespaced: safe.namespaced };
  }));
  app.post('/api/design/critique', wrap(async (req) => {
    const topId = req.body?.topId;
    const report = await engine.critique(store.doc, topId, { round: req.body?.round || (engine.s.critiques[topId]?.round || 0) + 1, judge: !!req.body?.judge });
    return { report };
  }));
  // owner's taste library: { kind, verdict: like|dislike, note, title, frameId | refId | asset }
  app.post('/api/design/taste', wrap(async (req) => ({ item: await engine.addTaste({ ...(req.body || {}), doc: store.doc }) })));
  app.post('/api/design/taste/:id/scores', wrap(async (req) => {
    const item = engine.taste.setScores(req.params.id, req.body?.scores || {});
    engine.emit();
    return { item };
  }));
  // judge one image (an asset or an export) with the visual judge; samples / legacy / cache for the stability test
  app.post('/api/design/judge-image', wrap(async (req) => {
    const b = req.body || {};
    const name = path.basename(String(b.asset || ''));
    const f = [engine.assetsDir, path.join(engine.assetsDir || '', '..', 'exports')].map((d) => d && path.join(d, name)).find((x) => x && fs.existsSync(x));
    if (!name || !f) throw new Error('Gambar tidak ditemukan di projects/assets atau projects/exports');
    const src = `data:image/${f.endsWith('.png') ? 'png' : 'jpeg'};base64,${fs.readFileSync(f).toString('base64')}`;
    const t0 = Date.now();
    const judge = await engine.judgeImage(src, { samples: Math.max(1, Math.min(7, Number(b.samples) || 3)), legacy: !!b.legacy, useCache: b.cache !== false, direction: b.frameId ? engine.ownerNotes(String(b.frameId)) : '' });
    return { judge, ms: Date.now() - t0 };
  }));
  app.delete('/api/design/taste/:id', wrap(async (req) => engine.removeTaste(req.params.id) || {}));
  app.get('/api/design/taste-file/:file', (req, res) => {
    const f = engine.taste.imagePath(req.params.file);
    if (!f) return res.status(404).end();
    res.sendFile(f);
  });
  app.get('/api/design/ref-file/:id/:file', (req, res) => {
    const f = path.join(engine.refsDir, path.basename(req.params.id), path.basename(req.params.file));
    if (!fs.existsSync(f)) return res.status(404).end();
    res.sendFile(f);
  });
  return engine;
}
