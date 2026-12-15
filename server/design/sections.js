// Section- and component-level research: instead of finding lookalike products and replicating one of them,
// the page is planned into sections (hero, proof, features…) and the components inside them (card, stat tile,
// CTA group…). Each section and component is researched across MANY products and domains for its range of
// real variants; the variant that fits this product's niche, users and content is chosen with a reason and
// sources. Product references stay as brand/mood context only.
// Pure logic here (catalogs, prompts, normalising, choosing, text); the LLM is injected by the engine.
import { parseJson } from './discover.js';

// ---------- catalogs: the known range per section / component kind (research extends it) ----------
export const SECTION_VARIANTS = {
  hero: [
    { id: 'split-product', label: 'judul kiri + produk besar kanan', elements: ['judul', 'sub', 'CTA', 'jendela produk'], focal: 'jendela produk dalam keadaan dipakai' },
    { id: 'statement-window', label: 'pernyataan tengah + jendela produk lebar di bawah', elements: ['judul', 'sub', 'CTA', 'jendela produk selebar konten'], focal: 'jendela produk lebar dengan haze' },
    { id: 'input-led', label: 'kotak input/prompt sebagai pusat', elements: ['judul', 'input dengan contoh nyata', 'hasil muncul di bawah'], focal: 'input yang sedang diketik' },
    { id: 'source-result', label: 'sumber → hasil (transformasi terlihat)', elements: ['judul', 'kolase sumber', 'panah/garis', 'hasil besar'], focal: 'transformasi dari sumber ke hasil' },
    { id: 'full-bleed-image', label: 'gambar penuh + judul di area tenang', elements: ['foto/scene besar', 'judul', 'CTA'], focal: 'gambar yang menghidupkan dunia produk' },
    { id: 'typographic-fragment', label: 'tipografi raksasa + satu fragmen produk', elements: ['judul sangat besar', 'fragmen UI tajam', 'CTA'], focal: 'tipografi' },
    { id: 'live-demo', label: 'demo interaktif langsung di hero', elements: ['judul pendek', 'demo yang bisa dicoba'], focal: 'demo yang bergerak' },
    { id: 'device-cascade', label: 'beberapa layar bertumpuk', elements: ['judul', 'jendela + ponsel bertingkat'], focal: 'tumpukan layar' },
  ],
  proof: [
    { id: 'logo-wall', label: 'deret logo pelanggan', elements: ['logo/wordmark', 'kalimat pengantar'] },
    { id: 'metric-band', label: 'pita angka hasil', elements: ['3-4 angka besar', 'label', 'sumber angka'] },
    { id: 'quote-wall', label: 'dinding testimoni', elements: ['kartu kutipan', 'foto', 'nama + peran'] },
    { id: 'case-study', label: 'satu studi kasus mendalam', elements: ['cerita', 'angka sebelum/sesudah', 'foto'] },
    { id: 'before-after', label: 'perbandingan sebelum/sesudah', elements: ['dua kolom sebanding', 'label', 'catatan'] },
  ],
  features: [
    { id: 'bento', label: 'grid bento tidak seragam', elements: ['ubin 2×1/1×2/1×1', 'fragmen nyata per ubin'] },
    { id: 'alternating-split', label: 'teks/gambar bergantian', elements: ['judul fitur', 'paragraf', 'tangkapan layar'] },
    { id: 'tabbed-screen', label: 'tab yang mengganti satu layar besar', elements: ['tab', 'layar besar', 'keterangan'] },
    { id: 'annotated-screen', label: 'satu layar dengan anotasi berlabel', elements: ['layar besar', 'garis penunjuk', 'label bernomor'] },
    { id: 'icon-grid', label: 'grid ikon + teks', elements: ['ikon', 'judul', 'kalimat'] },
  ],
  process: [
    { id: 'numbered-steps', label: 'langkah bernomor horizontal', elements: ['nomor', 'judul', 'fragmen per langkah'] },
    { id: 'timeline', label: 'garis waktu vertikal', elements: ['titik', 'tahap', 'bukti per tahap'] },
    { id: 'pipeline-diagram', label: 'diagram alur', elements: ['simpul', 'panah', 'keluaran'] },
  ],
  showcase: [
    { id: 'gallery-grid', label: 'galeri hasil', elements: ['banyak hasil', 'label sumber'] },
    { id: 'carousel-cases', label: 'karosel contoh', elements: ['kartu besar', 'navigasi'] },
    { id: 'code-split', label: 'desain ↔ kode berdampingan', elements: ['layar', 'blok kode', 'tab'] },
  ],
  pricing: [
    { id: 'tier-cards', label: 'kartu paket berdampingan', elements: ['3 paket', 'paket unggulan', 'daftar fitur'] },
    { id: 'single-plan', label: 'satu paket + kalkulator', elements: ['harga', 'penggeser pemakaian'] },
    { id: 'comparison-table', label: 'tabel perbandingan', elements: ['baris fitur', 'kolom paket'] },
  ],
  faq: [
    { id: 'accordion', label: 'akordeon', elements: ['pertanyaan', 'jawaban terbuka satu'] },
    { id: 'two-column', label: 'dua kolom tanya-jawab terbuka', elements: ['pertanyaan', 'jawaban'] },
  ],
  cta: [
    { id: 'color-block', label: 'blok warna penuh', elements: ['judul', 'CTA', 'latar warna'] },
    { id: 'echo-hero', label: 'mengulang elemen hero', elements: ['judul', 'input/produk kecil', 'CTA'] },
    { id: 'form-inline', label: 'form langsung', elements: ['input', 'tombol', 'catatan'] },
  ],
  // app screens
  header: [
    { id: 'topbar-search', label: 'bilah atas + pencarian global', elements: ['judul halaman', 'pencarian', 'aksi utama'] },
    { id: 'greeting-summary', label: 'sapaan + ringkasan status', elements: ['sapaan', 'ringkasan', 'aksi'] },
  ],
  primary: [
    { id: 'focus-module', label: 'satu modul fokus besar', elements: ['status sekarang', 'progres', 'aksi'] },
    { id: 'data-table', label: 'tabel data utama', elements: ['kolom', 'filter', 'aksi baris'] },
    { id: 'board', label: 'papan kartu/galeri', elements: ['kartu bergambar', 'status'] },
  ],
  rail: [
    { id: 'stat-rail', label: 'rel angka ringkas', elements: ['angka', 'tren'] },
    { id: 'activity-feed', label: 'umpan aktivitas', elements: ['avatar', 'aksi', 'waktu'] },
  ],
  nav: [
    { id: 'sidebar', label: 'sidebar ikon + label', elements: ['logo', 'item', 'ruang kerja'] },
    { id: 'topnav', label: 'navigasi atas', elements: ['logo', 'tautan', 'akun'] },
  ],
};

