// Spec extraction: merge the measured metrics of several references into one design spec (type scale,
// spacing, color tokens, radius, layout patterns, components) plus Mini Pen variables. The first reference
// is the primary one (its palette is used; palettes of different sites are never averaged).
import { median } from './metrics.js';
import { normalizeStructure, structureText } from './structure.js';
import { signatureMoves } from './discover.js';
import { hexToOklch, oklchStr, darkFor, chroma, lightness, contrast, toHex } from './color.js';
import { FONT_WEIGHTS, clampWeight, onAccent } from './looks.js';
import { compositionText } from './sections.js';
import { designerSpec, designerSpecText } from './designers.js';

const FONT_MAP = [
  [/^geist ?mono|^geistmono/i, 'Geist Mono'],
  [/^geist/i, 'Geist'],
  [/^inter tight/i, 'Inter Tight'],
  [/^inter/i, 'Inter'],
  [/s(ö|o)hne mono|berkeley mono|sf mono|jetbrains/i, 'JetBrains Mono'],
  [/s(ö|o)hne|suisse|neue haas|helvetica|arial/i, 'Inter Tight'],
  [/sf pro|-apple-system|system-ui|blinkmacsystemfont|segoe/i, 'Inter'],
  [/circular|cerebri|gt walsheim|figtree/i, 'Figtree'],
  [/graphik|untitled sans|aeonik|basier/i, 'Manrope'],
  [/ibm plex mono/i, 'IBM Plex Mono'],
  [/ibm plex/i, 'IBM Plex Sans'],
  [/manrope/i, 'Manrope'],
  [/plus jakarta/i, 'Plus Jakarta Sans'],
  [/instrument sans/i, 'Instrument Sans'],
  [/dm sans/i, 'DM Sans'],
  [/roboto mono/i, 'Roboto Mono'],
  [/roboto/i, 'Roboto'],
  [/source serif|tiempos|georgia|times/i, 'Source Serif 4'],
  [/fraunces/i, 'Fraunces'],
];
/** Map a measured family (often proprietary or a variable-font alias) to a Google Font we can load. */
export function mapFont(name, fallback = 'Inter') {
  // a measured family that is itself a loadable library font is kept as is
  const exact = Object.keys(FONT_WEIGHTS).find((f) => f.toLowerCase() === String(name || '').trim().toLowerCase());
  if (exact) return exact;
  const n = String(name || '').replace(/variable|var\b|display|text\b|web\b|\b\d+\b/gi, '').trim();
  for (const [re, f] of FONT_MAP) if (re.test(n) || re.test(name || '')) return f;
  return fallback;
}

const LADDER = [2, 4, 6, 8, 12, 16, 20, 24, 28, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160];
/**
 * Version of the spec derivation. A spec saved by an older version is rebuilt from its references when a run
 * reuses the research (otherwise a change to the derivation, e.g. the type optics, never reaches new screens).
 * 2: heading optics (leading/tracking by size), section title ≈ 0.55 × display, no holes in the landing scale.
 */
export const SPEC_VERSION = 3; // 3: optical heading floor, wide landing column

/**
 * Optical setting for a heading of `size` px with a pairing tracking `track` (em, ≤ 0): the bigger the type, the
 * tighter the leading and the closer the tracking gets to the full display tracking. Returns { lineHeight, letterSpacing (px) }.
 */
export function headingOptics(size, track = -0.02) {
  const lineHeight = size >= 64 ? 0.98 : size >= 40 ? 1.02 : size >= 28 ? 1.1 : size >= 20 ? 1.2 : 1.3;
  const k = Math.max(0, Math.min(1, (size - 14) / 50));
  // optical floor (pen.dev measured ≈ −0.045em at 52–56px): big headings are tight even when the pairing tracks loosely
  const optical = size >= 64 ? -0.045 : size >= 40 ? -0.04 : size >= 28 ? -0.025 : size >= 20 ? -0.012 : 0;
  const em = Math.min(Math.min(0, track) * k, optical);
  return { lineHeight, letterSpacing: Math.round(em * size * 10) / 10 || 0 };
}

/**
 * Landing scale without holes: when two neighbouring heading steps (or the last heading and body) are more than
 * 1.75× apart, add a step between them (a card/section-subtitle size), as long as the scale stays at ≤ 7 sizes.
 */
