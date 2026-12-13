// Design engine (reference-first): references → measured spec → strict tokens/rules → build → automatic
// critique → revise until pass. State lives in <projects>/.design/state.json (atomic writes).
import fs from 'node:fs';
import path from 'node:path';
import { writeAtomic } from '../docstore.js';
import { captureReference } from './research.js';
import { buildSpec } from './spec.js';
import { critique, critiqueText } from './critique.js';
import { probeDoc, measure } from '../layout.js';
import { topLevelOf } from '../../shared/doc.js';
import { RULES_TEXT } from './rules.js';

export class DesignEngine {
  constructor({ dir, broadcast = () => {}, log = () => {} }) {
    this.dir = dir;
    this.refsDir = path.join(dir, 'refs');
    this.file = path.join(dir, 'state.json');
    this.broadcast = broadcast;
    this.log = log;
    this.busy = null;
    this.s = { refs: [], selected: [], spec: null, settings: { surface: 'landing', theme: 'auto', brand: {}, maxRounds: 3 }, critiques: {}, runs: [] };
    try {
      if (fs.existsSync(this.file)) this.s = { ...this.s, ...JSON.parse(fs.readFileSync(this.file, 'utf8')) };
    } catch (e) {
      this.log('state design engine rusak, mulai kosong: ' + e.message);
    }
  }
  save() {
    writeAtomic(this.file, JSON.stringify(this.s));
  }
  publicState() {
    const { refs, selected, spec, settings, critiques, runs } = this.s;
    return { refs, selected, spec, settings, critiques, runs: runs.slice(-10), busy: this.busy };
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

  // ---------- spec ----------
  buildSpec() {
    const refs = this.s.selected.map((id) => this.s.refs.find((r) => r.id === id)).filter(Boolean);
    const { surface, theme, brand } = this.s.settings;
    this.s.spec = buildSpec(refs, { surface, theme, brand });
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
    return report;
  }

  // ---------- generation briefing ----------
  /** Text + images given to Claude when a chat run uses the design engine. */
  briefing({ maxRounds } = {}) {
    const spec = this.s.spec;
    if (!spec) throw new Error('Buat spesifikasi dulu di tab Design engine (tambah referensi → Ekstrak spesifikasi).');
    const rounds = maxRounds || this.s.settings.maxRounds || 3;
    const blocks = [];
    blocks.push({ type: 'text', text: `${spec.markdown}\n\nVariabel token di atas SUDAH ditambahkan ke dokumen. Pakai variabelnya ($color.*, $font.*, $size.*, $space.*, $radius.*), jangan nilai literal.` });
    for (const src of spec.sources.slice(0, 3)) {
      const ref = this.s.refs.find((r) => r.id === src.id);
      const f = ref && path.join(this.refsDir, ref.id, 'view.jpg');
      if (!f || !fs.existsSync(f)) continue;
      blocks.push({ type: 'text', text: `REFERENSI ${ref.name} (${ref.url}), bagian atas halaman. Ambil kualitasnya yang terukur di spesifikasi; jangan salin logo, copy, ilustrasi, atau layout persisnya.` });
      blocks.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: fs.readFileSync(f).toString('base64') } });
    }
    const system = `\n\n## DESIGN ENGINE (reference-first, wajib)\n${RULES_TEXT(spec)}\n\nLOOP KRITIK: setelah layar selesai dibangun, panggil \`await Critique(screenId)\`. Hasilnya daftar pemeriksaan terukur (skala tipe, token, spasi, kontras, perataan, anti-slop) dengan id node dan cara memperbaikinya. Perbaiki SEMUA error dan sebanyak mungkin warning di tempat, lalu panggil Critique lagi. Ulangi sampai LULUS (skor ≥ 85, 0 error) atau ${rounds} putaran. Server juga menjalankan kritik yang sama setelah kamu selesai dan akan mengirimkan sisa masalahnya kembali kepadamu. Di ringkasan akhir sebutkan skor akhir dan sisa kelemahan dengan jujur.`;
    return { system, blocks, rounds, status: `Design engine aktif: spesifikasi dari ${spec.sources.map((s) => s.name).join(', ')}; kritik otomatis maksimal ${rounds} putaran.` };
  }

  recordRun(run) {
    this.s.runs.push(run);
    this.s.runs = this.s.runs.slice(-30);
    this.save();
    this.emit();
  }
}

export { critiqueText };
