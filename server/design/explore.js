// Divergent exploration and escalation for the design engine.
// - Explore: three clearly different directions for the first screen (hero + the next section), each bold,
//   built on a blank canvas and scored by the stable taste judge; the winner continues to the full page.
// - Escalate: when the taste score stalls between critique rounds, the next round makes a structural change
//   at the biggest weakness instead of polishing.
import { parseJson } from './discover.js';
import { CRITERIA } from './judge.js';

export const STRATEGIES = [
  { key: 'image', label: 'dipimpin gambar', hint: 'image-led: one large art-directed visual (a graded photo set or a composed scene with a real photo) carries the first screen; the product appears inside that world.' },
  { key: 'product', label: 'UI produk berlapis', hint: 'product-UI-led with depth: the product itself, large and caught in use, layered with real cards/Showcase shots at different depths, annotations pointing at the value, a coloured or dark ground with haze.' },
  { key: 'type', label: 'tipografi + bidang warna', hint: 'bold typographic / colour-field: oversized display type and saturated colour blocks as the composition, with one sharp product fragment or proof as the focal point; colour roles do the work.' },
];

export function planPrompt({ brief, specText = '', moves = [], taste = '' }) {
  return [
    'You are the creative director of a top product-design studio. Propose THREE clearly different, bold directions for the FIRST SCREEN (hero + the section right after it) of this page. Not safe, not generic: each must be a direction a strong studio would pitch.',
    `BRIEF: ${brief}`,
    specText ? `SPEC SUMMARY (tokens and references the page inherits):\n${specText}` : '',
    moves.length ? `SIGNATURE MOVES FROM THE RESEARCHED REFERENCES: ${moves.map((m) => m.move || m).join(' | ')}` : '',
    taste || '',
    `One direction per strategy, in this order:\n${STRATEGIES.map((s, i) => `${i + 1}. ${s.hint}`).join('\n')}`,
    'Each hero must instantly SHOW the product\'s value (for a tool: the transformation from input to result made visible), with one strong focal point and confident colour. Give each its own composition, colour world and imagery strategy.',
    'Reply JSON only: {"directions":[{"name":"2-4 words","composition":"…","colorWorld":"roles: ground, text, action, accent(s) with hex","imagery":"what pictures, from which tool (PickPhotos query / Showcase / composed scene)","hero":"the hero picture in one sentence","next":"the section after the hero","risk":"what makes it bold"}]}',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function fallbackDirections() {
  return STRATEGIES.map((s) => ({ key: s.key, strategy: s.label, name: s.label, composition: s.hint, colorWorld: '', imagery: '', hero: '', next: '', risk: '' }));
}

export function normalizeDirections(j) {
  const list = Array.isArray(j?.directions) ? j.directions : [];
  const fb = fallbackDirections();
  return STRATEGIES.map((s, i) => {
    const d = list[i] || {};
    const str = (v, n = 400) => String(v ?? '').trim().slice(0, n);
    return { key: s.key, strategy: s.label, name: str(d.name, 40) || fb[i].name, composition: str(d.composition) || s.hint, colorWorld: str(d.colorWorld), imagery: str(d.imagery), hero: str(d.hero), next: str(d.next), risk: str(d.risk, 200) };
  });
}

export const LETTERS = ['A', 'B', 'C'];
export const directionFrameName = (i, d) => `Arah ${LETTERS[i]} — ${d.name}`;

export function directionText(d, i, { first = false } = {}) {
  return [
    first ? 'TAHAP ARAH (eksplorasi divergen): sebelum halaman penuh, bangun TIGA arah yang jelas berbeda untuk layar pertama. Mulai dari kanvas kosong: JANGAN membuka, menyalin, atau mengubah layar lama di dokumen; bangun frame baru di ruang kosong (FindEmptySpace).' : '',
    `Bangun ARAH ${LETTERS[i]} sekarang, sebagai frame baru bernama tepat "${directionFrameName(i, d)}" (lebar 1440, height fit_content, layout vertical), berisi HANYA hero + section sesudahnya, dengan konten lengkap dan visual nyata (bukan placeholder).`,
    `Strategi: ${d.strategy}. Komposisi: ${d.composition}`,
    d.colorWorld ? `Dunia warna: ${d.colorWorld}` : '',
    d.imagery ? `Imagery: ${d.imagery}` : '',
    d.hero ? `Hero: ${d.hero}` : '',
    d.next ? `Section berikutnya: ${d.next}` : '',
    d.risk ? `Yang membuatnya berani: ${d.risk}` : '',
    'Hero harus langsung MEMPERLIHATKAN nilai produk (transformasi masukan → hasil terlihat), satu titik fokus kuat, warna yakin. Arah ini harus berbeda nyata dari arah lain (komposisi, dunia warna, strategi gambar). Jangan memanggil Critique di tahap ini; cukup satu TakeScreenshot overview untuk memeriksa, lalu berhenti dan ringkas dalam 2 kalimat.',
  ]
    .filter(Boolean)
    .join('\n');
}

export function continueText(winner, scores) {
  return [
    `PEMENANG ARAH: "${winner.frameName}" (skor selera ${winner.score}${scores ? `; ${scores}` : ''}). Lanjutkan frame INI menjadi halaman penuh di tempatnya: ganti nama frame menjadi "${winner.pageName}", pertahankan hero dan section keduanya (boleh dipoles), lalu bangun section lainnya satu per execute.`,
    'Wajib dipertahankan dari halaman jualan yang menang sebelumnya: tabel jejak riset (keputusan → sumber → nilai terukur), satu contoh berjalan dengan angka yang sama di seluruh halaman, bukti berdampingan, harga, FAQ, ajakan penutup, kredit foto.',
    'Arah lain biarkan apa adanya (sebagai catatan eksplorasi); jangan diubah.',
  ].join('\n');
}

/** Partial-page criteria used to score a direction (no completeness / variety: only two sections exist). */
export const DIRECTION_CRITERIA = ['first_impression', 'imagery', 'color', 'typography', 'polish', 'show_dont_tell'];

const WEAK_KEYS = ['first_impression', 'imagery', 'color', 'typography'];
/** Biggest weakness among the structural criteria (lowest score; ties: the heavier criterion). */
export function pickWeakness(criteria) {
  if (!criteria) return 'first_impression';
  const w = Object.fromEntries(CRITERIA.map((c) => [c.key, c.w]));
  return WEAK_KEYS.filter((k) => criteria[k] != null).sort((a, b) => criteria[a] - criteria[b] || w[b] - w[a])[0] || 'first_impression';
}

/** Stalled: the last server round did not add at least `min` points over the best earlier round. */
export function isStalled(history, min = 3) {
  if (!history || history.length < 2) return false;
  return history[history.length - 1] - Math.max(...history.slice(0, -1)) < min;
}

const ESCALATE = {
  first_impression: 'KESAN PERTAMA: bangun ULANG layar pertama dengan komposisi baru (bukan memoles): satu visual pahlawan yang memperlihatkan transformasi masukan → hasil, ukuran besar (≥ 60% tinggi layar pertama), judul pendek berukuran display yang menempel pada visual, satu titik fokus, latar dengan warna yakin. Hapus elemen hero lama yang bersaing.',
  imagery: 'IMAGERY: ganti visual utama hero dan section terlemah dengan strategi gambar baru: adegan tersusun berlapis (jendela produk besar + 2–3 kartu Showcase di kedalaman berbeda + anotasi), atau set foto PickPhotos yang di-grade sama; minimal satu puncak visual selebar konten. Bukan menambah thumbnail kecil.',
  color: 'WARNA: tetapkan peran warna baru lewat SetVariables (dasar, teks, aksi, sorotan riset, satu warna ekspresif) dan terapkan sebagai momen warna besar: hero atau satu section dengan latar warna penuh, kartu contoh dengan palet sendiri. Hilangkan warna yang memikul banyak tugas.',
  typography: 'HIERARKI: skala tipe spesifikasi SUDAH dinaikkan untukmu ($size.display dan $size.h1 lebih besar, lihat nilainya lewat GetVariables). Pakai $size.display untuk judul utama dengan tracking rapat, $size.h1 untuk judul section, kontras bobot yang jelas, label kecil dijatah; jangan pakai ukuran literal di luar skala; perbaiki teks yang terlalu kecil (< $size.small) di mockup yang harus terbaca.',
};

/**
 * Typography escalation must agree with the rules: raise the spec's display/h1 sizes (and their $size.* variables)
 * instead of asking for literal sizes the type-scale rule would reject. Returns a new spec (or null if already large).
 */
export function escalateTypeScale(spec, { display = 96, h1 = 56 } = {}) {
  const scale = spec?.type?.scale;
  if (!Array.isArray(scale)) return null;
  const cur = (r) => scale.find((x) => x.role === r)?.size || 0;
  if (cur('display') >= display && cur('h1') >= h1) return null;
  const want = { display: Math.max(cur('display'), display), h1: Math.max(cur('h1'), h1) };
  const next = {
    ...spec,
    type: { ...spec.type, scale: scale.map((x) => (want[x.role] ? { ...x, size: want[x.role], letterSpacing: x.role === 'display' ? Math.min(x.letterSpacing ?? 0, -1.5) : x.letterSpacing } : x)) },
    variables: { ...(spec.variables || {}) },
  };
  for (const [r, v] of Object.entries(want)) if (next.variables[`size.${r}`]) next.variables[`size.${r}`] = { ...next.variables[`size.${r}`], value: v };
  next.type.sizes = [...new Set(next.type.scale.map((x) => x.size))].sort((a, b) => b - a);
  if (next.type.display != null) next.type.display = want.display;
  next.escalated = { ...(spec.escalated || {}), type: true };
  if (typeof spec.markdown === 'string')
    next.markdown = `${spec.markdown.replace(/\n\nSKALA TIPE DINAIKKAN[^\n]*/g, '')}\n\nSKALA TIPE DINAIKKAN (keputusan berani, berlaku untuk aturan dan juri): $size.display ${want.display}px untuk judul utama, $size.h1 ${want.h1}px untuk judul section. Ukuran lain tetap.`;
  return next;
}

/** Font sizes (px) of the text in a frame, $size.* tokens resolved through the doc variables. */
export function frameTextSizes(doc, frame) {
  const out = [];
  const vars = doc?.variables || {};
  const walk = (n) => {
    if (n.type === 'text') {
      const v = typeof n.fontSize === 'string' && n.fontSize.startsWith('$') ? vars[n.fontSize.slice(1)]?.value : n.fontSize;
      if (typeof v === 'number') out.push(v);
    }
    (n.children || []).forEach(walk);
  };
  if (frame) walk(frame);
  return out;
}

/**
 * Continuing a page whose headings are deliberately bolder than the spec (an earlier escalation, or the
 * owner's bold choice): adopt them into the spec instead of shrinking the page back to the safe scale.
 * display = the largest heading (max 120), h1 = the largest heading ≥ 40 px below it. null = nothing to adopt.
 */
export function adoptPageScale(spec, doc, frame) {
  const scale = spec?.type?.scale;
  if (!Array.isArray(scale)) return null;
  const disp = scale.find((x) => x.role === 'display')?.size || 0;
  const big = [...new Set(frameTextSizes(doc, frame).filter((v) => v > disp))].sort((a, b) => b - a);
  if (!big.length) return null;
  const display = Math.min(120, big[0]);
  const h1 = big.find((v) => v < display && v >= 40) || scale.find((x) => x.role === 'h1')?.size || 0;
  return escalateTypeScale(spec, { display, h1 });
}

/** Continue one existing screen in place (polish to the gates) without losing its boldness. */
export function continueFrameText(frame, others, lastCritique) {
  return [
    `LANJUTKAN LAYAR "${frame.name}" (id ${frame.id}): iterasi DI TEMPAT (Update/Replace pada node yang ada), jangan bangun ulang dan jangan buat layar baru.`,
    'PERTAHANKAN KEBERANIANNYA: komposisi hero, ukuran display, warna, dan kedalaman tetap; jangan kembali ke halaman aman/generik. Bila aturan bentrok dengan pilihan berani, spesifikasi sudah disesuaikan (lihat SKALA TIPE DINAIKKAN), jadi pakai tokennya, bukan mengecilkan judul.',
    'Target: lulus kedua gerbang (aturan ≥ 85 dengan 0 error, selera juri ≥ 80). Fokus: imagery (ganti foto persona generik dengan foto yang lebih cocok dan di-grade seragam lewat PickPhotos/Treat, atau visual produk tersusun), teks kecil di mockup yang harus terbaca (perbesar/sederhanakan), kerapian perataan dan spasi.',
    others.length ? `Layar lain (${others.map((t) => t.name || t.id).join(', ')}) BUKAN target: jangan diubah.` : '',
    lastCritique ? `KRITIK TERAKHIR LAYAR INI:\n${lastCritique}` : '',
  ].filter(Boolean).join('\n');
}

export function escalationText(weakness, judge, hist) {
  const label = CRITERIA.find((c) => c.key === weakness)?.label || weakness;
  return [
    `ESKALASI (skor selera macet: ${hist.join(' → ')}; memoles tidak cukup). Kelemahan terbesar menurut juri: ${label}${judge?.criteria?.[weakness] != null ? ` (${judge.criteria[weakness]}/10)` : ''}.`,
    `Putaran ini WAJIB membuat perubahan STRUKTURAL di sana, bukan tweak: ${ESCALATE[weakness] || ESCALATE.first_impression}`,
    'Pertahankan konten dan kelebihan lain (tabel jejak riset, contoh berjalan, halaman jualan lengkap). Setelah selesai, TakeScreenshot overview untuk membandingkan sebelum/sesudah, lalu Critique.',
  ].join('\n');
}
