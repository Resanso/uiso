// Design engine (reference-first): references → measured spec → strict tokens/rules → build → automatic
// critique → revise until pass. State lives in <projects>/.design/state.json (atomic writes).
import fs from 'node:fs';
import path from 'node:path';
import { writeAtomic } from '../docstore.js';
import { captureReference } from './research.js';
import { buildSpec, applyLook, mapFont, SPEC_VERSION } from './spec.js';
import { sectionPlanPrompt, normalizePlan, sectionResearchPrompt, normalizeSectionResearch, choosePrompt, tableText, resolveComposition, compositionStats, DEFAULT_PLAN } from './sections.js';
import { withComposition, withDesigners } from './spec.js';
import { scoreLooks, lookShortlistText, lookPickPrompt, resolveLook, FONT_PAIRS, COLOR_WORLDS } from './looks.js';
import { critique, critiqueText } from './critique.js';
import { probeDoc, measure, sliceImage } from '../layout.js';
import { topLevelOf } from '../../shared/doc.js';
import { RULES_TEXT } from './rules.js';
import { namedProducts, mergeNames, namedStrategy, markNamed, referenceNames } from './discover.js';
import { brandFromBrief, effectiveBrand } from './brand.js';
import { signaturePrompt, normalizeSignature, classifyPrompt, strategyPrompt, strategiesForCls, mergeCandidates, postQuality, poolStats, QUALITY, rankPrompt, parseJson, categoryKey, cleanCandidates, heuristicScore, combineScore, selectReferences, rolesText, metricsLine, ROLES, isAppBrief, uiClass, appAdjust, KIND_LABEL_ID } from './discover.js';
import { normalizeStructure, structureText } from './structure.js';
import { RESEARCH_MODELS } from './llm.js';
import { TasteLibrary } from './taste.js';
import { screenshot } from '../layout.js';
import { judgePrompt, legacyJudgePrompt, parseJudge, heuristicJudge, runJudge, anchorScores, needsConfirm, confirmTaste, SAMPLES as JUDGE_SAMPLES } from './judge.js';
/** Full-page judge coverage: long landing pages (FAQ, closing CTA, footer) must reach the judge. */
export const JUDGE_MAX_PX = 20000;
export const JUDGE_MAX_SLICES = 9;
import { photosInDoc } from './assets.js';
import { scoreDesigners, pickPrompt, resolvePicks, designerHints, designerSpec, runDesignerPanel, loadDesigners } from './designers.js';
import { planPrompt, normalizeDirections, fallbackDirections, DIRECTION_CRITERIA, clampNotes, carryDirection, rememberDirection } from './explore.js';

// research made by an older pipeline (no app-UI classification / structure) is redone, never reused
export const CACHE_VERSION = 4;
const CACHE_DAYS = 14;
// brief → screen type without a model (mock mode, or when the classifier fails)
export function heuristicClassify(brief) {
  const b = String(brief).toLowerCase();
  const screenType = /dashboard|admin|panel|backoffice|back-office|analitik|analytics/.test(b) ? 'dashboard' : /aplikasi|app\b|layar|screen|halaman (akun|profil|pengaturan)/.test(b) && !/landing/.test(b) ? 'app' : 'landing';
  const productType = b.replace(/landing page|dashboard|admin|untuk|halaman|aplikasi/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').trim().split(/\s+/).slice(0, 3).join(' ') || 'produk';
  return { productType, screenType, audience: 'umum', tone: 'jelas dan tenang', searchTerms: [productType] };
}
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}

/** Version of how the owner direction reaches the section plan (2: the full notes, no longer cut at 6000 characters). */
export const DIRECTION_V = 2;

export class DesignEngine {
  constructor({ dir, broadcast = () => {}, log = () => {} }) {
    this.dir = dir;
    this.refsDir = path.join(dir, 'refs');
    this.file = path.join(dir, 'state.json');
    this.broadcast = broadcast;
    this.log = log;
    this.busy = null;
    this.cacheDir = path.join(dir, 'research-cache');
    this.taste = new TasteLibrary(dir);
    this.assetsDir = path.join(dir, '..', 'assets');
    this.llm = null; // set by the server: one-shot model calls (classify / web search / rank), null in mock mode
    this.mockCandidates = null; // mock/test: (cls) => [{url,name,source,why}]
    this.s = { refs: [], selected: [], spec: null, settings: { surface: 'landing', theme: 'auto', mode: 'inspire', research: 'auto', brand: {}, maxRounds: 3 }, critiques: {}, runs: [], research: null, pinned: [] };
    try {
      if (fs.existsSync(this.file)) this.s = { ...this.s, ...JSON.parse(fs.readFileSync(this.file, 'utf8')) };
    } catch (e) {
      this.log('state design engine rusak, mulai kosong: ' + e.message);
    }
  }
  save() {
    // a critique can come before any reference was captured: the folder may not exist yet
    fs.mkdirSync(this.dir, { recursive: true });
    writeAtomic(this.file, JSON.stringify(this.s));
  }
  publicState() {
    const { refs, selected, spec, settings, critiques, runs, research, pinned } = this.s;
    return { refs, selected, spec, settings, critiques, runs: runs.slice(-10), busy: this.busy, research, pinned: pinned || [], taste: this.taste.list(), directions: this.s.directions || null, look: this.s.look || null, composition: this.s.composition ? { ...this.s.composition, research: undefined } : null, designers: this.s.designers || null, briefBrand: this.s.briefBrand || null };
  }
  emit(extra = {}) {
    this.broadcast({ type: 'design', state: this.publicState(), ...extra });
  }
  status(text) {
    this.broadcast({ type: 'design-status', text });
  }

  // ---------- taste library ----------
  /** Mark a design (frame of `doc`), a reference, or an image in projects/assets as liked/disliked. */
  async addTaste({ kind, verdict, note, title = '', frameId = null, refId = null, asset = null, doc = null, tags = [], scores = null }) {
    let src = null;
    let source = null;
    if (frameId && doc) {
      const top = topLevelOf(doc, frameId);
      if (!top) throw new Error('Layar tidak ditemukan');
      const [shot] = await screenshot(doc, [frameId], { theme: top.theme || 'light', maxPx: 9000 });
      src = `data:image/png;base64,${shot.png.toString('base64')}`;
      source = { frame: top.id, name: top.name };
      title ||= top.name;
      kind ||= frameId === top.id ? 'design' : 'section';
    } else if (refId) {
      const ref = this.s.refs.find((r) => r.id === refId);
      if (!ref) throw new Error('Referensi tidak ditemukan');
      const f = ['full.png', 'view.jpg'].map((x) => path.join(this.refsDir, ref.id, x)).find((x) => fs.existsSync(x));
      if (f) src = `data:image/${f.endsWith('.png') ? 'png' : 'jpeg'};base64,${fs.readFileSync(f).toString('base64')}`;
      source = { ref: ref.id, url: ref.url, name: ref.name };
      title ||= ref.name;
      kind ||= 'reference';
    } else if (asset) {
      const f = path.join(this.assetsDir, path.basename(String(asset)));
      if (!fs.existsSync(f)) throw new Error(`Aset ${asset} tidak ada di projects/assets`);
      src = `data:image/${f.endsWith('.png') ? 'png' : 'jpeg'};base64,${fs.readFileSync(f).toString('base64')}`;
      source = { asset: path.basename(f) };
    }
    const images = src ? (await sliceImage(src, { targetWidth: 720, sliceHeight: 2600, maxSlices: 3 })).slices : [];
    const item = this.taste.add({ kind, verdict, note, title, tags, brief: this.s.research?.brief || '', source, images, scores });
    this.emit();
    return item;
  }
  removeTaste(id) {
    this.taste.remove(id);
    this.emit();
  }

