// Automatic research: brief → category → candidate real UIs (web search over galleries of shipped sites
// and the real sites of well-designed products) → capture + measure → rank → 1–3 references with roles.
// Pure logic lives here (prompts, parsing, scoring, selection); the LLM and the capture are injected so
// the whole pipeline is testable without network.

export const GALLERIES = ['land-book.com', 'lapa.ninja', 'saaslandingpage.com', 'godly.website', 'onepagelove.com', 'siteinspire.com', 'mobbin.com (public pages only)'];
// public pages of galleries that show REAL app screens (screenshots of shipped products, no login needed)
export const APP_GALLERIES = ['saasinterface.com', 'saasframe.io', 'nicelydone.club'];
// where a candidate comes from; anything but 'marketing' is expected to show the real product UI
export const SOURCE_KINDS = ['help', 'docs', 'changelog', 'demo', 'gallery', 'tour', 'marketing'];
export const KIND_LABEL_ID = { help: 'pusat bantuan', docs: 'dokumentasi', changelog: 'changelog', demo: 'demo publik', gallery: 'galeri layar', tour: 'tur produk', marketing: 'situs pemasaran' };
export const ROLES = ['layout', 'type', 'details'];
// a part (type, details) goes to another reference when it scores within this many points of the one already used
const DIVERSITY = 14;
export const ROLE_LABEL = { layout: 'layout & ritme', type: 'tipografi', details: 'detail komponen' };

const GENERIC_FONTS = /^(arial|helvetica|helvetica neue|roboto|system-ui|-apple-system|segoe ui|sans-serif|times|times new roman|open sans|verdana)$/i;

/** First JSON object/array in a model reply (tolerates prose and ``` fences around it). */
export function parseJson(text) {
  const s = String(text || '');
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : s;
  for (const open of ['{', '[']) {
    const i = body.indexOf(open);
    if (i < 0) continue;
    const close = open === '{' ? '}' : ']';
    for (let j = body.lastIndexOf(close); j > i; j = body.lastIndexOf(close, j - 1)) {
      try {
        return JSON.parse(body.slice(i, j + 1));
      } catch {}
    }
  }
  return null;
}

export const categoryKey = (c) =>
  [c.screenType || 'landing', c.productType || 'produk']
    .join('-')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);

// ---------- prompts ----------
export function classifyPrompt(brief) {
  return `Klasifikasikan brief desain UI ini. Balas HANYA JSON:
{"productType": "<kategori produk, 2-4 kata bahasa Inggris, umum (mis. 'game license store', 'attendance app', 'developer tool')>",
 "screenType": "landing" | "dashboard" | "app",
 "audience": "<siapa penggunanya, singkat>",
 "tone": "<karakter visual yang cocok, 3-6 kata>",
 "searchTerms": ["<3-5 frasa bahasa Inggris untuk mencari produk sejenis yang desainnya bagus>"],
 "namedProducts": ["<produk/situs nyata yang DISEBUT di brief sebagai contoh, pesaing, atau referensi, urut seperti di brief; [] bila tidak ada; JANGAN produk yang sedang didesain, dan JANGAN mitra/integrasi/bank/acquirer/pemasok yang dipakai atau didukung produk itu>"]}
Brief: """${String(brief).slice(0, 4000)}"""`;
}

