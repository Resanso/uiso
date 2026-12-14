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
/** Creator names from Wikimedia/Openverse carry boilerplate ("X This work was made by X and released…", "(source)"). */
export function cleanCreator(name) {
  const t = String(name || '').replace(/\s+This work was made by[\s\S]*$/i, '').replace(/\s*\((?:source|talk|website)\)/gi, '').replace(/\s+/g, ' ').trim();
  return t.slice(0, 60) || 'tidak diketahui';
}
export function creditLine(c) {
  const lic = LICENSE_LABEL[c.license] || (c.license || '').toUpperCase();
  return `Foto: “${String(c.title || 'tanpa judul').slice(0, 40)}” oleh ${cleanCreator(c.creator)} (${lic}, ${c.from === 'wikimedia' ? 'Wikimedia Commons' : 'Openverse'})`;
}

const OK_LICENSE = new Set(['cc0', 'pdm', 'by', 'by-sa']);

/** Openverse search (no key): photographs allowing commercial use + modification. → candidates */
export async function searchOpenverse(query, { n = 12, orientation = null, fetchImpl = fetch } = {}) {
  const u = new URL(OPENVERSE);
  u.searchParams.set('q', String(query).slice(0, 200));
  u.searchParams.set('page_size', String(Math.min(40, Math.max(n * 2, 10))));
  u.searchParams.set('license_type', 'commercial,modification');
  u.searchParams.set('category', 'photograph');
  u.searchParams.set('mature', 'false');
  if (orientation === 'wide' || orientation === 'landscape') u.searchParams.set('aspect_ratio', 'wide');
  if (orientation === 'tall' || orientation === 'portrait') u.searchParams.set('aspect_ratio', 'tall');
  const res = await fetchImpl(u, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`Openverse ${res.status}`);
  const data = await res.json();
  return (data.results || [])
    .filter((r) => (/\.(jpe?g|png|webp)(\?|$)/i.test(r.url || '') || /staticflickr|wikimedia/.test(r.url || '')) && !((r.width || 0) && r.width < 640))
    .slice(0, n)
    .map((r) => ({ key: 'ov-' + crypto.createHash('sha1').update(r.id || r.url).digest('hex').slice(0, 12), url: r.url, thumb: r.thumbnail || r.url, width: r.width || null, height: r.height || null, title: r.title || '', creator: r.creator || '', license: r.license || '', licenseUrl: r.license_url || '', source: r.foreign_landing_url || r.url, from: 'openverse' }));
}

