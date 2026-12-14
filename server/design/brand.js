// Brand-safe tokens: a project holds several screens (a landing, then a dashboard) that share ONE set of
// document variables. A new spec for a new screen must not overwrite tokens the existing screens use:
// - colour and font tokens are the product's brand: the new spec INHERITS the project's values;
// - size / space / radius tokens are per-surface scales: when they conflict, the new screen gets its own
//   namespace ($app.size.*, $app.space.*, $app.radius.*) so the old screens keep rendering exactly as before.

const BRAND = ['color', 'font'];
const SCALE = ['size', 'space', 'radius'];
const group = (k) => k.split('.')[0];
const same = (a, b) => JSON.stringify(a?.value) === JSON.stringify(b?.value);

/** Variable names ($-tokens) referenced anywhere in these frames. */
export function usedTokens(frames) {
  const out = new Set();
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) return n.forEach(walk);
    for (const [k, v] of Object.entries(n)) {
      if (k === 'children') continue;
      if (typeof v === 'string' && v.startsWith('$')) out.add(v.slice(1));
      else if (v && typeof v === 'object') walk(v);
    }
    (n.children || []).forEach(walk);
  };
  frames.forEach(walk);
  return out;
}

const hexOf = (v) => (v && typeof v === 'object' ? v.dark || v.light || JSON.stringify(v) : String(v));

/**
 * Make `spec` safe to apply to `doc` next to `frames` (the existing screens).
 * Returns { spec, inherited: [names], namespaced: [groups], prefix } ; the spec is unchanged when nothing conflicts.
 */
export function brandSafeSpec(spec, doc, frames, { prefix = 'app', inheritBrand = true } = {}) {
  if (!spec?.variables || !frames?.length) return { spec, inherited: [], namespaced: [], prefix };
  const used = usedTokens(frames);
  const vars = doc?.variables || {};
  const conflict = (k) => used.has(k) && vars[k] && !same(vars[k], spec.variables[k]);
  // a fresh landing with its own look (taste engine) does not inherit the brand: its colour/font tokens are
  // namespaced like the scales, so the old screens keep rendering exactly as before
  const inherited = inheritBrand ? Object.keys(spec.variables).filter((k) => BRAND.includes(group(k)) && conflict(k)) : [];
  const groups = inheritBrand ? SCALE : [...SCALE, ...BRAND];
  const namespaced = groups.filter((g) => Object.keys(spec.variables).some((k) => group(k) === g && conflict(k)));
  if (!inherited.length && !namespaced.length) return { spec, inherited, namespaced, prefix };

  const variables = {};
  for (const [k, v] of Object.entries(spec.variables)) {
    if (inherited.includes(k)) variables[k] = vars[k];
    else if (namespaced.includes(group(k))) variables[`${prefix}.${k}`] = v;
    else variables[k] = v;
  }
  const next = { ...spec, variables, brandSafe: { inherited, namespaced, prefix } };
  if (inherited.includes('font.heading') || inherited.includes('font.body')) next.fonts = { ...spec.fonts, heading: vars['font.heading']?.value ?? spec.fonts?.heading, body: vars['font.body']?.value ?? spec.fonts?.body };

  let md = String(spec.markdown || '');
  for (const g of namespaced) md = md.split(`$${g}.`).join(`$${prefix}.${g}.`);
  // the project's other brand colours (e.g. the landing's dark world and accent) stay available for consistency
  const extra = inheritBrand ? Object.keys(vars).filter((k) => group(k) === 'color' && !spec.variables[k] && used.has(k)).slice(0, 24) : [];
  md += '\n\n' + [
    'TOKEN PROYEK (proyek ini sudah punya layar lain yang memakai variabel yang sama; JANGAN ubah nilainya lewat SetVariables):',
    inherited.length ? `- Warna & font mengikuti BRAND proyek (nilai ini yang berlaku, bukan nilai spesifikasi di atas): ${inherited.map((k) => `$${k} ${hexOf(vars[k].value)}`).join(' · ')}.` : '',
    extra.length ? `- Token brand lain di proyek yang boleh dipakai agar konsisten: ${extra.map((k) => `$${k} ${hexOf(vars[k].value)}`).join(' · ')}.` : '',
    !inheritBrand && namespaced.some((g) => BRAND.includes(g)) ? `- Layar baru ini punya LOOK sendiri (pustaka selera): warna dan font-nya memakai prefiks $${prefix}. (mis. $${prefix}.color.bg, $${prefix}.font.heading); token tanpa prefiks milik layar lama, jangan dipakai.` : '',
    namespaced.length ? `- Skala layar ini memakai prefiks $${prefix}.: ${namespaced.map((g) => `$${prefix}.${g}.*`).join(', ')} (skala layar lain tetap di $${namespaced[0]}.* dan tidak boleh dipakai di layar ini).` : '',
  ]
    .filter(Boolean)
    .join('\n');
  next.markdown = md;
  return { spec: next, inherited, namespaced, prefix };
}

/** First prefix (base, base2, base3…) whose namespace is not yet used by the document's variables. */
export function freePrefix(doc, base = 'app') {
  const keys = Object.keys(doc?.variables || {});
  for (let i = 1; i < 50; i++) {
    const p = i === 1 ? base : `${base}${i}`;
    if (!keys.some((k) => k.startsWith(p + '.'))) return p;
  }
  return `${base}${Date.now()}`;
}

// ---------- brand named in the brief ----------
const FONT_CUE = /\b(?:font|fonta|huruf|typeface|tipografi|typography)\s*:?\s+(?:brand\s+)?([A-Z][A-Za-z0-9]*(?:\s+(?:Sans|Serif|Mono|Display|Text|Grotesk|Grotesque|Pro|Tight|Neue|Code|Slab))*)/g;
const MONO_NAME = /\b([A-Z][A-Za-z0-9]*(?:\s+[A-Z][A-Za-z0-9]*)?\s+Mono)\b/;
const ACCENT_NEAR = /(#[0-9a-fA-F]{6}\b)[^.;\n]{0,50}\b(?:aksi|aksen|accent|primary|primer|utama|cta|tombol)|\b(?:aksen|accent|primary|primer|warna utama|warna brand)[^.;\n#]{0,30}(#[0-9a-fA-F]{6}\b)/i;
/**
 * Brand fonts (and the action colour) the brief states, e.g. "font Geist, Geist Mono untuk label/angka;
 * biru #0071E3 hanya untuk aksi utama" → { heading: 'Geist', body: 'Geist', mono: 'Geist Mono', accent: '#0071E3' }.
 * They bind like the owner's brand settings (the owner's explicit settings still win).
 */
export function brandFromBrief(brief) {
  const b = String(brief || '');
  const out = {};
  const fonts = [...b.matchAll(FONT_CUE)].map((m) => m[1].trim()).filter((f) => !/^(?:Yang|Ini|Untuk|Dan|The)$/.test(f));
  const text = fonts.find((f) => !/\sMono$/.test(f));
  if (text) out.heading = out.body = text;
  const mono = fonts.find((f) => /\sMono$/.test(f)) || (text && b.match(MONO_NAME)?.[1]);
  if (mono) out.mono = mono;
  const acc = b.match(ACCENT_NEAR);
  if (acc) out.accent = (acc[1] || acc[2]).toUpperCase();
  return out;
}
/** Effective brand: the brief's statements, overridden by the owner's explicit (non-empty) settings. */
export function effectiveBrand(fromBrief = {}, settings = {}) {
  const own = Object.fromEntries(Object.entries(settings || {}).filter(([, v]) => v));
  return { ...(fromBrief || {}), ...own };
}
