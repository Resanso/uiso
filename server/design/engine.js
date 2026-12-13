// Design engine (reference-first): references → measured spec → strict tokens/rules → build → automatic
// critique → revise until pass. State lives in <projects>/.design/state.json (atomic writes).
import fs from 'node:fs';
import path from 'node:path';
import { writeAtomic } from '../docstore.js';
import { captureReference } from './research.js';
import { buildSpec } from './spec.js';
import { critique, critiqueText } from './critique.js';
import { probeDoc, measure, sliceImage } from '../layout.js';
import { topLevelOf } from '../../shared/doc.js';
import { RULES_TEXT } from './rules.js';
import { classifyPrompt, discoverPrompt, discoverAppPrompt, rankPrompt, parseJson, categoryKey, cleanCandidates, heuristicScore, combineScore, selectReferences, rolesText, metricsLine, ROLES, isAppBrief, uiClass, appAdjust, KIND_LABEL_ID } from './discover.js';
import { normalizeStructure, structureText } from './structure.js';
import { RESEARCH_MODELS } from './llm.js';

// research made by an older pipeline (no app-UI classification / structure) is redone, never reused
export const CACHE_VERSION = 2;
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

export class DesignEngine {
  constructor({ dir, broadcast = () => {}, log = () => {} }) {
    this.dir = dir;
    this.refsDir = path.join(dir, 'refs');
    this.file = path.join(dir, 'state.json');
    this.broadcast = broadcast;
    this.log = log;
    this.busy = null;
    this.cacheDir = path.join(dir, 'research-cache');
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
    return { refs, selected, spec, settings, critiques, runs: runs.slice(-10), busy: this.busy, research, pinned: pinned || [] };
  }
  emit(extra = {}) {
    this.broadcast({ type: 'design', state: this.publicState(), ...extra });
  }
  status(text) {
    this.broadcast({ type: 'design-status', text });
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
      // 2. cache or discover + capture + rank
      const cached = force || candidates ? null : this.readCache(R.category);
      if (cached) {
        R.candidates = cached.candidates;
        R.cached = true;
        step(`Memakai riset tersimpan untuk kategori ini (${new Date(cached.at).toLocaleDateString('id-ID')}, ${cached.candidates.filter((c) => c.status === 'ok').length} referensi terukur).`);
      } else {
        // capture + measure + rank one batch of candidates (first pass, then an optional second pass)
        const evaluate = async (list) => {
          await pool(list, 3, async (c) => {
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
            const images = [];
            for (const c of ok) {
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
              const r = await call({ prompt: rankPrompt(cls, brief, ok) + '\nGambar dilampirkan berurutan sesuai catatan "gambar N" tiap kandidat.', images, model: RESEARCH_MODELS.judge, maxTurns: 1 });
              const scores = parseJson(r.text)?.scores || [];
              ok.forEach((c, i) => {
                c.llm = scores.find((x) => Number(x.i) === i + 1) || null;
              });
            } catch (e) {
              step('Penilaian model gagal, memakai skor terukur saja: ' + e.message);
            }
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
        let list = candidates;
        if (!list && this.llm) {
          step(app ? 'Mencari layar aplikasi nyata (pusat bantuan, docs, changelog, demo publik, galeri layar aplikasi, tur produk) via pencarian web…' : `Mencari UI nyata yang sudah rilis (galeri situs nyata + situs produk sekategori) via pencarian web…`);
          list = parseJson((await call({ prompt: app ? discoverAppPrompt(cls) : discoverPrompt(cls), model: RESEARCH_MODELS.judge, web: true, maxTurns: 16 })).text)?.candidates;
        }
        if (!list && this.mockCandidates) {
          // mock mode searches the local demo pages; the feed still shows what is being looked for
          R.queries.push({ ms: Date.now() - t0, kind: 'search', text: `${cls.productType} ${cls.screenType} (halaman demo lokal)` });
          this.emit();
          list = this.mockCandidates(cls);
        }
        const found = cleanCandidates(list || [], { max: 8, app });
        if (!found.length) throw new Error('Riset tidak menemukan kandidat UI nyata. Tambahkan referensi sendiri atau ulangi dengan brief yang lebih spesifik.');
        R.candidates = found.map((c) => ({ ...c, status: 'antre' }));
        step(`${found.length} kandidat ditemukan: ${found.map((c) => `${c.name} (${KIND_LABEL_ID[c.kind] || c.kind})`).join(', ')}. Menangkap dan mengukur…`);
        await evaluate(R.candidates);
        // app briefs: too few real app screens → a second, stricter search for pages proven to show the app
        const appCount = () => R.candidates.filter((c) => c.status === 'ok' && c.ui === 'app').length;
        if (app && this.llm && !candidates && appCount() < 2 && !signal?.aborted) {
          const tried = R.candidates.map((c) => c.host);
          step(`Baru ${appCount()} kandidat yang menampilkan layar aplikasi nyata. Riset tahap 2: mencari halaman yang terbukti memuat screenshot aplikasi (diperiksa dengan WebFetch)…`);
          let more = null;
          try {
            more = parseJson((await call({ prompt: discoverAppPrompt(cls, { max: 6, skipHosts: tried, second: true }), model: RESEARCH_MODELS.judge, web: true, maxTurns: 28 })).text)?.candidates;
          } catch (e) {
            step('Riset tahap 2 gagal: ' + e.message);
          }
          const extra = cleanCandidates(more || [], { max: 6, app, skipHosts: tried }).map((c) => ({ ...c, status: 'antre', pass: 2 }));
          if (extra.length) {
            step(`Tahap 2: ${extra.length} kandidat baru: ${extra.map((c) => `${c.name} (${KIND_LABEL_ID[c.kind] || c.kind})`).join(', ')}. Menangkap dan menilai…`);
            R.candidates.push(...extra);
            this.emit();
            await evaluate(extra);
          }
        }
        if (!R.candidates.some((c) => c.status === 'ok')) throw new Error('Tidak ada kandidat yang bisa ditangkap (robots.txt, login, atau gagal dimuat).');
        R.candidates.sort((a, b) => (b.total || -1) - (a.total || -1));
        this.writeCache(R.category, { v: CACHE_VERSION, at: R.at, cls, candidates: R.candidates });
      }
      this.chooseFromResearch();
      R.status = 'selesai';
      step(`Referensi terpilih: ${R.chosen.text}.`);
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
    const cands = R.candidates.filter((c) => c.refId).map((c) => ({ id: c.refId, ok: c.status === 'ok', total: c.total || 0, llm: c.llm, pinned: pinned.includes(c.refId), boost: c.boost }));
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
  buildSpec() {
    const refs = this.s.selected.map((id) => this.s.refs.find((r) => r.id === id)).filter(Boolean);
    const { surface, theme, brand } = this.s.settings;
    // roles from the automatic research, while its chosen set is still the selection
    const ch = this.s.research?.chosen;
    const roles = ch && ch.ids.length === this.s.selected.length && ch.ids.every((id) => this.s.selected.includes(id)) ? ch.roles : null;
    this.s.spec = buildSpec(refs, { surface, theme, brand, roles });
    this.save();
    this.emit();
    return this.s.spec;
  }

  // ---------- critique ----------
  /** Critique a top-level frame of `doc`. Stores the report and broadcasts it. */
  async critique(doc, topId, { round = 1, source = 'server' } = {}) {
    const top = topLevelOf(doc, topId);
    if (!top) throw new Error(`Layar "${topId}" tidak ditemukan`);
    const [probe, m] = await Promise.all([probeDoc(doc, top.id), measure(doc, [top.id], top.theme || 'light')]);
    const problems = Object.fromEntries(Object.entries(m.bounds).map(([id, b]) => [id, b.problems || []]));
    const report = critique({ doc, top, probe, problems, spec: this.s.spec, round });
    const prev = this.s.critiques[top.id];
    report.source = source;
    report.history = [...(prev?.history || []), { round, source, score: report.score, pass: report.pass, at: report.at }].slice(-40);
    this.s.critiques[top.id] = report;
    this.save();
    this.emit({ critique: top.id });
    this.onCritique?.(report, top);
    return report;
  }

  // ---------- generation briefing ----------
  /** Text + images given to Claude when a chat run uses the design engine. */
  async briefing({ maxRounds } = {}) {
    const spec = this.s.spec;
    if (!spec) throw new Error('Buat spesifikasi dulu di tab Design engine (tambah referensi → Ekstrak spesifikasi).');
    const rounds = maxRounds || this.s.settings.maxRounds || 3;
    const blocks = [];
    blocks.push({ type: 'text', text: `${spec.markdown}\n\nVariabel token di atas SUDAH ditambahkan ke dokumen. Pakai variabelnya ($color.*, $font.*, $size.*, $space.*, $radius.*), jangan nilai literal.` });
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