  // ---------- research ----------
  async addReference({ url, mobile = false, name = '', note = '' }) {
    if (this.busy) throw new Error(`Masih ${this.busy}.`);
    this.busy = 'menangkap referensi';
    this.emit();
    try {
      const ref = await captureReference(url, { dir: this.refsDir, mobile, name, note, onStatus: (t) => this.status(t) });
      this.s.refs = this.s.refs.filter((r) => r.id !== ref.id).concat(ref);
      if (!this.s.selected.includes(ref.id)) this.s.selected.push(ref.id);
      this.save();
      return ref;
    } finally {
      this.busy = null;
      this.emit();
    }
  }
  removeReference(id) {
    this.s.refs = this.s.refs.filter((r) => r.id !== id);
    this.s.selected = this.s.selected.filter((x) => x !== id);
    fs.rmSync(path.join(this.refsDir, path.basename(id)), { recursive: true, force: true });
    this.save();
    this.emit();
  }
  select(ids) {
    const known = new Set(this.s.refs.map((r) => r.id));
    this.s.selected = ids.filter((id) => known.has(id));
    this.save();
    this.emit();
  }
  settings(patch) {
    this.s.settings = { ...this.s.settings, ...patch, brand: { ...this.s.settings.brand, ...(patch.brand || {}) } };
    // a brand font / accent binds at once: the spec is rebuilt with it
    if (patch.brand && this.s.spec && this.s.selected.length) {
      try {
        this.buildSpec();
      } catch {}
    }
    this.save();
    this.emit();
  }

  // ---------- automatic research ----------
  readCache(key) {
    try {
      const c = JSON.parse(fs.readFileSync(path.join(this.cacheDir, key + '.json'), 'utf8'));
      if (Date.now() - Date.parse(c.at) > CACHE_DAYS * 864e5) return null;
      // research made before app-UI classification and structure extraction is not reused
      if ((c.v || 1) < CACHE_VERSION) return null;
      // every usable candidate must still have its captured reference
      if (!c.candidates.filter((x) => x.status === 'ok').every((x) => this.s.refs.some((r) => r.id === x.refId))) return null;
      return c;
    } catch {
      return null;
    }
  }
  writeCache(key, data) {
    fs.mkdirSync(this.cacheDir, { recursive: true });
    writeAtomic(path.join(this.cacheDir, key + '.json'), JSON.stringify(data));
  }