export const COMPONENT_VARIANTS = {
  card: ['media', 'stat', 'testimonial', 'pricing', 'feature-fragment', 'step', 'comparison', 'profile', 'project-thumbnail'],
  'stat-tile': ['big-number', 'number-sparkline', 'progress-ring', 'delta-badge'],
  'cta-group': ['primary-secondary', 'primary-with-note', 'input-button', 'single-button'],
  nav: ['minimal-links', 'centered-pill', 'mega-menu', 'sidebar'],
  'logo-row': ['grayscale-row', 'marquee', 'grid-with-caption'],
  testimonial: ['quote-card', 'large-pull-quote', 'video-thumb', 'tweet-style'],
  'pricing-card': ['highlighted-tier', 'toggle-monthly-yearly', 'usage-based'],
  'faq-item': ['accordion', 'open-pair'],
  'table-row': ['dense', 'with-thumbnail', 'with-status-chip', 'expandable'],
  'product-window': ['browser-frame', 'app-chrome', 'floating-panels', 'phone-frame'],
  badge: ['pill', 'dot-label', 'tag'],
  input: ['prompt-box', 'search', 'inline-form'],
};

export const DEFAULT_PLAN = {
  landing: [
    { key: 'hero', kind: 'hero', goal: 'nilai produk terlihat dalam satu layar', components: ['nav', 'cta-group', 'product-window'] },
    { key: 'proof', kind: 'proof', goal: 'bukti bahwa ini nyata', components: ['logo-row', 'stat-tile'] },
    { key: 'features', kind: 'features', goal: 'kemampuan utama ditunjukkan, bukan diceritakan', components: ['card'] },
    { key: 'process', kind: 'process', goal: 'cara kerja dari input sampai hasil', components: ['card'] },
    { key: 'showcase', kind: 'showcase', goal: 'hasil nyata', components: ['card'] },
    { key: 'testimonials', kind: 'proof', goal: 'suara pengguna', components: ['testimonial'] },
    { key: 'pricing', kind: 'pricing', goal: 'harga jelas', components: ['pricing-card', 'cta-group'] },
    { key: 'faq', kind: 'faq', goal: 'keberatan dijawab', components: ['faq-item'] },
    { key: 'cta', kind: 'cta', goal: 'ajakan penutup', components: ['cta-group'] },
  ],
  app: [
    { key: 'nav', kind: 'nav', goal: 'berpindah area', components: ['nav'] },
    { key: 'header', kind: 'header', goal: 'konteks + aksi utama', components: ['input', 'cta-group'] },
    { key: 'primary', kind: 'primary', goal: 'pekerjaan utama layar', components: ['card', 'table-row'] },
    { key: 'rail', kind: 'rail', goal: 'angka dan aktivitas', components: ['stat-tile'] },
  ],
};

