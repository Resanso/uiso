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

export class DesignEngine {
  constructor({ dir, broadcast = () => {}, log = () => {} }) {
    this.dir = dir;
    this.refsDir = path.join(dir, 'refs');
    this.file = path.join(dir, 'state.json');
    this.broadcast = broadcast;
    this.log = log;
    this.busy = null;
    this.s = { refs: [], selected: [], spec: null, settings: { surface: 'landing', theme: 'auto', mode: 'inspire', brand: {}, maxRounds: 3 }, critiques: {}, runs: [] };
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
  async briefing({ maxRounds } = {}) {
    const spec = this.s.spec;
    if (!spec) throw new Error('Buat spesifikasi dulu di tab Design engine (tambah referensi → Ekstrak spesifikasi).');
    const rounds = maxRounds || this.s.settings.maxRounds || 3;
    const blocks = [];
    blocks.push({ type: 'text', text: `${spec.markdown}\n\nVariabel token di atas SUDAH ditambahkan ke dokumen. Pakai variabelnya ($color.*, $font.*, $size.*, $space.*, $radius.*), jangan nilai literal.` });
    const clone = this.s.settings.mode === 'clone';
    const main = clone ? this.s.refs.find((r) => r.id === spec.sources[0]?.id) : null;
    if (main) blocks.push(...(await this.cloneBlocks(main)));
    for (const src of clone ? [] : spec.sources.slice(0, 3)) {
      const ref = this.s.refs.find((r) => r.id === src.id);
      const f = ref && path.join(this.refsDir, ref.id, 'view.jpg');
      if (!f || !fs.existsSync(f)) continue;
      blocks.push({ type: 'text', text: `REFERENSI ${ref.name} (${ref.url}), bagian atas halaman. Ambil kualitasnya yang terukur di spesifikasi; jangan salin logo, copy, ilustrasi, atau layout persisnya.` });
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