export function fillTypeGaps(scale, track = -0.02, weightFor = (size) => 600) {
  const s = scale.slice();
  for (let guard = 0; guard < 3 && s.length < 7; guard++) {
    const heads = s.filter((x) => /^h\d$/.test(x.role) || x.role === 'display' || x.role === 'body').sort((a, b) => b.size - a.size);
    let added = false;
    for (let i = 1; i < heads.length; i++) {
      const hi = heads[i - 1];
      const lo = heads[i];
      if (hi.role === 'display') continue; // display → first heading is a deliberate jump
      if (hi.size / lo.size <= 1.75) continue;
      const mid = LADDER.filter((v) => v > lo.size * 1.2 && v < hi.size / 1.2).sort((a, b) => Math.abs(a - Math.sqrt(hi.size * lo.size)) - Math.abs(b - Math.sqrt(hi.size * lo.size)))[0];
      if (!mid) continue;
      s.push({ role: 'hx', size: mid, weight: weightFor(mid), ...headingOptics(mid, track) });
      added = true;
      break;
    }
    if (!added) break;
  }
  // renumber headings by size: h1 is the biggest after display
  const hs = s.filter((x) => /^h/.test(x.role)).sort((a, b) => b.size - a.size);
  hs.forEach((x, i) => { x.role = `h${i + 1}`; });
  return s.sort((a, b) => b.size - a.size);
}

const snap = (v, base) => Math.max(base, Math.round(v / base) * base);
const r8 = (v) => Math.round(v / 8) * 8;

function lightFor(hex, role) {
  const o = hexToOklch(hex);
  if (!o) return hex;
  const table = { bg: 0.99, surface: 0.975, raised: 1, border: 0.92, 'border-strong': 0.86, text: 0.2, muted: 0.47, subtle: 0.6 };
  if (table[role] !== undefined) return oklchStr({ l: table[role], c: Math.min(o.c, 0.01), h: o.h });
  if (role === 'accent') return oklchStr({ l: Math.min(0.58, o.l), c: o.c, h: o.h });
  if (role === 'accent-text') return oklchStr({ l: 0.99, c: 0, h: 0 });
  if (role === 'accent-soft') return oklchStr({ l: 0.96, c: Math.min(o.c, 0.03), h: o.h });
  return hex;
}
function deltaHex(a, b) {
  const A = hexToOklch(a);
  const B = hexToOklch(b);
  if (!A || !B) return 1;
  const dh = Math.min(Math.abs(A.h - B.h), 360 - Math.abs(A.h - B.h)) / 360;
  return Math.abs(A.l - B.l) + Math.abs(A.c - B.c) + dh;
}
const okl = (hex) => {
  const o = hexToOklch(hex);
  return o ? oklchStr(o) : hex;
};
const mix = (hexA, hexB, t) => {
  const a = hexToOklch(hexA);
  const b = hexToOklch(hexB);
  if (!a || !b) return hexA;
  return oklchStr({ l: a.l + (b.l - a.l) * t, c: a.c + (b.c - a.c) * t, h: a.c < 0.01 ? b.h : a.h });
};

/**
 * @param refs [{ id, name, url, mobile, metrics }] (first = primary)
 * @param opts { surface: 'landing'|'dashboard'|'app', theme: 'auto'|'light'|'dark', brand: { accent, heading, body } }
 */