  /**
   * Brief → category → candidate real UIs → capture + measure → rank → chosen references with roles → spec.
   * onStep(text) mirrors progress into the chat log. candidates (test hook) replaces web discovery.
   */
  async research(brief, { force = false, onStep = () => {}, candidates = null, signal } = {}) {
    if (!String(brief || '').trim()) throw new Error('Tulis brief dulu; riset otomatis berangkat dari brief.');
    if (this.busy) throw new Error(`Masih ${this.busy}.`);
    this.busy = 'riset referensi';
    const t0 = Date.now();
    const prevForced = {};
    this.s.look = null; // a new brief chooses its own look
    this.s.composition = null; // …and its own section/component composition
    this.s.designers = null; // …and its own designer picks
    this.s.briefBrand = brandFromBrief(brief); // fonts / action colour the brief states bind like brand settings
    const R = (this.s.research = { v: CACHE_VERSION, brief: String(brief).trim(), at: new Date().toISOString(), status: 'berjalan', steps: [], queries: [], candidates: [], chosen: null, forced: prevForced, cost: { usd: 0, searches: 0, calls: 0 }, cached: false });
    const step = (text) => {
      R.steps.push({ ms: Date.now() - t0, text });
      this.status(text);
      onStep(text);
      this.emit();
    };
    const call = async (opts) => {
      const r = await this.llm({
        ...opts,
        signal,
        onTool: (t) => {
          R.queries.push({ ms: Date.now() - t0, ...t });
          if (R.queries.length > 40) R.queries.shift();
          this.emit();
        },
      });
      R.cost.usd += r.cost || 0;
      R.cost.searches += r.searches || 0;
      R.cost.calls += 1;
      return r;
    };
    try {
      // 1. classify
      let cls = null;
      if (this.llm) {
        step('Riset: membaca brief (jenis produk, jenis layar, pengguna)…');
        try {
          cls = parseJson((await call({ prompt: classifyPrompt(brief), model: RESEARCH_MODELS.fast, maxTurns: 1 })).text);
        } catch (e) {
          step('Klasifikasi model gagal, memakai klasifikasi sederhana: ' + e.message);
        }
      }
      if (!cls?.productType) cls = heuristicClassify(brief);
      if (!['landing', 'dashboard', 'app'].includes(cls.screenType)) cls.screenType = 'landing';
      R.cls = cls;
      R.category = categoryKey(cls);
      const app = isAppBrief(cls);
      step(`Kategori: ${cls.productType} · layar ${cls.screenType} · ${cls.audience}`);
      // products the brief names (model + list heuristic): searched directly, preferred as stage-1 similar products
      R.named = mergeNames(referenceNames(brief, Array.isArray(cls.namedProducts) ? cls.namedProducts.map(String) : []), namedProducts(brief)).slice(0, 24);
      const bb = this.s.briefBrand || {};
      if (Object.keys(bb).length) step(`Brand dari brief (mengikat, pengaturan pemilik tetap menang): ${[bb.heading ? `font ${bb.heading}` : '', bb.mono ? `mono ${bb.mono}` : '', bb.accent ? `aksi ${bb.accent}` : ''].filter(Boolean).join(', ')}.`);
      if (R.named.length) step(`Produk yang disebut di brief (${R.named.length}): ${R.named.join(', ')}. Dicari langsung dan didahulukan sebagai produk mirip (tahap 1).`);
      // 2. cache or discover + capture + rank
      let cached = force || candidates ? null : this.readCache(R.category);
      // the brief names products the stored research never looked at: research again (they must be included)
      if (cached && R.named.length && !markNamed(cached.candidates || [], R.named).some((c) => c.named)) {
        step('Riset tersimpan untuk kategori ini tidak memuat produk yang disebut di brief: riset ulang.');
        cached = null;
      }
      if (cached) {
        R.candidates = cached.candidates;
        R.rejected = cached.rejected || [];
        R.pool = cached.pool || poolStats(R.candidates, R.rejected);
        R.cached = true;
        step(`Memakai riset tersimpan untuk kategori ini (${new Date(cached.at).toLocaleDateString('id-ID')}, ${cached.candidates.filter((c) => c.status === 'ok').length} referensi terukur).`);
      } else {
        // capture + measure + rank one batch of candidates (first pass, then an optional second pass)
        const evaluate = async (list) => {
          await pool(list, 4, async (c) => {
            if (signal?.aborted) return;
            c.status = 'menangkap';
            this.emit();
            try {
              const ref = await captureReference(c.url, { dir: this.refsDir, name: c.name, note: `riset otomatis: ${c.why}`, uiImage: app ? c.image : null });
              if (ref.login) throw Object.assign(new Error('halaman meminta login'), { skip: true });
              if ((ref.metrics?.a11y?.texts || 0) < 12) throw Object.assign(new Error('konten terlalu sedikit (diblokir atau dirender lewat JS yang tidak jalan)'), { skip: true });
              ref.auto = true;
              ref.source = c.source;
              this.s.refs = this.s.refs.filter((r) => r.id !== ref.id).concat(ref);
              c.refId = ref.id;
              const h = heuristicScore(ref.metrics, cls);
              Object.assign(c, { status: 'ok', heur: h.score, parts: h.parts, total: h.score, metricsLine: metricsLine(ref.metrics) });
            } catch (e) {
              c.status = e.skip || /robots/.test(e.message) ? 'dilewati' : 'gagal';
              c.note = String(e.message).slice(0, 160);
            }
            this.emit();
          });
          const ok = list.filter((c) => c.status === 'ok');
          if (!ok.length) return;
          if (this.llm) {
            step(app ? `Menilai ${ok.length} kandidat: UI aplikasi nyata atau pemasaran, kecocokan dengan brief, dan struktur layarnya…` : `Menilai ${ok.length} kandidat terhadap brief dan kualitas non-generik…`);
            // ranked in batches of 8 (a pool of 16 candidates with page + UI crops is too many images for one call)
            const batches = [];
            for (let i = 0; i < ok.length; i += 8) batches.push(ok.slice(i, i + 8));
            await Promise.all(
              batches.map(async (batch) => {
                const images = [];
                for (const c of batch) {
                  const f = path.join(this.refsDir, c.refId, 'view.jpg');
                  const r = await sliceImage(`data:image/jpeg;base64,${fs.readFileSync(f).toString('base64')}`, { targetWidth: 640, sliceHeight: 960, maxSlices: 1 });
                  images.push(r.slices[0]);
                  c.imageNote = `gambar ${images.length} = halaman`;
                  const u = path.join(this.refsDir, c.refId, 'ui.jpg');
                  if (app && fs.existsSync(u)) {
                    const ru = await sliceImage(`data:image/jpeg;base64,${fs.readFileSync(u).toString('base64')}`, { targetWidth: 960, sliceHeight: 1400, maxSlices: 1 });
                    images.push(ru.slices[0]);
                    c.imageNote += `, gambar ${images.length} = crop UI (screenshot terbesar di halaman)`;
                  }
                }
                try {
                  const r = await call({ prompt: rankPrompt(cls, brief, batch, this.taste.text(brief)) + '\nGambar dilampirkan berurutan sesuai catatan "gambar N" tiap kandidat.', images, model: RESEARCH_MODELS.judge, maxTurns: 1 });
                  const scores = parseJson(r.text)?.scores || [];
                  batch.forEach((c, i) => {
                    c.llm = scores.find((x) => Number(x.i) === i + 1) || null;
                  });
                } catch (e) {
                  step('Penilaian model gagal, memakai skor terukur saja: ' + e.message);
                }
              }),
            );
          }
          for (const c of ok) {
            const t = combineScore(c.llm, c.heur);
            const ref = this.s.refs.find((r) => r.id === c.refId);
            // app UI vs marketing, and the arrangement of the app screen it shows
            // app UI vs marketing only means something for app/dashboard briefs; a landing brief studies pages
            const uc = app ? uiClass(c, ref) : { ui: null, where: 'page', by: null };
            Object.assign(c, { ui: uc.ui, uiWhere: uc.where, uiBy: uc.by, notes: c.llm?.notes || '' });
            const vision = uc.ui === 'app' && uc.where === 'image' && c.llm?.structure ? normalizeStructure({ ...c.llm.structure, screen: 'app' }) : null;
            // a screenshot on a help page: the DOM describes the article around it, so without the model's
            // reading of the screenshot its structure is unknown
            const st = vision || (uc.where === 'image' ? null : normalizeStructure(ref?.metrics?.structure));
            const stSource = vision ? 'vision' : st ? 'dom' : 'none';
            if (ref) {
              ref.structure = st;
              ref.structureSource = stSource;
              ref.ui = uc.ui;
              ref.uiWhere = uc.where;
            }
            c.structure = st;
            c.structureSource = stSource;
            c.structureText = st ? structureText(st) : '';
            c.thumb = uc.where === 'image' && ref?.files?.ui ? 'ui.jpg' : 'view.jpg';
            const adj = appAdjust(cls, uc);
            c.adjust = adj;
            // app briefs: layout from real app UI; type/details from screens that were measured live
            c.boost = !app ? {} : uc.ui === 'app' ? (uc.where === 'page' ? { layout: 10 } : { layout: st ? 8 : 0, type: -12, details: -12 }) : { layout: -12 };
            c.total = Math.max(0, Math.min(100, t.total + adj));
            c.llmTotal = t.llm;
            c.reason = c.llm?.reason || `Skor terukur ${c.heur}: ${Object.entries(c.parts).map(([k, v]) => `${k.replace('_', ' ')} ${v}`).join(', ')}.`;
            if (app) c.reason += ` [${c.ui === 'app' ? `UI aplikasi${c.uiWhere === 'image' ? ', dari screenshot' : ', halaman langsung'}` : c.ui === 'none' ? 'tanpa layar aplikasi' : 'pemasaran'} · ${KIND_LABEL_ID[c.kind] || c.kind || 'sumber ?'}${adj ? ` · ${adj > 0 ? '+' : ''}${adj} untuk brief aplikasi` : ''}]`;
          }
        };
        // quality gate after capture + ranking: shipped, relevant, scored; the pool is topped up until it holds
        // QUALITY.target references that pass (or the passes run out)
        const gate = (list) => {
          for (const c of list) {
            const q = postQuality(c, { app });
            c.quality = q.ok ? 'lolos' : 'ditolak';
            c.qualityNote = q.reason;
          }
        };
        const passed = () => R.candidates.filter((c) => c.quality === 'lolos').length;
        R.rejected = [];
        // one web-search call per strategy, in parallel; merged per product
        const discover = async (skipHosts = [], round = 1) => {
          const named = round === 1 && R.named.length ? R.named.slice(0, 10) : [];
          const strategies = [...(named.length ? [namedStrategy(named)] : []), ...strategiesForCls(cls)];
          step(`${round === 1 ? 'Mencari' : `Isi ulang ${round - 1}: mencari lagi`} UI nyata dari ${strategies.length} sudut sekaligus: ${strategies.map((s) => s.label).join(', ')}…`);
          const lists = await Promise.all(
            strategies.map(async (st) => {
              try {
                const r = await call({ prompt: strategyPrompt(cls, st, { max: st.key === 'named' ? named.length : round === 1 ? 6 : 5, skipHosts }), model: RESEARCH_MODELS.judge, web: true, maxTurns: app ? 20 : 12 });
                return { strategy: st.key, list: parseJson(r.text)?.candidates || [] };
              } catch (e) {
                step(`Pencarian "${st.label}" gagal: ${e.message}`);
                return { strategy: st.key, list: [] };
              }
            }),
          );
          const merged = mergeCandidates(lists, { max: (round === 1 ? 16 : 10) + Math.min(named.length, 8), app, skipHosts });
          markNamed(merged.pool, R.named);
          return merged;
        };
        let found;
        if (candidates) {
          found = mergeCandidates([{ strategy: 'tes', list: candidates }], { max: 16, app });
          markNamed(found.pool, R.named);
        }
        else if (this.llm) found = await discover();
        else if (this.mockCandidates) {
          // mock mode searches the local demo pages; the feed still shows what is being looked for
          R.queries.push({ ms: Date.now() - t0, kind: 'search', text: `${cls.productType} ${cls.screenType} (halaman demo lokal)` });
          this.emit();
          found = mergeCandidates([{ strategy: 'demo', list: this.mockCandidates(cls) }], { max: 16, app });
          markNamed(found.pool, R.named);
        } else found = { pool: [], rejected: [] };
        R.rejected.push(...found.rejected);
        if (!found.pool.length) throw new Error('Riset tidak menemukan kandidat UI nyata. Tambahkan referensi sendiri atau ulangi dengan brief yang lebih spesifik.');
        R.candidates = found.pool.map((c) => ({ ...c, status: 'antre' }));
        step(`${found.pool.length} kandidat unik ditemukan${found.rejected.length ? ` (${found.rejected.length} ditolak sebelum ditangkap: template, artikel, atau duplikat produk)` : ''}: ${found.pool.map((c) => `${c.name} (${KIND_LABEL_ID[c.kind] || c.kind})`).join(', ')}. Menangkap dan mengukur…`);
        await evaluate(R.candidates);
        gate(R.candidates);
        // top-up: too few references passed the quality gate → search again, skipping the products already tried
        for (let round = 2; round <= 3 && this.llm && !candidates && passed() < QUALITY.target && !signal?.aborted; round++) {
          step(`Baru ${passed()} dari ${R.candidates.length} kandidat lolos mutu (target ${QUALITY.target}). Riset isi ulang…`);
          const more = await discover(R.candidates.map((c) => c.host), round);
          R.rejected.push(...more.rejected);
          const extra = more.pool.map((c) => ({ ...c, status: 'antre', pass: round }));
          if (!extra.length) break;
          step(`Isi ulang: ${extra.length} kandidat baru: ${extra.map((c) => `${c.name} (${KIND_LABEL_ID[c.kind] || c.kind})`).join(', ')}. Menangkap dan menilai…`);
          R.candidates.push(...extra);
          this.emit();
          await evaluate(extra);
          gate(extra);
        }
        // a product the brief names leads the layout role (stage 1 studies how it serves its UI)
        for (const c of R.candidates) if (c.named) c.boost = { ...(c.boost || {}), layout: (c.boost?.layout || 0) + 12 };
        R.pool = poolStats(R.candidates, R.rejected);
        if (R.named.length) step(`Produk dari brief di kolam: ${R.candidates.filter((c) => c.named).map((c) => `${c.name} (${c.quality || c.status})`).join(', ') || 'tidak ada yang tertangkap'}.`);
        step(`Kolam referensi: ${R.pool.found} ditemukan, ${R.pool.rejected} ditolak sebelum ditangkap, ${R.pool.captured} tertangkap, ${R.pool.passed} lolos mutu.`);
        if (!R.candidates.some((c) => c.status === 'ok')) throw new Error('Tidak ada kandidat yang bisa ditangkap (robots.txt, login, atau gagal dimuat).');
        R.candidates.sort((a, b) => (b.total || -1) - (a.total || -1));
        this.writeCache(R.category, { v: CACHE_VERSION, at: R.at, cls, candidates: R.candidates, rejected: R.rejected, pool: R.pool });
      }
      this.chooseFromResearch();
      // what makes each chosen reference good beyond its numbers (hero, colour moments, imagery, depth…)
      if (this.llm && !signal?.aborted) {
        step('Menangkap ciri khas visual referensi terpilih (hero, momen warna, jenis gambar, kedalaman, ritme section)…');
        try {
          await this.ensureSignatures({ call, brief, cls });
          this.buildSpec();
        } catch (e) {
          step('Ciri khas referensi gagal dibaca: ' + e.message);
        }
      }
      // designer profiles: the best-fitting principles for this brief (spec + judge panel)
      if (!signal?.aborted) {
        try {
          const d = await this.chooseDesigners({ call: this.llm ? call : null, brief, cls });
          step(`Desainer dipilih (prinsip dari karya publik): ${d.picks.map((p) => `${p.name} — ${p.why}`).join(' | ')}`);
        } catch (e) {
          step('Pemilihan desainer gagal: ' + e.message);
        }
      }
      // taste engine: one font pairing + one colour world for this brief (library + references + owner taste)
      if (!signal?.aborted) {
        try {
          const look = await this.chooseLook({ call: this.llm ? call : null, brief, cls });
          step(`Look dipilih (${look.by === 'model' ? 'art director model dari daftar pendek' : 'skor pustaka'}): huruf ${look.pair.name}, dunia warna ${look.world.name}. ${look.reason}`);
        } catch (e) {
          step('Pemilihan look gagal, spesifikasi memakai font/warna referensi: ' + e.message);
        }
      }
      // section- and component-level research: the page is composed from researched variants, not one product
      if (!signal?.aborted) {
        try {
          const cachedComp = R.cached ? this.readCache(R.category)?.composition : null;
          if (cachedComp && cachedComp.brief === R.brief && (cachedComp.direction || '') === this.direction() && (!this.direction() || (cachedComp.directionV || 1) >= DIRECTION_V)) {
            this.s.composition = cachedComp;
            step(`Memakai riset section tersimpan: ${cachedComp.stats.sections} section, ${cachedComp.stats.components} komponen.`);
          } else {
            await this.researchSections({ call: this.llm ? call : null, brief, cls, step, signal });
            if (!candidates) {
              const c = this.readCache(R.category);
              if (c) this.writeCache(R.category, { ...c, composition: this.s.composition });
            }
          }
          this.buildSpec();
        } catch (e) {
          step('Riset section/komponen gagal, layout memakai rencana standar: ' + e.message);
        }
      }
      R.status = 'selesai';
      step(`Referensi produk (konteks brand dan suasana): ${R.chosen.text}.`);
      return R;
    } catch (e) {
      R.status = 'gagal';
      R.error = e.message;
      throw e;
    } finally {
      R.ms = Date.now() - t0;
      this.busy = null;
      this.save();
      this.emit();
    }
  }