const isApp = (cls) => cls?.screenType === 'dashboard' || cls?.screenType === 'app';

// ---------- 1. plan ----------
/** Stage 1 summary: how 1–2 similar products serve their UI (order, what comes first, focal, look). */
export function servingText(studied = []) {
  if (!studied.length) return '';
  return studied
    .map((p) => `${p.name}${p.named ? ' [disebut di brief]' : ''}${p.url ? ` (${p.url})` : ''}: urutan ${p.skeleton.length ? p.skeleton.map((k) => `${k.kind}${k.note ? ` [${k.note}]` : ''}`).join(' → ') : '-'}; layar pertama: ${p.hero || '-'}; fokus: ${p.focal || '-'}; tampilan: ${p.look || '-'}`)
    .join('\n');
}

export function sectionPlanPrompt({ brief, cls, studied = [], notes = '' }) {
  const app = isApp(cls);
  const kinds = Object.keys(SECTION_VARIANTS).filter((k) => (app ? ['nav', 'header', 'primary', 'rail'].includes(k) : !['nav', 'header', 'primary', 'rail'].includes(k)));
  return `Kamu lead product designer. Rencanakan ${app ? 'layar aplikasi' : 'halaman'} ini menjadi SECTION berurutan, dan untuk tiap section KOMPONEN di dalamnya. Ini rencana isi, bukan gaya.
Brief: """${String(brief).slice(0, 1500)}"""
Kategori: ${cls?.productType || '-'} · layar ${cls?.screenType || '-'} · pengguna ${cls?.audience || '-'}.
${ownerDirectionText(notes)}Jenis section yang dikenal: ${kinds.join(', ')} (boleh dipakai lebih dari sekali, mis. proof untuk testimoni).
Jenis komponen yang dikenal: ${Object.keys(COMPONENT_VARIANTS).join(', ')}.
${studied.length ? `TAHAP 1, cara ${studied.length} produk yang mirip menyajikan UI-nya (pelajari alurnya: apa yang ditunjukkan dulu, bagaimana nilai dibuktikan, apa yang mereka lewatkan; JANGAN salin urutan atau layoutnya, pakai untuk merencanakan section produk ini sendiri):
${servingText(studied)}
` : ''}${app ? '4-6' : '6-9'} section. Untuk tiap section tulis tujuan (apa yang harus dipahami pengguna) dan konten spesifik produk ini yang harus tampil.
Balas HANYA JSON: {"learned":"<1-2 kalimat Indonesia: apa yang dipelajari dari produk mirip dan dipakai di rencana>","sections":[{"key":"<unik, pendek>","kind":"<jenis section>","goal":"…","content":"…","components":["<jenis komponen>",…]}]}`;
}

export function normalizePlan(j, cls) {
  const fb = DEFAULT_PLAN[isApp(cls) ? 'app' : 'landing'];
  const list = Array.isArray(j?.sections) ? j.sections : [];
  const seen = new Set();
  const out = [];
  for (const s of list) {
    const kind = String(s?.kind || '').toLowerCase().trim();
    if (!SECTION_VARIANTS[kind]) continue;
    let key = String(s.key || kind).toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 24) || kind;
    while (seen.has(key)) key += '-2';
    seen.add(key);
    const components = (Array.isArray(s.components) ? s.components : []).map((c) => String(c).toLowerCase().trim()).filter((c) => COMPONENT_VARIANTS[c]).slice(0, 4);
    out.push({ key, kind, goal: String(s.goal || '').slice(0, 200), content: String(s.content || '').slice(0, 300), components });
    if (out.length >= 10) break;
  }
  return out.length >= 3 ? out : fb.map((s) => ({ ...s, content: '' }));
}

