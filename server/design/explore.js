// Divergent exploration and escalation for the design engine.
// - Explore: three clearly different directions for the first screen (hero + the next section), each bold,
//   built on a blank canvas and scored by the stable taste judge; the winner continues to the full page.
// - Escalate: when the taste score stalls between critique rounds, the next round makes a structural change
//   at the biggest weakness instead of polishing.
import { parseJson } from './discover.js';
import { CRITERIA, wantsFocus } from './judge.js';

export const STRATEGIES = [
  { key: 'image', label: 'dipimpin gambar', hint: 'image-led: one large art-directed visual (a graded photo set or a composed scene with a real photo) carries the first screen; the product appears inside that world.' },
  { key: 'product', label: 'UI produk berlapis', hint: 'product-UI-led with depth: the product itself, large and caught in use, layered with real cards/Showcase shots at different depths, annotations pointing at the value, a coloured or dark ground with haze.' },
  { key: 'type', label: 'tipografi + bidang warna', hint: 'bold typographic / colour-field: oversized display type and saturated colour blocks as the composition, with one sharp product fragment or proof as the focal point; colour roles do the work.' },
];

/** App/dashboard screens: three different LAYOUT strategies for one real, dense, usable screen. */
export const APP_STRATEGIES = [
  { key: 'focus', label: 'pusat status', hint: 'status-led command centre: one large focal module (what is happening now: running jobs with stage, progress and score) dominates the work area in the brand world (dark ground, glow, accent), secondary modules in tight rails around it.' },
  { key: 'table', label: 'ruang kerja padat data', hint: 'data-dense workspace: sidebar navigation, the main list/table of items with thumbnails, columns, filters and row actions fills the work area, a right rail carries quota and activity; light or neutral ground with the brand accent for state.' },
  { key: 'gallery', label: 'galeri visual', hint: 'visual board: the items as a large thumbnail gallery that shows the finished work, status and scores overlaid on the cards, compact header metrics and a slim activity strip; imagery carries the screen.' },
];
/** With owner direction the three directions vary WITHIN it (the fixed strategies above would override it). */
export const OWNER_STRATEGIES = [
  { key: 'pure', label: 'perangkat utama penuh', hint: "the owner's one main device fills the work area at full scale and IS the screen; navigation and status shrink to one thin bar; nothing else competes." },
  { key: 'companion', label: 'perangkat utama + satu pendamping', hint: "the owner's one main device takes most of the screen; at most ONE small companion element (e.g. the next step or progress) sits beside or on it; no card grids, lists or side panels." },
  { key: 'world', label: 'perangkat utama dalam dunia yang didesain', hint: "the owner's one main device sits inside a designed illustrative ground (terrain, regions, paths, mascot placement) that carries the screen; minimal chrome." },
];
export const isAppSurface = (surface) => !!surface && surface !== 'landing';
export const hasNotes = (notes) => !!String(notes || '').trim();
export const strategiesFor = (surface, notes = '') => (hasNotes(notes) ? OWNER_STRATEGIES : isAppSurface(surface) ? APP_STRATEGIES : STRATEGIES);