/** Wikimedia Commons search (no key): files whose license is CC0 / public domain / CC BY / CC BY-SA. → candidates */
export async function searchWikimedia(query, { n = 8, fetchImpl = fetch } = {}) {
  const u = new URL('https://commons.wikimedia.org/w/api.php');
  const q = { action: 'query', format: 'json', generator: 'search', gsrsearch: `${String(query).slice(0, 200)} filetype:bitmap`, gsrnamespace: '6', gsrlimit: String(Math.min(30, n * 3)), prop: 'imageinfo', iiprop: 'url|size|extmetadata|mime', iiurlwidth: '1600', origin: '*' };
  for (const [k, v] of Object.entries(q)) u.searchParams.set(k, v);
  const res = await fetchImpl(u, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`Wikimedia ${res.status}`);
  const data = await res.json();
  const strip = (h) => String(h || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  const out = [];
  for (const p of Object.values(data.query?.pages || {})) {
    const ii = p.imageinfo?.[0];
    if (!ii || !/jpe?g|png/.test(ii.mime || '') || (ii.width || 0) < 900) continue;
    const m = ii.extmetadata || {};
    const short = String(m.LicenseShortName?.value || '').toLowerCase();
    const license = /cc0/.test(short) ? 'cc0' : /public domain|pd/.test(short) ? 'pdm' : /by-sa/.test(short) ? 'by-sa' : /cc by(?!-nc|-nd)/.test(short) || /^cc-by-\d/.test(short) ? 'by' : null;
    if (!license) continue;
    const artist = strip(m.Artist?.value).slice(0, 80);
    // CC BY / BY-SA need a named author for the credit line; skip files without one
    if (!artist && (license === 'by' || license === 'by-sa')) continue;
    out.push({ key: 'wm-' + crypto.createHash('sha1').update(String(p.pageid)).digest('hex').slice(0, 12), url: ii.thumburl || ii.url, thumb: ii.thumburl ? ii.thumburl.replace(/\/\d+px-/, '/400px-') : ii.url, width: ii.thumbwidth || ii.width, height: ii.thumbheight || ii.height, title: strip(m.ObjectName?.value || p.title?.replace(/^File:/, '').replace(/\.\w+$/, '')), creator: artist || 'Wikimedia Commons', license, licenseUrl: m.LicenseUrl?.value || '', source: ii.descriptionurl || '', from: 'wikimedia' });
    if (out.length >= n) break;
  }
  return out;
}

/** Download one candidate into dir (once) and record its credit. → photo result */
export async function downloadCandidate(c, dir, { fetchImpl = fetch, query = '' } = {}) {
  const ext = /\.png(\?|$)/i.test(c.url) ? 'png' : 'jpg';
  const file = `${c.key}.${ext}`;
  const fp = path.join(dir, file);
  if (!fs.existsSync(fp)) {
    const img = await fetchImpl(c.url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) });
    if (!img.ok) throw new Error(`unduh ${img.status}`);
    const buf = Buffer.from(await img.arrayBuffer());
    if (buf.length < 8000) throw new Error('berkas terlalu kecil');
    fs.writeFileSync(fp, buf);
  }
  const credits = readCredits(dir);
  const cr = { file, title: c.title, creator: c.creator, license: c.license, licenseUrl: c.licenseUrl, source: c.source, query: String(query), width: c.width, height: c.height, from: c.from || 'openverse' };
  credits[file] = cr;
  writeCredits(dir, credits);
  return { url: `/assets/${file}`, width: cr.width, height: cr.height, title: cr.title, creator: cr.creator, license: LICENSE_LABEL[cr.license] || cr.license, source: cr.source, credit: creditLine(cr) };
}

/**
 * Search Openverse (and Wikimedia Commons as a fallback) for openly licensed photos and download them.
 * @returns [{ url:'/assets/…', width, height, title, creator, license, source, credit }]
 */
export async function findPhotos(query, { count = 4, dir, orientation = null, fetchImpl = fetch, wikimedia = true } = {}) {
  if (!String(query || '').trim()) throw new Error('Photos: tulis kata kunci foto (bahasa Inggris paling banyak hasilnya).');
  fs.mkdirSync(dir, { recursive: true });
  const want = Math.max(1, Math.min(8, Number(count) || 4));
  let cands = await searchOpenverse(query, { n: want * 3, orientation, fetchImpl }).catch(() => []);
  if (cands.length < want && wikimedia) cands = cands.concat(await searchWikimedia(query, { n: want * 2, fetchImpl }).catch(() => []));
  const out = [];
  for (const c of cands) {
    if (out.length >= want) break;
    try {
      out.push(await downloadCandidate(c, dir, { fetchImpl, query }));
    } catch {}
  }
  if (!out.length) throw new Error(`Photos: tidak ada foto berlisensi terbuka untuk "${query}". Coba kata kunci lain (bahasa Inggris, konkret: "barista pouring coffee", "hands holding coffee cherries").`);
  return out;
}

/** Copy a photo's credit to a derived file (treated / cropped version). */
export function inheritCredit(dir, fromFile, toFile, treatment) {
  const credits = readCredits(dir);
  if (!credits[fromFile]) return;
  credits[toFile] = { ...credits[fromFile], file: toFile, derivedFrom: fromFile, treatment };
  writeCredits(dir, credits);
}

/** Openverse photos used in a document (by /assets/ov-… url), with their credit lines. */
export function photosInDoc(doc, dir) {
  const credits = readCredits(dir);
  const used = new Set();
  JSON.stringify(doc, (k, v) => {
    if (typeof v === 'string') for (const m of v.matchAll(/\/assets\/((?:ov|wm|tr)-[a-f0-9]{12}\.(?:jpg|png))/g)) used.add(m[1]);
    return v;
  });
  // a treated version credits the original photo once
  const seen = new Set();
  return [...used]
    .map((f) => ({ file: f, ...(credits[f] || {}) }))
    .filter((c) => {
      const k = c.derivedFrom || c.file;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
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