  /** (Re)pick the chosen set from the research candidates, honouring swaps (forced roles) and pins; rebuild the spec. */
  chooseFromResearch() {
    const R = this.s.research;
    if (!R?.candidates?.length) return;
    const pinned = (this.s.pinned || []).filter((id) => this.s.refs.some((r) => r.id === id));
    const anyPassed = R.candidates.some((c) => c.quality === 'lolos');
    const cands = R.candidates.filter((c) => c.refId).map((c) => ({ id: c.refId, ok: c.status === 'ok' && (!anyPassed || c.quality === 'lolos'), total: c.total || 0, llm: c.llm, pinned: pinned.includes(c.refId), boost: c.boost }));
    for (const id of pinned) if (!cands.some((c) => c.id === id)) cands.push({ id, ok: true, total: 70, llm: null, pinned: true });
    const { ids, roles } = selectReferences(cands, { forced: R.forced || {} });
    const nameOf = (id) => this.s.refs.find((r) => r.id === id)?.name || id;
    const reasons = Object.fromEntries(ids.map((id) => [id, R.candidates.find((c) => c.refId === id)?.reason || 'Referensi yang kamu sematkan.']));
    R.chosen = { ids, roles, text: rolesText(roles, nameOf), reasons };
    for (const c of R.candidates) c.roles = ROLES.filter((r) => roles[r] === c.refId);
    this.s.selected = ids;
    this.s.settings.surface = R.cls.screenType;
    this.buildSpec();
  }
  chooseRole(role, id) {
    const R = this.s.research;
    if (!R) throw new Error('Belum ada riset.');
    if (!ROLES.includes(role)) throw new Error('Peran harus layout|type|details');
    if (!this.s.refs.some((r) => r.id === id)) throw new Error('Referensi tidak ditemukan');
    if (!R.candidates.some((c) => c.refId === id) && !(this.s.pinned || []).includes(id)) this.s.pinned = [...(this.s.pinned || []), id];
    R.forced = { ...(R.forced || {}), [role]: id };
    this.chooseFromResearch();
    this.save();
    this.emit();
  }
  pin(id, on) {
    const set = new Set(this.s.pinned || []);
    if (on) set.add(id);
    else set.delete(id);
    this.s.pinned = [...set];
    if (this.s.research?.status === 'selesai') this.chooseFromResearch();
    this.save();
    this.emit();
  }

