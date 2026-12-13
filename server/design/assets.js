// Visual assets for Claude, without an image generator (owner's decision: no local model download):
// - Photos(query): openly licensed photos from Openverse (no key), downloaded into projects/assets with
//   their license and attribution recorded; the page must credit them.
// - Showcase(...): a real design rendered to an image (a frame of a saved Mini Pen project or of this
//   document, or a captured reference screenshot) to place inside device/browser mockups.
// - meshFill / noiseFill: mesh-gradient and grain backgrounds as plain fills.
// - BrowserFrame / PhoneFrame: device chrome nodes around a content frame.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const OPENVERSE = 'https://api.openverse.org/v1/images/';
const UA = 'mini-pen/0.1 (design tool; openverse search)';

export const LICENSE_LABEL = { by: 'CC BY', 'by-sa': 'CC BY-SA', cc0: 'CC0', pdm: 'Public Domain', 'by-nd': 'CC BY-ND', 'by-nc': 'CC BY-NC' };

function creditsFile(dir) {
  return path.join(dir, 'credits.json');
}
export function readCredits(dir) {
  try {
    return JSON.parse(fs.readFileSync(creditsFile(dir), 'utf8'));
  } catch {
    return {};
  }
}
function writeCredits(dir, c) {
  fs.writeFileSync(creditsFile(dir), JSON.stringify(c, null, 1));
}

/** Text credit line for one photo (the page must show it, e.g. in the footer). */
export function creditLine(c) {
  const lic = LICENSE_LABEL[c.license] || (c.license || '').toUpperCase();
  return `Foto: “${String(c.title || 'tanpa judul').slice(0, 60)}” oleh ${c.creator || 'tidak diketahui'} (${lic}${c.license === 'cc0' || c.license === 'pdm' ? '' : ', Openverse'})`;
}

/**
 * Search Openverse for openly licensed photos (commercial use + modification allowed) and download them.
 * @returns [{ url:'/assets/…', width, height, title, creator, license, source, credit }]
 */
export async function findPhotos(query, { count = 4, dir, orientation = null, fetchImpl = fetch } = {}) {
  if (!String(query || '').trim()) throw new Error('Photos: tulis kata kunci foto (bahasa Inggris paling banyak hasilnya).');
  fs.mkdirSync(dir, { recursive: true });
  const want = Math.max(1, Math.min(8, Number(count) || 4));
  const u = new URL(OPENVERSE);
  u.searchParams.set('q', String(query).slice(0, 200));
  u.searchParams.set('page_size', String(Math.min(40, want * 5)));
  u.searchParams.set('license_type', 'commercial,modification');
  u.searchParams.set('category', 'photograph');
  u.searchParams.set('mature', 'false');
  if (orientation === 'wide' || orientation === 'landscape') u.searchParams.set('aspect_ratio', 'wide');
  if (orientation === 'tall' || orientation === 'portrait') u.searchParams.set('aspect_ratio', 'tall');
  const res = await fetchImpl(u, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`Photos: Openverse ${res.status}`);
  const data = await res.json();
  const credits = readCredits(dir);
  const out = [];
  for (const r of data.results || []) {
    if (out.length >= want) break;
    if (!/\.(jpe?g|png|webp)(\?|$)/i.test(r.url || '') && !/staticflickr|wikimedia/.test(r.url || '')) continue;
    if ((r.width || 0) && r.width < 640) continue;
    const id = 'ov-' + crypto.createHash('sha1').update(r.id || r.url).digest('hex').slice(0, 12);
    const ext = /\.png(\?|$)/i.test(r.url) ? 'png' : 'jpg';
    const file = `${id}.${ext}`;
    const fp = path.join(dir, file);
    if (!fs.existsSync(fp)) {
      try {
        const img = await fetchImpl(r.url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(25000) });
        if (!img.ok) continue;
        const buf = Buffer.from(await img.arrayBuffer());
        if (buf.length < 8000) continue;
        fs.writeFileSync(fp, buf);
      } catch {
        continue;
      }
    }
    const c = { file, title: r.title || '', creator: r.creator || '', license: r.license || '', licenseUrl: r.license_url || '', source: r.foreign_landing_url || r.url, query: String(query), width: r.width || null, height: r.height || null };
    credits[file] = c;
    out.push({ url: `/assets/${file}`, width: c.width, height: c.height, title: c.title, creator: c.creator, license: LICENSE_LABEL[c.license] || c.license, source: c.source, credit: creditLine(c) });
  }
  writeCredits(dir, credits);
  if (!out.length) throw new Error(`Photos: tidak ada foto berlisensi terbuka untuk "${query}". Coba kata kunci lain (bahasa Inggris, konkret: "barista pouring coffee", "hands holding coffee cherries").`);
  return out;
}

/** Openverse photos used in a document (by /assets/ov-… url), with their credit lines. */
export function photosInDoc(doc, dir) {
  const credits = readCredits(dir);
  const used = new Set();
  JSON.stringify(doc, (k, v) => {
    if (typeof v === 'string') for (const m of v.matchAll(/\/assets\/(ov-[a-f0-9]{12}\.(?:jpg|png))/g)) used.add(m[1]);
    return v;
  });
  return [...used].map((f) => ({ file: f, ...(credits[f] || {}) }));
}

