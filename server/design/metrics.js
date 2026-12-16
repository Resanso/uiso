// Turn a raw probe (server/design/probe.js) into comparable numbers. Used for references and for our own
// rendered screens alike.
import { chroma, lightness, contrast, deltaE } from './color.js';

export const median = (arr) => {
  const a = arr.filter((v) => Number.isFinite(v)).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};
const round = (v, step = 1) => Math.round(v / step) * step;
function histogram(items, key, weight = () => 1) {
  const m = new Map();
  for (const it of items) {
    const k = key(it);
    if (k == null || Number.isNaN(k)) continue;
    m.set(k, (m.get(k) || 0) + weight(it));
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

export function summarize(p) {
  if (!p) return null;
  const texts = p.texts.filter((t) => t.size > 0 && t.color);
  const chars = texts.reduce((s, t) => s + t.len, 0) || 1;
  // type: sizes weighted by characters, ignoring tiny one-offs
  const sizes = histogram(texts, (t) => round(t.size, 0.5), (t) => t.len)
    .map(([size, n]) => {
      const ts = texts.filter((t) => round(t.size, 0.5) === size);
      return {
        size,
        share: n / chars,
        count: ts.length,
        weight: round(median(ts.map((t) => t.weight)), 100),
        lineHeight: Math.round((median(ts.map((t) => t.lineHeight / t.size)) || 1.4) * 100) / 100,
        letterSpacing: Math.round((median(ts.map((t) => t.letterSpacing)) || 0) * 10) / 10,
        family: histogram(ts, (t) => t.family, (t) => t.len)[0]?.[0] || '',
      };
    })
    .sort((a, b) => b.size - a.size);
  const bodyCands = texts.filter((t) => t.len >= 40 && t.size >= 12 && t.size <= 22);
  const body = histogram(bodyCands.length ? bodyCands : texts, (t) => round(t.size, 0.5), (t) => t.len)[0]?.[0] || null;
  const firstScreen = texts.filter((t) => t.y < 1100);
  const display = Math.max(0, ...firstScreen.map((t) => t.size));
  const displayText = firstScreen.find((t) => t.size === display);
  const families = histogram(texts, (t) => t.family, (t) => t.len).map(([f, n]) => ({ family: f, share: n / chars }));
  const headingFamily = displayText?.family || families[0]?.family || '';
  const textColors = histogram(texts, (t) => t.color, (t) => t.len).map(([c, n]) => ({ color: c, share: n / chars }));

  // spacing: flex/grid gaps, paddings of boxes, section paddings
  const spacingVals = [];
  for (const c of p.containers) {
    if (c.gap > 0 && c.gap <= 200) spacingVals.push(round(c.gap));
    for (const v of c.pad) if (v > 0 && v <= 200) spacingVals.push(round(v));
  }
  for (const b of p.boxes) for (const v of b.pad) if (v > 0 && v <= 200) spacingVals.push(round(v));
  const spacing = histogram(spacingVals, (v) => v).slice(0, 16).map(([v, n]) => ({ value: v, count: n }));
  const onGrid = (base) => spacingVals.length ? spacingVals.filter((v) => v % base === 0).length / spacingVals.length : 0;

  // radii
  const cards = p.boxes.filter((b) => (b.border || b.shadow || b.bg) && b.w >= 120 && b.h >= 64 && b.w < p.page.w * 0.95);
  const rad = (r, h) => (r >= h / 2 - 1 ? 999 : round(r));
  const radii = histogram([...p.buttons.map((b) => ({ r: rad(b.radius, b.h) })), ...cards.map((b) => ({ r: rad(b.radius, b.h) }))], (x) => x.r).map(([r, n]) => ({ radius: r, count: n }));
  // buttons
  const btns = p.buttons.filter((b) => b.h >= 24 && b.h <= 72);
  const filled = btns.filter((b) => b.bg);
  const accentBtn = histogram(filled.filter((b) => chroma(b.bg) > 0.05), (b) => b.bg, (b) => b.w * b.h)[0]?.[0] || null;
  const darkBtn = histogram(filled.filter((b) => lightness(b.bg) < 0.35), (b) => b.bg, (b) => b.w * b.h)[0]?.[0] || null;
  const linkColor = histogram(texts.filter((t) => t.link && chroma(t.color) > 0.06), (t) => t.color, (t) => t.len)[0]?.[0] || null;
  const button = btns.length
    ? {
        height: round(median(btns.map((b) => b.h))),
        radius: Math.min(999, round(median(btns.map((b) => rad(b.radius, b.h))))),
        pill: btns.filter((b) => b.radius >= b.h / 2 - 1).length / btns.length > 0.5,
        padX: round(median(btns.map((b) => b.padX))),
        size: median(btns.map((b) => b.size)),
        weight: round(median(btns.map((b) => b.weight)), 100),
        primary: accentBtn || darkBtn || filled[0]?.bg || null,
        style: accentBtn ? 'accent' : darkBtn ? 'dark' : 'neutral',
      }
    : null;
  // surfaces
  const bgs = p.bgAreas.map(([c, a]) => ({ color: c, area: a }));
  const pageBg = p.sections.length ? histogram(p.sections, (s) => s.bg, (s) => s.h)[0][0] : bgs[0]?.color || '#ffffff';
  const surface = bgs.find((b) => b.color !== pageBg && deltaE(b.color, pageBg) < 8 && chroma(b.color) < 0.03)?.color || null;
  // a divider/hairline colour: low contrast against the page; a dark outline (button, focus ring) is not the border token
  const border = p.borders.find(([c]) => contrast(c, pageBg) < 2.2)?.[0] || null;
  // primary text = the strongest-contrast color among the common ones; muted = the next common, softer one
  const common = textColors.filter((t) => t.share >= 0.05 && chroma(t.color) < 0.06);
  const textPrimary = (common.length ? common : textColors).slice().sort((a, b) => contrast(b.color, pageBg) - contrast(a.color, pageBg))[0]?.color || '#111111';
  const textMuted = common.filter((t) => t.color !== textPrimary && contrast(t.color, pageBg) < contrast(textPrimary, pageBg) && deltaE(t.color, textPrimary) > 8).sort((a, b) => b.share - a.share)[0]?.color || null;
  const accent = accentBtn || linkColor || null;
  const area = Math.max(1, p.page.w * p.page.h);
  // layout
  // content width per section = horizontal extent of its text (backgrounds and decorative lines ignored), widened to
  // the section's content box when that box stays inside the page column: a heading on the left beside a product visual
  // (whose text is not measured) spans the visual too, and the polish rule content-column measures the same box
  const contentWs = p.sections
    .map((s) => {
      const ts = texts.filter((t) => t.y >= s.y && t.y < s.y + s.h && t.w < p.page.w * 0.98);
      if (ts.length < 2) return null;
      const textW = Math.max(...ts.map((t) => t.x + t.w)) - Math.min(...ts.map((t) => t.x));
      const box = s.contentW && s.contentW <= p.page.w * 0.92 ? s.contentW : 0;
      return Math.max(textW, box);
    })
    .filter((w) => w && w > 300 && w <= p.page.w);
  const sectionPads = p.sections.flatMap((s) => [s.padTop, s.padBottom]).filter((v) => v != null && v >= 8 && v <= 320);
  const grids = p.containers.filter((c) => c.n >= 3 && c.w > p.page.w * 0.4 && (c.dir === 'row' || c.dir === 'grid'));
  // card nesting: a card fully inside another card
  // each inner card counted once, paired with its innermost enclosing card (ids let the critique point at nodes)
  const nestedPairs = [];
  for (const a of cards) {
    if (!(a.border || a.shadow)) continue;
    const outers = cards.filter((b) => b !== a && (b.border || b.shadow) && a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h && b.w * b.h > a.w * a.h);
    if (!outers.length) continue;
    const outer = outers.reduce((m, b) => (b.w * b.h < m.w * m.h ? b : m));
    nestedPairs.push({ inner: a.id || null, outer: outer.id || null });
  }
  const nested = nestedPairs.length;
  const kickers = texts.filter((t) => t.transform === 'uppercase' && t.len < 40 && t.size <= 14).length;
  const lowContrast = texts.filter((t) => !t.bgUnknown && contrast(t.color, t.bg) < (t.size >= 24 || (t.size >= 18.5 && t.weight >= 700) ? 3 : 4.5)).length;
  return {
    page: p.page,
    type: {
      sizes: sizes.filter((s) => s.share >= 0.004 || s.size >= 28).slice(0, 12),
      body,
      display,
      displayWeight: displayText?.weight || null,
      displayTracking: displayText ? Math.round((displayText.letterSpacing / displayText.size) * 1000) / 1000 : null,
      displayLineHeight: displayText ? Math.round((displayText.lineHeight / displayText.size) * 100) / 100 : null,
      families: families.slice(0, 4),
      headingFamily,
      bodyFamily: families[0]?.family || '',
      distinctSizes: sizes.filter((s) => s.share >= 0.004).length,
    },
    color: {
      theme: lightness(pageBg) < 0.45 ? 'dark' : 'light',
      bg: pageBg,
      surface,
      border,
      text: textPrimary,
      muted: textMuted,
      accent,
      textColors: textColors.slice(0, 6),
      accentShare: Math.round((p.accentArea / area) * 1000) / 10,
      gradients: p.gradients,
      gradientText: p.gradientText,
    },
    spacing: { values: spacing, grid4: Math.round(onGrid(4) * 100), grid8: Math.round(onGrid(8) * 100), sectionPad: median(sectionPads) },
    radius: { values: radii.slice(0, 6), card: median(cards.map((c) => c.radius)) },
    button,
    layout: {
      contentWidth: median(contentWs),
      sections: p.sections.length,
      gridColumns: histogram(grids, (g) => (g.dir === 'grid' ? g.cols : g.n)).slice(0, 3).map(([n]) => n),
      cards: cards.length,
      nestedCards: nested,
      nestedPairs,
      shadows: p.shadows,
      kickers,
    },
    a11y: { lowContrastTexts: lowContrast, texts: texts.length },
    structure: p.structure && !p.structure.error ? p.structure : null,
  };
}
