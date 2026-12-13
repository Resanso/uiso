// The owner's taste library: designs, sections and references marked liked/disliked with a short note.
// Stored under projects/.design/taste (JSON + downsized images). It is fed into research ranking (text),
// the generation briefing (text) and the visual judge (text + a few images), so trial and error accumulates.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { writeAtomic } from '../docstore.js';

export const VERDICTS = ['like', 'dislike'];
export const KINDS = ['design', 'section', 'reference'];
const VERDICT_ID = { like: 'disukai', dislike: 'tidak disukai' };
const KIND_ID = { design: 'desain', section: 'section', reference: 'referensi' };

export class TasteLibrary {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'taste.json');
    this.imgDir = path.join(dir, 'taste');
    fs.mkdirSync(this.imgDir, { recursive: true });
    this.items = [];
    try {
      if (fs.existsSync(this.file)) this.items = JSON.parse(fs.readFileSync(this.file, 'utf8')).items || [];
    } catch {}
  }
  save() {
    writeAtomic(this.file, JSON.stringify({ items: this.items }, null, 1));
  }
  list() {
    return this.items.slice().sort((a, b) => (a.at < b.at ? 1 : -1));
  }
  /**
   * @param e { kind, verdict, note, title, tags?, brief?, source?, images?: [Buffer|base64 jpeg] }
   */
  add(e) {
    if (!VERDICTS.includes(e.verdict)) throw new Error('verdict harus like|dislike');
    const kind = KINDS.includes(e.kind) ? e.kind : 'design';
    const note = String(e.note || '').trim().slice(0, 600);
    if (!note) throw new Error('Tulis catatan singkat: apa yang disukai/tidak disukai.');
    const id = 't' + crypto.randomBytes(4).toString('hex');
    const files = [];
    (e.images || []).slice(0, 3).forEach((img, i) => {
      const buf = Buffer.isBuffer(img) ? img : Buffer.from(String(img), 'base64');
      const f = `${id}-${i}.jpg`;
      fs.writeFileSync(path.join(this.imgDir, f), buf);
      files.push(f);
    });
    const item = {
      id,
      at: new Date().toISOString(),
      kind,
      verdict: e.verdict,
      note,
      title: String(e.title || '').slice(0, 120),
      tags: (e.tags || []).map(String).slice(0, 8),
      brief: String(e.brief || '').slice(0, 400),
      source: e.source || null,
      images: files,
      ...(e.scores ? { scores: cleanScores(e.scores) } : {}),
    };
    this.items.push(item);
    this.save();
    return item;
  }
  /** Fixed per-criterion reference scores (1–10) that calibrate the visual judge for this anchor. */
  setScores(id, scores) {
    const it = this.items.find((x) => x.id === id);
    if (!it) throw new Error('Entri selera tidak ditemukan');
    it.scores = cleanScores(scores);
    this.save();
    return it;
  }
  remove(id) {
    const it = this.items.find((x) => x.id === id);
    if (!it) throw new Error('Entri selera tidak ditemukan');
    for (const f of it.images || []) fs.rmSync(path.join(this.imgDir, f), { force: true });
    this.items = this.items.filter((x) => x.id !== id);
    this.save();
  }
  imagePath(file) {
    const f = path.join(this.imgDir, path.basename(file));
    return fs.existsSync(f) ? f : null;
  }
  /** Entries most relevant to a brief first (shared words), then newest. */
  relevant(brief = '', limit = 12) {
    const words = new Set(String(brief).toLowerCase().match(/[a-z0-9]{4,}/g) || []);
    const score = (it) => {
      const w = String(`${it.title} ${it.brief} ${it.tags.join(' ')}`).toLowerCase().match(/[a-z0-9]{4,}/g) || [];
      return w.filter((x) => words.has(x)).length;
    };
    return this.items
      .map((it) => ({ it, s: score(it) }))
      .sort((a, b) => b.s - a.s || (a.it.at < b.it.at ? 1 : -1))
      .slice(0, limit)
      .map((x) => x.it);
  }
  /** Text block for prompts (ranking, briefing, judge). Empty string when the library is empty. */
  text(brief = '', limit = 12) {
    const items = this.relevant(brief, limit);
    if (!items.length) return '';
    const line = (it) => `- [${VERDICT_ID[it.verdict]} · ${KIND_ID[it.kind]}] ${it.title ? it.title + ': ' : ''}${it.note}`;
    const likes = items.filter((i) => i.verdict === 'like');
    const dislikes = items.filter((i) => i.verdict === 'dislike');
    return [
      'SELERA PEMILIK (pustaka selera, dikumpulkan dari percobaan sebelumnya; hormati ini lebih dari selera umum):',
      ...likes.map(line),
      ...dislikes.map(line),
    ].join('\n');
  }
  /** Up to n image anchors for the judge: [{ item, file }]. Likes first, then dislikes, most relevant first. */
  anchors(brief = '', n = 2) {
    const items = this.relevant(brief, 20).filter((i) => i.images?.length);
    const pick = [items.find((i) => i.verdict === 'like'), items.find((i) => i.verdict === 'dislike')].filter(Boolean);
    for (const i of items) if (pick.length < n && !pick.includes(i)) pick.push(i);
    return pick.slice(0, n).map((item) => ({ item, file: this.imagePath(item.images[0]) })).filter((x) => x.file);
  }
}

function cleanScores(x) {
  const out = {};
  for (const [k, v] of Object.entries(x || {})) if (/^[a-z_]{3,30}$/.test(k) && Number.isFinite(Number(v))) out[k] = Math.max(1, Math.min(10, Number(v)));
  return out;
}
