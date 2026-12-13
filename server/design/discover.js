// Automatic research: brief → category → candidate real UIs (web search over galleries of shipped sites
// and the real sites of well-designed products) → capture + measure → rank → 1–3 references with roles.
// Pure logic lives here (prompts, parsing, scoring, selection); the LLM and the capture are injected so
// the whole pipeline is testable without network.

export const GALLERIES = ['land-book.com', 'lapa.ninja', 'saaslandingpage.com', 'godly.website', 'onepagelove.com', 'siteinspire.com', 'mobbin.com (public pages only)'];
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
 "searchTerms": ["<3-5 frasa bahasa Inggris untuk mencari produk sejenis yang desainnya bagus>"]}
Brief: """${String(brief).slice(0, 2000)}"""`;
}

export function discoverPrompt(cls, { max = 8 } = {}) {
  const landing = cls.screenType === 'landing';
  return `You are a senior product designer doing reference research BEFORE designing. Find real, shipped UIs to learn from for this brief.
Category: ${cls.productType}; screen: ${cls.screenType}; audience: ${cls.audience}; tone: ${cls.tone}.
Search terms to start from: ${(cls.searchTerms || []).join('; ')}.

Use WebSearch (at most 6 searches; at least 2 of them must be site: searches on the galleries below). Good sources:
- curated galleries of real shipped sites: ${GALLERIES.join(', ')} (e.g. search "site:land-book.com <category>", "site:saaslandingpage.com <category>", "site:lapa.ninja <category>"); a gallery entry names the real product, so return the PRODUCT's own URL, never the gallery page;
- the real websites of well-designed products in the same or an adjacent category (known for strong design: clear hierarchy, confident typography, restraint).
${landing ? '- For a landing page: return product marketing home pages.' : '- For a dashboard/app screen: real app screens are usually behind login, so return PUBLIC live app UIs that need no login: public demo dashboards (e.g. an analytics product\'s live demo), public status/analytics/changelog pages, open-source apps with a public demo, storefront/admin demos. If you cannot find enough, fill up with the product sites of strong apps in the category whose public pages show the real product UI large.'}
Rules: real products only (no Dribbble/Behance concepts, no templates/themes marketplaces, no articles or listicles, no app-store pages), no login pages, publicly reachable without sign-up, prefer distinctive non-generic design over big-brand defaults, at most one URL per domain, mix of sources. Return ${max} candidates.
Reply ONLY JSON: {"candidates":[{"url":"https://…","name":"<product>","source":"<gallery or 'web search'>","why":"<one short sentence in Indonesian: why this is relevant and well designed>"}]}`;
}

export function rankPrompt(cls, brief, list) {
  return `Kamu art director senior. Nilai kandidat referensi UI nyata ini untuk brief di bawah, dari screenshot (bagian atas halaman) dan angka terukurnya.
Brief: """${String(brief).slice(0, 1200)}"""
Kategori: ${cls.productType} · layar ${cls.screenType} · pengguna ${cls.audience} · nada ${cls.tone}.
Untuk setiap kandidat beri nilai 0-10:
- fit: cocok dengan jenis produk, jenis layar, dan pengguna brief
- quality: hierarki, tipografi, ritme spasi, kerapian
- distinct: detail khas yang memorable (bukan dekorasi)
- generic: seberapa mirip "template AI/SaaS generik" (10 = sangat generik)
- layout, typography, details: seberapa layak bagian itu diambil sebagai acuan
Lalu reason (1 kalimat bahasa Indonesia, spesifik, sebut apa yang bagus/kurang) dan take (bagian terbaik untuk diambil: "layout" | "type" | "details").
Balas HANYA JSON: {"scores":[{"i":<nomor kandidat>,"fit":n,"quality":n,"distinct":n,"generic":n,"layout":n,"typography":n,"details":n,"reason":"…","take":"…"}]}
Kandidat:
${list.map((c, i) => `${i + 1}. ${c.name} (${c.url}) — ${c.metricsLine}`).join('\n')}`;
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
    const ranked = use.map((c) => ({ c, v: c.total + (c.llm ? (Number(c.llm[aspect[role]]) || 0) * 4 : 0) + (c.pinned ? 15 : 0) })).sort((a, b) => b.v - a.v);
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
export function cleanCandidates(list, { max = 8, skipHosts = [] } = {}) {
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
    if (NOT_REFS.some((s) => host === s || host.endsWith('.' + s))) continue;
    if (/\/(login|signin|sign-in|signup|register|auth)\b/i.test(u.pathname)) continue;
    // one per domain (local pages, e.g. mock/demo, are told apart by path)
    const key = host === 'localhost' || host === '127.0.0.1' ? u.href : host;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ url: u.href, host, name: String(c.name || host).slice(0, 40), source: String(c.source || 'web search').slice(0, 40), why: String(c.why || '').slice(0, 240) });
    if (out.length >= max) break;
  }
  return out;
}
