// Taste engine: a curated library of display/text font pairings and colour worlds, chosen per brief.
// Typography and colour become structural choices (a pairing with its own weights and tracking, a world where
// every colour has one job) instead of size tweaks. Candidates come from this library AND from the researched
// references (their measured fonts and read palette); the owner's taste library steers the choice.
// Every font here is a Google Font with a variable weight range (or a declared single weight).
import { hexToOklch, chroma, contrast, toHex } from './color.js';

export const FONT_PAIRS = [
  { id: 'bricolage-instrument', ratio: 5.2, name: 'Bricolage + Instrument', display: 'Bricolage Grotesque', text: 'Instrument Sans', mono: 'JetBrains Mono', displayWeight: 700, track: -0.035, cls: ['grotesk', 'expressive'], mood: ['creative', 'warm', 'bold', 'design', 'kreatif', 'berani', 'hangat', 'tool', 'startup'], note: 'grotesk ekspresif dengan sudut tinta, isi yang tenang' },
  { id: 'schibsted-hanken', ratio: 5.4, name: 'Schibsted + Hanken', display: 'Schibsted Grotesk', text: 'Hanken Grotesk', mono: 'JetBrains Mono', displayWeight: 800, track: -0.04, cls: ['grotesk'], mood: ['confident', 'editorial', 'news', 'product', 'tegas', 'percaya diri', 'premium', 'saas'], note: 'grotesk padat sangat tebal untuk judul pendek yang menghantam' },
  { id: 'instrument-serif-inter', ratio: 6, name: 'Instrument Serif + Inter Tight', display: 'Instrument Serif', text: 'Inter Tight', mono: 'JetBrains Mono', displayWeight: 400, track: -0.02, cls: ['serif', 'editorial'], mood: ['editorial', 'premium', 'elegant', 'calm', 'design', 'ai', 'elegan', 'tenang', 'mewah', 'kurasi'], note: 'serif display ramping kontras tinggi (hanya w400, besar) melawan grotesk rapat' },
  { id: 'fraunces-manrope', ratio: 5, name: 'Fraunces + Manrope', display: 'Fraunces', text: 'Manrope', mono: null, displayWeight: 600, track: -0.025, cls: ['serif', 'soft'], mood: ['warm', 'human', 'friendly', 'food', 'lifestyle', 'hangat', 'ramah', 'manusiawi', 'keluarga'], note: 'serif lembut bertekstur, isi geometris bersih' },
  { id: 'newsreader-geist', ratio: 5.4, name: 'Newsreader + Geist', display: 'Newsreader', text: 'Geist', mono: 'Geist Mono', displayWeight: 500, track: -0.02, cls: ['serif', 'editorial'], mood: ['editorial', 'research', 'thoughtful', 'riset', 'jurnal', 'tenang', 'cerdas'], note: 'serif baca-berita untuk judul, grotesk teknis untuk isi' },
  { id: 'space-plex', ratio: 4.8, name: 'Space Grotesk + IBM Plex', display: 'Space Grotesk', text: 'IBM Plex Sans', mono: 'IBM Plex Mono', displayWeight: 700, track: -0.03, cls: ['grotesk', 'technical'], mood: ['technical', 'developer', 'data', 'engineering', 'teknis', 'developer', 'presisi'], note: 'grotesk berkarakter teknis, isi IBM Plex, mono untuk data' },
  { id: 'geist-mono', ratio: 4.6, name: 'Geist + Geist Mono', display: 'Geist', text: 'Geist', mono: 'Geist Mono', displayWeight: 600, track: -0.04, cls: ['grotesk', 'technical'], mood: ['developer', 'minimal', 'infrastructure', 'tool', 'developer', 'minimal', 'cepat'], note: 'satu keluarga rapat, mono sebagai suara kedua' },
  { id: 'syne-inter', ratio: 5.4, name: 'Syne + Inter', display: 'Syne', text: 'Inter', mono: null, displayWeight: 700, track: -0.02, cls: ['display', 'expressive'], mood: ['creative', 'agency', 'art', 'bold', 'kreatif', 'seni', 'berani', 'unik'], note: 'display lebar nyeleneh untuk identitas kreatif' },
  { id: 'unbounded-onest', ratio: 4.6, name: 'Unbounded + Onest', display: 'Unbounded', text: 'Onest', mono: null, displayWeight: 700, track: -0.03, cls: ['display', 'rounded'], mood: ['playful', 'consumer', 'young', 'game', 'ceria', 'muda', 'game', 'konsumen'], note: 'display lebar membulat, isi netral hangat' },
  { id: 'sora-inter', ratio: 4.6, name: 'Sora + Inter', display: 'Sora', text: 'Inter', mono: 'JetBrains Mono', displayWeight: 600, track: -0.03, cls: ['geometric'], mood: ['fintech', 'ai', 'modern', 'clean', 'keuangan', 'bersih', 'modern'], note: 'geometris tenang dengan sedikit karakter' },
  { id: 'jakarta-solo', ratio: 4.8, name: 'Plus Jakarta Sans', display: 'Plus Jakarta Sans', text: 'Plus Jakarta Sans', mono: null, displayWeight: 800, track: -0.035, cls: ['geometric'], mood: ['friendly', 'indonesia', 'local', 'commerce', 'ramah', 'lokal', 'umkm', 'toko'], note: 'geometris ramah dari Jakarta, kontras lewat berat' },
  { id: 'familjen-public', ratio: 4.6, name: 'Familjen + Public Sans', display: 'Familjen Grotesk', text: 'Public Sans', mono: null, displayWeight: 700, track: -0.03, cls: ['grotesk'], mood: ['civic', 'trust', 'health', 'calm', 'terpercaya', 'kesehatan', 'pemerintah'], note: 'grotesk hangat yang bisa dipercaya' },
  { id: 'bodoni-work', ratio: 6, name: 'Bodoni Moda + Work Sans', display: 'Bodoni Moda', text: 'Work Sans', mono: null, displayWeight: 600, track: -0.02, cls: ['serif', 'luxury'], mood: ['luxury', 'fashion', 'beauty', 'mewah', 'fashion', 'kecantikan', 'butik'], note: 'didone mewah untuk judul, grotesk lebar untuk isi' },
  { id: 'archivo-poster', ratio: 6.2, name: 'Archivo (poster)', display: 'Archivo', text: 'Archivo', mono: 'JetBrains Mono', displayWeight: 900, track: -0.045, cls: ['grotesk', 'poster'], mood: ['bold', 'sport', 'event', 'loud', 'berani', 'olahraga', 'acara', 'keras'], note: 'grotesk poster sangat tebal dan rapat, satu keluarga' },
  { id: 'mono-led', ratio: 4.2, name: 'JetBrains Mono + Inter', display: 'JetBrains Mono', text: 'Inter', mono: 'JetBrains Mono', displayWeight: 700, track: -0.05, cls: ['mono', 'technical'], mood: ['terminal', 'cli', 'hacker', 'developer', 'api', 'terminal', 'kode'], note: 'mono sebagai suara judul: produk untuk orang yang hidup di terminal' },
  { id: 'dmsans-dmserif', ratio: 4.8, name: 'DM Serif Text + DM Sans', display: 'DM Serif Text', text: 'DM Sans', mono: null, displayWeight: 400, track: -0.01, cls: ['serif', 'soft'], mood: ['education', 'community', 'warm', 'pendidikan', 'komunitas', 'hangat'], note: 'serif ramah (w400) dengan sans sekeluarga' },
  { id: 'inter-tight', ratio: 4.6, name: 'Inter Tight + Inter', display: 'Inter Tight', text: 'Inter', mono: 'JetBrains Mono', displayWeight: 700, track: -0.035, cls: ['grotesk', 'neutral'], mood: ['neutral', 'saas', 'enterprise', 'netral'], note: 'netral; dipakai hanya bila brief minta netral' },
];