export function buildSpec(refs, opts = {}) {
  const list = refs.filter((r) => r.metrics);
  if (!list.length) throw new Error('Belum ada referensi yang berhasil diukur.');
  const surface = opts.surface || 'landing';
  // roles from the automatic research: layout & rhythm from one reference, typography from another,
  // component details from a third. Without roles every reference contributes to everything (as before).
  const roles = opts.roles || null;
  const byId = (id) => list.find((r) => r.id === id);
  if (roles?.layout && byId(roles.layout)) list.sort((a, b) => (a.id === roles.layout ? -1 : b.id === roles.layout ? 1 : 0));
  const M = list.map((r) => r.metrics);
  const pick = (role) => (roles?.[role] && byId(roles[role]) ? [byId(roles[role]).metrics] : M);
  const MT = pick('type');
  const ML = pick('layout');
  const MD = pick('details');
  const primary = ML[0];
  const mobile = list.every((r) => r.mobile);

  // ---- typography ----
  const body = Math.round(median(MT.map((m) => m.type.body)) || 15);
  let display = Math.round(median(MT.map((m) => m.type.display)) || 48);
  if (surface !== 'landing') display = Math.min(display, mobile ? 28 : 32); // product screens: no marketing display sizes
  if (mobile) display = Math.min(display, 40);
  const pool = [];
  for (const m of MT) for (const s of m.type.sizes) pool.push(s);
  const between = pool.filter((s) => s.size > body * 1.15 && s.size < display * 0.92);
  const clusters = [];
  for (const s of between.sort((a, b) => b.share - a.share)) {
    const c = clusters.find((c) => Math.abs(c.size - s.size) / c.size < 0.12);
    if (c) c.share += s.share;
    else clusters.push({ size: Math.round(s.size), share: s.share, weight: s.weight });
  }
  const heads = clusters
    .sort((a, b) => b.share - a.share)
    .slice(0, surface === 'landing' ? 3 : 2)
    .map((c) => c.size)
    .sort((a, b) => b - a);
  const smallPool = pool.filter((s) => s.size < body && s.size >= 11 && s.share >= 0.02);
  // the most used size below body (a median of 14 and 12 would invent 13, a size the reference never uses)
  const small = Math.round(smallPool.slice().sort((a, b) => b.share - a.share)[0]?.size || Math.max(12, body - 2));
  const caption = Math.max(11, Math.min(small - 1, 12));
  const dispLH = median(MT.map((m) => m.type.displayLineHeight)) || 1.05;
  const dispTrack = median(MT.map((m) => m.type.displayTracking)) ?? -0.02;
  const bodyLH = median(pool.filter((s) => Math.abs(s.size - body) <= 1).map((s) => s.lineHeight)) || 1.55;
  const headWeight = Math.round((median(MT.map((m) => m.type.displayWeight)) || 600) / 50) * 50;
  const scale = [
    { role: 'display', size: display, weight: headWeight, lineHeight: Math.max(1, Math.min(1.15, Math.round(dispLH * 100) / 100)), letterSpacing: Math.round(Math.min(0, dispTrack) * display * 10) / 10 },
    ...heads.map((size, i) => ({ role: `h${i + 1}`, size, weight: Math.min(headWeight, 600), ...headingOptics(size, dispTrack) })),
    { role: 'body', size: body, weight: 400, lineHeight: Math.round(Math.min(1.7, Math.max(1.4, bodyLH)) * 100) / 100, letterSpacing: 0 },
    { role: 'small', size: small, weight: 500, lineHeight: 1.45, letterSpacing: 0 },
    { role: 'caption', size: caption, weight: 500, lineHeight: 1.35, letterSpacing: 0 },
  ].filter((s, i, a) => a.findIndex((x) => x.size === s.size) === i);
  const brand = opts.brand || {};
  const fontHeading = brand.heading || mapFont(MT[0].type.headingFamily);
  const fontBody = brand.body || mapFont(MT[0].type.bodyFamily, fontHeading);
  const monoSrc = MT.flatMap((m) => m.type.families).find((f) => /mono|code/i.test(f.family));
  const fontMono = brand.mono || (monoSrc ? mapFont(monoSrc.family, 'JetBrains Mono') : null);

  // ---- spacing ----
  const grid4 = median(ML.map((m) => m.spacing.grid4)) || 0;
  const grid8 = median(ML.map((m) => m.spacing.grid8)) || 0;
  const base = grid8 >= 75 ? 8 : 4;
  const seen = new Map();
  for (const m of ML) for (const v of m.spacing.values) if (v.value >= 2) seen.set(snap(v.value, base), (seen.get(snap(v.value, base)) || 0) + v.count);
  let spaceScale = LADDER.filter((v) => v % base === 0 && (seen.get(v) || 0) >= 2);
  for (const must of [base, 8, 16, 24, 32, 48, 64]) if (!spaceScale.includes(must) && must % base === 0) spaceScale.push(must);
  spaceScale = [...new Set(spaceScale)].sort((a, b) => a - b).filter((v) => v <= 160);
  const refPad = snap(Math.min(160, Math.max(mobile ? 32 : 48, median(ML.map((m) => m.spacing.sectionPad)) || 96)), 8);
  // references are marketing pages; a dashboard/app screen uses a content padding, not landing-section air
  const sectionPad = surface === 'landing' ? refPad : snap(Math.min(mobile ? 24 : 40, Math.max(mobile ? 16 : 24, refPad / 2)), 8);

  // ---- color ----
  const refTheme = primary.color.theme || 'light';
  const theme = opts.theme && opts.theme !== 'auto' ? opts.theme : refTheme;
  const p = primary.color;
  const accentHex = toHex(brand.accent) || p.accent || M.map((m) => m.color.accent).find(Boolean) || null;
  const accentOk = accentHex && chroma(accentHex) > 0.04;
  // light + dark values for every token; the side that matches the reference keeps the measured colors
  const measured = {
    bg: p.bg,
    surface: p.surface || mix(p.bg, p.text, 0.03),
    raised: refTheme === 'light' ? '#ffffff' : mix(p.bg, p.text, 0.06),
    text: p.text,
    muted: p.muted || mix(p.text, p.bg, 0.38),
    subtle: mix(p.muted || mix(p.text, p.bg, 0.38), p.bg, 0.3),
    border: p.border || mix(p.bg, p.text, 0.1),
    'border-strong': mix(p.border || mix(p.bg, p.text, 0.1), p.text, 0.12),
    accent: accentOk ? accentHex : p.text,
  };
  measured['accent-text'] = contrast(toHex(measured.accent) || '#000', '#ffffff') >= 4.5 ? '#ffffff' : toHex(p.bg) || '#000000';
  measured['accent-soft'] = mix(p.bg, toHex(measured.accent) || p.text, 0.1);
  const tokens = {};
  for (const [k, v] of Object.entries(measured)) {
    const hex = toHex(v) || v;
    const same = okl(hex);
    tokens[k] = refTheme === 'light' ? { light: same, dark: darkFor(hex, k) } : { light: lightFor(hex, k), dark: same };
  }
  const accentShareMax = Math.min(10, Math.max(5, Math.round((median(ML.map((m) => m.color.accentShare)) || 3) * 1.5)));

  // ---- radius ----
  const radVals = MD.flatMap((m) => m.radius.values).filter((r) => r.radius > 0 && r.radius < 999);
  const cardR = Math.round(median(MD.map((m) => m.radius.card).filter((v) => v > 0)) || 10);
  const smallR = Math.round(median(radVals.filter((r) => r.radius < cardR).map((r) => r.radius)) || Math.max(4, cardR - 4));
  const largeR = Math.round(median(radVals.filter((r) => r.radius > cardR && r.radius <= 32).map((r) => r.radius)) || cardR + 4);
  const pill = MD.filter((m) => m.button?.pill).length > MD.length / 2;
  const ev = (v) => Math.max(2, Math.round(v / 2) * 2);
  const radius = { sm: ev(Math.min(smallR, cardR)), md: ev(cardR), lg: ev(Math.max(largeR, cardR)), pill };

  // ---- layout ----
  // landings: a wide column (pen.dev ≈ 1310 of 1440); narrow reference columns (960) shrank every mockup and tile
  const contentWidth = mobile ? 390 : Math.max(1152, Math.min(1312, r8(median(ML.map((m) => m.layout.contentWidth)) || 1216)));
  const cols = ML.flatMap((m) => m.layout.gridColumns);
  const gridColumns = [...new Set(cols)].slice(0, 3);
  const buttons = MD.map((m) => m.button).filter(Boolean);
  const btnH = Math.round(median(buttons.map((b) => b.height)) || 40);
  const button = {
    height: mobile ? Math.max(44, btnH) : Math.max(32, Math.min(48, btnH)),
    radius: pill ? 999 : Math.round(median(buttons.map((b) => (b.radius >= 999 ? cardR : b.radius))) || radius.sm),
    padX: Math.max(12, Math.round(median(buttons.map((b) => b.padX)) || 16)),
    size: Math.round(median(buttons.map((b) => b.size)) || 14),
    weight: Math.round((median(buttons.map((b) => b.weight)) || 500) / 100) * 100,
    style: accentOk ? 'accent' : (median(buttons.map((b) => (b.style === 'dark' ? 1 : 0))) || 0) >= 0.5 ? 'dark' : 'accent',
  };
  const shadowsPerCard = median(MD.map((m) => (m.layout.cards ? m.layout.shadows / m.layout.cards : 0))) || 0;

  const spec = {
    v: SPEC_VERSION,
    createdAt: new Date().toISOString(),
    surface,
    mobile,
    theme,
    sources: list.map((r) => ({ id: r.id, name: r.name, url: r.url })),
    fonts: { heading: fontHeading, body: fontBody, mono: fontMono, brand: !!(brand.heading || brand.body), measured: { heading: MT[0].type.headingFamily, body: MT[0].type.bodyFamily } },
    type: { scale, sizes: scale.map((s) => s.size), body, display, maxSizes: scale.length },
    spacing: { base, scale: spaceScale, sectionPad, grid4: Math.round(grid4), grid8: Math.round(grid8) },
    color: { tokens, accentShareMax, accentIsBrand: !!brand.accent, refTheme },
    radius,
    layout: { contentWidth, gridColumns, sectionPad, columns: 12 },
    components: {
      button,
      card: { radius: radius.md, border: true, shadow: shadowsPerCard > 0.6 ? 'soft' : 'none', padding: spaceScale.find((v) => v >= 20) || 24 },
      input: { height: Math.max(button.height, mobile ? 44 : 36), radius: Math.min(radius.sm, button.radius) },
    },
  };
  if (roles) {
    const one = (role) => byId(roles[role]) || list[0];
    const L = one('layout'), T = one('type'), D = one('details');
    spec.roles = Object.fromEntries([['layout', L], ['type', T], ['details', D]].map(([k, r]) => [k, { id: r.id, name: r.name }]));
    // what the result is checked against (raw measurements of each role's reference)
    spec.fidelity = {
      layout: { name: L.name, sectionPad: L.metrics.spacing.sectionPad || null, contentWidth: L.metrics.layout.contentWidth || null, gridColumns: L.metrics.layout.gridColumns || [] },
      type: { name: T.name, ratio: T.metrics.type.display && T.metrics.type.body ? Math.round((T.metrics.type.display / T.metrics.type.body) * 100) / 100 : null, displayWeight: T.metrics.type.displayWeight || null, tracking: T.metrics.type.displayTracking ?? null },
      details: { name: D.name, cardRadius: D.metrics.radius.card || null, pill: !!D.metrics.button?.pill, buttonHeight: D.metrics.button?.height || null },
    };
    // a reference known only from a screenshot (help/changelog page around it): its page numbers are not the app's
    for (const [role, r] of [['layout', L], ['type', T], ['details', D]]) if (r.uiWhere === 'image') spec.fidelity[role].fromScreenshot = true;
    // arrangement of the layout reference (DOM for live screens, vision for screenshot references)
    const st = L.structureSource === 'none' ? null : normalizeStructure(L.structure || L.metrics.structure);
    if (st) spec.fidelity.structure = { name: L.name, source: L.structureSource || 'dom', ...st };
  }
  // ---- signature: what makes the references good beyond their numbers (vision read) ----
  const sigRefs = list.filter((r) => r.signature);
  if (sigRefs.length) {
    const any = (k) => sigRefs.some((r) => r.signature[k]);
    spec.signature = {
      moves: signatureMoves(list),
      refs: sigRefs.map((r) => ({ name: r.name, ...r.signature })),
      colorful: any('colorful'),
      gradients: any('gradients'),
      imagery: (sigRefs[0].signature.imagery !== 'none' ? sigRefs[0].signature.imagery : sigRefs.map((r) => r.signature.imagery).find((x) => x !== 'none')) || 'none',
    };
    // colour roles: every chromatic colour the references use for a job becomes its own token
    const roles = [];
    for (const r of sigRefs) {
      for (const p of r.signature.palette || []) {
        if (chroma(p.hex) < 0.04 || roles.some((x) => deltaHex(x.hex, p.hex) < 0.08) || roles.length >= 4) continue;
        roles.push({ token: `color.role-${roles.length + 1}`, hex: p.hex, job: p.job, from: r.name });
      }
    }
    spec.color.roles = roles;
    for (const r of roles) spec.color.tokens[r.token.slice(6)] = { light: okl(r.hex), dark: okl(r.hex) };
    if (spec.signature.colorful) spec.color.accentShareMax = Math.max(spec.color.accentShareMax, 25);
  }
  // ---- explicit extraction: palette, type pairing, layout skeleton, focal device (reach the design by name) ----
  if (sigRefs.length) {
    const L = sigRefs.find((r) => r.id === (roles?.layout || list[0].id)) || sigRefs[0];
    const T = sigRefs.find((r) => r.id === roles?.type) || L;
    const palette = [];
    for (const r of sigRefs) for (const p of r.signature.palette || []) if (!palette.some((x) => deltaHex(x.hex, p.hex) < 0.06) && palette.length < 8) palette.push({ ...p, from: r.name });
    const tp = T.signature.typePairing || sigRefs.find((r) => r.signature.typePairing)?.signature.typePairing;
    spec.extract = {
      palette,
      type: tp ? { ...tp, from: T.name, measured: `${T.metrics.type.headingFamily || '?'} / ${T.metrics.type.bodyFamily || '?'}, judul w${T.metrics.type.displayWeight || '?'}` } : null,
      skeleton: (L.signature.skeleton || []).slice(0, 10),
      skeletonFrom: L.name,
      focal: L.signature.focal ? { device: L.signature.focal, from: L.name } : sigRefs.find((r) => r.signature.focal) ? { device: sigRefs.find((r) => r.signature.focal).signature.focal, from: sigRefs.find((r) => r.signature.focal).name } : null,
    };
  }
  // rules follow the references: expressive colour and gradients are allowed when they use them
  spec.allow = { gradients: spec.signature?.gradients ? 6 : 1, colorful: !!spec.signature?.colorful };
  spec.variables = specVariables(spec);
  spec.markdown = specMarkdown(spec, list);
  return spec;
}