// ---------- products named in the brief ----------
const NAME_WORD = /^(?:[A-Z0-9][\w.+'&-]*|[a-z]+\.[a-z]{2,}|de|of|and|for)$/;
const NOT_NAMES = /^(?:CPNS|SKD|TIU|TWK|TKP|UTBK|XP|UI|UX|AI|API|HTML|CSS|SaaS|PNG|SVG|Figma|Claude|Geist|Inter|Tailwind|Desktop|Mobile|Landing|Dashboard)$/;
/**
 * Products named in the brief as examples / competitors (no model): list items of at least two capitalised
 * names in one sentence, parentheses removed first (e.g. "Duolingo (path, leagues), Khan Academy (mastery), …").
 */
export function namedProducts(brief) {
  const out = [];
  const raw = String(brief || '');
  // a list counts only in a sentence that names references (mirip, seperti, riset, pesaing, like, …); names of
  // partners the product works with ("beberapa acquirer (Yokke, BRI, Pivot)") are not design references
  const parts = [];
  for (const sentence of sentences(raw)) {
    if (!REF_CUE.test(sentence)) continue;
    parts.push(sentence.replace(/\([^()]*\)/g, ' '), ...[...sentence.matchAll(/\(([^()]*)\)/g)].map((m) => m[1]));
  }
  for (const sentence of parts) {
    const after = sentence.includes(':') ? sentence.slice(sentence.lastIndexOf(':') + 1) : sentence;
    const names = after
      .split(/,|;|\/|\s+dan\s+|\s+and\s+|\s+atau\s+/)
      .map((x) => x.trim().replace(/^(?:e\.g\.|mis\.|seperti|mirip|ala|contoh)\s+/i, '').replace(/[.:]+$/, ''))
      .filter((x) => x && x.split(/\s+/).length <= 3 && x.split(/\s+/).every((w) => NAME_WORD.test(w)) && /^[A-Z0-9]|^[a-z]+\.[a-z]/.test(x) && !NOT_NAMES.test(x));
    if (names.length >= 2) out.push(...names);
  }
  return mergeNames(out);
}
/** Words that mark a sentence as naming design references, examples or competitors (Indonesian and English). */
export const REF_CUE = /\b(?:mirip|seperti|ala|contoh(?:nya)?|referensi|acuan|inspirasi|terinspirasi|pesaing|kompetitor|riset|tiru|meniru|setara|sekelas|like|such as|inspired|reference|references|competitors?|similar to|research)\b|\b(?:mis|e\.g)\./i;
/** Sentences of a brief; a parenthesis never splits a sentence. */
function sentences(raw) {
  const out = [];
  let cur = '';
  let depth = 0;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === '\n' && depth === 0) {
      out.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
    if (depth === 0 && /[.!?]/.test(ch) && /\s/.test(raw[i + 1] || ' ') && !/\b(?:mis|e\.g|dll|dsb|cth)\.$/i.test(cur)) {
      out.push(cur);
      cur = '';
    }
  }
  if (cur.trim()) out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}
/**
 * Model-named products kept only when the brief names them as references: a name that appears only in sentences
 * without a reference cue (a partner bank, an integration, a supplier) is dropped. Names not found literally are kept.
 */
export function referenceNames(brief, names) {
  const ss = sentences(String(brief || ''));
  return (names || []).filter((n) => {
    const k = String(n || '').toLowerCase();
    const hits = ss.filter((s) => s.toLowerCase().includes(k));
    return !hits.length || hits.some((s) => REF_CUE.test(s));
  });
}
/** Union of name lists, de-duplicated by product key, first spelling kept. */
export function mergeNames(...lists) {
  const seen = new Set();
  const out = [];
  for (const n of lists.flat()) {
    const k = String(n || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(String(n).trim());
  }
  return out;
}
/** Search strategy for named products: their own pages, one per product. */
export function namedStrategy(names) {
  return {
    key: 'named',
    label: 'produk yang disebut di brief',
    hint: (cls) => `The brief NAMES these products: ${names.join(', ')}. Find each one's own page that shows its ${cls.screenType === 'landing' ? 'marketing home page' : `real ${cls.screenType} screen (help/docs/changelog/tour page with large screenshots of the logged-in screen)`}. Return exactly these products (one URL each, in this order), no others; skip a product only when it has no public page.`,
  };
}
/** Mark pool candidates that are products named in the brief. */
export function markNamed(pool, names) {
  const keys = (names || []).map((n) => String(n).toLowerCase().replace(/[^a-z0-9]+/g, '')).filter(Boolean);
  for (const c of pool || []) {
    const k = String(c.name || '').toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9]+/g, '');
    const host = String(c.host || '').replace(/^www\./, '').split('.')[0];
    if (keys.some((n) => k === n || (k && (k.startsWith(n) || n.startsWith(k)) && Math.min(k.length, n.length) >= 4) || host === n)) c.named = true;
  }
  return pool;
}

export function discoverPrompt(cls, { max = 8 } = {}) {
  const landing = cls.screenType === 'landing';
  return `You are a senior product designer doing reference research BEFORE designing. Find real, shipped UIs to learn from for this brief.
Category: ${cls.productType}; screen: ${cls.screenType}; audience: ${cls.audience}; tone: ${cls.tone}.
Search terms to start from: ${(cls.searchTerms || []).join('; ')}.

Use WebSearch (at most 6 searches; at least 2 of them must be site: searches on the galleries below). Good sources:
- curated galleries of real shipped sites: ${GALLERIES.join(', ')} (e.g. search "site:land-book.com <category>", "site:saaslandingpage.com <category>", "site:lapa.ninja <category>"); a gallery entry names the real product, so return the PRODUCT's own URL, never the gallery page;
- the real websites of well-designed products in the same or an adjacent category (known for strong design: clear hierarchy, confident typography, restraint).
${landing ? '- For a landing page: return product marketing home pages.' : ''}
Rules: real products only (no Dribbble/Behance concepts, no templates/themes marketplaces, no articles or listicles, no app-store pages), no login pages, publicly reachable without sign-up, prefer distinctive non-generic design over big-brand defaults, at most one URL per domain, mix of sources. Return ${max} candidates.
Reply ONLY JSON: {"candidates":[{"url":"https://…","name":"<product>","source":"<gallery or 'web search'>","kind":"marketing","why":"<one short sentence in Indonesian: why this is relevant and well designed>"}]}`;
}