  // ---------- spec ----------
  /** Vision read of the chosen references' signature moves (one call for the ones that lack it). */
  async ensureSignatures({ call = null, brief = this.s.research?.brief || '', cls = this.s.research?.cls } = {}) {
    if (!this.llm) return;
    const run = call || ((opts) => this.llm(opts));
    const refs = this.s.selected.map((id) => this.s.refs.find((r) => r.id === id)).filter((r) => r && !r.signature);
    if (!refs.length) return;
    const images = [];
    const list = [];
    for (const r of refs) {
      const f = ['full.png', 'view.jpg'].map((x) => path.join(this.refsDir, r.id, x)).find((x) => fs.existsSync(x));
      if (!f) continue;
      const sl = await sliceImage(`data:image/${f.endsWith('.png') ? 'png' : 'jpeg'};base64,${fs.readFileSync(f).toString('base64')}`, { targetWidth: 560, sliceHeight: 1300, maxSlices: 3 });
      const from = images.length + 1;
      images.push(...sl.slices);
      const roles = ROLES.filter((k) => this.s.research?.chosen?.roles?.[k] === r.id);
      list.push({ ref: r, name: r.name, url: r.url, roles, imageNote: `gambar ${from}–${images.length} = halaman dari atas ke bawah` });
    }
    if (!list.length) return;
    const res = await run({ prompt: signaturePrompt(cls, brief, list, this.taste.text(brief)), images, model: RESEARCH_MODELS.judge, maxTurns: 1 });
    const out = parseJson(res.text)?.refs || [];
    list.forEach((x, i) => {
      const sig = normalizeSignature(out.find((o) => Number(o.i) === i + 1));
      if (!sig) return;
      x.ref.signature = sig;
      const c = this.s.research?.candidates?.find((c) => c.refId === x.ref.id);
      if (c) c.signature = sig;
    });
    this.save();
  }
  /**
   * Taste engine: score the library's font pairings and colour worlds (plus ones derived from the chosen
   * references) for this brief, let the model pick from the short list (when available), store and apply.
   */
  async chooseLook({ call = null, brief = this.s.research?.brief || '', cls = this.s.research?.cls || {} } = {}) {
    const refs = this.s.selected.map((id) => this.s.refs.find((r) => r.id === id)).filter(Boolean);
    const surface = this.s.settings.surface || cls.screenType || 'landing';
    const scored = scoreLooks({ cls, brief, refs, taste: this.taste.list(), surface, mapFont, hints: this.s.designers?.brief === brief ? designerHints(this.s.designers.picks) : null, brandFont: this.brand().heading || null });
    let pick = null;
    if (call) {
      const refsText = refs
        .filter((r) => r.signature)
        .map((r) => `${r.name}: huruf ${r.signature.typePairing ? `${r.signature.typePairing.display} / ${r.signature.typePairing.text}` : r.metrics?.type?.headingFamily || '?'}; warna ${r.signature.palette.map((p) => `${p.hex} ${p.job}`).join(', ')}`)
        .join(' | ');
      try {
        const r = await call({ prompt: lookPickPrompt({ brief, cls, refsText, taste: this.taste.text(brief), shortlist: lookShortlistText(scored) }), model: RESEARCH_MODELS.judge, maxTurns: 1 });
        pick = parseJson(r.text);
      } catch {}
    }
    const look = resolveLook(scored, pick);
    look.at = new Date().toISOString();
    look.shortlist = { pairs: scored.pairs.slice(0, 6).map((p) => ({ id: p.id, name: p.name, score: p.score })), worlds: scored.worlds.slice(0, 6).map((c) => ({ id: c.id, name: c.name, score: c.score })) };
    this.s.look = look;
    this.buildSpec();
    return look;
  }
  /** Effective brand: what the brief states, overridden by the owner's explicit settings. */
  brand() {
    return effectiveBrand(this.s.briefBrand, this.s.settings.brand);
  }
  /**
   * Designer profiles: roster score for the brief, the art director picks 3 from the shortlist (reason each),
   * panel rules applied (UX judge for flows, motion judge when motion matters). Stores this.s.designers.
   */
  async chooseDesigners({ call = null, brief = this.s.research?.brief || '', cls = this.s.research?.cls || {} } = {}) {
    const scored = scoreDesigners({ brief, cls, desired: [cls.tone, this.taste.text(brief)].join(' ') });
    let reply = null;
    if (call) {
      try {
        const shortlist = scored.filter((d) => d.depth === 'full').slice(0, 7);
        reply = parseJson((await call({ prompt: pickPrompt({ brief, cls, shortlist, taste: this.taste.text(brief) }), model: RESEARCH_MODELS.judge, maxTurns: 1 })).text);
      } catch {}
    }
    const picks = resolvePicks(scored, reply);
    this.s.designers = { at: new Date().toISOString(), brief, picks, shortlist: scored.slice(0, 8).map((d) => ({ id: d.id, name: d.name, depth: d.depth, score: d.score, why: d.why })), skipped: loadDesigners().roster.skipped || [] };
    this.buildSpec();
    return this.s.designers;
  }
  /**
   * Plan the page into sections + components, research each section's real variants across products and
   * domains (one web call per section, parallel), then choose one variant per section and per component
   * for this product with a reason and sources. Stores this.s.composition.
   */
  async researchSections({ call = null, brief = this.s.research?.brief || '', cls = this.s.research?.cls || {}, step = () => {}, signal } = {}) {
    const t0 = Date.now();
    // stage 1: how 1–2 similar products serve their UI (the most relevant chosen references), to plan from
    const cands = this.s.research?.candidates || [];
    const fit = (r) => Number(cands.find((c) => c.refId === r.id)?.llm?.fit) || 0;
    const named = (r) => (cands.find((c) => c.refId === r.id)?.named ? 1 : 0);
    const studied = this.s.selected
      .map((id) => this.s.refs.find((r) => r.id === id))
      .filter((r) => r?.signature)
      .sort((a, b) => named(b) - named(a) || fit(b) - fit(a))
      .slice(0, 2)
      .map((r) => ({ id: r.id, name: r.name, url: r.url, named: !!named(r), skeleton: r.signature.skeleton || [], hero: r.signature.hero || '', focal: r.signature.focal || '', look: [r.signature.color, r.signature.typePairing ? `${r.signature.typePairing.display} / ${r.signature.typePairing.text}` : ''].filter(Boolean).join('; ').slice(0, 200) }));
    let plan = null;
    let learned = '';
    if (call) {
      step(studied.length ? `Tahap 1: mempelajari cara ${studied.map((x) => x.name).join(' dan ')} menyajikan UI-nya, lalu merencanakan section dan komponen…` : 'Riset per section: merencanakan section dan komponen halaman…');
      try {
        const j = parseJson((await call({ prompt: sectionPlanPrompt({ brief, cls, studied, notes: this.direction() }), model: RESEARCH_MODELS.judge, maxTurns: 1 })).text);
        plan = normalizePlan(j, cls);
        learned = String(j?.learned || '').slice(0, 400);
      } catch {}
    }
    plan ||= normalizePlan(null, cls);
    step(`${studied.length ? 'Tahap 2: ' : ''}Rencana: ${plan.length} section (${plan.map((s) => s.kind).join(' → ')}), ${plan.reduce((n, s) => n + s.components.length, 0)} komponen. Meriset varian tiap section lintas produk dan domain…`);
    const research = {};
    if (call) {
      await pool(plan, 4, async (sec) => {
        if (signal?.aborted) return;
        try {
          const r = await call({ prompt: sectionResearchPrompt({ section: sec, cls, brief, notes: this.direction() }), model: RESEARCH_MODELS.judge, web: true, maxTurns: 10 });
          research[sec.key] = normalizeSectionResearch(parseJson(r.text), sec);
        } catch (e) {
          research[sec.key] = { examples: [], components: [], error: e.message };
        }
      });
    }
    let pick = null;
    if (call && !signal?.aborted) {
      step('Memilih varian per section dan per komponen untuk produk ini…');
      try {
        pick = parseJson((await call({ prompt: choosePrompt({ brief, cls, plan, table: tableText(plan, research), taste: this.taste.text(brief), look: this.s.look, notes: this.direction() }), model: RESEARCH_MODELS.judge, maxTurns: 1 })).text);
      } catch {}
    }
    const comp = resolveComposition(plan, research, pick);
    comp.stats = compositionStats(comp, research);
    this.s.composition = { at: new Date().toISOString(), brief: String(brief).trim(), direction: this.direction(), directionV: DIRECTION_V, studied, learned, plan, research, ...comp, ms: Date.now() - t0 };
    const st = comp.stats;
    step(`Riset section selesai: ${st.sections} section, ${st.components} komponen, rata-rata ${st.variantsPerSection} varian per section dipertimbangkan, ${st.products} produk contoh lintas domain, ${st.withSources}/${st.decisions} keputusan bersumber.`);
    this.save();
    return this.s.composition;
  }
  /** Owner override: a pairing and/or world by id (from the library or the last short list). null clears the look. */
  setLook({ pair = null, world = null } = {}) {
    if (!pair && !world) {
      this.s.look = null;
      this.buildSpec();
      return null;
    }
    const cur = this.s.look || {};
    const P = FONT_PAIRS.find((x) => x.id === pair) || (pair ? null : cur.pair);
    const C = COLOR_WORLDS.find((x) => x.id === world) || (world ? null : cur.world);
    if (!P || !C) throw new Error('Pasangan huruf atau dunia warna tidak dikenal.');
    this.s.look = { ...cur, pair: P, world: C, by: 'pemilik', reason: 'Dipilih pemilik.' };
    this.buildSpec();
    return this.s.look;
  }
  /** True when the saved spec was derived by an older spec version and can be rebuilt from its references. */
  specStale() {
    return !!(this.s.spec && (this.s.spec.v || 1) < SPEC_VERSION && this.s.selected.length);
  }
  buildSpec() {
    const refs = this.s.selected.map((id) => this.s.refs.find((r) => r.id === id)).filter(Boolean);
    const { surface, theme } = this.s.settings;
    const brand = this.brand();
    // roles from the automatic research, while its chosen set is still the selection
    const ch = this.s.research?.chosen;
    const roles = ch && ch.ids.length === this.s.selected.length && ch.ids.every((id) => this.s.selected.includes(id)) ? ch.roles : null;
    const base = buildSpec(refs, { surface, theme, brand, roles });
    const looked = this.s.look ? applyLook(base, this.s.look, { theme, brand }) : base;
    const composed = this.s.composition ? withComposition(looked, this.s.composition) : looked;
    this.s.spec = this.s.designers?.picks?.length ? withDesigners(composed, this.s.designers.picks, { look: !!this.s.look }) : composed;
    this.save();
    this.emit();
    return this.s.spec;
  }

