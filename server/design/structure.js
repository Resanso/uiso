// Structure (arrangement) of a screen: where the navigation sits, how panels are laid out in rows and
// columns, what each panel is (KPI row, table, schedule, chart, detail…), their order, density, and the
// recurring patterns (status chips, filters, tabs, search…). Live pages and Mini Pen's own renders get it
// from the DOM (probe.js → structure); screenshot references (help-center / changelog images, product UI
// cropped out of marketing pages) get the same schema from the vision model. structureCompare scores how
// closely a result follows the chosen layout reference: this is the arrangement-fidelity check.

export const NAVS = ['sidebar', 'topbar', 'sidebar+topbar', 'none'];
export const REGION_KINDS = ['kpi-row', 'kpi', 'table', 'list', 'schedule', 'chart', 'detail', 'form', 'card', 'cards', 'media'];
export const SECTION_KINDS = ['hero', 'logos', 'grid-2', 'grid-3', 'grid-4', 'split', 'text', 'cta', 'footer'];
export const PATTERNS = ['table', 'list', 'cards', 'chips', 'status-chips', 'search', 'filters', 'tabs', 'pagination', 'empty-state', 'loading', 'avatars', 'chart'];
const DENSITY = ['low', 'medium', 'high'];

export const KIND_LABEL = {
  'kpi-row': 'baris KPI',
  kpi: 'kartu KPI',
  table: 'tabel',
  list: 'daftar',
  schedule: 'jadwal/kalender',
  chart: 'grafik',
  detail: 'panel detail',
  form: 'form',
  card: 'kartu',
  cards: 'grid kartu',
  media: 'visual',
  hero: 'hero',
  logos: 'logo pelanggan',
  'grid-2': 'grid 2 kolom',
  'grid-3': 'grid 3 kolom',
  'grid-4': 'grid 4 kolom',
  split: 'teks + visual',
  text: 'teks',
  cta: 'ajakan',
  footer: 'footer',
};
const NAV_LABEL = { sidebar: 'sidebar kiri', topbar: 'bilah atas', 'sidebar+topbar': 'sidebar kiri + bilah atas', none: 'tanpa navigasi' };
const PATTERN_LABEL = { table: 'tabel', list: 'daftar', cards: 'kartu', chips: 'chip', 'status-chips': 'chip status', search: 'pencarian', filters: 'filter', tabs: 'tab', pagination: 'paginasi', 'empty-state': 'keadaan kosong', loading: 'keadaan memuat', avatars: 'avatar', chart: 'grafik' };
const DENSITY_LABEL = { low: 'longgar', medium: 'sedang', high: 'padat' };