// ---------- backgrounds ----------
/** Mesh gradient: a base color plus soft radial blobs, as layered fills (renders in canvas and HTML export). */
export function meshFill(colors, { seed = 1, base = null, softness = 60 } = {}) {
  const cs = (Array.isArray(colors) ? colors : [colors]).filter(Boolean).slice(0, 5);
  if (!cs.length) throw new Error('Mesh: beri 2–5 warna, mis. Mesh(["$color.accent", "#ffb38a", "$color.bg"])');
  let s = Number(seed) || 1;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const layers = [];
  layers.push(base || cs[cs.length - 1]);
  cs.forEach((c, i) => {
    const x = Math.round(10 + rnd() * 80);
    const y = Math.round(10 + rnd() * 80);
    const r = Math.round(softness * (0.8 + rnd() * 0.6));
    layers.push({ type: 'gradient', kind: 'radial', shape: `circle at ${x}% ${y}%`, stops: [{ color: c, position: 0 }, { color: transparentOf(c), position: Math.min(1, r / 100) }] });
    if (i > 3) return;
  });
  return layers;
}
function transparentOf(c) {
  // CSS: same colour at alpha 0 avoids grey fringes in the blend
  if (/^#([0-9a-f]{6})$/i.test(c)) return c + '00';
  if (/^oklch\(/i.test(c)) return c.replace(/\)\s*$/, ' / 0)').replace(/\/\s*[\d.]+\s*\/\s*0\)/, '/ 0)');
  return 'transparent';
}

/** Film-grain texture as a tiled image fill (SVG feTurbulence); layer it on top of a colour or mesh. */
export function noiseFill({ opacity = 0.08, frequency = 0.9 } = {}) {
  const o = Math.max(0.01, Math.min(0.4, Number(opacity) || 0.08));
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='${frequency}' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 ${o} 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>`;
  return { type: 'image', url: `data:image/svg+xml;utf8,${svg.replace(/"/g, "'").replace(/</g, '%3C').replace(/>/g, '%3E').replace(/\n/g, '')}`, mode: 'tile' };
}

// ---------- device chrome ----------
/** Browser window around a content frame. Returns the node; its content frame is named "Isi browser". */
export function browserFrameNode({ width = 1120, height = 700, url = 'uiso.app', theme = 'light', name = 'Jendela browser', content = [] } = {}) {
  const dark = theme === 'dark';
  const bar = dark ? '#1d1f24' : '#f3f4f6';
  const line = dark ? '#2c2f36' : '#e3e5e8';
  const dot = (c) => ({ type: 'frame', width: 11, height: 11, cornerRadius: 999, fill: c });
  return {
    type: 'frame',
    name,
    illustration: true,
    width,
    height,
    layout: 'vertical',
    cornerRadius: 12,
    clip: true,
    fill: dark ? '#0f1013' : '#ffffff',
    stroke: { color: line, thickness: 1 },
    shadow: [
      { x: 0, y: 2, blur: 6, color: 'rgba(15,20,30,0.06)' },
      { x: 0, y: 24, blur: 60, color: 'rgba(15,20,30,0.16)' },
    ],
    children: [
      {
        type: 'frame',
        name: 'Bilah browser',
        width: 'fill_container',
        height: 40,
        layout: 'horizontal',
        alignItems: 'center',
        gap: 8,
        padding: [0, 14],
        fill: bar,
        stroke: { color: line, thickness: { bottom: 1 } },
        children: [
          dot('#ff5f57'),
          dot('#febc2e'),
          dot('#28c840'),
          { type: 'frame', width: 'fill_container', height: 1, fill: 'transparent' },
          { type: 'frame', name: 'Alamat', layout: 'horizontal', alignItems: 'center', justifyContent: 'center', width: 360, height: 26, cornerRadius: 7, fill: dark ? '#0f1013' : '#ffffff', stroke: { color: line, thickness: 1 }, children: [{ type: 'text', content: url, fontSize: 12, fill: dark ? '#9aa0aa' : '#6b7280' }] },
          { type: 'frame', width: 'fill_container', height: 1, fill: 'transparent' },
          { type: 'frame', width: 49, height: 1, fill: 'transparent' },
        ],
      },
      { type: 'frame', name: 'Isi browser', width: 'fill_container', height: 'fill_container', layout: 'none', clip: true, children: content },
    ],
  };
}

/** Phone around a content frame (390 wide by default). Its screen frame is named "Layar ponsel". */
export function phoneFrameNode({ width = 300, theme = 'dark', name = 'Ponsel', content = [] } = {}) {
  const h = Math.round(width * 2.05);
  const bezel = Math.round(width * 0.035);
  return {
    type: 'frame',
    name,
    illustration: true,
    width,
    height: h,
    layout: 'vertical',
    padding: bezel,
    cornerRadius: Math.round(width * 0.16),
    fill: theme === 'dark' ? '#111215' : '#e9eaee',
    stroke: { color: theme === 'dark' ? '#2a2c31' : '#cfd2d8', thickness: 1 },
    shadow: [
      { x: 0, y: 4, blur: 10, color: 'rgba(15,20,30,0.10)' },
      { x: 0, y: 30, blur: 70, color: 'rgba(15,20,30,0.22)' },
    ],
    children: [
      {
        type: 'frame',
        name: 'Layar ponsel',
        width: 'fill_container',
        height: 'fill_container',
        layout: 'none',
        clip: true,
        cornerRadius: Math.round(width * 0.13),
        fill: '#ffffff',
        children: [{ type: 'frame', name: 'Notch', x: Math.round(width / 2 - bezel - width * 0.15), y: 10, width: Math.round(width * 0.3), height: Math.round(width * 0.075), cornerRadius: 999, fill: '#0b0b0d' }, ...content],
      },
    ],
  };
}
