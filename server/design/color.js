// Small color toolkit: hex/rgb <-> OKLCH, WCAG contrast, perceptual distance.

export function hexToRgb(hex) {
  let h = String(hex || '').replace('#', '').trim();
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}/i.test(h)) return null;
  return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
}
export function rgbToHex({ r, g, b }) {
  const c = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return '#' + c(r) + c(g) + c(b);
}
const toLin = (v) => {
  v /= 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};
const fromLin = (v) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);

export function rgbToOklch({ r, g, b }) {
  const R = toLin(r), G = toLin(g), B = toLin(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const C = Math.sqrt(a * a + bb * bb);
  let H = (Math.atan2(bb, a) * 180) / Math.PI;
  if (H < 0) H += 360;
  return { l: L, c: C, h: C < 0.0001 ? 0 : H };
}
export function oklchToRgb({ l, c, h }) {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const l_ = Math.pow(l + 0.3963377774 * a + 0.2158037573 * b, 3);
  const m_ = Math.pow(l - 0.1055613458 * a - 0.0638541728 * b, 3);
  const s_ = Math.pow(l - 0.0894841775 * a - 1.291485548 * b, 3);
  return {
    r: fromLin(4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_),
    g: fromLin(-1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_),
    b: fromLin(-0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_),
  };
}
export const hexToOklch = (hex) => {
  const rgb = hexToRgb(hex);
  return rgb ? rgbToOklch(rgb) : null;
};
export const oklchStr = ({ l, c, h }) => `oklch(${l.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')} ${c.toFixed(3).replace(/0+$/, '').replace(/\.$/, '') || 0} ${Math.round(h)})`;

export function parseOklchStr(s) {
  const m = String(s).match(/oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)/i);
  if (!m) return null;
  return { l: Number(m[1]) / (m[2] ? 100 : 1), c: Number(m[3]), h: Number(m[4]) };
}
/** Any CSS color we produce (hex, rgb(), oklch()) → hex, or null. */
export function toHex(s) {
  if (!s) return null;
  s = String(s).trim();
  if (s.startsWith('#')) return rgbToHex(hexToRgb(s) || { r: 0, g: 0, b: 0 });
  const o = parseOklchStr(s);
  if (o) return rgbToHex(oklchToRgb(o));
  const m = s.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const [r, g, b] = m[1].split(/[\s,/]+/).map(Number);
    return rgbToHex({ r, g, b });
  }
  return null;
}

export function luminance(hex) {
  const c = hexToRgb(hex);
  if (!c) return 1;
  return 0.2126 * toLin(c.r) + 0.7152 * toLin(c.g) + 0.0722 * toLin(c.b);
}
export function contrast(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
/** Perceptual distance (OKLab Euclidean, ×100). ~2 = barely visible, >10 = clearly different. */
export function deltaE(a, b) {
  const A = hexToOklch(a);
  const B = hexToOklch(b);
  if (!A || !B) return 100;
  const ax = A.c * Math.cos((A.h * Math.PI) / 180), ay = A.c * Math.sin((A.h * Math.PI) / 180);
  const bx = B.c * Math.cos((B.h * Math.PI) / 180), by = B.c * Math.sin((B.h * Math.PI) / 180);
  return 100 * Math.sqrt((A.l - B.l) ** 2 + (ax - bx) ** 2 + (ay - by) ** 2);
}
export const chroma = (hex) => hexToOklch(hex)?.c || 0;
export const lightness = (hex) => hexToOklch(hex)?.l ?? 1;

/** A dark-theme counterpart for a light token (keeps hue, mirrors lightness, trims chroma). */
export function darkFor(hex, role) {
  const o = hexToOklch(hex);
  if (!o) return hex;
  const table = { bg: 0.17, surface: 0.21, raised: 0.24, border: 0.3, 'border-strong': 0.38, text: 0.96, muted: 0.74, subtle: 0.62 };
  if (table[role] !== undefined) return oklchStr({ l: table[role], c: Math.min(o.c, 0.02), h: o.h });
  if (role === 'accent') return oklchStr({ l: Math.max(0.68, o.l), c: Math.min(o.c, 0.16), h: o.h });
  if (role === 'accent-text') return oklchStr({ l: 0.16, c: 0.02, h: o.h });
  if (role === 'accent-soft') return oklchStr({ l: 0.28, c: Math.min(o.c, 0.06), h: o.h });
  return oklchStr({ l: 1 - o.l, c: o.c, h: o.h });
}