// single-weight / limited families: the renderer must request only weights that exist
export const FONT_WEIGHTS = {
  'Instrument Serif': [400, 400], 'DM Serif Text': [400, 400], 'DM Serif Display': [400, 400], 'Archivo Black': [400, 400],
  'Space Grotesk': [300, 700], 'Instrument Sans': [400, 700], 'Familjen Grotesk': [400, 700], 'Schibsted Grotesk': [400, 900], 'Bricolage Grotesque': [200, 800],
  'IBM Plex Sans': [100, 700], 'IBM Plex Mono': [100, 700], 'Syne': [400, 800], 'Sora': [100, 800], 'Manrope': [200, 800], 'Plus Jakarta Sans': [200, 800],
  'Newsreader': [200, 800], 'JetBrains Mono': [100, 800], 'Bodoni Moda': [400, 900], 'Fraunces': [100, 900], 'Onest': [100, 900], 'Unbounded': [200, 900],
  'Geist': [100, 900], 'Geist Mono': [100, 900], 'Hanken Grotesk': [100, 900], 'Public Sans': [100, 900], 'Work Sans': [100, 900], 'Archivo': [100, 900],
  'Inter': [100, 900], 'Inter Tight': [100, 900], 'DM Sans': [100, 1000], 'Figtree': [300, 900],
};
/** Clamp a requested weight into what the family has (unknown families pass through). */
export function clampWeight(family, w) {
  const r = FONT_WEIGHTS[family];
  return r ? Math.max(r[0], Math.min(r[1], w)) : w;
}