  // ---------- critique ----------
  /** Critique a top-level frame of `doc`. Stores the report and broadcasts it. */
  async critique(doc, topId, { round = 1, source = 'server', judge = false } = {}) {
    const top = topLevelOf(doc, topId);
    if (!top) throw new Error(`Layar "${topId}" tidak ditemukan`);
    const [probe, m] = await Promise.all([probeDoc(doc, top.id), measure(doc, [top.id], top.theme || 'light')]);
    const problems = Object.fromEntries(Object.entries(m.bounds).map(([id, b]) => [id, b.problems || []]));
    let credits = [];
    try {
      // only the photos on this screen need credits on this screen (not every photo in the project)
      credits = this.assetsDir ? photosInDoc(top, this.assetsDir) : [];
    } catch {}
    const report = critique({ doc, top, probe, problems, spec: this.s.spec, round, bounds: m.bounds, credits });
    report.rulePass = report.pass;
    if (judge) {
      // one render for the taste judge and the designer panel (the panel runs alongside, advisory)
      const src = this.llm ? await this.renderForJudge(doc, top).catch(() => null) : null;
      const panelP = src && this.s.designers?.picks?.length ? this.designerPanel(src).catch(() => null) : Promise.resolve(null);
      report.taste = await this.judge(doc, top, report, { src }).catch((e) => ({ ...heuristicJudge(report), error: e.message }));
      report.designerPanel = await panelP;
      // the server gate: a narrow pass must hold on a second, independent (uncached) judgment
      if (source === 'server' && report.rulePass && needsConfirm(report.taste)) {
        const again = await this.judge(doc, top, report, { useCache: false }).catch(() => null);
        report.taste = confirmTaste(report.taste, again);
      }
      report.pass = report.rulePass && report.taste.pass;
    }
    const prev = this.s.critiques[top.id];
    report.source = source;
    report.history = [...(prev?.history || []), { round, source, score: report.score, taste: report.taste?.score, panel: report.designerPanel ? { ui: report.designerPanel.ui, ux: report.designerPanel.ux } : undefined, pass: report.pass, at: report.at }].slice(-40);
    this.s.critiques[top.id] = report;
    this.save();
    this.emit({ critique: top.id });
    this.onCritique?.(report, top);
    return report;
  }

  /** Visual judge: the rendered screen (slices) next to the references and the owner's taste anchors. */
  async judge(doc, top, report, { useCache = true, src = null } = {}) {
    if (!this.llm) return heuristicJudge(report);
    return this.judgeImage(src || (await this.renderForJudge(doc, top)), { useCache, direction: this.ownerNotes(top.id) });
  }
  async renderForJudge(doc, top) {
    const [shot] = await screenshot(doc, [top.id], { theme: top.theme || 'light', maxPx: JUDGE_MAX_PX });
    return `data:image/png;base64,${shot.png.toString('base64')}`;
  }
  /** Designer judge panel on a rendered page (data URL): each picked full profile scores its UI and UX rubric. */
  async designerPanel(src, { picks = this.s.designers?.picks, useCache = true } = {}) {
    if (!this.llm || !picks?.length) return null;
    const res = await sliceImage(src, { targetWidth: 800, sliceHeight: 1500, maxSlices: JUDGE_MAX_SLICES });
    const call = async (prompt, imgs) => (await this.llm({ prompt, images: imgs, model: RESEARCH_MODELS.judge, maxTurns: 1, temperature: 0 })).text;
    return runDesignerPanel({ call, picks, images: res.slices, brief: this.s.research?.brief || '', surface: this.s.spec?.surface || 'landing', resultNote: `images 1–${res.slices.length} = the design, top to bottom${res.truncated ? ' (cut off)' : ''}.`, useCache });
  }

  /** The owner's direction for one screen (notes from "Lanjutkan layar"); the judge treats it as part of the brief. */
  ownerNotes(frameId) {
    // per screen (from "Lanjutkan layar"), else the notes of the run that drew it (same brief)
    const run = this.s.runNotes && this.s.runNotes.brief === (this.s.research?.brief || '') ? this.s.runNotes.text : '';
    return (this.s.ownerNotes || {})[frameId] || run || '';
  }
  /** The owner's direction for a fresh run, set BEFORE research: it steers the section plan, variant choice and directions. */
  setDirection(text) {
    const t = clampNotes(text).text;
    this.s.direction = t ? { text: t } : null;
    this.save();
  }
  direction() {
    return this.s.direction?.text || '';
  }
  /** True when the stored section composition was planned under other owner direction than the current one. */
  compositionStale() {
    const c = this.s.composition;
    return !!c && ((c.direction || '') !== this.direction() || (!!this.direction() && (c.directionV || 1) < DIRECTION_V));
  }
  /** Notes of a fresh run: every screen it draws is judged with them (empty text clears them). */
  setRunNotes(text) {
    const t = clampNotes(text).text;
    this.s.runNotes = t ? { text: t, brief: this.s.research?.brief || '' } : null;
    this.save();
  }
  setOwnerNotes(frameId, text) {
    const t = clampNotes(text).text;
    if (!frameId || !t) return;
    this.s.ownerNotes = { ...(this.s.ownerNotes || {}), [frameId]: t };
    this.save();
  }

  /**
   * Judge a rendered page image (data URL). Same render size and crop every time (800 px wide, 1500 px slices),
   * references and calibration anchors with fixed scores, `samples` independent calls combined by median.
   * legacy:true = the previous single-sample prompt (only for the stability comparison).
   */
  async judgeImage(src, { samples = JUDGE_SAMPLES, legacy = false, useCache = true, keys = null, direction = '' } = {}) {
    if (!this.llm) throw new Error('Juri visual butuh model (mode mock tidak punya).');
    const res = await sliceImage(src, { targetWidth: 800, sliceHeight: 1500, maxSlices: JUDGE_MAX_SLICES });
    const images = [...res.slices];
    const resultNote = `images 1–${images.length} = the design being judged, top to bottom${res.truncated ? ' (cut off)' : ''}.`;
    const spec = this.s.spec;
    const refs = [];
    const layoutId = spec?.roles?.layout?.id;
    for (const id of (spec?.sources || []).map((x) => x.id).slice(0, 3)) {
      const ref = this.s.refs.find((r) => r.id === id);
      const f = ref && ['full.png', 'view.jpg'].map((x) => path.join(this.refsDir, ref.id, x)).find((x) => fs.existsSync(x));
      if (!f) continue;
      const sl = await sliceImage(`data:image/${f.endsWith('.png') ? 'png' : 'jpeg'};base64,${fs.readFileSync(f).toString('base64')}`, { targetWidth: 560, sliceHeight: 1300, maxSlices: id === layoutId ? 2 : 1 });
      const from = images.length + 1;
      images.push(...sl.slices);
      refs.push({ name: ref.name, imageNote: `image${sl.slices.length > 1 ? 's' : ''} ${from}${sl.slices.length > 1 ? '–' + images.length : ''}` });
    }
    const brief = this.s.research?.brief || '';
    const anchors = [];
    for (const a of this.taste.anchors(brief, 2)) {
      const from = images.length + 1;
      for (const f of a.item.images.slice(0, legacy ? 1 : 3)) {
        const fp = this.taste.imagePath(f);
        if (fp) images.push(fs.readFileSync(fp).toString('base64'));
      }
      anchors.push({ verdict: a.item.verdict, title: a.item.title, note: a.item.note, scores: anchorScores(a.item), imageNote: `image${images.length > from ? 's' : ''} ${from}${images.length > from ? '–' + images.length : ''}` });
    }
    const call = async (prompt, imgs) => (await this.llm({ prompt, images: imgs, model: RESEARCH_MODELS.judge, maxTurns: 1, temperature: 0 })).text;
    if (legacy) {
      const j = parseJudge(await call(legacyJudgePrompt({ brief, spec, refs, taste: this.taste.text(brief), resultNote, anchors }), images));
      if (!j) throw new Error('jawaban juri tidak terbaca');
      return j;
    }
    return runJudge({ call, prompt: judgePrompt({ brief, spec, refs, taste: this.taste.text(brief), resultNote, anchors, keys, direction }), images, samples, useCache });
  }