// panels that play the same role count as the same family when comparing
const FAMILY = { table: 'rows', list: 'rows', schedule: 'schedule', 'kpi-row': 'kpi', kpi: 'kpi', card: 'card', cards: 'card', media: 'card', detail: 'detail', form: 'detail', chart: 'chart' };
const SYN = {
  calendar: 'schedule', timeline: 'schedule', agenda: 'schedule', 'kpi row': 'kpi-row', kpis: 'kpi-row', stats: 'kpi-row', 'stat-row': 'kpi-row', metrics: 'kpi-row', stat: 'kpi', metric: 'kpi',
  graph: 'chart', 'line-chart': 'chart', 'bar-chart': 'chart', grid: 'cards', 'card-grid': 'cards', 'detail-panel': 'detail', inspector: 'detail', sidepanel: 'detail', 'side-panel': 'detail', image: 'media', feed: 'list', 'data-table': 'table',
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Coerce a model- or DOM-produced structure into the schema (unknown kinds dropped). */
export function normalizeStructure(s) {
  if (!s || typeof s !== 'object') return null;
  const kind = (k) => {
    const v = String(k || '').toLowerCase().trim().replace(/\s+/g, '-');
    const m = SYN[v] || SYN[v.replace(/-/g, ' ')] || v;
    return REGION_KINDS.includes(m) ? m : null;
  };
  const nav = NAVS.includes(s.nav) ? s.nav : /side/.test(s.nav || '') && /top/.test(s.nav || '') ? 'sidebar+topbar' : /side|left|rail/.test(s.nav || '') ? 'sidebar' : /top|header/.test(s.nav || '') ? 'topbar' : 'none';
  const rows = Array.isArray(s.rows) ? s.rows.map((r) => ({ kinds: (Array.isArray(r.kinds) ? r.kinds : Array.isArray(r) ? r : []).map(kind).filter(Boolean), cols: clamp(Math.round(Number(r.cols) || (Array.isArray(r.kinds) ? r.kinds.length : 1)), 1, 8), widths: Array.isArray(r.widths) ? r.widths.map(Number).filter((x) => x > 0 && x <= 1) : [] })).filter((r) => r.kinds.length) : [];
  let regions = (Array.isArray(s.regions) ? s.regions : []).map(kind).filter(Boolean);
  if (!regions.length && rows.length) regions = rows.flatMap((r) => r.kinds);
  const out = {
    screen: s.screen === 'page' ? 'page' : s.screen === 'app' ? 'app' : regions.some((k) => /table|kpi|chart|schedule|detail/.test(k)) || /sidebar/.test(nav) ? 'app' : 'page',
    nav,
    columns: clamp(Math.round(Number(s.columns) || Math.max(1, ...rows.map((r) => r.cols))), 1, 8),
    rows,
    regions: regions.slice(0, 24),
    density: DENSITY.includes(s.density) ? s.density : 'medium',
    patterns: [...new Set((Array.isArray(s.patterns) ? s.patterns : []).map((p) => String(p).toLowerCase().trim().replace(/\s+/g, '-')).map((p) => (p === 'status' || p === 'badges' ? 'status-chips' : p === 'filter' ? 'filters' : p)).filter((p) => PATTERNS.includes(p)))],
    sections: (Array.isArray(s.sections) ? s.sections : []).filter((k) => SECTION_KINDS.includes(k)),
  };
  if (s.navWidth) out.navWidth = Math.round(s.navWidth);
  if (s.source) out.source = s.source;
  return out;
}

/** Body columns: widest row that is not just a strip of KPI tiles. */
function bodyColumns(s) {
  const rows = (s.rows || []).filter((r) => !r.kinds.every((k) => k === 'kpi' || k === 'kpi-row'));
  return rows.length ? Math.max(...rows.map((r) => r.cols)) : s.columns || 1;
}
function lcs(a, b) {
  const d = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = a[i - 1] === b[j - 1] ? d[i - 1][j - 1] + 1 : Math.max(d[i - 1][j], d[i][j - 1]);
  return d[a.length][b.length];
}
const dedupe = (seq) => seq.filter((k, i) => k !== seq[i - 1]);
const count = (seq) => seq.reduce((m, k) => m.set(k, (m.get(k) || 0) + 1), new Map());

/**
 * How closely `ours` follows the arrangement of `ref`. Score 0..1 from nav placement, body columns,
 * which kinds of regions exist, their order, density and the reference's key patterns.
 * @returns {{score:number, parts:object, mismatches:string[], fixes:string[]}}
 */
export function structureCompare(refIn, oursIn) {
  const ref = normalizeStructure(refIn);
  const ours = normalizeStructure(oursIn);
  if (!ref || !ours) return null;
  const landing = ref.screen === 'page' && ref.sections.length >= 2;
  const mismatches = [];
  const fixes = [];
  const parts = {};
  // navigation placement
  const sideR = /sidebar/.test(ref.nav), sideO = /sidebar/.test(ours.nav), topR = /topbar/.test(ref.nav), topO = /topbar/.test(ours.nav);
  parts.nav = ref.nav === ours.nav ? 1 : sideR === sideO && (sideR || topR === topO) ? 0.6 : sideR === sideO || (topR && topO) ? 0.4 : 0;
  if (parts.nav < 1) {
    mismatches.push(`navigasi: hasil ${NAV_LABEL[ours.nav]}, referensi ${NAV_LABEL[ref.nav]}`);
    fixes.push(`Pindahkan navigasi ke ${NAV_LABEL[ref.nav]}${ref.navWidth ? ` (lebar ≈ ${ref.navWidth}px)` : ''}.`);
  }
  // columns of the body
  const cR = landing ? ref.columns : bodyColumns(ref), cO = landing ? ours.columns : bodyColumns(ours);
  parts.columns = 1 - Math.min(1, Math.abs(cR - cO) / Math.max(cR, cO, 1));
  if (cR !== cO) {
    mismatches.push(`kolom isi: hasil ${cO}, referensi ${cR}`);
    fixes.push(`Susun isi utama dalam ${cR} kolom panel seperti referensi.`);
  }
  // which regions (by family), and their order
  const seqR = landing ? ref.sections : ref.regions.map((k) => FAMILY[k] || k);
  const seqO = landing ? ours.sections.length ? ours.sections : ours.regions.map((k) => FAMILY[k] || k) : ours.regions.map((k) => FAMILY[k] || k);
  const mR = count(seqR), mO = count(seqO);
  let inter = 0;
  for (const [k, n] of mR) inter += Math.min(n, mO.get(k) || 0);
  // what the reference has counts most (recall); extra panels the brief asks for cost less (precision)
  const recall = seqR.length ? inter / seqR.length : 1;
  const precision = seqO.length ? inter / seqO.length : 1;
  parts.regions = 0.7 * recall + 0.3 * precision;
  const famLabel = (f) => ({ rows: 'tabel/daftar', kpi: 'baris KPI', card: 'kartu', detail: 'panel detail', chart: 'grafik', schedule: 'jadwal/kalender' })[f] || KIND_LABEL[f] || f;
  const missing = [...mR.keys()].filter((k) => !mO.has(k));
  const extra = [...mO.keys()].filter((k) => !mR.has(k));
  if (missing.length) {
    mismatches.push(`referensi punya ${missing.map(famLabel).join(', ')}, hasil tidak`);
    fixes.push(`Tambahkan ${missing.map(famLabel).join(', ')} seperti di referensi.`);
  }
  if (extra.length) mismatches.push(`hasil punya ${extra.map(famLabel).join(', ')} yang tidak ada di referensi`);
  const dR = dedupe(seqR), dO = dedupe(seqO);
  // does the result keep the reference's top-to-bottom order (extra panels may sit in between)?
  parts.order = dR.length && dO.length ? lcs(dR, dO) / dR.length : dR.length === dO.length ? 1 : 0;
  if (parts.order < 0.75 && dR.length && dO.length) {
    mismatches.push(`urutan: hasil ${dO.map(famLabel).join(' → ')}; referensi ${dR.map(famLabel).join(' → ')}`);
    fixes.push(`Ikuti urutan referensi dari atas: ${dR.map(famLabel).join(' → ')}.`);
  }
  // density
  const di = Math.abs(DENSITY.indexOf(ref.density) - DENSITY.indexOf(ours.density));
  parts.density = di === 0 ? 1 : di === 1 ? 0.5 : 0;
  if (di) {
    mismatches.push(`kepadatan: hasil ${DENSITY_LABEL[ours.density]}, referensi ${DENSITY_LABEL[ref.density]}`);
    fixes.push(ref.density === 'high' ? 'Padatkan: baris tabel lebih rapat, lebih banyak data per layar, padding panel lebih kecil.' : ref.density === 'low' ? 'Longgarkan: lebih sedikit elemen per layar dan ruang kosong lebih banyak.' : 'Atur kepadatan ke sedang.');
  }
  // the reference's key patterns that the result lacks
  const key = ref.patterns.filter((p) => !['avatars', 'loading', 'empty-state', 'pagination'].includes(p));
  const have = new Set([...ours.patterns, ...ours.regions.filter((k) => k === 'table' || k === 'list' || k === 'chart'), ...(ours.regions.filter((k) => k === 'card' || k === 'media').length >= 3 ? ['cards'] : [])]);
  const lacking = key.filter((p) => !have.has(p) && !(p === 'chips' && have.has('status-chips')) && !(p === 'list' && have.has('table')) && !(p === 'table' && have.has('list')));
  parts.patterns = key.length ? 1 - lacking.length / key.length : 1;
  if (lacking.length) {
    mismatches.push(`pola referensi yang belum ada: ${lacking.map((p) => PATTERN_LABEL[p]).join(', ')}`);
    fixes.push(`Tambahkan ${lacking.map((p) => PATTERN_LABEL[p]).join(', ')}.`);
  }
  const W = landing ? { nav: 0.15, columns: 0.15, regions: 0.3, order: 0.3, density: 0.05, patterns: 0.05 } : { nav: 0.22, columns: 0.14, regions: 0.24, order: 0.18, density: 0.1, patterns: 0.12 };
  const score = Object.entries(W).reduce((s, [k, w]) => s + w * parts[k], 0);
  for (const k of Object.keys(parts)) parts[k] = Math.round(parts[k] * 100) / 100;
  return { score: Math.round(score * 100) / 100, parts, mismatches, fixes, landing };
}

/** One-line Indonesian summary, used in the briefing, the spec and the research panel. */
export function structureText(sIn) {
  const s = normalizeStructure(sIn);
  if (!s) return '';
  const rows = s.rows.length
    ? s.rows.slice(0, 8).map((r) => (r.kinds.length > 1 && r.kinds.every((k) => k === r.kinds[0]) ? `${r.kinds.length}× ${KIND_LABEL[r.kinds[0]]}` : r.kinds.map((k) => KIND_LABEL[k]).join(' | '))).join(' → ')
    : s.regions.map((k) => KIND_LABEL[k]).join(' → ');
  const secs = s.screen === 'page' && s.sections.length >= 2 ? `; section: ${s.sections.map((k) => KIND_LABEL[k]).join(' → ')}` : '';
  return `navigasi ${NAV_LABEL[s.nav]}${s.navWidth ? ` (${s.navWidth}px)` : ''}; ${bodyColumns(s)} kolom isi; urutan: ${rows || '—'}${secs}; kepadatan ${DENSITY_LABEL[s.density]}${s.patterns.length ? `; pola: ${s.patterns.map((p) => PATTERN_LABEL[p]).join(', ')}` : ''}`;
}