// colour worlds: tokens for one theme + colour roles, each colour with ONE job
const W = (o) => o;
export const COLOR_WORLDS = [
  W({ id: 'studio-dusk', name: 'Studio senja', theme: 'dark', bg: '#0d1020', surface: '#151a2e', raised: '#1c2240', text: '#eef0f7', muted: '#9aa3bd', border: '#262d4a', accent: '#4f7cff', roles: [{ hex: '#ff8a3d', job: 'riset / sorotan hangat' }, { hex: '#b18cff', job: 'suara AI' }], mood: ['tech', 'creative', 'premium', 'glow', 'ai', 'design', 'malam', 'premium'], from: 'pustaka (dunia gelap bercahaya)' }),
  W({ id: 'porcelain-signal', name: 'Porselen + biru aksi + oranye riset', theme: 'light', bg: '#f5f7fb', surface: '#ffffff', raised: '#ffffff', text: '#0f1424', muted: '#5a6378', border: '#dfe4ee', accent: '#2b5cff', roles: [{ hex: '#ff7a1a', job: 'riset / sumber' }, { hex: '#12b981', job: 'lulus / hasil' }], mood: ['tool', 'design', 'ai', 'product', 'clear', 'jelas', 'produk', 'saas'], from: 'selera pemilik: tiap warna satu tugas (biru aksi, oranye riset)' }),
  W({ id: 'cobalt-field', name: 'Bidang kobalt', theme: 'light', bg: '#ffffff', surface: '#f2f4fb', raised: '#ffffff', text: '#0b1240', muted: '#4c5579', border: '#dde2f2', accent: '#2340ff', roles: [{ hex: '#ffd23f', job: 'sorotan / penanda' }, { hex: '#0b1240', job: 'pita gelap penutup' }], mood: ['confident', 'bold', 'color', 'startup', 'berani', 'tegas'], from: 'pustaka (bidang warna jenuh)' }),
  W({ id: 'paper-signal', name: 'Kertas + oranye sinyal', theme: 'light', bg: '#f6f6f3', surface: '#ecece6', raised: '#ffffff', text: '#141414', muted: '#5c5c57', border: '#dcdcd4', accent: '#ff4f1f', roles: [{ hex: '#1f4fff', job: 'tautan / data' }], mood: ['editorial', 'bold', 'print', 'research', 'editorial', 'cetak'], from: 'pustaka (editorial cetak)' }),
  W({ id: 'forest-terminal', name: 'Terminal hutan', theme: 'dark', bg: '#0b1410', surface: '#111d17', raised: '#16251e', text: '#e7f2ec', muted: '#8fa89b', border: '#1f3329', accent: '#3ddc84', roles: [{ hex: '#f5c84b', job: 'peringatan / sorotan' }], mood: ['developer', 'terminal', 'infrastructure', 'calm', 'developer', 'terminal'], from: 'pustaka (dev tool hijau-hitam)' }),
  W({ id: 'aurora-light', name: 'Aurora terang', theme: 'light', bg: '#fbfbfe', surface: '#f2f2fa', raised: '#ffffff', text: '#14122b', muted: '#5d5a78', border: '#e3e2f0', accent: '#5b4bff', roles: [{ hex: '#ff7a59', job: 'hangat / manusia' }, { hex: '#19c3b0', job: 'hasil / sukses' }], mood: ['ai', 'prompt', 'creative', 'friendly', 'ai', 'kreatif'], from: 'pustaka (medan warna di belakang input)' }),
  W({ id: 'clay-sun', name: 'Tanah liat + matahari', theme: 'light', bg: '#faf6f1', surface: '#f2ebe2', raised: '#ffffff', text: '#231a14', muted: '#6b5d52', border: '#e6dccf', accent: '#d9542b', roles: [{ hex: '#2f6f5e', job: 'tenang / alam' }], mood: ['warm', 'human', 'lifestyle', 'food', 'travel', 'hangat', 'manusiawi', 'kuliner', 'wisata'], from: 'pustaka (hangat material)' }),
  W({ id: 'swiss-red', name: 'Swiss merah', theme: 'light', bg: '#ffffff', surface: '#f3f3f3', raised: '#ffffff', text: '#0a0a0a', muted: '#555555', border: '#e2e2e2', accent: '#e5322d', roles: [], mood: ['swiss', 'precision', 'minimal', 'architecture', 'presisi', 'minimal'], from: 'pustaka (satu sinyal pada bidang besar)' }),
  W({ id: 'ember-night', name: 'Bara malam', theme: 'dark', bg: '#120d0b', surface: '#1b1411', raised: '#241b17', text: '#f6eee8', muted: '#b09e92', border: '#33271f', accent: '#ff6a2b', roles: [{ hex: '#ffd166', job: 'sorotan' }, { hex: '#7cc4ff', job: 'info / data' }], mood: ['cinematic', 'bold', 'creative', 'music', 'sinematik', 'malam'], from: 'pustaka (gelap hangat sinematik)' }),
  W({ id: 'ice-blueprint', name: 'Cetak biru es', theme: 'light', bg: '#eef3f8', surface: '#e3ebf3', raised: '#ffffff', text: '#0b2545', muted: '#4a6380', border: '#cdd9e6', accent: '#0a6cff', roles: [{ hex: '#ff5d3a', job: 'yang diukur / sorotan' }], mood: ['technical', 'engineering', 'data', 'hardware', 'teknis', 'presisi'], from: 'pustaka (gambar teknik)' }),
  W({ id: 'candy-pop', name: 'Permen pop', theme: 'light', bg: '#fff8fb', surface: '#fdeef5', raised: '#ffffff', text: '#1d1030', muted: '#6a5a7c', border: '#f1dce8', accent: '#ff3d7f', roles: [{ hex: '#3d5afe', job: 'aksi kedua / tautan' }, { hex: '#ffc400', job: 'hadiah / sorotan' }], mood: ['playful', 'consumer', 'young', 'social', 'ceria', 'muda', 'sosial'], from: 'pustaka (konsumen ceria)' }),
  W({ id: 'sage-calm', name: 'Sage tenang', theme: 'light', bg: '#f4f7f4', surface: '#e9efe9', raised: '#ffffff', text: '#17211b', muted: '#56645b', border: '#d8e1d9', accent: '#1f7a55', roles: [{ hex: '#e0a526', job: 'perhatian / target' }], mood: ['health', 'finance', 'calm', 'trust', 'kesehatan', 'keuangan', 'tenang'], from: 'pustaka (tenang terpercaya)' }),
  W({ id: 'deep-sea', name: 'Laut dalam', theme: 'dark', bg: '#061826', surface: '#0b2233', raised: '#112c40', text: '#e6f2fa', muted: '#8daabd', border: '#173a52', accent: '#00c2ff', roles: [{ hex: '#ffb020', job: 'peringatan / sorotan' }, { hex: '#5ef2a8', job: 'naik / sukses' }], mood: ['data', 'analytics', 'security', 'monitoring', 'data', 'analitik', 'keamanan'], from: 'pustaka (data di malam biru)' }),
  W({ id: 'graphite-lime', name: 'Grafit + limau', theme: 'dark', bg: '#121314', surface: '#1a1b1d', raised: '#222326', text: '#f2f3f0', muted: '#a0a39b', border: '#2c2e30', accent: '#c6ff3d', roles: [{ hex: '#7a7cff', job: 'AI / sekunder' }], mood: ['bold', 'developer', 'startup', 'fast', 'berani', 'cepat'], from: 'pustaka (grafit dengan sinyal limau)' }),
];