/** The owner's run notes as binding direction for the structural prompts (plan, research, choice). */
// same limit as the owner notes (NOTES_MAX): a shorter cut silently drops the direction at the END of long notes
export const DIRECTION_MAX = 12000;
export function ownerDirectionText(notes) {
  const t = String(notes || '').trim().slice(0, DIRECTION_MAX);
  return t ? `ARAHAN PEMILIK (mengikat; menang atas kebiasaan kategori dan atas produk referensi. Bila arahan meminta satu perangkat utama atau melarang banyak kartu/daftar/panel, rencana dan pilihan WAJIB mengikutinya):\n"""${t}"""\n` : '';
}

// ---------- 2. research per section (+ its components), across domains ----------
export function sectionResearchPrompt({ section, cls, brief, max = 6, notes = '' }) {
  const known = SECTION_VARIANTS[section.kind].map((v) => `${v.id} (${v.label})`).join('; ');
  const comps = section.components.map((c) => `${c}: ${COMPONENT_VARIANTS[c].join(', ')}`).join(' | ');
  return `You are a senior product designer researching ONE SECTION of a page, not a whole product. Goal: the range of real, shipped ways to build this section, so we can choose one that fits — never copy one product's page.
Section: ${section.kind} ("${section.key}") — goal: ${section.goal}${section.content ? `; content: ${section.content}` : ''}.
Product we design for: ${cls?.productType || '-'} (${cls?.screenType || 'landing'}), users: ${cls?.audience || '-'}. Brief: """${String(brief).slice(0, 600)}"""
${notes ? `Owner direction (binding; prefer variants that serve it): """${String(notes).trim().slice(0, DIRECTION_MAX)}"""\n` : ''}Known variants (extend if you find others): ${known}.
Components inside this section and their known variants: ${comps || '-'}.
Use WebSearch (at most 4 searches). Look ACROSS domains, not only this category: galleries of real sections/components (e.g. land-book.com, lapa.ninja, godly.website, saaslandingpage.com, onepagelove.com, mobbin.com public pages, component galleries), and well-designed sites in other industries that solved the same section goal. Real shipped products only (no Dribbble concepts, no templates).
Return up to ${max} examples of the SECTION (each a different variant or a notably different take) and, for each component kind, 2-4 observed variants with one example each.
Reply ONLY JSON: {"examples":[{"variant":"<known id or new-kebab-id>","label":"<short, Indonesian>","product":"<name>","domain":"<industry>","url":"https://…","elements":["…"],"focal":"<focal device>","why":"<1 sentence Indonesian: why it works>"}],"components":[{"kind":"<component kind>","variants":[{"variant":"<id>","product":"<name>","url":"https://…","note":"<what it shows, Indonesian>"}]}]}`;
}

const str = (v, n = 200) => String(v ?? '').trim().slice(0, n);
const okUrl = (u) => /^https?:\/\//.test(String(u || '')) && !/dribbble\.com|behance\.net|themeforest|envato/.test(String(u));

export function normalizeSectionResearch(j, section) {
  const examples = (Array.isArray(j?.examples) ? j.examples : [])
    .map((e) => ({ variant: str(e.variant, 40).toLowerCase().replace(/[^a-z0-9-]+/g, '-'), label: str(e.label, 80), product: str(e.product, 40), domain: str(e.domain, 40), url: okUrl(e.url) ? str(e.url, 300) : '', elements: (Array.isArray(e.elements) ? e.elements : []).map((x) => str(x, 40)).slice(0, 6), focal: str(e.focal, 120), why: str(e.why, 220) }))
    .filter((e) => e.variant && e.product)
    .slice(0, 8);
  const components = (Array.isArray(j?.components) ? j.components : [])
    .map((c) => ({ kind: str(c.kind, 24).toLowerCase(), variants: (Array.isArray(c.variants) ? c.variants : []).map((v) => ({ variant: str(v.variant, 40).toLowerCase().replace(/[^a-z0-9-]+/g, '-'), product: str(v.product, 40), url: okUrl(v.url) ? str(v.url, 300) : '', note: str(v.note, 160) })).filter((v) => v.variant).slice(0, 5) }))
    .filter((c) => section.components.includes(c.kind));
  return { examples, components };
}

