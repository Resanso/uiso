// Art-directed imagery without an image generator (owner's decision: no local model):
// - pickPhotos: candidates from Openverse + Wikimedia Commons (open licenses only), shown to Claude vision as a
//   numbered contact sheet; it picks a set that belongs together (light, palette, viewpoint) and a shared grade;
//   the set is downloaded, graded the same way, and every photo keeps its credit.
// - treatPhoto: grade / duotone / mono + crop of one photo, credit inherited from the original.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { searchOpenverse, searchWikimedia, downloadCandidate, inheritCredit } from './assets.js';
import { contactSheet, treatImage } from '../layout.js';
import { parseJson } from './discover.js';

const HEX = /^#[0-9a-f]{6}$/i;

export function pickPrompt({ query, count, mood = '', palette = [], brief = '', n }) {
  return [
    `You are the photo editor of a design studio. The contact sheet shows ${n} openly licensed photos (numbered) found for "${query}".`,
    brief ? `The page: ${brief}` : '',
    mood ? `Wanted mood / use: ${mood}` : '',
    palette.length ? `Page palette: ${palette.join(', ')}` : '',
    `Pick ${count} photos that work TOGETHER as one art-directed set on the same page: similar light and colour temperature, a consistent viewpoint family, real and specific (no stock-smile poses), no visible text, watermarks or logos, no collages or screenshots, sharp and well composed. Prefer fewer good ones over filling the count with weak ones.`,
    'Then choose one shared grade that pulls the set together and suits the palette: a shadow colour (dark, slightly tinted) and a highlight colour (light, warm or cool).',
    'Reply JSON only: {"pick":[numbers in order of preference],"why":"one sentence","grade":{"shadow":"#rrggbb","highlight":"#rrggbb","strength":0.2-0.5}}',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function normalizePick(j, n, count) {
  const pick = [...new Set((Array.isArray(j?.pick) ? j.pick : []).map(Number).filter((x) => Number.isInteger(x) && x >= 1 && x <= n))].slice(0, count);
  const g = j?.grade || {};
  const grade = HEX.test(g.shadow) && HEX.test(g.highlight) ? { shadow: g.shadow, highlight: g.highlight, strength: Math.max(0.1, Math.min(0.6, Number(g.strength) || 0.3)) } : null;
  return { pick, grade, why: String(j?.why || '').slice(0, 300) };
}

const STOP = new Set(['a', 'an', 'the', 'of', 'at', 'in', 'on', 'with', 'and', 'for', 'to', 'by', 'from', 'young', 'old', 'happy', 'smiling', 'beautiful', 'modern', 'asian', 'indonesian', 'working', 'using', 'holding', 'sitting', 'standing']);
/** The core of an over-specific query: up to three content words, last ones first (usually the subject). */
export function shortQuery(q) {
  const w = String(q).toLowerCase().replace(/[^a-z\s-]/g, ' ').split(/\s+/).filter((x) => x.length > 2 && !STOP.has(x));
  return w.slice(-3).join(' ');
}

async function thumbData(c, fetchImpl) {
  try {
    const r = await fetchImpl(c.thumb, { headers: { 'User-Agent': 'mini-pen/0.1' }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length < 2000) return null;
    const type = /png/.test(r.headers.get('content-type') || '') ? 'png' : 'jpeg';
    return `data:image/${type};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

/** Grade / crop one downloaded photo. url = '/assets/<file>'. Returns a new asset with the original's credit. */
export async function treatPhoto({ url, dir, mode = 'grade', shadow, highlight, strength = 0.3, aspect = null }) {
  const file = path.basename(String(url || ''));
  const src = path.join(dir, file);
  if (!file || !fs.existsSync(src)) throw new Error(`Treat: gambar ${url} tidak ada di /assets`);
  const opts = { mode, shadow: HEX.test(shadow) ? shadow : '#1d2530', highlight: HEX.test(highlight) ? highlight : '#f3e9dc', strength: Math.max(0, Math.min(1, Number(strength) || 0.3)), aspect };
  const out = 'tr-' + crypto.createHash('sha1').update(file + JSON.stringify(opts)).digest('hex').slice(0, 12) + '.jpg';
  const fp = path.join(dir, out);
  let size = null;
  if (!fs.existsSync(fp)) {
    const r = await treatImage(`data:image/${file.endsWith('.png') ? 'png' : 'jpeg'};base64,${fs.readFileSync(src).toString('base64')}`, opts);
    fs.writeFileSync(fp, Buffer.from(r.data, 'base64'));
    size = { width: r.width, height: r.height };
  }
  inheritCredit(dir, file, out, opts);
  return { url: `/assets/${out}`, original: `/assets/${file}`, ...size, treatment: opts };
}

/**
 * @param llm (opts) → {text}; null = no model (takes the first results)
 * @returns { photos:[{url, original, credit, title, creator, license, width, height}], why, grade }
 */
export async function pickPhotos({ query, count = 3, mood = '', palette = [], brief = '', orientation = null, treat = true, aspect = null, dir, llm = null, model, fetchImpl = fetch }) {
  const queries = (Array.isArray(query) ? query : [query]).map((q) => String(q || '').trim()).filter(Boolean).slice(0, 3);
  if (!queries.length) throw new Error('PickPhotos: beri kata kunci (bahasa Inggris, konkret), boleh array beberapa kata kunci.');
  fs.mkdirSync(dir, { recursive: true });
  const want = Math.max(1, Math.min(6, Number(count) || 3));
  const search = async (qs) => (await Promise.all(qs.flatMap((q) => [searchOpenverse(q, { n: 8, orientation, fetchImpl }).catch(() => []), searchWikimedia(q, { n: 4, fetchImpl }).catch(() => [])]))).flat();
  let found = await search(queries);
  // very specific queries ("young asian woman software engineer at laptop") often find nothing: retry with the core words
  if (found.length < want) {
    const short = [...new Set(queries.map(shortQuery).filter((q) => q && !queries.includes(q)))];
    if (short.length) found = found.concat(await search(short));
  }
  const seen = new Set();
  const cands = found.filter((c) => !seen.has(c.key) && seen.add(c.key)).slice(0, 16);
  const thumbs = await Promise.all(cands.map((c) => thumbData(c, fetchImpl)));
  const usable = cands.map((c, i) => ({ c, t: thumbs[i] })).filter((x) => x.t);
  if (!usable.length) throw new Error(`PickPhotos: tidak ada foto berlisensi terbuka untuk ${queries.map((q) => `"${q}"`).join(', ')}. Coba kata kunci lain, atau pakai Showcase/komposisi UI sebagai visual utama.`);
  let pick = usable.slice(0, want).map((_, i) => i + 1);
  let grade = null;
  let why = '';
  if (llm) {
    try {
      const sheet = await contactSheet(usable.map((x) => x.t), { cols: 4, cell: 280 });
      const r = await llm({ prompt: pickPrompt({ query: queries.join(' / '), count: want, mood, palette, brief, n: usable.length }), images: [sheet], model, maxTurns: 1 });
      const p = normalizePick(parseJson(r.text), usable.length, want);
      if (p.pick.length) pick = p.pick;
      grade = p.grade;
      why = p.why;
    } catch {}
  }
  const photos = [];
  for (const n of pick) {
    const { c } = usable[n - 1];
    let ph;
    try {
      ph = await downloadCandidate(c, dir, { fetchImpl, query: queries.join(' / ') });
    } catch {
      continue;
    }
    if (treat) {
      const t = await treatPhoto({ url: ph.url, dir, mode: 'grade', ...(grade || {}), aspect }).catch(() => null);
      if (t) ph = { ...ph, url: t.url, original: ph.url, width: t.width || ph.width, height: t.height || ph.height };
    }
    photos.push(ph);
  }
  if (!photos.length) throw new Error('PickPhotos: semua foto terpilih gagal diunduh; coba lagi atau kata kunci lain.');
  return { photos, why, grade, candidates: usable.length };
}