// ---------- scoring ----------
const words = (s) => new Set(String(s || '').toLowerCase().normalize('NFKD').split(/[^a-z0-9]+/).filter((w) => w.length > 2));
const overlap = (set, tags) => tags.reduce((n, t) => n + (t.split(' ').every((x) => set.has(x)) ? 1 : 0), 0);
const hueOf = (hex) => hexToOklch(hex)?.h ?? null;
const hueDist = (a, b) => (a == null || b == null ? 180 : Math.min(Math.abs(a - b), 360 - Math.abs(a - b)));
const HUES = { biru: 255, blue: 255, oranye: 55, orange: 55, merah: 25, red: 25, hijau: 150, green: 150, kuning: 95, yellow: 95, ungu: 300, purple: 300, violet: 300, pink: 350, teal: 190, tosca: 190 };

/** Typographic class of a measured family (proprietary names included). */
export function fontClass(name) {
  const n = String(name || '').toLowerCase();
  if (!n) return null;
  if (/mono|code|courier|consol/.test(n)) return 'mono';
  if (/serif|tiempos|times|georgia|garamond|caslon|bodoni|didot|playfair|fraunces|newsreader|lora|merriweather|freight|domaine|canela|recoleta|gt super|ogg|editorial|instrument serif|reckless|lyon|publico/.test(n) && !/sans/.test(n)) return 'serif';
  if (/syne|unbounded|clash|cabinet|druk|monument|neue machina|space grotesk|pp mori|migra/.test(n)) return 'display';
  if (/circular|sora|gt walsheim|futura|poppins|montserrat|jakarta|manrope|avenir|gilroy|product sans|google sans|figtree|outfit|urbanist/.test(n)) return 'geometric';
  return 'grotesk';
}