/** Variants on the table for one section: researched ones (grouped, with their examples) + the catalog. */
export function variantsFor(section, research) {
  const map = new Map();
  for (const v of SECTION_VARIANTS[section.kind] || []) map.set(v.id, { id: v.id, label: v.label, elements: v.elements, focal: v.focal || '', examples: [], from: 'katalog' });
  for (const e of research?.examples || []) {
    const cur = map.get(e.variant) || { id: e.variant, label: e.label || e.variant, elements: e.elements, focal: e.focal, examples: [], from: 'riset' };
    cur.examples.push({ product: e.product, domain: e.domain, url: e.url, why: e.why, focal: e.focal });
    if (cur.from === 'katalog') cur.from = 'katalog + riset';
    map.set(e.variant, cur);
  }
  return [...map.values()];
}

export function componentOptions(section, research) {
  return section.components.map((kind) => {
    const map = new Map(COMPONENT_VARIANTS[kind].map((v) => [v, { id: v, examples: [] }]));
    for (const c of research?.components || []) if (c.kind === kind) for (const v of c.variants) {
      const cur = map.get(v.variant) || { id: v.variant, examples: [] };
      cur.examples.push({ product: v.product, url: v.url, note: v.note });
      map.set(v.variant, cur);
    }
    return { kind, options: [...map.values()] };
  });
}

// ---------- 3. choose per section and per component, for this product ----------
export function choosePrompt({ brief, cls, plan, table, taste = '', look = null, notes = '' }) {
  return `Kamu art director senior. Untuk tiap section di bawah, PILIH satu varian section dan satu varian untuk tiap komponennya yang paling cocok untuk produk ini (niche, pengguna, konten nyata yang dimilikinya), bukan yang paling populer. Halaman harus bervariasi: jangan pilih bentuk yang sama untuk section yang berurutan. Pilihan harus punya alasan spesifik untuk produk ini dan menyebut contoh nyata yang menjadi sumbernya (produk dari daftar).
Brief: """${String(brief).slice(0, 1200)}"""
Kategori: ${cls?.productType || '-'} · pengguna ${cls?.audience || '-'} · nada ${cls?.tone || '-'}.${look ? `\nLook (sudah dipilih): huruf ${look.pair?.name}, dunia warna ${look.world?.name}.` : ''}
${ownerDirectionText(notes)}${taste ? `${taste}\n` : ''}
${table}
Balas HANYA JSON: {"sections":[{"key":"<key>","variant":"<id varian>","alternatives":["<id cadangan 1>","<id cadangan 2>"],"why":"<1-2 kalimat Indonesia>","sources":["<produk>",…],"elements":["<elemen yang dipakai>"],"focal":"<perangkat fokus section ini, versi produk ini>","components":[{"kind":"<jenis>","variant":"<id>","why":"<1 kalimat>","sources":["<produk>"]}]}]}`;
}

export function tableText(plan, research) {
  return plan
    .map((s, i) => {
      const vs = variantsFor(s, research[s.key]);
      const comps = componentOptions(s, research[s.key]);
      return [
        `SECTION ${i + 1} key=${s.key} jenis=${s.kind} — tujuan: ${s.goal}${s.content ? ` — konten: ${s.content}` : ''}`,
        ...vs.map((v) => `  - varian ${v.id}: ${v.label}${v.examples.length ? ` | contoh: ${v.examples.map((e) => `${e.product}${e.domain ? ` (${e.domain})` : ''}${e.why ? `: ${e.why}` : ''}`).join('; ')}` : ' | (katalog)'}`),
        ...comps.map((c) => `  komponen ${c.kind}: ${c.options.map((o) => `${o.id}${o.examples.length ? ` [${o.examples.map((e) => e.product).join(', ')}]` : ''}`).join(', ')}`),
      ].join('\n');
    })
    .join('\n');
}

/**
 * Resolve the model's choice against what was researched; anything invalid falls back to the first
 * researched variant (else the catalog's first). → composition { sections: [...] }
 */