  // ---------- divergent exploration ----------
  /** Three bold directions for the first screen (planner model); fixed strategies when no model. */
  async planDirections(brief) {
    const surface = this.s.spec?.surface || 'landing';
    if (!this.llm) return fallbackDirections(surface, this.direction());
    const spec = this.s.spec;
    const look = spec?.look;
    const tok = (k) => spec?.color?.tokens?.[k]?.[spec.theme === 'dark' ? 'dark' : 'light'];
    const specText = spec
      ? [
          `${spec.type?.scale?.map((x) => `${x.role} ${x.size}`).join(', ') || ''}; fonts ${spec.fonts?.heading}/${spec.fonts?.body}; colour roles: ${(spec.color?.roles || []).map((r) => `${r.hex} ${r.job}`).join('; ')}`,
          look ? `LOOK (fixed by the taste engine, every direction uses it): type pairing ${look.pair.name} (display ${look.pair.display} w${look.pair.displayWeight}, tracking ${look.pair.track}em; text ${look.pair.text}); colour world ${look.world.name}, ${spec.theme} ground ${tok('bg')}, text ${tok('text')}, action ${tok('accent')}${(spec.color.roles || []).map((r) => `, ${r.hex} = ${r.job}`).join('')}. Directions differ in composition, scale, imagery and WHERE the colour roles take area, not in fonts or palette.` : '',
          ...(() => {
            const hero = spec.composition?.sections?.find((x) => x.kind === 'hero');
            if (!hero) return [];
            const alts = [hero.variant, ...hero.alternatives];
            return [`HERO VARIANTS FROM SECTION RESEARCH (use one per direction, in this order: ${alts.map((a, i) => `${i + 1}) ${a}`).join(', ')}; chosen: ${hero.variant} — ${hero.why}). The page after the hero follows the researched section composition, not any one reference product.`];
          })(),
          !spec.composition && spec.extract?.skeleton?.length ? `Reference skeleton (${spec.extract.skeletonFrom}): ${spec.extract.skeleton.map((k) => k.kind).join(' → ')}` : '',
          !spec.composition && spec.extract?.focal ? `Reference focal device (${spec.extract.focal.from}): ${spec.extract.focal.device}` : '',
        ]
          .filter(Boolean)
          .join('\n')
      : '';
    try {
      const r = await this.llm({ prompt: planPrompt({ brief, specText, moves: spec?.signature?.moves || [], taste: this.taste.text(brief), surface, notes: this.direction() }), model: RESEARCH_MODELS.judge, maxTurns: 1 });
      return this.carry(normalizeDirections(parseJson(r.text), surface, this.direction()), brief, surface);
    } catch {
      return this.carry(fallbackDirections(surface, this.direction()), brief, surface);
    }
  }

  /** Elitism: the best finished direction of an earlier run of this brief joins the pool (see carryDirection). */
  carry(dirs, brief, surface) {
    if (!this.s.directionMemory) this.seedDirectionMemory(surface);
    const { dirs: out, carried } = carryDirection(dirs, this.s.directionMemory || {}, { brief, surface, notes: this.direction() });
    this.lastCarried = carried;
    return out;
  }
  /** State from before the memory existed: learn from the last stored directions and the run that finished the winner. */
  seedDirectionMemory(surface) {
    const D = this.s.directions;
    const w = D?.items?.find((x) => x.letter === D.winner);
    const run = w?.frameId && (this.s.runs || []).slice().reverse().find((r) => (r.rounds || []).some((rr) => rr.some((x) => x.id === w.frameId && Number.isFinite(x.taste))));
    const fin = run && run.rounds[run.rounds.length - 1].find((x) => x.id === w.frameId);
    this.s.directionMemory = {};
    if (fin && Number.isFinite(fin.taste)) this.s.directionMemory = rememberDirection({}, { brief: D.brief, surface, notes: this.direction(), direction: w, taste: fin.taste, frameId: w.frameId });
  }
  /** After a run: remember the winning direction with the taste its finished page reached. */
  rememberWinner({ brief, surface, direction, taste, frameId }) {
    this.s.directionMemory = rememberDirection(this.s.directionMemory || {}, { brief, surface, notes: this.direction(), direction, taste, frameId });
    this.save();
  }

  /** Score one direction frame (hero + next section) with the stable judge; saves a thumbnail. */
  async judgeDirection(doc, frameId, { samples, useCache = true } = {}) {
    const top = topLevelOf(doc, frameId);
    if (!top) throw new Error('Frame arah tidak ditemukan');
    const [shot] = await screenshot(doc, [top.id], { theme: top.theme || 'light', maxPx: 4000 });
    const src = `data:image/png;base64,${shot.png.toString('base64')}`;
    let thumb = null;
    if (this.assetsDir) {
      const t = await sliceImage(src, { targetWidth: 720, sliceHeight: 1400, maxSlices: 1 });
      thumb = `arah-${top.id}.jpg`;
      fs.mkdirSync(this.assetsDir, { recursive: true });
      fs.writeFileSync(path.join(this.assetsDir, thumb), Buffer.from(t.slices[0], 'base64'));
    }
    const judge = this.llm ? await this.judgeImage(src, { keys: DIRECTION_CRITERIA, ...(samples ? { samples } : {}), useCache }) : { score: 60, criteria: null, verdict: 'Perkiraan tanpa model.', heuristic: true };
    return { frameId: top.id, frameName: top.name, score: judge.score, criteria: judge.criteria, verdict: judge.verdict, samples: judge.samples, spread: judge.spread, thumb: thumb ? `/assets/${thumb}?v=${Date.now()}` : null };
  }
  setDirections(x) {
    this.s.directions = x;
    this.save();
    this.emit();
  }

  // ---------- generation briefing ----------
  /** Text + images given to Claude when a chat run uses the design engine. */
  async briefing({ maxRounds } = {}) {
    const spec = this.s.spec;
    if (!spec) throw new Error('Buat spesifikasi dulu di tab Design engine (tambah referensi → Ekstrak spesifikasi).');
    const rounds = maxRounds || this.s.settings.maxRounds || 3;
    const blocks = [];
    blocks.push({ type: 'text', text: `${spec.markdown}\n\nVariabel token di atas SUDAH ditambahkan ke dokumen. Pakai variabelnya ($color.*, $font.*, $size.*, $space.*, $radius.*), jangan nilai literal.` });
    // the owner's taste library: notes + one liked and one disliked example as images
    const brief0 = this.s.research?.brief || '';
    const tasteText = this.taste.text(brief0);
    if (tasteText) {
      blocks.push({ type: 'text', text: `${tasteText}\nIkuti yang disukai dan hindari yang tidak disukai; gambar contohnya menyusul.` });
      for (const a of this.taste.anchors(brief0, 2)) {
        blocks.push({ type: 'text', text: `CONTOH SELERA PEMILIK (${a.item.verdict === 'like' ? 'DISUKAI' : 'TIDAK DISUKAI'}): ${a.item.title}. ${a.item.note}. Ambil kualitasnya, jangan salin isinya.` });
        blocks.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: fs.readFileSync(a.file).toString('base64') } });
      }
    }
    const clone = this.s.settings.mode === 'clone';
    const main = clone ? this.s.refs.find((r) => r.id === spec.sources[0]?.id) : null;
    if (main) blocks.push(...(await this.cloneBlocks(main)));
    const roleOf = (id) => ROLES.filter((r) => spec.roles?.[r]?.id === id);
    if (spec.roles) {
      const R = this.s.research;
      blocks.push({ type: 'text', text: `RISET OTOMATIS: referensi dipilih dari UI nyata yang sudah rilis untuk brief ini (${R?.cls ? `${R.cls.productType}, layar ${R.cls.screenType}` : ''}). Pembagian peran: ${R?.chosen?.text || ''}. Alasan: ${(R?.chosen?.ids || []).map((id) => `${this.s.refs.find((r) => r.id === id)?.name}: ${R.chosen.reasons[id]}`).join(' | ')}. Warisi keputusan desain nyatanya per peran (struktur dan ritme dari referensi layout, skala/bobot/tracking dari referensi tipografi, radius/tombol/kartu/detail dari referensi detail). Kritik otomatis juga memeriksa kesetiaan ke tiap peran.` });
    }
    for (const src of clone ? [] : spec.sources.slice(0, 3)) {
      const ref = this.s.refs.find((r) => r.id === src.id);
      // app references shown as a screenshot: give the product UI itself, not the help page around it
      const shot = ref && ref.uiWhere === 'image' && ref.files?.ui ? 'ui.jpg' : 'view.jpg';
      const f = ref && path.join(this.refsDir, ref.id, shot);
      if (!f || !fs.existsSync(f)) continue;
      const rs = roleOf(ref.id);
      const isLayout = spec.roles?.layout?.id === ref.id;
      const stLine = isLayout && ref.structure ? ` STRUKTUR yang harus diikuti (navigasi, kolom, jenis dan urutan panel, kepadatan, pola): ${structureText(ref.structure)}.` : '';
      const notes = this.s.research?.candidates?.find((c) => c.refId === ref.id)?.notes;
      blocks.push({ type: 'text', text: `REFERENSI ${ref.name} (${ref.url})${rs.length ? ` — peran: ${rs.join(', ')}` : ''}, ${shot === 'ui.jpg' ? 'screenshot layar aplikasi nyatanya' : 'bagian atas halaman'}.${stLine}${notes ? ` Catatan pola: ${notes}` : ''} Ambil kualitasnya yang terukur di spesifikasi; jangan salin logo, copy, ilustrasi, atau data persisnya.` });
      blocks.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: fs.readFileSync(f).toString('base64') } });
    }
    const cloneRule = main
      ? `\n\nMODE TIRU LAYOUT (diminta pemilik): buat ulang layout ${main.name} dengan setia (urutan dan jumlah section, tinggi dan padding tiap section menurut OUTLINE, lebar konten, perataan, ukuran dan bobot judul, bentuk kartu, radius, warna latar per section, gaya tombol, dan komposisi visual), tetapi seluruh isinya milik brand pengguna. DILARANG menyalin nama, logo, ikon brand, screenshot, ilustrasi, atau kalimat ${main.name}. Ganti setiap screenshot/visual produk dengan visual produk pengguna yang dibangun dari frame dan teks. Bangun section demi section dari atas, cocokkan dengan irisan referensi, dan bandingkan memakai TakeScreenshot.`
      : '';
    const system = `\n\n## DESIGN ENGINE (reference-first, wajib)\n${RULES_TEXT(spec)}${cloneRule}\n\nLOOP KRITIK: setelah layar selesai dibangun, panggil \`await Critique(screenId)\`. Hasilnya daftar pemeriksaan terukur (skala tipe, token, spasi, kontras, perataan, anti-slop) dengan id node dan cara memperbaikinya. Perbaiki SEMUA error dan sebanyak mungkin warning di tempat, lalu panggil Critique lagi. Ulangi sampai LULUS (skor ≥ 85, 0 error) atau ${rounds} putaran. Server juga menjalankan kritik yang sama setelah kamu selesai dan akan mengirimkan sisa masalahnya kembali kepadamu. Di ringkasan akhir sebutkan skor akhir dan sisa kelemahan dengan jujur.`;
    return { system, blocks, rounds, status: `Design engine aktif${main ? ` (mode tiru layout ${main.name}: outline + ${blocks.filter((b) => b.type === 'image').length} irisan halaman)` : ''}: spesifikasi dari ${spec.sources.map((s) => s.name).join(', ')}; kritik otomatis maksimal ${rounds} putaran.` };
  }

  /** Clone mode: a measured outline of the reference's sections (no copy text) and the whole page as slices. */
  async cloneBlocks(ref) {
    const out = [];
    const dir = path.join(this.refsDir, ref.id);
    let probe = null;
    try {
      probe = JSON.parse(fs.readFileSync(path.join(dir, 'probe.json'), 'utf8'));
    } catch {}
    if (probe) out.push({ type: 'text', text: sectionOutline(probe, ref) });
    const full = path.join(dir, 'full.png');
    if (fs.existsSync(full)) {
      const r = await sliceImage(`data:image/png;base64,${fs.readFileSync(full).toString('base64')}`, { targetWidth: 1000, sliceHeight: 1400, maxSlices: 8 });
      const scale = r.width / 1000;
      r.slices.forEach((data, i) => {
        const y0 = Math.round(i * 1400 * scale);
        out.push({ type: 'text', text: `REFERENSI ${ref.name}: irisan ${i + 1}/${r.slices.length}, y ${y0}–${Math.min(r.height, Math.round((i + 1) * 1400 * scale))}px (lebar asli ${r.width}px, gambar diperkecil). Tiru struktur dan ritmenya, bukan isinya.` });
        out.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } });
      });
      if (r.truncated) out.push({ type: 'text', text: `(Halaman referensi lebih panjang dari irisan yang dikirim.)` });
    }
    return out;
  }

  recordRun(run) {
    this.s.runs.push(run);
    this.s.runs = this.s.runs.slice(-30);
    this.save();
    this.emit();
  }
}