/** Typographic classes named in a vision reading of a pairing ("serif kontras tinggi", "grotesk rapat", "mono"…). */
function classesInText(t) {
  const s = String(t || '').toLowerCase();
  const out = [];
  if (/serif/.test(s) && !/sans[- ]?serif/.test(s)) out.push('serif');
  if (/mono/.test(s)) out.push('mono');
  if (/geometr|bulat|rounded/.test(s)) out.push('geometric');
  if (/grotes|sans/.test(s)) out.push('grotesk');
  if (/lebar|wide|display|nyeleneh|unik/.test(s)) out.push('display');
  return out;
}

/** Owner taste signals from the taste library items ({verdict, note}). */
export function tasteSignals(items = []) {
  const like = items.filter((i) => i.verdict === 'like').map((i) => i.note).join(' ').toLowerCase();
  const dislike = items.filter((i) => i.verdict === 'dislike').map((i) => i.note).join(' ').toLowerCase();
  const hues = Object.entries(HUES).filter(([w]) => new RegExp(`\\b${w}\\b`).test(like)).map(([, h]) => h);
  return {
    monoDislike: /monochrome|monokrom|near-black|one (grey|gray) accent|satu aksen|flat/.test(dislike),
    rolesLike: /one job|satu tugas|colou?r roles?|peran warna/.test(like),
    genericDislike: /generic|generik|template|wireframe|inter\b/.test(dislike),
    likedHues: [...new Set(hues)],
  };
}

/** A world built from the references' read palette (first chromatic = action, the rest = roles). */
export function worldFromReferences(refs) {
  const r = refs.find((x) => x.signature?.palette?.length && x.metrics?.color);
  if (!r) return null;
  const m = r.metrics.color;
  const bg = toHex(m.bg);
  const text = toHex(m.text);
  if (!bg || !text) return null;
  const chromatic = r.signature.palette.filter((p) => chroma(p.hex) >= 0.06);
  const accent = toHex(m.accent) && chroma(toHex(m.accent)) >= 0.06 ? toHex(m.accent) : chromatic[0]?.hex;
  if (!accent) return null;
  const roles = chromatic.filter((p) => hueDist(hueOf(p.hex), hueOf(accent)) > 25).slice(0, 2).map((p) => ({ hex: p.hex, job: p.job || 'peran' }));
  const dark = (hexToOklch(bg)?.l ?? 1) < 0.5;
  return { id: `ref:${r.id}`, name: `Dunia warna ${r.name}`, theme: dark ? 'dark' : 'light', bg, surface: toHex(m.surface) || null, raised: dark ? null : '#ffffff', text, muted: toHex(m.muted) || null, border: toHex(m.border) || null, accent, roles, mood: [], from: `referensi: ${r.name}`, derived: true };
}