/**
 * Apply a look from the taste engine (font pairing + colour world) to a spec built from references:
 * fonts, display weight/tracking and the colour tokens/roles come from the look; sizes, spacing, radius,
 * layout and the references' structure stay. A brand (accent/fonts) still wins.
 */
export function applyLook(spec, look, { theme = 'auto', brand = {} } = {}) {
  if (!spec || !look?.pair || !look?.world) return spec;
  const s = JSON.parse(JSON.stringify(spec));
  const P = look.pair;
  const C = look.world;
  s.fonts = { ...s.fonts, heading: brand.heading || P.display, body: brand.body || P.text, mono: brand.mono || P.mono || s.fonts.mono || null, brand: !!(brand.heading || brand.body) };
  const dw = clampWeight(s.fonts.heading, P.displayWeight);
  // landing: the pairing sets the headline scale (display ≈ ratio × body); the reference may be timid
  if ((s.surface || 'landing') === 'landing' && P.ratio && !s.mobile) {
    const body = s.type.body;
    const disp = s.type.scale.find((x) => x.role === 'display');
    const want = LADDER.find((v) => v >= body * P.ratio) || 96;
    if (disp && disp.size < want) {
      const old = disp.size;
      disp.size = want;
      // the first heading moves up between body and display (≈ display × 0.55) when it was close to the old display
      // pen.dev-like landings set section titles at ≈ 0.55–0.6 × display (96 → 56), not half of it
      const h1 = s.type.scale.find((x) => x.role === 'h1');
      if (h1 && h1.size < Math.round(want * 0.55)) h1.size = LADDER.find((v) => v >= want * 0.55) || h1.size;
      s.type.display = want;
      s.type.scale = s.type.scale.filter((x, i, a) => a.findIndex((y) => y.size === x.size) === i);
      s.type.sizes = s.type.scale.map((x) => x.size);
      s.type.lookScaled = { from: old, to: want, ratio: P.ratio };
      if (s.fidelity?.type) s.fidelity.type.ratio = Math.round((want / body) * 100) / 100;
    }
  }
  // section titles carry weight like the display (pen.dev: ≥ 600 at 40px+), smaller headings stay ≤ 600
  const headW = (size) => clampWeight(s.fonts.heading, size >= 40 ? Math.max(dw, 600) : size >= 28 ? dw : Math.min(dw, 600));
  // section titles at ≈ 0.55 × display on landings (also when the reference display was already big enough)
  if ((s.surface || 'landing') === 'landing' && !s.mobile) {
    const disp = s.type.scale.find((x) => x.role === 'display');
    const h1 = s.type.scale.find((x) => x.role === 'h1');
    const want1 = disp && LADDER.find((v) => v >= disp.size * 0.55);
    if (h1 && want1 && h1.size < want1 && want1 < disp.size) h1.size = want1;
  }
  if ((s.surface || 'landing') === 'landing') s.type.scale = fillTypeGaps(s.type.scale, P.track, headW);
  s.type.scale = s.type.scale.map((x) => {
    if (x.role === 'display') return { ...x, weight: dw, lineHeight: Math.min(x.lineHeight || 1.05, headingOptics(x.size, P.track).lineHeight), letterSpacing: Math.round(P.track * x.size * 10) / 10 };
    if (/^h\d$/.test(x.role)) return { ...x, weight: headW(x.size), ...headingOptics(x.size, P.track) };
    return x;
  });
  s.type.sizes = s.type.scale.map((x) => x.size);
  // colour world: the world's own theme keeps its values; the other side is derived
  const accent = toHex(brand.accent) || C.accent;
  const v = {
    bg: C.bg,
    surface: C.surface || mix(C.bg, C.text, 0.04),
    raised: C.raised || (C.theme === 'light' ? '#ffffff' : mix(C.bg, C.text, 0.08)),
    text: C.text,
    muted: C.muted || mix(C.text, C.bg, 0.38),
    border: C.border || mix(C.bg, C.text, 0.12),
    accent,
  };
  v.subtle = mix(toHex(v.muted) || C.text, C.bg, 0.3);
  v['border-strong'] = mix(toHex(v.border) || C.text, C.text, 0.14);
  v['accent-text'] = onAccent(accent, C.bg);
  v['accent-soft'] = mix(C.bg, accent, C.theme === 'dark' ? 0.18 : 0.1);
  const tokens = {};
  for (const [k, val] of Object.entries(v)) {
    const hex = toHex(val) || val;
    tokens[k] = C.theme === 'light' ? { light: okl(hex), dark: darkFor(hex, k) } : { light: lightFor(hex, k), dark: okl(hex) };
  }
  const roles = (C.roles || []).slice(0, 3).map((r, i) => ({ token: `color.role-${i + 1}`, hex: r.hex, job: r.job, from: C.name }));
  for (const r of roles) tokens[r.token.slice(6)] = { light: okl(r.hex), dark: okl(r.hex) };
  s.color = { ...s.color, tokens, roles, refTheme: C.theme, accentShareMax: Math.max(s.color.accentShareMax, roles.length >= 2 ? 25 : 12), accentIsBrand: !!brand.accent };
  s.theme = theme && theme !== 'auto' ? theme : C.theme;
  s.allow = { ...(s.allow || {}), colorful: (s.allow?.colorful || roles.length >= 2) };
  if (s.fidelity?.type) s.fidelity.type = { ...s.fidelity.type, name: `${s.fidelity.type.name} + ${P.name}`, displayWeight: dw, tracking: P.track };
  s.look = { pair: { id: P.id, name: P.name, display: P.display, text: P.text, mono: P.mono || null, displayWeight: dw, track: P.track, note: P.note }, world: { id: C.id, name: C.name, theme: C.theme, from: C.from, accent, roles: C.roles || [] }, reason: look.reason || '', by: look.by || 'skor' };
  s.variables = specVariables(s);
  s.markdown = specMarkdown(s, s.sources || []);
  return s;
}