export { critiqueText };

/** Text outline of the reference page per section: geometry, background, heading sizes, cards. No copy text. */
export function sectionOutline(probe, ref = { name: 'referensi' }) {
  const W = probe.page?.w || 1440;
  // sections in page order; one that starts inside the previous one (overlay, nested wrapper) is skipped
  const secs = [];
  for (const s of (probe.sections || []).filter((s) => s.h > 40 && s.y >= 0).sort((a, b) => a.y - b.y)) {
    const prev = secs[secs.length - 1];
    if (prev && s.y < prev.y + prev.h - 40) continue;
    secs.push(s);
  }
  const lines = [`OUTLINE ${ref.name} (lebar ${W}px, tinggi terukur ${probe.page?.h || '?'}px; ${secs.length} section):`];
  secs.forEach((s, i) => {
    const inS = (o) => o.y >= s.y && o.y < s.y + s.h;
    const texts = (probe.texts || []).filter(inS);
    const big = texts.slice().sort((a, b) => b.size - a.size)[0];
    const aligns = big ? (Math.abs(big.x + big.w / 2 - W / 2) < 40 ? 'tengah' : big.x < W / 2 ? 'kiri' : 'kanan') : '-';
    const cards = (probe.boxes || []).filter((b) => inS(b) && b.w >= 160 && b.h >= 120 && b.w < W * 0.9 && (b.bg || b.border || b.shadow));
    const btns = (probe.buttons || []).filter(inS);
    const cardTxt = cards.length ? `${cards.length} kartu ~${Math.round(median(cards.map((c) => c.w)))}×${Math.round(median(cards.map((c) => c.h)))}px radius ${Math.round(median(cards.map((c) => c.radius || 0)))}${cards[0].bg ? ' latar ' + cards[0].bg : ''}` : 'tanpa kartu';
    lines.push(
      `${i + 1}. y ${s.y}, tinggi ${s.h}px, latar ${s.bg}, padding atas ${s.padTop ?? '?'} bawah ${s.padBottom ?? '?'}; judul terbesar ${big ? `${Math.round(big.size)}px/${big.weight} ${big.lines || 1} baris rata ${aligns} (${String(big.text || '').trim().split(/\s+/).length} kata)` : '-'}; ${texts.length} teks; ${cardTxt}; ${btns.length} tombol${btns.length ? ` (${btns.slice(0, 3).map((b) => `${b.w}×${b.h} r${b.radius}${b.bg ? ' ' + b.bg : ''}`).join(', ')})` : ''}.`,
    );
  });
  return lines.join('\n');
}

function median(a) {
  const v = a.slice().sort((x, y) => x - y);
  return v.length ? v[Math.floor(v.length / 2)] : 0;
}
