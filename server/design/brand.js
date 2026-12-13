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
export function brandSafeSpec(spec, doc, frames, { prefix = 'app' } = {}) {
  if (!spec?.variables || !frames?.length) return { spec, inherited: [], namespaced: [], prefix };
  const used = usedTokens(frames);
  const vars = doc?.variables || {};
  const conflict = (k) => used.has(k) && vars[k] && !same(vars[k], spec.variables[k]);
  const inherited = Object.keys(spec.variables).filter((k) => BRAND.includes(group(k)) && conflict(k));
  const namespaced = SCALE.filter((g) => Object.keys(spec.variables).some((k) => group(k) === g && conflict(k)));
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
  const extra = Object.keys(vars).filter((k) => group(k) === 'color' && !spec.variables[k] && used.has(k)).slice(0, 24);
  md += '\n\n' + [
    'TOKEN PROYEK (proyek ini sudah punya layar lain yang memakai variabel yang sama; JANGAN ubah nilainya lewat SetVariables):',
    inherited.length ? `- Warna & font mengikuti BRAND proyek (nilai ini yang berlaku, bukan nilai spesifikasi di atas): ${inherited.map((k) => `$${k} ${hexOf(vars[k].value)}`).join(' · ')}.` : '',
    extra.length ? `- Token brand lain di proyek yang boleh dipakai agar konsisten: ${extra.map((k) => `$${k} ${hexOf(vars[k].value)}`).join(' · ')}.` : '',
    namespaced.length ? `- Skala layar ini memakai prefiks $${prefix}.: ${namespaced.map((g) => `$${prefix}.${g}.*`).join(', ')} (skala layar lain tetap di $${namespaced[0]}.* dan tidak boleh dipakai di layar ini).` : '',
  ]
    .filter(Boolean)
    .join('\n');
  next.markdown = md;
  return { spec: next, inherited, namespaced, prefix };
}