export function planPrompt({ brief, specText = '', moves = [], taste = '', surface = 'landing', notes = '' }) {
  const own = String(notes || '').trim() ? `OWNER DIRECTION (binding for EVERY direction; directions vary only within it, never against it; if it asks for one main device instead of many cards/lists/panels, every direction is built around that one device):\n${clampNotes(notes).text}` : '';
  if (isAppSurface(surface))
    return [
      'You are the design lead of a top product-design studio. Propose THREE clearly different, bold layouts for this APP SCREEN (desktop, the full screen above the fold). It must read as a real, dense, usable product screen, never a marketing page: navigation, real data, states, actions.',
      `BRIEF: ${brief}`,
      own,
      specText ? `SPEC SUMMARY (tokens and references the screen inherits):\n${specText}` : '',
      moves.length ? `SIGNATURE MOVES FROM THE RESEARCHED REFERENCES: ${moves.map((m) => m.move || m).join(' | ')}` : '',
      taste || '',
      `One direction per strategy, in this order:\n${strategiesFor(surface, notes).map((s, i) => `${i + 1}. ${s.hint}`).join('\n')}`,
      'Each must have one clear focal module, a confident colour world consistent with the product brand, and realistic, specific data. Give each its own layout grid, density and imagery strategy. If the spec gives a LOOK, use its fonts and palette exactly.',
      'Reply JSON only: {"directions":[{"name":"2-4 words","composition":"layout grid and zones","colorWorld":"roles: ground, text, action, state colours with hex","imagery":"thumbnails/avatars/charts and where they come from (Showcase / PickPhotos / composed)","hero":"the focal module in one sentence","next":"the other modules and where they sit","risk":"what makes it bold"}]}',
    ]
      .filter(Boolean)
      .join('\n\n');
  return [
    'You are the creative director of a top product-design studio. Propose THREE clearly different, bold directions for the FIRST SCREEN (hero + the section right after it) of this page. Not safe, not generic: each must be a direction a strong studio would pitch.',
    `BRIEF: ${brief}`,
    own,
    specText ? `SPEC SUMMARY (tokens and references the page inherits):\n${specText}` : '',
    moves.length ? `SIGNATURE MOVES FROM THE RESEARCHED REFERENCES: ${moves.map((m) => m.move || m).join(' | ')}` : '',
    taste || '',
    `One direction per strategy, in this order:\n${strategiesFor(surface, notes).map((s, i) => `${i + 1}. ${s.hint}`).join('\n')}`,
    'Each hero must instantly SHOW the product\'s value (for a tool: the transformation from input to result made visible), with one strong focal point and confident colour. Give each its own composition, colour world and imagery strategy. If the spec gives a LOOK, every direction uses its fonts and palette exactly; the colour world then says where each colour role takes area.',
    'Reply JSON only: {"directions":[{"name":"2-4 words","composition":"…","colorWorld":"roles: ground, text, action, accent(s) with hex","imagery":"what pictures, from which tool (PickPhotos query / Showcase / composed scene)","hero":"the hero picture in one sentence","next":"the section after the hero","risk":"what makes it bold"}]}',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function fallbackDirections(surface = 'landing', notes = '') {
  return strategiesFor(surface, notes).map((s) => ({ key: s.key, strategy: s.label, name: s.label, composition: s.hint, colorWorld: '', imagery: '', hero: '', next: '', risk: '' }));
}

export function normalizeDirections(j, surface = 'landing', notes = '') {
  const list = Array.isArray(j?.directions) ? j.directions : [];
  const fb = fallbackDirections(surface, notes);
  return strategiesFor(surface, notes).map((s, i) => {
    const d = list[i] || {};
    const str = (v, n = 400) => String(v ?? '').trim().slice(0, n);
    return { key: s.key, strategy: s.label, name: str(d.name, 40) || fb[i].name, composition: str(d.composition) || s.hint, colorWorld: str(d.colorWorld), imagery: str(d.imagery), hero: str(d.hero), next: str(d.next), risk: str(d.risk, 200) };
  });
}

export const LETTERS = ['A', 'B', 'C'];
export const directionFrameName = (i, d) => `Arah ${LETTERS[i]} — ${d.name}`;

export function directionText(d, i, { first = false, surface = 'landing', notes = '' } = {}) {
  const own = hasNotes(notes);
  if (isAppSurface(surface))
    return [
      own ? 'IKUTI CATATAN PEMILIK di atas: ketiga arah bervariasi DI DALAM arahan itu, tidak melawannya.' : '',
      first ? 'TAHAP ARAH (eksplorasi divergen): sebelum layar final, bangun TIGA arah layout yang jelas berbeda untuk layar aplikasi ini. Mulai dari kanvas kosong: JANGAN membuka, menyalin, atau mengubah layar lain di dokumen (mis. landing); bangun frame baru di ruang kosong (FindEmptySpace). Ini layar APLIKASI, bukan halaman pemasaran: tanpa hero, harga, FAQ, atau CTA jualan.' : '',
      `Bangun ARAH ${LETTERS[i]} sekarang, sebagai frame baru bernama tepat "${directionFrameName(i, d)}" (lebar 1440, tinggi 1000), berisi layar utama lengkap di atas lipatan${own ? ' sesuai CATATAN PEMILIK (perangkat utama dari arahan pemilik, bukan kumpulan modul)' : ': navigasi, modul fokus, dan modul lain'} dengan data nyata yang spesifik (bukan placeholder).`,
      `Strategi: ${d.strategy}. Komposisi: ${d.composition}`,
      d.colorWorld ? `Dunia warna: ${d.colorWorld}` : '',
      d.imagery ? `Konten visual: ${d.imagery}` : '',
      d.hero ? `Modul fokus: ${d.hero}` : '',
      d.next ? `Modul lain: ${d.next}` : '',
      d.risk ? `Yang membuatnya berani: ${d.risk}` : '',
      own ? 'Arahan pemilik menang atas kebiasaan dashboard: jangan menambah kartu, daftar, atau panel yang tidak diminta. Teks tetap terbaca (≥ $size.small untuk data). Arah ini harus berbeda nyata dari arah lain dalam batas arahan itu. Jangan memanggil Critique di tahap ini; cukup satu TakeScreenshot overview, lalu berhenti dan ringkas dalam 2 kalimat.' : 'Satu titik fokus yang langsung terbaca, kepadatan seperti aplikasi nyata, teks tetap terbaca (≥ $size.small untuk data). Arah ini harus berbeda nyata dari arah lain (grid, kepadatan, strategi visual). Jangan memanggil Critique di tahap ini; cukup satu TakeScreenshot overview, lalu berhenti dan ringkas dalam 2 kalimat.',
    ]
      .filter(Boolean)
      .join('\n');
  return [
    own ? 'IKUTI CATATAN PEMILIK di atas: ketiga arah bervariasi DI DALAM arahan itu, tidak melawannya.' : '',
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

export function continueText(winner, scores, surface = 'landing') {
  if (isAppSurface(surface))
    return [
      `PEMENANG ARAH: "${winner.frameName}" (skor selera ${winner.score}${scores ? `; ${scores}` : ''}). Lanjutkan frame INI menjadi layar aplikasi final di tempatnya: ganti nama frame menjadi "${winner.pageName}", pertahankan layout dan modul fokusnya (boleh dipoles).`,
      'Lengkapi semua modul dari brief dengan satu set data yang konsisten di seluruh layar (nama proyek, angka, tahap, skor, orang yang sama), status nyata (berjalan, selesai, gagal, batas kuota), aksi per item, navigasi dan pencarian. Tetap layar aplikasi: tanpa hero, harga, FAQ, atau CTA jualan. Tinggi boleh bertambah bila perlu, tetapi layar utama di atas lipatan harus sudah bermakna.',
      'Arah lain dan layar lain (mis. landing) biarkan apa adanya; jangan diubah.',
    ].join('\n');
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

const ESCALATE_APP = {
  first_impression: 'FOKUS LAYAR: susun ULANG area kerja utama: satu modul fokus besar (yang paling penting sekarang) dengan bobot visual jelas, modul lain turun ke rel sekunder; latar dan aksen brand yang yakin. Hapus panel setara yang bersaing.',
  imagery: 'KONTEN VISUAL: ganti thumbnail dan visual data: thumbnail yang memperlihatkan hasil jadi (Showcase / layar nyata), avatar nyata, grafik/progres yang digarap, satu arah visual yang sama. Bukan kotak abu-abu atau ikon generik.',
  color: 'WARNA: tetapkan peran warna baru lewat SetVariables (latar, permukaan, teks, aksi, status berjalan/selesai/gagal, satu warna brand ekspresif) dan terapkan konsisten; status harus terbaca dari warnanya.',
  typography: 'HIERARKI: skala tipe aplikasi yang jelas: judul layar, judul modul, angka kunci besar (tabular), label kecil dijatah; perbaiki teks yang terlalu kecil (< $size.small) di tabel dan kartu.',
};
/** Escalation for a focused app screen (owner: one main device, few components), matching the judge's focus bands. */
const ESCALATE_FOCUS = {
  first_impression: 'PERANGKAT UTAMA: besarkan perangkat utama sampai menguasai layar pertama (≥ 70% area kerja), posisi sekarang dan aksi berikutnya terbaca dalam satu pandang; kecilkan atau lebur elemen lain.',
  imagery: 'GARAP PERANGKAT UTAMA: node/ikon khusus dengan satu bahasa ilustrasi (ketebalan garis, sudut, bayangan sama), latar yang didesain di bawah perangkat (bidang per bagian, tekstur halus), maskot di titik yang tepat. JANGAN menambah thumbnail, mockup, atau kartu baru.',
  section_variety: 'LEBUR PENDAMPING: pindahkan pendamping (daftar, rel, kartu) KE DALAM atau menempel pada perangkat utama (mis. bagian berikutnya sebagai kelanjutan jalur, misi sebagai chip di dekat node aktif); hapus panel yang tersisa.',
  show_dont_tell: 'STATUS DI PERANGKAT: tunjukkan selesai/aktif/terkunci/hadiah langsung di perangkat (bentuk, warna, label pendek), bukan di panel penjelas terpisah.',
  completeness: 'LENGKAP TANPA PANEL: semua yang diminta brief dicapai dari perangkat utama + navigasi + satu aksi utama; keadaan tamu/kosong dilebur ke perangkat.',
  color: ESCALATE_APP.color,
  typography: ESCALATE_APP.typography,
};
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
/** App screens never take marketing display sizes: escalation targets and caps for dashboard/app. */
export const APP_TYPE = { display: 40, h1: 28, maxDisplay: 48, maxH1: 32 };

export function escalateTypeScale(spec, opts = {}) {
  const app = isAppSurface(spec?.surface);
  const display = opts.display ?? (app ? APP_TYPE.display : 96);
  const h1 = opts.h1 ?? (app ? APP_TYPE.h1 : 56);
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
  for (const [r, v] of Object.entries(want)) for (const k of Object.keys(next.variables)) if (k === `size.${r}` || k.endsWith(`.size.${r}`)) next.variables[k] = { ...next.variables[k], value: v };
  next.type.sizes = [...new Set(next.type.scale.map((x) => x.size))].sort((a, b) => b - a);
  if (next.type.display != null) next.type.display = want.display;
  next.escalated = { ...(spec.escalated || {}), type: true };
  if (typeof spec.markdown === 'string')
    next.markdown = `${spec.markdown.replace(/\n\nSKALA TIPE DINAIKKAN[^\n]*/g, '')}\n\nSKALA TIPE DINAIKKAN (keputusan berani, berlaku untuk aturan dan juri): $size.display ${want.display}px untuk judul utama, $size.h1 ${want.h1}px untuk judul section. Ukuran lain tetap.`;
  return next;
}

/**
 * App screens: clamp display/h1 back into the app range (e.g. after an older landing-sized escalation).
 * Tokens follow, so a screen using $size.h1 / $app.size.h1 shrinks with them. null = nothing to clamp.
 */
export function capAppScale(spec) {
  if (!isAppSurface(spec?.surface) || !Array.isArray(spec?.type?.scale)) return null;
  const cap = { display: APP_TYPE.maxDisplay, h1: APP_TYPE.maxH1 };
  const over = spec.type.scale.filter((x) => cap[x.role] && x.size > cap[x.role]);
  if (!over.length) return null;
  const want = { display: APP_TYPE.display, h1: APP_TYPE.h1 };
  const scale = spec.type.scale.map((x) => (cap[x.role] && x.size > cap[x.role] ? { ...x, size: want[x.role], letterSpacing: x.role === 'display' ? -0.6 : x.letterSpacing } : x));
  const variables = { ...(spec.variables || {}) };
  for (const x of scale) if (want[x.role]) for (const k of Object.keys(variables)) if (k === `size.${x.role}` || k.endsWith(`.size.${x.role}`)) variables[k] = { ...variables[k], value: x.size };
  const md = String(spec.markdown || '').replace(/\n\nSKALA TIPE DINAIKKAN[^\n]*/g, '');
  return {
    ...spec,
    type: { ...spec.type, scale, sizes: [...new Set(scale.map((x) => x.size))].sort((a, b) => b - a), display: spec.type.display != null ? scale.find((x) => x.role === 'display')?.size : spec.type.display },
    variables,
    markdown: `${md}\n\nSKALA TIPE APLIKASI: judul layar $size.display/$size.h1 maksimal ${APP_TYPE.maxDisplay}/${APP_TYPE.maxH1}px (bukan ukuran pemasaran); hierarki lewat bobot, warna, dan angka kunci tabular.`,
    escalated: { ...(spec.escalated || {}), type: false },
  };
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
  if (isAppSurface(spec.surface)) return null; // app screens: the app cap decides, not the page
  const display = Math.min(120, big[0]);
  const h1 = big.find((v) => v < display && v >= 40) || scale.find((x) => x.role === 'h1')?.size || 0;
  return escalateTypeScale(spec, { display, h1 });
}

/** Continue one existing screen in place (polish to the gates) without losing its boldness. */
/** Owner's notes for this run: they hold for every round (continuation and revise messages). */
/** Owner notes limit (characters). Longer notes are cut with a visible warning, never silently. */
export const NOTES_MAX = 12000;
/** { text, cut, length }: the notes within the limit and whether they were cut. */
export function clampNotes(notes) {
  const t = String(notes || '').trim();
  return { text: t.slice(0, NOTES_MAX), cut: t.length > NOTES_MAX, length: t.length };
}
export function ownerNotesText(notes) {
  const t = clampNotes(notes).text;
  return t ? `CATATAN PEMILIK UNTUK RUN INI (wajib, berlaku di setiap putaran; jangan dilonggarkan demi skor):\n${t}` : '';
}

export function continueFrameText(frame, others, lastCritique, notes = '') {
  return [
    ownerNotesText(notes),
    `LANJUTKAN LAYAR "${frame.name}" (id ${frame.id}): iterasi DI TEMPAT (Update/Replace pada node yang ada), jangan bangun ulang dan jangan buat layar baru.`,
    'PERTAHANKAN KEBERANIANNYA: komposisi hero, ukuran display, warna, dan kedalaman tetap; jangan kembali ke halaman aman/generik. Bila aturan bentrok dengan pilihan berani, spesifikasi sudah disesuaikan (lihat SKALA TIPE DINAIKKAN), jadi pakai tokennya, bukan mengecilkan judul.',
    'Target: lulus kedua gerbang (aturan ≥ 85 dengan 0 error, selera juri ≥ 80). Fokus: imagery (ganti foto persona generik dengan foto yang lebih cocok dan di-grade seragam lewat PickPhotos/Treat, atau visual produk tersusun), teks kecil di mockup yang harus terbaca (perbesar/sederhanakan), kerapian perataan dan spasi.',
    others.length ? `Layar lain (${others.map((t) => t.name || t.id).join(', ')}) BUKAN target: jangan diubah.` : '',
    lastCritique ? `KRITIK TERAKHIR LAYAR INI:\n${lastCritique}` : '',
  ].filter(Boolean).join('\n');
}

export function escalationText(weakness, judge, hist, surface = 'landing', notes = '') {
  const E = isAppSurface(surface) ? (wantsFocus(notes) ? ESCALATE_FOCUS : ESCALATE_APP) : ESCALATE;
  const label = CRITERIA.find((c) => c.key === weakness)?.label || weakness;
  return [
    `ESKALASI (skor selera macet: ${hist.join(' → ')}; memoles tidak cukup). Kelemahan terbesar menurut juri: ${label}${judge?.criteria?.[weakness] != null ? ` (${judge.criteria[weakness]}/10)` : ''}.`,
    `Putaran ini WAJIB membuat perubahan STRUKTURAL di sana, bukan tweak: ${E[weakness] || E.first_impression}`,
    hasNotes(notes) ? 'CATATAN PEMILIK MENANG ATAS ESKALASI INI: perubahan struktural dilakukan PADA perangkat utama dari arahan pemilik (dan latarnya), bukan dengan menambah kartu, panel, mockup, thumbnail, atau modul baru. Bila layar sudah berisi elemen yang tidak diminta arahan, perubahan terbaik adalah menghapus atau melebur elemen itu ke perangkat utama.' : '',
    (isAppSurface(surface) ? 'Pertahankan modul, data, dan kelebihan lain; tetap layar aplikasi.' : 'Pertahankan konten dan kelebihan lain (tabel jejak riset, contoh berjalan, halaman jualan lengkap).') + ' Setelah selesai, TakeScreenshot overview untuk membandingkan sebelum/sesudah, lalu Critique.',
  ].filter(Boolean).join('\n');
}

/** Name of the continued winner: "<product> — Landing (<name>)", or "<product> — Dashboard/Aplikasi (<name>)" for app screens. */
// words after "untuk / aplikasi / app" that describe the kind of thing, never the product's name
const GENERIC_NAME = /^(?:web|mobile|seluler|desktop|android|ios|merchant|pengguna|bisnis|tim|admin|internal|kasir|toko|perusahaan|pelanggan|developer|the|a|an|our|my|semua|para|sebuah|satu|baru|halaman|layar|dashboard|landing|aplikasi|app)$/i;
export function productNameIn(brief) {
  const t = String(brief || '');
  for (const m of t.matchAll(/(?:untuk|aplikasi|app)\s+([\p{L}\d.-]+)/giu)) {
    const w = m[1].replace(/[.-]+$/, '');
    if (w && !GENERIC_NAME.test(w)) return w;
  }
  // otherwise the most repeated brand-like word (inner capital or a capitalised word not opening a sentence)
  const counts = new Map();
  for (const m of t.matchAll(/(?<![.!?]\s|^)\b(\p{Lu}[\p{L}\d]*\p{Lu}[\p{L}\d]*|\p{Lu}\p{Ll}[\p{L}\d]+)\b/gu)) {
    if (GENERIC_NAME.test(m[1])) continue;
    counts.set(m[1], (counts.get(m[1]) || 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || /\p{Lu}.*\p{Lu}/u.test(b[0]) - /\p{Lu}.*\p{Lu}/u.test(a[0]))[0]?.[0] || 'Halaman';
}
export function pageNameFor(brief, surface, name) {
  const t = String(brief || '');
  const product = productNameIn(t);
  const kind = !isAppSurface(surface) ? 'Landing' : surface === 'dashboard' || /dashboard/i.test(t) ? 'Dashboard' : 'Aplikasi';
  return `${product} — ${kind} (${name})`;
}

/** Rank of a critique round: 0 rule errors first, then the taste score, then the rules score. */
export const roundRank = (r) => [r && !r.errors ? 1 : 0, r?.taste?.score ?? -1, r?.score ?? -1];
export function betterRound(a, b) {
  const x = roundRank(a);
  const y = roundRank(b);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}
/** Restore the best round when the run ends without passing and its last round is clearly worse (≥ `min` taste points or new rule errors). */
export function shouldRestore(best, last, { min = 2 } = {}) {
  if (!best || !last || best.round === last.round) return false;
  if (!last.errors !== !best.report.errors && best.report.errors === 0) return true;
  return (best.report.taste?.score ?? 0) - (last.taste?.score ?? 0) >= min && !best.report.errors;
}

// ---------- run-to-run stability: direction memory and close-call re-judging ----------
/** A remembered direction only comes back when its finished page actually scored well (stable taste). */
export const CARRY_MIN_TASTE = 78;
/** Two directions closer than this (taste points) are a coin flip for one judging pass: judge both again. */
export const CLOSE_CALL = 3;
const memKey = (brief, surface, notes) => `${surface || 'landing'}::${String(brief || '').trim()}::${String(notes || '').trim().length}`;

/** Store the finished winner of a run (direction + final stable taste); keeps the 4 best per brief. */
export function rememberDirection(memory = {}, { brief, surface, notes = '', direction, taste, frameId, at = new Date().toISOString() }) {
  if (!direction || !Number.isFinite(taste)) return memory;
  const k = memKey(brief, surface, notes);
  const keep = ({ key, strategy, name, composition, colorWorld, imagery, hero, next, risk }) => ({ key, strategy, name, composition, colorWorld, imagery, hero, next, risk });
  const list = [...(memory[k] || []).filter((x) => x.frameId !== frameId), { direction: keep(direction), taste, frameId, at }].sort((a, b) => b.taste - a.taste).slice(0, 4);
  return { ...memory, [k]: list };
}

/**
 * Elitism for directions: the best remembered direction for this brief (finished taste ≥ CARRY_MIN_TASTE)
 * replaces the new direction with the same strategy, so a known-good idea is always in the pool while the
 * other two stay new (exploration, not a uniform result). Returns { dirs, carried }.
 */
export function carryDirection(dirs, memory = {}, { brief, surface, notes = '' } = {}) {
  const best = (memory[memKey(brief, surface, notes)] || [])[0];
  if (!best || best.taste < CARRY_MIN_TASTE || !dirs?.length) return { dirs, carried: null };
  const i = Math.max(0, dirs.findIndex((d) => d.key === best.direction.key));
  const out = dirs.slice();
  out[i] = { ...out[i], ...best.direction, key: out[i].key, strategy: out[i].strategy, carried: { taste: best.taste, frameId: best.frameId, at: best.at } };
  return { dirs: out, carried: { index: i, ...best } };
}

/** The directions to judge again before picking: the top two when they are within CLOSE_CALL points. */
export function closeCall(done) {
  const s = done.filter((d) => Number.isFinite(d.score)).slice().sort((a, b) => b.score - a.score);
  return s.length >= 2 && s[0].score - s[1].score <= CLOSE_CALL ? [s[0], s[1]] : [];
}