/** A pairing from the references' measured fonts, when they are loadable Google fonts of the library. */
export function pairingFromReferences(refs, mapFont) {
  const r = refs.find((x) => x.metrics?.type?.headingFamily);
  if (!r) return null;
  const known = Object.keys(FONT_WEIGHTS);
  const d = mapFont(r.metrics.type.headingFamily, null);
  const t = mapFont(r.metrics.type.bodyFamily, d);
  if (!d || !known.includes(d) || d === 'Inter') return null;
  return { id: `ref:${r.id}`, name: `Huruf ${r.name}`, display: d, text: t && known.includes(t) ? t : d, mono: null, displayWeight: clampWeight(d, Math.round((r.metrics.type.displayWeight || 600) / 100) * 100), track: Math.max(-0.05, Math.min(0, r.metrics.type.displayTracking ?? -0.02)), cls: [fontClass(r.metrics.type.headingFamily)], mood: [], note: `terukur di ${r.name}`, derived: true };
}

/**
 * Score pairings and worlds for a brief. ctx: { cls, brief, refs (with metrics/signature), taste: items, surface }
 * → { pairs: [{...pair, score, why}], worlds: [{...world, score, why}] } sorted best first.
 */
export function scoreLooks({ cls = {}, brief = '', refs = [], taste = [], surface = 'landing', mapFont = null, hints = null, brandFont = null } = {}) {
  const w = words([brief, cls.productType, cls.tone, cls.audience].join(' '));
  const sig = tasteSignals(taste);
  const app = surface !== 'landing';
  // what the references show
  const refClasses = refs.flatMap((r) => [fontClass(r.metrics?.type?.headingFamily), ...classesInText(r.signature?.typePairing?.display)]).filter(Boolean);
  const refHues = refs.flatMap((r) => (r.signature?.palette || []).filter((p) => chroma(p.hex) >= 0.06).map((p) => hueOf(p.hex)));
  const refDark = refs.filter((r) => r.metrics?.color?.theme === 'dark').length;
  const refLight = refs.filter((r) => r.metrics?.color?.theme === 'light').length;

  const pairs = [...FONT_PAIRS, ...(mapFont ? [pairingFromReferences(refs, mapFont)].filter(Boolean) : [])].map((p) => {
    const why = [];
    let s = 0;
    const mood = overlap(w, p.mood);
    s += mood * 6;
    if (mood) why.push(`cocok dengan nada brief (${mood})`);
    const cl = p.cls.reduce((n, c) => n + refClasses.filter((x) => x === c).length, 0);
    s += Math.min(18, cl * 6);
    if (cl) why.push(`kelas huruf seperti referensi (${p.cls.join('/')})`);
    if (p.cls.includes('neutral')) s -= sig.genericDislike ? 14 : 4;
    if (p.derived) {
      s += 8;
      why.push('terukur di referensi');
    }
    if (app && p.cls.some((c) => ['display', 'luxury', 'poster'].includes(c))) s -= 10; // dense screens need a reading face
    // a landing page needs visible contrast between headline and text: one family alone reads flat
    if (!app && p.display === p.text) {
      s -= 8;
      why.push('satu keluarga (kontras judul/isi lemah untuk landing)');
    }
    if (!app && p.cls.some((c) => ['serif', 'display', 'poster', 'expressive'].includes(c))) s += 4;
    if (app && p.displayWeight === 400 && p.cls.includes('serif')) s -= 6;
    // a bound brand font: the pairing built on it is the one to use (its scale and weights fit the font)
    if (brandFont && [p.display, p.text].some((f) => String(f).toLowerCase() === String(brandFont).toLowerCase())) {
      s += 30;
      why.push(`memakai font brand ${brandFont}`);
    }
    // a picked designer profile suggests this pairing (a nudge, not a decision)
    if (hints?.pairs?.[p.id]) {
      s += 6;
      why.push(`disarankan prinsip ${hints.pairs[p.id].join(', ')}`);
    }
    return { ...p, score: s, why: why.join(', ') || 'netral terhadap brief' };
  });

  const ref = worldFromReferences(refs);
  const worlds = [...COLOR_WORLDS, ...(ref ? [ref] : [])].map((c) => {
    const why = [];
    let s = 0;
    const mood = overlap(w, c.mood);
    s += mood * 5;
    if (mood) why.push(`cocok dengan nada brief (${mood})`);
    const hues = [c.accent, ...c.roles.map((r) => r.hex)].map(hueOf);
    const near = refHues.filter((h) => hues.some((x) => hueDist(x, h) < 30)).length;
    s += Math.min(15, near * 5);
    if (near) why.push('warna dekat palet referensi');
    if ((c.theme === 'dark' && refDark > refLight) || (c.theme === 'light' && refLight > refDark)) {
      s += 4;
      why.push(`tema ${c.theme} seperti mayoritas referensi`);
    }
    if (sig.monoDislike && c.roles.length === 0) s -= 12;
    if (sig.rolesLike && c.roles.length >= 2) {
      s += 8;
      why.push('tiap warna satu tugas (selera pemilik)');
    }
    const liked = sig.likedHues.filter((h) => hues.some((x) => hueDist(x, h) < 25)).length;
    s += liked * 5;
    if (liked) why.push('memakai warna yang disukai pemilik');
    if (c.derived) {
      s += 6;
      why.push('dari palet referensi');
    }
    if (hints?.worlds?.[c.id]) {
      s += 5;
      why.push(`disarankan prinsip ${hints.worlds[c.id].join(', ')}`);
    }
    return { ...c, score: s, why: why.join(', ') || 'netral terhadap brief' };
  });
  pairs.sort((a, b) => b.score - a.score);
  worlds.sort((a, b) => b.score - a.score);
  return { pairs, worlds };
}