/**
 * Compose the page from the section/component research: the composition becomes the layout source; the
 * product references stay as brand/mood context (their skeleton and structure are no longer the layout).
 */
export function withComposition(spec, comp) {
  if (!spec || !comp?.sections?.length) return spec;
  const s = JSON.parse(JSON.stringify(spec));
  s.composition = { sections: comp.sections, stats: comp.stats || null, studied: (comp.studied || []).map((x) => ({ name: x.name, url: x.url })), learned: comp.learned || '' };
  // landing: the composition replaces the reference's arrangement; app screens keep the similar product's
  // arrangement (navigation, columns) as a soft check: it is how such apps serve their UI (stage 1)
  if (s.fidelity?.structure && (s.surface || 'landing') === 'landing') delete s.fidelity.structure;
  s.markdown = specMarkdown(s, s.sources || []);
  return s;
}

/** Designer principles (picked per brief) into the spec: summary + the markdown block. */
export function withDesigners(spec, picks, { look = false } = {}) {
  if (!spec || !picks?.length) return spec;
  const s = JSON.parse(JSON.stringify(spec));
  s.designers = { ...designerSpec(picks, { look }), text: designerSpecText(picks, { look }) };
  s.markdown = specMarkdown(s, s.sources || []);
  return s;
}

export function specVariables(spec) {
  const v = {};
  for (const [k, val] of Object.entries(spec.color.tokens)) v[`color.${k}`] = { type: 'color', value: val };
  v['font.heading'] = { type: 'string', value: spec.fonts.heading };
  v['font.body'] = { type: 'string', value: spec.fonts.body };
  if (spec.fonts.mono) v['font.mono'] = { type: 'string', value: spec.fonts.mono };
  v['radius.sm'] = { type: 'number', value: spec.radius.sm };
  v['radius.md'] = { type: 'number', value: spec.radius.md };
  v['radius.lg'] = { type: 'number', value: spec.radius.lg };
  for (const s of spec.type.scale) v[`size.${s.role}`] = { type: 'number', value: s.size };
  spec.spacing.scale.forEach((s, i) => (v[`space.${i + 1}`] = { type: 'number', value: s }));
  v['space.section'] = { type: 'number', value: spec.spacing.sectionPad };
  return v;
}