/** Dashboard/app briefs: find pages that SHOW REAL IN-APP SCREENS, not vendors' marketing pages. */
export function discoverAppPrompt(cls, { max = 8, skipHosts = [], second = false } = {}) {
  return `You are a senior product designer doing reference research BEFORE designing an in-app ${cls.screenType} screen. Marketing home pages are NOT what we need: we need pages that show the REAL logged-in product UI of shipped apps in this category, so we can learn navigation, panel layout, data density, tables/lists, filters, status chips.
Category: ${cls.productType}; screen: ${cls.screenType}; audience: ${cls.audience}; tone: ${cls.tone}.
Search terms to start from: ${(cls.searchTerms || []).join('; ')}.

Use WebSearch (at most 7 searches). First identify 4-6 real, well-designed products in this category (or an adjacent one with the same kind of screen), then find, per product, ONE public page that shows its in-app screens large:
- help center / knowledge base / docs articles about the main screen (e.g. "<product> help dashboard", "site:help.<product>.com appointments", "<product> knowledge base calendar view"): they are full of real app screenshots;
- changelog / release notes / "what's new" pages with screenshots of new screens;
- public live demos or sandboxes that open the real app without sign-up;
- product tours / "how it works" / feature pages that show the app screen big (one per product);
- public pages of real-app screenshot galleries: ${APP_GALLERIES.join(', ')} (e.g. "site:saasinterface.com dashboard <category>"); here return the gallery's page for that app screen (it is a screenshot of a shipped product);
- only if nothing else exists for a product: its marketing page, when it embeds a large real app screenshot.
Never: login/sign-up pages, pages behind a paywall, concept shots (Dribbble/Behance), UI kits/templates, articles or listicles, app stores, PDFs or downloads. Respect robots: skip sites that block crawlers. At most one URL per domain. At least ${Math.ceil(max * 0.6)} of the ${max} candidates must be non-marketing (help, docs, changelog, demo, gallery, tour).
VERIFY before returning: WebFetch every non-marketing page you plan to return (at most ${max + 4} fetches) and keep it only if its content really contains screenshots of the app UI (image links whose alt text, caption or file name points to a screen of the product: calendar, dashboard, list, patient record…). Text-only help articles, broken pages and pages with only logos/photos are dropped. For each kept page put the URL of its most representative full-screen app screenshot in "image".${second ? `
This is a SECOND pass: the first pass found too few pages with real app screenshots. Do not return these domains again: ${skipHosts.join(', ')}. Prefer help-center articles with screenshots of the main screen, changelog posts with big screenshots, public galleries of real app screens, and products in adjacent categories (clinic/medical/salon/booking practice management) whose main screen is the same kind (schedule + queue + records + revenue + inventory).` : ''}
Reply ONLY JSON: {"candidates":[{"url":"https://…","name":"<product>","source":"<where you found it>","kind":"help|docs|changelog|demo|gallery|tour|marketing","image":"https://…/screenshot.png or empty","why":"<one short sentence in Indonesian: which real screen it shows and why it is relevant>"}]}`;
}

// ---------- multi-strategy discovery ----------
// One web-search call per strategy (run in parallel), merged and deduplicated per product, then filtered for
// quality before capture. A single broad call returned 3–8 candidates; separate angles widen the pool.
export const STRATEGIES = {
  landing: [
    { key: 'galleries', label: 'galeri situs nyata', hint: (cls) => `Search the curated galleries of real shipped sites: ${GALLERIES.join(', ')} (e.g. "site:land-book.com ${cls.productType}", "site:lapa.ninja ${cls.productType}", "site:godly.website ${cls.productType}"). A gallery entry names the real product: return the PRODUCT's own home page, never the gallery page.` },
    { key: 'peers', label: 'produk sekategori', hint: (cls) => `Find direct competitors and peers of a "${cls.productType}" that are known for strong design (design-led startups, recent launches, well-reviewed products). Search e.g. "${cls.productType} alternatives", "best designed ${cls.productType}", "${(cls.searchTerms || [])[0] || cls.productType}". Return their marketing home pages.` },
    { key: 'adjacent', label: 'kategori bersebelahan', hint: (cls) => `Find products in ADJACENT categories that sell to the same audience (${cls.audience}) with the same kind of page (a product that must show its own output/UI on the landing page): e.g. developer tools, design tools, AI creation tools, no-code builders. Pick ones admired for their landing pages (featured on godly.website, siteinspire, land-book, Awwwards SOTD/Honors). Return their home pages.` },
  ],
  app: [
    { key: 'help', label: 'pusat bantuan & docs', hint: (cls) => `Find help-center / knowledge-base / docs articles of real ${cls.productType} products (and adjacent ones with the same main screen) that show the main ${cls.screenType} screen large in screenshots (e.g. "<product> help dashboard", "site:help.<product>.com home screen").` },
    { key: 'changelog', label: 'changelog & tur', hint: (cls) => `Find changelog / release-notes / "what's new" posts and product-tour pages of real ${cls.productType} products that show big screenshots of the logged-in ${cls.screenType} screen.` },
    { key: 'galleries', label: 'galeri layar aplikasi', hint: (cls) => `Search public pages of real-app screenshot galleries: ${APP_GALLERIES.join(', ')} (e.g. "site:saasinterface.com dashboard ${cls.productType}", "site:nicelydone.club ${cls.screenType}"). Return the gallery's page for that app screen (it is a screenshot of a shipped product). Adjacent categories with the same kind of screen are fine.` },
  ],
};
export const strategiesForCls = (cls) => (isAppBrief(cls) ? STRATEGIES.app : STRATEGIES.landing);

/** Discovery prompt for ONE strategy (angle). skipHosts: products already in the pool. */
export function strategyPrompt(cls, strategy, { max = 6, skipHosts = [] } = {}) {
  const app = isAppBrief(cls);
  return `You are a senior product designer doing reference research BEFORE designing a ${app ? `in-app ${cls.screenType} screen` : 'landing page'}. Find real, SHIPPED products to learn from.
Category: ${cls.productType}; screen: ${cls.screenType}; audience: ${cls.audience}; tone: ${cls.tone}.
Search terms to start from: ${(cls.searchTerms || []).join('; ')}.
ANGLE FOR THIS SEARCH: ${strategy.hint(cls)}
Use WebSearch (at most 4 searches).${app ? ` WebFetch a page (at most ${max + 2}) when unsure whether it really shows app screenshots; keep only pages that do, and put the URL of its most representative app screenshot in "image".` : ''}
Quality rules: real products that are live and used (a company behind it, a product people sign up for), never: Dribbble/Behance concepts, UI kits, templates or themes (Framer/Webflow/ThemeForest templates, *.framer.website, *.webflow.io demo sites), portfolio case studies, articles or listicles, app stores, login pages, pages behind a paywall, PDFs. Prefer distinctive, non-generic design over big-brand defaults. One URL per product.${skipHosts.length ? ` Already found (do not return): ${skipHosts.slice(0, 30).join(', ')}.` : ''}
Return up to ${max} candidates.
Reply ONLY JSON: {"candidates":[{"url":"https://…","name":"<product>","source":"<gallery or 'web search'>","kind":"${app ? 'help|docs|changelog|demo|gallery|tour|marketing' : 'marketing'}"${app ? ',"image":"https://…/screenshot.png or empty"' : ''},"why":"<one short sentence in Indonesian: why this is relevant and well designed>"}]}`;
}