export function resolveComposition(plan, research, pick = null) {
  const picks = Array.isArray(pick?.sections) ? pick.sections : [];
  const sections = plan.map((s, i) => {
    const vs = variantsFor(s, research[s.key]);
    const p = picks.find((x) => x?.key === s.key) || picks[i] || {};
    const fallback = vs.find((v) => v.examples.length) || vs[0];
    const chosen = vs.find((v) => v.id === p.variant) || fallback;
    const byModel = !!vs.find((v) => v.id === p.variant);
    const names = new Set((Array.isArray(p.sources) ? p.sources : []).map((x) => String(x).toLowerCase()));
    const allEx = vs.flatMap((v) => v.examples);
    let sources = allEx.filter((e) => names.has(e.product.toLowerCase()));
    if (!sources.length) sources = chosen.examples.slice(0, 3);
    const comps = componentOptions(s, research[s.key]).map((c) => {
      const cp = (Array.isArray(p.components) ? p.components : []).find((x) => x?.kind === c.kind) || {};
      const opt = c.options.find((o) => o.id === cp.variant) || c.options.find((o) => o.examples.length) || c.options[0];
      const cn = new Set((Array.isArray(cp.sources) ? cp.sources : []).map((x) => String(x).toLowerCase()));
      const all = c.options.flatMap((o) => o.examples);
      let src = all.filter((e) => cn.has(String(e.product).toLowerCase()));
      if (!src.length) src = opt.examples.slice(0, 2);
      return { kind: c.kind, variant: opt.id, why: str(cp.why, 220), sources: dedupe(src).slice(0, 3), considered: c.options.length };
    });
    const alternatives = (Array.isArray(p.alternatives) ? p.alternatives : []).map(String).filter((id) => id !== chosen.id && vs.some((v) => v.id === id)).slice(0, 2);
    return {
      key: s.key,
      kind: s.kind,
      goal: s.goal,
      content: s.content,
      variant: chosen.id,
      label: chosen.label,
      elements: (Array.isArray(p.elements) && p.elements.length ? p.elements : chosen.elements || []).map((x) => str(x, 40)).slice(0, 6),
      focal: str(p.focal, 160) || chosen.focal || '',
      why: str(p.why, 300) || (chosen.examples[0]?.why ? `Dari riset: ${chosen.examples[0].why}` : 'Varian pertama yang terbukti dipakai.'),
      sources: dedupe(sources).slice(0, 4),
      alternatives,
      considered: vs.length,
      researched: vs.filter((v) => v.examples.length).length,
      by: byModel ? 'model' : 'skor',
      components: comps,
    };
  });
  return { sections };
}
const dedupe = (list) => {
  const seen = new Set();
  return list.filter((e) => {
    const k = String(e.product).toLowerCase();
    if (!e.product || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

export function compositionStats(comp, research = {}) {
  const S = comp?.sections || [];
  const products = new Set();
  for (const r of Object.values(research)) for (const e of r?.examples || []) products.add(String(e.product).toLowerCase());
  for (const r of Object.values(research)) for (const c of r?.components || []) for (const v of c.variants) products.add(String(v.product).toLowerCase());
  return {
    sections: S.length,
    components: S.reduce((n, s) => n + s.components.length, 0),
    variantsPerSection: S.length ? Math.round((S.reduce((n, s) => n + s.considered, 0) / S.length) * 10) / 10 : 0,
    researchedVariants: S.reduce((n, s) => n + s.researched, 0),
    decisions: S.length + S.reduce((n, s) => n + s.components.length, 0),
    withSources: S.filter((s) => s.sources.length).length + S.reduce((n, s) => n + s.components.filter((c) => c.sources.length).length, 0),
    products: products.size,
  };
}

/** Spec markdown block: the page is composed from these choices, not from one reference product. */
export function compositionText(comp) {
  if (!comp?.sections?.length) return '';
  return [
    ...(comp.studied?.length ? [`- TAHAP 1, produk mirip yang dipelajari (cara menyajikan UI, bukan untuk disalin): ${comp.studied.map((x) => x.name).join(', ')}.${comp.learned ? ` Yang dipakai: ${comp.learned}` : ''}`] : []),
    `- KOMPOSISI PER SECTION (tahap 2: riset per section dan komponen lintas produk dan domain; INI sumber layout halaman, bukan satu produk referensi). Bangun section ini berurutan:`,
    ...comp.sections.map(
      (s, i) =>
        `  ${i + 1}. ${s.kind} "${s.key}" → varian ${s.variant} (${s.label}); tujuan: ${s.goal}${s.content ? `; konten: ${s.content}` : ''}; elemen: ${s.elements.join(', ')}${s.focal ? `; fokus: ${s.focal}` : ''}. Alasan: ${s.why}${s.sources.length ? ` [sumber: ${s.sources.map((x) => x.product).join(', ')}]` : ''}${s.components.length ? `\n     komponen: ${s.components.map((c) => `${c.kind} = ${c.variant}${c.why ? ` (${c.why})` : ''}${c.sources.length ? ` [${c.sources.map((x) => x.product).join(', ')}]` : ''}`).join('; ')}` : ''}`,
    ),
    `  Tiap section memakai versimu sendiri dari varian itu dengan konten produk ini; jangan menyalin halaman produk sumber.`,
  ].join('\n');
}

export { parseJson };