/** Short list for the model pick: top n of each, ids + what they are. */
export function lookShortlistText({ pairs, worlds }, n = 6) {
  return [
    'PASANGAN HURUF (id: display / teks — karakter):',
    ...pairs.slice(0, n).map((p) => `- ${p.id}: ${p.display} w${p.displayWeight} / ${p.text}${p.mono ? ` (+ ${p.mono})` : ''} — ${p.note} [${p.why}]`),
    'DUNIA WARNA (id: tema, latar, teks, aksi, peran):',
    ...worlds.slice(0, n).map((c) => `- ${c.id}: ${c.theme}, latar ${c.bg}, teks ${c.text}, aksi ${c.accent}${c.roles.map((r) => `, ${r.hex} = ${r.job}`).join('')} — ${c.name} (${c.from}) [${c.why}]`),
  ].join('\n');
}

export function lookPickPrompt({ brief, cls, refsText = '', taste = '', shortlist }) {
  return `Kamu art director senior. Pilih SATU pasangan huruf dan SATU dunia warna untuk desain ini dari daftar pendek di bawah (sudah diurutkan oleh skor kecocokan; kamu boleh memilih yang lebih bawah bila lebih tepat untuk brief dan referensi). Tujuan: tipografi dan warna yang berkarakter, tidak generik, cocok dengan produk dan penggunanya. Untuk landing page: pilih pasangan dengan kontras judul/isi yang jelas (keluarga berbeda, atau berat dan tracking yang sangat berbeda); judul harus bisa tampil sangat besar dan percaya diri.
Brief: """${String(brief).slice(0, 1200)}"""
Kategori: ${cls?.productType || '-'} · layar ${cls?.screenType || '-'} · nada ${cls?.tone || '-'}.
${refsText ? `Referensi terpilih (apa yang terlihat): ${refsText}\n` : ''}${taste ? `${taste}\n` : ''}
${shortlist}
Balas HANYA JSON: {"pair":"<id>","world":"<id>","reason":"<1-2 kalimat bahasa Indonesia: kenapa kombinasi ini untuk brief ini>"}`;
}

/** Resolve a pick (model reply or null) against the scored lists; falls back to the best scored. */
export function resolveLook(scored, pick = null) {
  const pair = scored.pairs.find((p) => p.id === pick?.pair) || scored.pairs[0];
  const world = scored.worlds.find((c) => c.id === pick?.world) || scored.worlds[0];
  const by = pick && pair.id === pick.pair && world.id === pick.world ? 'model' : 'skor';
  return { pair: strip(pair), world: strip(world), reason: String(pick?.reason || '').slice(0, 400) || `Skor tertinggi: ${pair.name} (${pair.why}); ${world.name} (${world.why}).`, by };
}
const strip = (x) => {
  const { mood, ...rest } = x;
  return rest;
};

/** Contrast-safe text on the accent. */
export function onAccent(accent, bg = '#000000') {
  return contrast(accent, '#ffffff') >= 4.5 ? '#ffffff' : contrast(accent, '#0a0a0a') >= 4.5 ? '#0a0a0a' : contrast(accent, '#ffffff') >= contrast(accent, bg) ? '#ffffff' : bg;
}