// hosts that serve templates, theme demos and site-builder previews: not shipped products
const TEMPLATE_HOSTS = ['framer.website', 'framer.ai', 'framer.app', 'webflow.io', 'wixsite.com', 'carrd.co', 'notion.site', 'super.site', 'ui8.net', 'creativemarket.com', 'gumroad.com', 'templatemonster.com', 'uplabs.com', 'figma.com/community', 'cruip.com', 'tailwindui.com', 'htmlrev.com', 'unicornplatform.page', 'netlify.app', 'github.io'];
const LISTICLE_PATH = /\/(blog|articles?|posts?|news|stories|magazine)\/|\b(top-\d+|best-[a-z-]+|examples?|inspiration|templates?|themes?|showcase-of|list-of)\b/i;

/** Registrable product domain (help.figma.com → figma.com, foo.co.uk → foo.co.uk). */
export function productDomain(host) {
  const parts = String(host || '').replace(/^www\./, '').split('.');
  if (parts.length <= 2) return parts.join('.');
  const sld = parts[parts.length - 2];
  const two = /^(co|com|net|org|ac|gov|edu)$/.test(sld) && parts[parts.length - 1].length === 2;
  return parts.slice(two ? -3 : -2).join('.');
}
const nameKey = (n) => String(n || '').toLowerCase().replace(/\(.*?\)/g, '').replace(/\b(app|ai|inc|hq|io)\b/g, '').replace(/[^a-z0-9]+/g, '');

/**
 * Pre-capture quality filter: template/theme hosts, listicles and articles are rejected with a reason.
 * App galleries are kept for app briefs (their pages are screenshots of shipped apps).
 * → { ok: bool, reason }
 */