function specMarkdown(spec, refs) {
  const t = spec.type.scale.map((s) => `${s.role} ${s.size}/${Math.round(s.size * s.lineHeight)} w${s.weight}${s.letterSpacing ? ` ls ${s.letterSpacing}` : ''}`).join(' · ');
  const c = Object.entries(spec.color.tokens).map(([k, v]) => `${k} ${spec.theme === 'dark' ? v.dark : v.light}`).join(' · ');
  const b = spec.components.button;
  return [
    `DESIGN SPEC (diekstrak dari ${refs.length} referensi: ${refs.map((r) => r.name).join(', ')}; ukuran ${spec.mobile ? 'mobile 390' : 'desktop 1440'}; tema ${spec.theme})`,
    ...(spec.roles ? [`- Peran referensi: layout & ritme dari ${spec.roles.layout.name}; tipografi dari ${spec.roles.type.name}; detail komponen dari ${spec.roles.details.name}.`] : []),
    ...(spec.fidelity?.structure ? [`- Struktur layout (ikuti susunannya, dari ${spec.fidelity.structure.name}): ${structureText(spec.fidelity.structure)}.`] : []),
    `- Font${spec.fonts.brand ? ' (FONT BRAND, mengikat: jangan diganti font lain)' : ''}: heading "${spec.fonts.heading}", body "${spec.fonts.body}"${spec.fonts.mono ? `, mono "${spec.fonts.mono}" (hanya data/kode)` : ''}. Terukur di referensi: ${spec.fonts.measured.heading} / ${spec.fonts.measured.body}.`,
    ...(spec.look
      ? [
          `- LOOK DARI PUSTAKA SELERA (wajib, struktural): pasangan huruf ${spec.look.pair.name}: judul "${spec.look.pair.display}" w${spec.look.pair.displayWeight} tracking ${spec.look.pair.track}em (${spec.look.pair.note}), isi "${spec.look.pair.text}"${spec.look.pair.mono ? `, mono "${spec.look.pair.mono}" untuk data` : ''}. Dunia warna ${spec.look.world.name} (${spec.look.world.theme}; ${spec.look.world.from}). ${spec.look.reason}`,
          `  Karakter tipografi datang dari KONTRAS keluarga + berat + tracking judul${spec.type.lookScaled ? `; skala judul mengikuti pasangan ini (display ${spec.type.lookScaled.to}px ≈ ${spec.type.lookScaled.ratio}× isi, naik dari ${spec.type.lookScaled.from}px referensi): judul hero memakai $size.display dan tampil besar` : ''}.`,
          `  Disiplin dunia warna: latar section HANYA $color.bg / $color.surface / $color.raised, ditambah paling banyak SATU pita penuh berwarna (aksi atau tinta gelap) untuk momen terpenting. Peran warna ($color.role-*) dipakai untuk aksen, data, label, sorotan dan ilustrasi, bukan sebagai latar section bergantian. Foto/gambar mengikuti suhu dunia warna ini (bukan foto stok yang suram).`,
        ]
      : []),
    `- Skala tipe (HANYA ukuran ini): ${t}. Variabel $size.<role>.`,
    `- Spasi: grid ${spec.spacing.base}px; skala ${spec.spacing.scale.join('/')}; padding section ${spec.spacing.sectionPad}. Variabel $space.1..${spec.spacing.scale.length}, $space.section.`,
    `- Warna (variabel $color.*): ${c}. Aksen maksimal ${spec.color.accentShareMax}% area layar.`,
    ...(spec.color.roles?.length ? [`- Peran warna (tiap warna SATU tugas, ambil dari referensi): ${spec.color.roles.map((r) => `$${r.token} ${r.hex} = ${r.job} (${r.from})`).join(' · ')}.`] : []),
    ...(spec.signature
      ? [
          spec.composition
            ? `- SUASANA DARI REFERENSI PRODUK (konteks brand/mood saja, BUKAN sumber layout): ${spec.signature.moves.map((m, i) => `${i + 1}) ${m.move} [${m.from}]`).join(' ')}`
            : `- CIRI KHAS WAJIB (tiru dengan caramu sendiri, dinilai juri visual): ${spec.signature.moves.map((m, i) => `${i + 1}) ${m.move} [${m.from}]`).join(' ')}`,
          `- Visual referensi: ${spec.signature.refs.map((r) => `${r.name}: hero ${r.hero}; warna ${r.color}; gambar ${r.imagery}${r.imageryNote ? ` (${r.imageryNote})` : ''}; kedalaman ${r.depth}; showcase ${r.showcase}; ritme ${r.rhythm.join(' → ')}`).join(' | ')}.`,
          `- Diizinkan karena referensi memakainya: ${[spec.allow.colorful ? 'warna ekspresif (bidang warna, beberapa peran warna)' : null, spec.allow.gradients ? 'gradien/mesh yang disengaja (maks ' + spec.allow.gradients + ')' : null].filter(Boolean).join(', ') || 'warna terbatas (referensi sendiri hemat warna)'}.`,
        ]
      : []),
    ...(spec.extract?.palette?.length ? [`- PALET REFERENSI (terbaca dari layar, dengan luas pemakaiannya): ${spec.extract.palette.map((p) => `${p.hex} ${p.job}${p.area ? ` [${p.area}]` : ''} (${p.from})`).join(' · ')}.`] : []),
    ...(spec.extract?.type ? [`- PASANGAN TIPE REFERENSI (${spec.extract.type.from}): judul ${spec.extract.type.display}; isi ${spec.extract.type.text}; kontras: ${spec.extract.type.contrast}${spec.extract.type.case && spec.extract.type.case !== 'normal' ? `; huruf ${spec.extract.type.case}` : ''}. Terukur: ${spec.extract.type.measured}.`] : []),
    ...(spec.composition ? [compositionText(spec.composition)] : []),
    ...(spec.designers?.text ? [spec.designers.text] : []),
    ...(!spec.composition && spec.extract?.skeleton?.length ? [`- KERANGKA HALAMAN (urutan bagian dari ${spec.extract.skeletonFrom}; ikuti iramanya, isi dengan konten brief ini): ${spec.extract.skeleton.map((k, i) => `${i + 1}. ${k.kind}${k.note ? ` (${k.note})` : ''}`).join(' → ')}.`] : []),
    ...(!spec.composition && spec.extract?.focal ? [`- PERANGKAT FOKUS (satu benda visual yang paling diingat, dari ${spec.extract.focal.from}; buat versimu sendiri untuk brief ini): ${spec.extract.focal.device}.`] : []),
    `- Radius: sm ${spec.radius.sm}, md ${spec.radius.md}, lg ${spec.radius.lg}${spec.radius.pill ? ', tombol pill' : ''} ($radius.*).`,
    `- Layout: lebar konten ${spec.layout.contentWidth}, 12 kolom${spec.layout.gridColumns.length ? `, grid yang umum di referensi: ${spec.layout.gridColumns.join('/')} kolom` : ''}.`,
    `- Tombol: tinggi ${b.height}, radius ${b.radius >= 999 ? 'pill' : b.radius}, padding-x ${b.padX}, teks ${b.size}/${b.weight}, primer ${b.style === 'accent' ? 'warna aksen' : 'gelap netral'}. Kartu: radius ${spec.components.card.radius}, garis tipis $color.border, bayangan ${spec.components.card.shadow}. Input: tinggi ${spec.components.input.height}.`,
  ].join('\n');
}