export function preQuality(c, { app = false } = {}) {
  let u;
  try {
    u = new URL(c.url);
  } catch {
    return { ok: false, reason: 'URL tidak valid' };
  }
  const host = u.hostname.replace(/^www\./, '');
  const full = host + u.pathname;
  if (TEMPLATE_HOSTS.some((t) => (t.includes('/') ? full.startsWith(t) : host === t || host.endsWith('.' + t)))) return { ok: false, reason: 'template/situs demo, bukan produk rilis' };
  const appGallery = APP_GALLERIES.some((s) => host === s || host.endsWith('.' + s));
  if (!(app && appGallery) && !(app && c.kind && c.kind !== 'marketing') && LISTICLE_PATH.test(u.pathname)) return { ok: false, reason: 'artikel/daftar inspirasi, bukan produk' };
  if (/\/templates?\//i.test(u.pathname) || /template|theme/i.test(String(c.name || ''))) return { ok: false, reason: 'template/tema' };
  return { ok: true, reason: '' };
}

/**
 * Merge the strategy lists into one pool: cleaned, one per PRODUCT (registrable domain and product name),
 * template/listicle pages rejected. Each kept candidate remembers the strategy that found it; a product found
 * by several strategies is noted (a signal it is a strong reference). → { pool, rejected }
 */
export function mergeCandidates(lists, { max = 16, app = false, skipHosts = [] } = {}) {
  const pool = [];
  const rejected = [];
  const byKey = new Map();
  for (const { strategy, list } of lists) {
    for (const c of cleanCandidates(list || [], { max: 50, app })) {
      const q = preQuality(c, { app });
      if (!q.ok) {
        rejected.push({ ...c, strategy, reason: q.reason });
        continue;
      }
      const dom = c.host === 'localhost' || c.host === '127.0.0.1' ? c.url : productDomain(c.host);
      // app galleries host many products: key them by product name instead of domain
      const gallery = APP_GALLERIES.some((s) => c.host === s || c.host.endsWith('.' + s));
      const keys = [gallery ? null : dom, nameKey(c.name) || null].filter(Boolean);
      if (skipHosts.some((h) => keys.includes(productDomain(h)) || keys.includes(h))) continue;
      const hit = keys.map((k) => byKey.get(k)).find(Boolean);
      if (hit) {
        if (!hit.strategies.includes(strategy)) hit.strategies.push(strategy);
        continue;
      }
      if (pool.length >= max) continue;
      const item = { ...c, strategy, strategies: [strategy] };
      pool.push(item);
      for (const k of keys) byKey.set(k, item);
    }
  }
  return { pool, rejected };
}

// after capture + ranking: what makes a candidate a usable reference
export const QUALITY = { minTotal: 45, minFit: 4, target: 8 };
/** Post-capture quality gate. → { ok, reason } */
export function postQuality(c, { app = false } = {}) {
  if (c.status !== 'ok') return { ok: false, reason: c.note || 'tidak tertangkap' };
  if (c.llm && c.llm.shipped === false) return { ok: false, reason: 'bukan produk rilis (template/konsep/demo tema)' };
  if (c.llm && Number(c.llm.fit) < QUALITY.minFit) return { ok: false, reason: `kurang relevan (fit ${c.llm.fit})` };
  if (app && c.ui && c.ui !== 'app') return { ok: false, reason: 'tidak menampilkan layar aplikasi' };
  if ((c.total || 0) < QUALITY.minTotal) return { ok: false, reason: `skor ${c.total} < ${QUALITY.minTotal}` };
  return { ok: true, reason: '' };
}

/** Counts for the report: found, captured, passed quality, by strategy. */
export function poolStats(cands, rejected = []) {
  const by = {};
  for (const c of cands) for (const s of c.strategies || [c.strategy || '?']) by[s] = (by[s] || 0) + 1;
  return {
    found: cands.length + rejected.length,
    rejected: rejected.length,
    captured: cands.filter((c) => c.status === 'ok').length,
    passed: cands.filter((c) => c.quality === 'lolos').length,
    byStrategy: by,
  };
}

export function rankPrompt(cls, brief, list, taste = '') {
  const app = isAppBrief(cls);
  return `Kamu art director senior. Nilai kandidat referensi UI nyata ini untuk brief di bawah, dari screenshot (bagian atas halaman) dan angka terukurnya.
Brief: """${String(brief).slice(0, 1200)}"""
Kategori: ${cls.productType} · layar ${cls.screenType} · pengguna ${cls.audience} · nada ${cls.tone}.
Untuk setiap kandidat beri nilai 0-10:
- fit: cocok dengan jenis produk, jenis layar, dan pengguna brief
- quality: hierarki, tipografi, ritme spasi, kerapian
- distinct: detail khas yang memorable (bukan dekorasi)
- generic: seberapa mirip "template AI/SaaS generik" (10 = sangat generik)
- layout, typography, details: seberapa layak bagian itu diambil sebagai acuan
- shipped: true bila ini produk nyata yang sudah rilis dan dipakai; false bila template/tema, konsep, demo situs builder, studi kasus portofolio, atau artikel
Lalu reason (1 kalimat bahasa Indonesia, spesifik, sebut apa yang bagus/kurang) dan take (bagian terbaik untuk diambil: "layout" | "type" | "details").
${app ? `Brief ini layar APLIKASI (${cls.screenType}), jadi bedakan UI aplikasi nyata dari halaman pemasaran:
- ui: "app" bila yang terlihat adalah layar aplikasi nyata yang dipakai pengguna setelah login (navigasi aplikasi, tabel/daftar data, filter, panel), "marketing" bila halaman promosi (hero, tagline, CTA daftar, testimoni) tanpa layar aplikasi yang jelas;
- uiWhere: "page" bila halaman itu sendiri adalah layar aplikasinya (demo langsung), "image" bila layar aplikasinya ada sebagai screenshot di dalam halaman (pusat bantuan, changelog, galeri, atau screenshot di halaman pemasaran; gambar "crop UI" bila dilampirkan adalah screenshot itu), "none" bila tidak ada;
- structure (hanya bila ui = "app"; baca dari layar aplikasinya, bukan dari halaman pembungkusnya): {"nav":"sidebar|topbar|sidebar+topbar|none","columns":<jumlah kolom panel di isi utama>,"rows":[{"kinds":[<jenis panel dari kiri ke kanan>]}],"density":"low|medium|high","patterns":[<dari: table, list, cards, chips, status-chips, search, filters, tabs, pagination, empty-state, loading, avatars, chart>]}; jenis panel: kpi-row, kpi, table, list, schedule, chart, detail, form, card, cards, media; rows urut dari atas;
- notes (1 kalimat): pola aplikasi yang layak ditiru (navigasi, grid, kepadatan, tabel/daftar/kartu, filter, keadaan kosong/memuat, chip status).
Untuk brief aplikasi, "fit" dan "layout" halaman pemasaran tanpa layar aplikasi maksimal 4.
` : ''}Balas HANYA JSON: {"scores":[{"i":<nomor kandidat>,"fit":n,"quality":n,"distinct":n,"generic":n,"layout":n,"typography":n,"details":n,"shipped":true|false,"reason":"…","take":"…"${app ? ',"ui":"app|marketing","uiWhere":"page|image|none","structure":{…},"notes":"…"' : ''}}]}
${taste ? `\n${taste}\nPakai selera pemilik ini saat menilai: naikkan kandidat yang punya kualitas yang disukai, turunkan yang mirip hal yang tidak disukai.\n` : ''}Kandidat:
${list.map((c, i) => `${i + 1}. ${c.name} (${c.url})${c.kind ? ` [sumber: ${KIND_LABEL_ID[c.kind] || c.kind}]` : ''} — ${c.metricsLine}${c.imageNote ? ` — ${c.imageNote}` : ''}`).join('\n')}`;
}

export const isAppBrief = (cls) => cls?.screenType === 'dashboard' || cls?.screenType === 'app';

/**
 * Is this candidate real app UI or marketing? From the vision judgement when present, else from what was
 * measured: a live page whose DOM is an app screen, or a cropped product screenshot on a help/changelog/
 * gallery page. Returns { ui: 'app'|'marketing', where: 'page'|'image'|'none', by: 'model'|'terukur' }.
 */
export function uiClass(c, ref) {
  // a help/changelog/docs page judged "marketing" has no app screen at all: say so instead of "marketing"
  const noApp = () => (c.kind && c.kind !== 'marketing' ? 'none' : 'marketing');
  if (c.llm?.ui === 'app') return { ui: 'app', where: ['page', 'image'].includes(c.llm.uiWhere) ? c.llm.uiWhere : ref?.files?.ui ? 'image' : 'page', by: 'model' };
  if (c.llm?.ui === 'marketing' || c.llm?.ui === 'none') return { ui: noApp(), where: 'none', by: 'model' };
  if (ref?.metrics?.structure?.screen === 'app') return { ui: 'app', where: 'page', by: 'terukur' };
  if (ref?.files?.ui && c.kind && c.kind !== 'marketing') return { ui: 'app', where: 'image', by: 'terukur' };
  return { ui: noApp(), where: 'none', by: 'terukur' };
}

/** Score adjustment for app briefs: real app UI ranks above marketing pages. */
export function appAdjust(cls, uc) {
  if (!isAppBrief(cls) || !uc) return 0;
  return uc.ui === 'app' ? (uc.where === 'page' ? 14 : 10) : -18;
}

/** One line of measured facts for the ranking prompt and the UI. */
export function metricsLine(m) {
  if (!m) return 'tidak terukur';
  return [
    `font ${m.type?.headingFamily || '?'}${m.type?.bodyFamily && m.type.bodyFamily !== m.type.headingFamily ? ' + ' + m.type.bodyFamily : ''}`,
    `display ${Math.round(m.type?.display || 0)}/body ${m.type?.body || '?'}`,
    `${m.type?.distinctSizes ?? '?'} ukuran`,
    `grid8 ${m.spacing?.grid8 ?? '?'}%`,
    `padding section ${m.spacing?.sectionPad ?? '?'}`,
    `tema ${m.color?.theme || '?'}`,
    `aksen ${m.color?.accentShare ?? '?'}%`,
    `${m.layout?.cards ?? 0} kartu`,
  ].join(', ');
}

// ---------- scoring ----------
/** Measured, brief-independent quality signals (0–100) with the parts that made it. */
export function heuristicScore(m, cls = {}) {
  if (!m || !m.type) return { score: 0, parts: { tidak_terukur: 0 } };
  const parts = {};
  const n = m.type.distinctSizes || 0;
  parts.skala = n >= 4 && n <= 9 ? 15 : n >= 3 && n <= 12 ? 8 : 2;
  const want = cls.screenType === 'landing' ? 2.8 : 1.6;
  const ratio = (m.type.display || 0) / Math.max(1, m.type.body || 16);
  parts.hierarki = Math.round(Math.min(1, ratio / want) * 20);
  parts.ritme = Math.round((Math.max(m.spacing?.grid4 || 0, (m.spacing?.grid8 || 0) * 1.05) / 100) * 15);
  parts.menahan_diri = (m.color?.accentShare <= 8 ? 8 : m.color?.accentShare <= 15 ? 4 : 0) + ((m.color?.gradients || 0) <= 3 ? 4 : 0) + (!m.layout?.nestedCards ? 3 : 0) + (!m.color?.gradientText ? 3 : 0);
  const texts = m.a11y?.texts || 0;
  parts.kontras = texts ? Math.round(Math.max(0, 1 - (m.a11y.lowContrastTexts || 0) / texts / 0.15) * 12) : 0;
  parts.font_khas = m.type.headingFamily && !GENERIC_FONTS.test(m.type.headingFamily) ? 10 : 3;
  parts.isi = texts >= 40 ? 9 : texts >= 15 ? 5 : 0;
  return { score: Math.min(100, Object.values(parts).reduce((a, b) => a + b, 0)), parts };
}

/** Combine the model's judgement with the measured score. */
export function combineScore(llm, heur) {
  if (!llm) return { total: heur, llm: null };
  const v = (k) => Math.max(0, Math.min(10, Number(llm[k]) || 0));
  const llmTotal = Math.round(((v('fit') * 3 + v('quality') * 2.5 + v('distinct') * 2 + (10 - v('generic')) * 2.5) / 100) * 100);
  return { total: Math.round(llmTotal * 0.65 + heur * 0.35), llm: llmTotal };
}

/**
 * Choose 1–3 references with roles. candidates: [{ id, ok, total, llm:{layout,typography,details}, pinned }]
 * `forced` = { role: id } picks the user made (swap); pinned candidates are always kept.
 */
export function selectReferences(candidates, { forced = {}, max = 3, minTotal = 45 } = {}) {
  const ok = candidates.filter((c) => c.ok);
  const pool = ok.filter((c) => c.total >= minTotal || c.pinned || Object.values(forced).includes(c.id));
  const use = pool.length ? pool : ok.slice().sort((a, b) => b.total - a.total).slice(0, 1);
  const aspect = { layout: 'layout', type: 'typography', details: 'details' };
  const roles = {};
  for (const role of ROLES) {
    if (forced[role] && use.some((c) => c.id === forced[role])) {
      roles[role] = forced[role];
      continue;
    }
    // c.boost: per-role adjustment (app briefs: the layout comes from real app UI; type/details from
    // screens that were actually measured, not from a help page around a screenshot)
    const ranked = use.map((c) => ({ c, v: c.total + (c.llm ? (Number(c.llm[aspect[role]]) || 0) * 4 : 0) + (c.pinned ? 15 : 0) + (c.boost?.[role] || 0) })).sort((a, b) => b.v - a.v);
    // prefer learning each part from a different real product when one is nearly as strong for that part
    const taken = new Set(Object.values(roles));
    const fresh = ranked.find((x) => !taken.has(x.c.id));
    const best = ranked[0] && taken.has(ranked[0].c.id) && fresh && ranked[0].v - fresh.v <= DIVERSITY ? fresh : ranked[0];
    if (best) roles[role] = best.c.id;
  }
  // at most `max` distinct references; a role whose pick falls outside goes to the layout reference
  // a pinned reference always carries a role: its strongest aspect, taken from an unpinned, unforced holder
  for (const p of use.filter((c) => c.pinned)) {
    if (ROLES.some((r) => roles[r] === p.id)) continue;
    const order = ROLES.slice().sort((a, b) => (Number(p.llm?.[aspect[b]]) || 0) - (Number(p.llm?.[aspect[a]]) || 0));
    const role = order.find((r) => !forced[r] && !use.find((c) => c.id === roles[r])?.pinned);
    if (role) roles[role] = p.id;
  }
  // pinned references are always kept; over the limit, the last unpinned picks give way
  let ids = [...new Set(ROLES.map((r) => roles[r]).filter(Boolean))];
  const pinnedIds = use.filter((c) => c.pinned).map((c) => c.id);
  for (const id of pinnedIds) if (!ids.includes(id)) ids.push(id);
  while (ids.length > Math.max(max, pinnedIds.length)) {
    const drop = [...ids].reverse().find((id) => !pinnedIds.includes(id) && id !== roles.layout) ?? [...ids].reverse().find((id) => !pinnedIds.includes(id));
    ids = ids.filter((id) => id !== drop);
  }
  for (const r of ROLES) if (roles[r] && !ids.includes(roles[r])) roles[r] = roles.layout;
  return { ids, roles };
}

/** Indonesian one-liner for the chosen set ("layout dari A, tipografi dari B, detail dari C"). */
export function rolesText(roles, nameOf) {
  const by = new Map();
  for (const r of ROLES) if (roles[r]) by.set(roles[r], [...(by.get(roles[r]) || []), ROLE_LABEL[r]]);
  return [...by.entries()].map(([id, rs]) => `${rs.join(' + ')} dari ${nameOf(id)}`).join('; ');
}

// galleries, concept sites, stores and articles are sources, not references
const NOT_REFS = ['dribbble.com', 'behance.net', 'pinterest.com', 'land-book.com', 'lapa.ninja', 'saaslandingpage.com', 'godly.website', 'onepagelove.com', 'siteinspire.com', 'awwwards.com', 'themeforest.net', 'envato.com', 'apps.apple.com', 'play.google.com', 'medium.com', 'youtube.com', 'saasinterface.com', 'saasframe.io', 'refero.design', 'mobbin.com'];

/** Clean, dedupe (one per domain) and validate discovered candidates. */
export function cleanCandidates(list, { max = 8, skipHosts = [], app = false } = {}) {
  const seen = new Set(skipHosts);
  const out = [];
  for (const c of Array.isArray(list) ? list : []) {
    let u;
    try {
      u = new URL(String(c.url || '').trim());
    } catch {
      continue;
    }
    if (!/^https?:$/.test(u.protocol)) continue;
    const host = u.hostname.replace(/^www\./, '');
    // galleries, concept sites and stores are sources, not references
    const appGallery = APP_GALLERIES.some((s) => host === s || host.endsWith('.' + s));
    if (NOT_REFS.some((s) => host === s || host.endsWith('.' + s)) && !(app && appGallery)) continue;
    if (/\/(login|signin|sign-in|signup|register|auth)\b/i.test(u.pathname)) continue;
    // documents and downloads are not pages that can be rendered and measured
    if (/\.(pdf|zip|docx?|pptx?|xlsx?|png|jpe?g|gif|webp|mp4|mov)$/i.test(u.pathname)) continue;
    // one per domain (local pages, e.g. mock/demo, are told apart by path)
    const key = host === 'localhost' || host === '127.0.0.1' || (app && appGallery) ? u.href : host;
    if (seen.has(key)) continue;
    seen.add(key);
    const kind = SOURCE_KINDS.includes(c.kind) ? c.kind : appGallery ? 'gallery' : guessKind(u);
    const image = /^https?:\/\//.test(String(c.image || '')) ? String(c.image).slice(0, 500) : undefined;
    out.push({ url: u.href, host, name: String(c.name || host).slice(0, 40), source: String(c.source || 'web search').slice(0, 40), kind, why: String(c.why || '').slice(0, 240), ...(image ? { image } : {}) });
    if (out.length >= max) break;
  }
  return out;
}

/** Source kind from the URL when the model did not say. */
export function guessKind(u) {
  const h = u.hostname, p = u.pathname.toLowerCase();
  if (/^(help|support|docs|kb|knowledge|learn|guide|manual)\./.test(h) || /\/(help|support|kb|knowledge-?base|hc\/|articles?\/)/.test(p)) return 'help';
  if (/^docs\./.test(h) || /\/docs?\//.test(p)) return 'docs';
  if (/changelog|release-?notes|whats-?new|updates/.test(h + p)) return 'changelog';
  if (/^(demo|sandbox|app|try)\./.test(h) || /\/(demo|sandbox|live-demo)\b/.test(p)) return 'demo';
  if (/\/(tour|product-tour|how-it-works)\b/.test(p)) return 'tour';
  return 'marketing';
}


// ---------- signature moves ----------
export const IMAGERY = ['product-screens', 'photos', 'illustration', '3d', 'video-stills', 'none'];

/** Vision prompt: what makes each chosen reference good, beyond its numbers. Images: page slices per reference. */
export function signaturePrompt(cls, brief, refs, taste = '') {
  return `Kamu art director senior. Untuk tiap referensi di bawah (gambar dilampirkan berurutan sesuai catatan), tangkap CIRI KHAS visualnya: apa yang membuat halaman itu bagus, bukan angkanya (angka padding/skala tipe sudah diukur terpisah).
Brief yang akan didesain: """${String(brief).slice(0, 800)}"""
Kategori: ${cls?.productType || '-'} · layar ${cls?.screenType || '-'}.
Per referensi isi:
- hero: gaya visual layar pertama (apa yang paling besar, bagaimana judul dan visual disusun)
- color: di mana dan bagaimana warna dipakai (bidang warna, gradien, aksen per peran, latar per section); sebut warnanya (hex perkiraan) dan tugas tiap warna
- imagery: jenis gambar utama, satu dari ${IMAGERY.join(', ')}; plus catatan singkat (ukuran, crop, cahaya)
- depth: kedalaman (bayangan, kaca/blur, lapisan, garis rambut, tekstur/noise)
- showcase: seberapa padat dan besar produk/hasil ditampilkan (rendah|sedang|tinggi) dan bentuknya
- rhythm: bagaimana bentuk section berganti sepanjang halaman (sebut 4-8 bentuk berurutan)
- motion: petunjuk gerak yang terlihat (bila ada), atau "-"
- moves: 3-5 "jurus khas" konkret yang bisa ditiru DENGAN CARA SENDIRI di brief ini (kalimat perintah bahasa Indonesia, spesifik, bukan "pakai desain modern"); contoh: "Layar pertama: jendela produk selebar penuh berisi hasil yang hampir jadi, judul pendek di atasnya", "Satu bidang warna penuh untuk ajakan penutup"
- palette: 3-6 warna yang benar-benar terlihat, termasuk latar dan tinta [{"hex":"#…","job":"tugasnya (latar, tinta, aksi, sorotan, …)","area":"besar|sedang|kecil"}]
- typePairing: pasangan huruf yang TERLIHAT {"display":"karakter huruf judul (mis. serif kontras tinggi, grotesk rapat tebal, geometris bulat, mono)","text":"karakter huruf isi","contrast":"bagaimana judul dan isi dibedakan (ukuran, berat, keluarga, kapital, tracking)","case":"normal|kapital|campur"}
- skeleton: kerangka halaman dari atas ke bawah, 5-10 bagian [{"kind":"hero|logos|feature-grid|bento|showcase|split|steps|metrics|testimonial|pricing|faq|cta|footer|gallery|comparison|story","note":"isi + bentuknya, 4-10 kata"}]
- focal: SATU perangkat fokus halaman (benda visual yang paling diingat, mis. "jendela produk miring di atas medan cahaya", "kolase sumber → hasil dengan garis penunjuk") dan di mana letaknya
- colorful: true bila halaman memakai warna lebih dari sekadar satu aksen kecil; gradients: true bila gradien/mesh dipakai dengan sengaja
${taste ? `\n${taste}\n` : ''}Balas HANYA JSON: {"refs":[{"i":<nomor>,"hero":"…","color":"…","imagery":"…","imageryNote":"…","depth":"…","showcase":"rendah|sedang|tinggi","showcaseNote":"…","rhythm":["…"],"motion":"…","moves":["…"],"palette":[{"hex":"#…","job":"…","area":"…"}],"typePairing":{"display":"…","text":"…","contrast":"…","case":"…"},"skeleton":[{"kind":"…","note":"…"}],"focal":"…","colorful":bool,"gradients":bool}]}
Referensi:
${refs.map((r, i) => `${i + 1}. ${r.name} (${r.url})${r.roles?.length ? ` — peran: ${r.roles.join(', ')}` : ''} — ${r.imageNote || ''}`).join('\n')}`;
}

export function normalizeSignature(x) {
  if (!x || typeof x !== 'object') return null;
  const str = (v, n = 300) => String(v ?? '').trim().slice(0, n);
  const hex = (h) => (/^#[0-9a-f]{6}$/i.test(String(h || '').trim()) ? String(h).trim().toLowerCase() : null);
  return {
    hero: str(x.hero),
    color: str(x.color),
    imagery: IMAGERY.includes(x.imagery) ? x.imagery : 'none',
    imageryNote: str(x.imageryNote, 200),
    depth: str(x.depth, 200),
    showcase: ['rendah', 'sedang', 'tinggi'].includes(x.showcase) ? x.showcase : 'sedang',
    showcaseNote: str(x.showcaseNote, 200),
    rhythm: (Array.isArray(x.rhythm) ? x.rhythm : []).map((r) => str(r, 60)).filter(Boolean).slice(0, 10),
    motion: str(x.motion, 160),
    moves: (Array.isArray(x.moves) ? x.moves : []).map((m) => str(m, 220)).filter(Boolean).slice(0, 5),
    palette: (Array.isArray(x.palette) ? x.palette : []).map((p) => ({ hex: hex(p?.hex), job: str(p?.job, 80), ...(['besar', 'sedang', 'kecil'].includes(p?.area) ? { area: p.area } : {}) })).filter((p) => p.hex).slice(0, 6),
    typePairing: x.typePairing && typeof x.typePairing === 'object' ? { display: str(x.typePairing.display, 120), text: str(x.typePairing.text, 120), contrast: str(x.typePairing.contrast, 160), case: ['normal', 'kapital', 'campur'].includes(x.typePairing.case) ? x.typePairing.case : 'normal' } : null,
    skeleton: (Array.isArray(x.skeleton) ? x.skeleton : []).map((k) => ({ kind: str(k?.kind, 24).toLowerCase(), note: str(k?.note, 90) })).filter((k) => k.kind).slice(0, 12),
    focal: str(x.focal, 220),
    colorful: !!x.colorful,
    gradients: !!x.gradients,
  };
}

/** Required signature moves for the spec: the layout reference leads, the others add their best move. */
export function signatureMoves(refs) {
  const out = [];
  const L = refs[0];
  for (const r of refs) {
    const sig = r.signature;
    if (!sig) continue;
    const n = r === L ? 3 : 1;
    for (const m of sig.moves.slice(0, n)) out.push({ from: r.name, move: m });
  }
  return out.slice(0, 6);
}
