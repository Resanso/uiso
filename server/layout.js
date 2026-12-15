// Headless Chromium (Playwright) service: layout measurement, clipping problems, screenshots, URL capture.
import { chromium } from 'playwright';
import { makeCtx, renderTop, fontLinks, BASE_CSS } from '../shared/render.js';
import { findNode, topLevelOf, clone } from '../shared/doc.js';
import { PROBE } from './design/probe.js';

let browserP = null;
let pageP = null;
let baseUrl = 'http://localhost:5178';
let queue = Promise.resolve();

export function setBaseUrl(u) {
  baseUrl = u;
}

function serial(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

async function browser() {
  if (browserP) {
    const b = await browserP.catch(() => null);
    if (b && b.isConnected()) return b;
    browserP = null;
    pageP = null;
  }
  browserP = chromium.launch({ headless: true }).then((b) => {
    b.on('disconnected', () => {
      browserP = null;
      pageP = null;
    });
    return b;
  });
  return browserP;
}

const BLANK = '<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>';
/** Blank same-origin page for rendering; without a running server (scripts, tests) an inline blank page, never a Chromium error page. */
async function blank(p) {
  // check the server first: a browser navigation to an unreachable URL commits a Chromium error page LATER,
  // destroying the context of whatever runs next (flaky "Execution context was destroyed")
  const up = await fetch(`${baseUrl}/__blank`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok).catch(() => false);
  if (up && (await p.goto(`${baseUrl}/__blank`, { timeout: 5000 }).then((r) => !!r && r.ok()).catch(() => false))) return;
  await p.setContent(BLANK);
}

async function page() {
  if (pageP) {
    const p = await pageP.catch(() => null);
    if (!p || p.isClosed()) pageP = null;
  }
  if (!pageP) {
    pageP = (async () => {
      const b = await browser();
      const ctx = await b.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
      const p = await ctx.newPage();
      await blank(p);
      return p;
    })();
  }
  return pageP;
}

export async function closeBrowser() {
  if (browserP) (await browserP).close().catch(() => {});
  browserP = null;
  pageP = null;
}

// Render a set of top-level nodes into the page. Returns origin offset (canvas coords of page 0,0).
async function mount(p, doc, tops, { theme = 'light', zeroOrigin = false } = {}) {
  const ctx = makeCtx(doc, { theme });
  let minX = Infinity;
  let minY = Infinity;
  for (const t of tops) {
    minX = Math.min(minX, t.x || 0);
    minY = Math.min(minY, t.y || 0);
  }
  if (!isFinite(minX)) minX = minY = 0;
  const html = tops
    .map((t) => {
      const shifted = { ...t, x: zeroOrigin ? 0 : (t.x || 0) - minX, y: zeroOrigin ? 0 : (t.y || 0) - minY };
      return renderTop(doc, shifted, ctx);
    })
    .join('');
  const links = fontLinks(ctx.fonts);
  await p.evaluate(
    async ({ html, links, css }) => {
      document.head.innerHTML = `<meta charset="utf-8"><style>${css} body{margin:0;background:#fff} #root{position:relative}</style>` +
        links.map((u) => `<link rel="stylesheet" href="${u}">`).join('');
      document.body.innerHTML = `<div id="root">${html}</div>`;
      const sheets = [...document.querySelectorAll('link[rel=stylesheet]')].map(
        (l) => new Promise((r) => { if (l.sheet) r(); l.onload = r; l.onerror = r; setTimeout(r, 4000); }),
      );
      await Promise.all(sheets);
      // force font loads for every used family/weight
      try {
        await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 4000))]);
      } catch {}
      const imgs = [];
      document.querySelectorAll('[style*="url("]').forEach((el) => {
        const m = el.style.backgroundImage.match(/url\("?([^")]+)"?\)/g) || [];
        m.forEach((u) => {
          const src = u.replace(/^url\("?|"?\)$/g, '');
          imgs.push(new Promise((r) => { const i = new Image(); i.onload = r; i.onerror = r; i.src = src; setTimeout(r, 5000); }));
        });
      });
      await Promise.all(imgs);
    },
    { html, links, css: BASE_CSS },
  );
  const size = await p.evaluate(() => {
    const r = document.getElementById('root');
    let w = 0, h = 0;
    for (const c of r.children) { const b = c.getBoundingClientRect(); w = Math.max(w, b.right); h = Math.max(h, b.bottom); }
    return { w: Math.ceil(w), h: Math.ceil(h) };
  });
  await p.setViewportSize({ width: Math.min(Math.max(size.w, 400), 12000), height: Math.min(Math.max(size.h, 300), 12000) });
  return { originX: zeroOrigin ? 0 : minX, originY: zeroOrigin ? 0 : minY, warnings: ctx.warnings };
}

const MEASURE_FN = () => {
  const out = {};
  const els = [...document.querySelectorAll('[data-id]')];
  const R = (el) => el.getBoundingClientRect();
  for (const el of els) {
    const id = el.dataset.id;
    const b = R(el);
    const problems = [];
    if (el.dataset.type === 'text') {
      if (el.scrollWidth > el.clientWidth + 1) problems.push(`teks meluap horizontal (${el.scrollWidth}px > lebar ${el.clientWidth}px) — set width "fill_container"/angka + textGrowth "fixed-width", atau perpendek teks`);
      if (el.style.height && el.scrollHeight > el.clientHeight + 1) problems.push(`teks terpotong vertikal (${el.scrollHeight}px > tinggi ${el.clientHeight}px)`);
    }
    // product visuals (`illustration`) may be cropped or bleed on purpose: only invisible parts are reported there
    const illus = !!el.closest('[data-illus]');
    // nearest clipping ancestor
    let a = el.parentElement;
    while (a && a.id !== 'root' && !a.dataset.clip) a = a.parentElement;
    if (a && a.dataset && a.dataset.clip && b.width > 0 && b.height > 0) {
      const c = R(a);
      const ix = Math.min(b.right, c.right) - Math.max(b.left, c.left);
      const iy = Math.min(b.bottom, c.bottom) - Math.max(b.top, c.top);
      if (ix <= 0 || iy <= 0) problems.push(`fully clipped oleh ${a.dataset.id} (tidak terlihat sama sekali)`);
      else if (!illus && (b.left < c.left - 1 || b.top < c.top - 1 || b.right > c.right + 1 || b.bottom > c.bottom + 1))
        problems.push(`partially clipped oleh ${a.dataset.id} (meluap ${Math.round(Math.max(c.left - b.left, b.right - c.right, 0))}px horizontal, ${Math.round(Math.max(c.top - b.top, b.bottom - c.bottom, 0))}px vertikal)`);
    }
    // overflow of a non-clipping parent
    const p = el.parentElement;
    if (!illus && p && p.dataset && p.dataset.id && !p.dataset.clip && p !== a) {
      const c = R(p);
      const over = Math.max(c.left - b.left, b.right - c.right, c.top - b.top, b.bottom - c.bottom);
      if (over > 1.5) problems.push(`meluap keluar parent ${p.dataset.id} sebesar ${Math.round(over)}px`);
    }
    out[id] = { x: b.left, y: b.top, width: b.width, height: b.height, problems };
  }
  return out;
};

/** Measure bounds + problems. Returns { bounds: {id:{x,y,width,height,problems}}, warnings } in canvas coords. */
export function measure(doc, topIds = null, theme = 'light') {
  return serial(async () => {
    const tops = topIds ? doc.children.filter((t) => topIds.includes(t.id)) : doc.children;
    if (!tops.length) return { bounds: {}, warnings: [] };
    const p = await page();
    const { originX, originY, warnings } = await mount(p, doc, tops, { theme });
    const raw = await p.evaluate(MEASURE_FN);
    const bounds = {};
    for (const [id, b] of Object.entries(raw)) {
      bounds[id] = { x: Math.round(b.x + originX), y: Math.round(b.y + originY), width: Math.round(b.width), height: Math.round(b.height), problems: b.problems };
    }
    return { bounds, warnings };
  });
}

/** Screenshot nodes. Returns [{id, png: Buffer, width, height}] */
export function screenshot(doc, ids, { scale = 1, theme = 'light', maxPx = 8000 } = {}) {
  return serial(async () => {
    const shots = [];
    const b = await browser();
    for (const id of ids) {
      const top = topLevelOf(doc, id.split('/')[0]);
      if (!top) throw new Error(`TakeScreenshot: node "${id}" tidak ditemukan`);
      const ctx = await b.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: scale });
      try {
        const p = await ctx.newPage();
        await blank(p);
        await mount(p, doc, [top], { theme, zeroOrigin: true });
        const el = await p.$(`[data-id="${CSS_escape(id)}"]`);
        if (!el) throw new Error(`TakeScreenshot: node "${id}" tidak dirender (mungkin visible:false)`);
        const box = await el.boundingBox();
        let clip = null;
        if (box && box.height > maxPx) clip = { x: box.x, y: box.y, width: box.width, height: maxPx };
        const png = clip ? await p.screenshot({ clip, fullPage: true }) : await el.screenshot();
        shots.push({ id, png, width: Math.round(box?.width || 0), height: Math.round(box?.height || 0), truncated: !!clip });
      } finally {
        await ctx.close();
      }
    }
    return shots;
  });
}

/** Run the style probe on one rendered top-level frame (design engine critique). */
export function probeDoc(doc, topId, { theme } = {}) {
  return serial(async () => {
    const top = topLevelOf(doc, topId);
    if (!top) throw new Error(`node "${topId}" tidak ditemukan`);
    const b = await browser();
    const ctx = await b.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
    try {
      const p = await ctx.newPage();
      await blank(p);
      await mount(p, doc, [top], { theme: theme || top.theme || 'light', zeroOrigin: true });
      return await p.evaluate(PROBE, { rootSelector: `[data-id="${CSS_escape(top.id)}"]`, maxY: 20000 });
    } finally {
      await ctx.close();
    }
  });
}

/** A fresh browser context for one task (reference capture). Serialized with the other browser work. */
export function withContext(opts, fn) {
  return serial(async () => {
    const b = await browser();
    const ctx = await b.newContext(opts);
    try {
      return await fn(ctx);
    } finally {
      await ctx.close();
    }
  });
}

function CSS_escape(s) {
  return String(s).replace(/["\\]/g, '\\$&');
}

/** Capture a URL: full-page screenshot + structured text. */
export function captureUrl(url, { width = 1440, maxHeight = 7000 } = {}) {
  return serial(async () => {
    const b = await browser();
    const ctx = await b.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
    try {
      const p = await ctx.newPage();
      await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
      // scroll to trigger lazy content
      await p.evaluate(async () => {
        for (let y = 0; y < document.body.scrollHeight && y < 12000; y += 700) {
          window.scrollTo(0, y);
          await new Promise((r) => setTimeout(r, 120));
        }
        window.scrollTo(0, 0);
      });
      await p.waitForTimeout(600);
      const info = await p.evaluate(() => {
        const txt = (el) => (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
        const pick = (sel, n = 40) => [...document.querySelectorAll(sel)].map(txt).filter(Boolean).slice(0, n);
        const h = Math.max(document.body.scrollHeight, document.documentElement.scrollHeight);
        return {
          title: document.title,
          description: document.querySelector('meta[name=description]')?.content || '',
          headings: [...document.querySelectorAll('h1,h2,h3')].map((e) => `${e.tagName}: ${txt(e)}`).filter((s) => s.length > 4).slice(0, 60),
          nav: pick('nav a', 30),
          buttons: pick('button, a[class*=btn], a[class*=button], [role=button]', 30),
          images: [...document.querySelectorAll('img')].slice(0, 30).map((i) => ({ alt: i.alt, src: i.currentSrc || i.src, w: i.naturalWidth, h: i.naturalHeight })),
          text: (document.body.innerText || '').replace(/\n{3,}/g, '\n\n').slice(0, 12000),
          height: h,
        };
      });
      const height = Math.min(info.height, maxHeight);
      const png = await p.screenshot({ fullPage: true, clip: { x: 0, y: 0, width, height } });
      return { png, width, height, info };
    } finally {
      await ctx.close();
    }
  });
}

/** Slice a (possibly tall) image into JPEG chunks Claude can read. src = URL reachable by the page. */
export function sliceImage(src, { targetWidth = 1200, sliceHeight = 1500, maxSlices = 6 } = {}) {
  return serial(async () => {
    const p = await page();
    return p.evaluate(
      async ({ src, targetWidth, sliceHeight, maxSlices }) => {
        const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
        const scale = Math.min(1, targetWidth / img.naturalWidth);
        const w = Math.round(img.naturalWidth * scale);
        const H = Math.round(img.naturalHeight * scale);
        const out = [];
        for (let y = 0; y < H && out.length < maxSlices; y += sliceHeight) {
          const h = Math.min(sliceHeight, H - y);
          const c = document.createElement('canvas');
          c.width = w; c.height = h;
          c.getContext('2d').drawImage(img, 0, y / scale, img.naturalWidth, h / scale, 0, 0, w, h);
          out.push(c.toDataURL('image/jpeg', 0.85).split(',')[1]);
        }
        return { slices: out, width: img.naturalWidth, height: img.naturalHeight, truncated: H > sliceHeight * maxSlices };
      },
      { src, targetWidth, sliceHeight, maxSlices },
    );
  });
}

export function imageSize(src) {
  return serial(async () => {
    const p = await page();
    return p.evaluate(async (src) => {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
      return { width: img.naturalWidth, height: img.naturalHeight };
    }, src);
  });
}

export { findNode, clone };

/** Numbered contact sheet of image data URLs (for Claude vision to pick a consistent set). → base64 jpeg */
export function contactSheet(srcs, { cols = 4, cell = 300 } = {}) {
  return serial(async () => {
    const p = await page();
    return p.evaluate(
      async ({ srcs, cols, cell }) => {
        const load = (s) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = s; });
        const imgs = await Promise.all(srcs.map(load));
        const rows = Math.ceil(srcs.length / cols);
        const c = document.createElement('canvas');
        c.width = cols * cell;
        c.height = rows * cell;
        const g = c.getContext('2d');
        g.fillStyle = '#fff';
        g.fillRect(0, 0, c.width, c.height);
        imgs.forEach((im, i) => {
          const x = (i % cols) * cell;
          const y = Math.floor(i / cols) * cell;
          if (im) {
            const s = Math.max((cell - 8) / im.naturalWidth, (cell - 8) / im.naturalHeight);
            const w = (cell - 8) / s;
            const h = (cell - 8) / s;
            g.drawImage(im, (im.naturalWidth - w) / 2, (im.naturalHeight - h) / 2, w, h, x + 4, y + 4, cell - 8, cell - 8);
          }
          g.fillStyle = 'rgba(0,0,0,.75)';
          g.fillRect(x + 4, y + 4, 34, 26);
          g.fillStyle = '#fff';
          g.font = 'bold 18px sans-serif';
          g.fillText(String(i + 1), x + 10, y + 24);
        });
        return c.toDataURL('image/jpeg', 0.82).split(',')[1];
      },
      { srcs, cols, cell },
    );
  });
}

/**
 * Art-direct a photo so a set looks graded together. src = data URL.
 * mode: 'grade' (keep colour, pull toward a shadow/highlight palette by `strength`), 'duotone' (map luminance
 * shadow→highlight), 'mono' (black & white with a slight tint). aspect: 'w/h' centre crop (e.g. '4/5'). → base64 jpeg
 */
export function treatImage(src, { mode = 'grade', shadow = '#1d2530', highlight = '#f3e9dc', strength = 0.35, contrast = 1.06, aspect = null, maxWidth = 1800 } = {}) {
  return serial(async () => {
    const p = await page();
    return p.evaluate(
      async ({ src, mode, shadow, highlight, strength, contrast, aspect, maxWidth }) => {
        const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
        let sx = 0, sy = 0, sw = img.naturalWidth, sh = img.naturalHeight;
        if (aspect) {
          const [a, b] = String(aspect).split('/').map(Number);
          const r = a / (b || 1);
          if (sw / sh > r) { const w = sh * r; sx = (sw - w) / 2; sw = w; } else { const h = sw / r; sy = (sh - h) / 2; sh = h; }
        }
        const scale = Math.min(1, maxWidth / sw);
        const c = document.createElement('canvas');
        c.width = Math.round(sw * scale);
        c.height = Math.round(sh * scale);
        const g = c.getContext('2d');
        g.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
        const hex = (h) => { const m = String(h).replace('#', ''); return [0, 2, 4].map((i) => parseInt(m.slice(i, i + 2), 16)); };
        const S = hex(shadow), H = hex(highlight);
        const d = g.getImageData(0, 0, c.width, c.height);
        const px = d.data;
        for (let i = 0; i < px.length; i += 4) {
          let r = px[i], gg = px[i + 1], b = px[i + 2];
          r = (r - 128) * contrast + 128; gg = (gg - 128) * contrast + 128; b = (b - 128) * contrast + 128;
          const l = Math.max(0, Math.min(1, (0.2126 * r + 0.7152 * gg + 0.0722 * b) / 255));
          const map = [S[0] + (H[0] - S[0]) * l, S[1] + (H[1] - S[1]) * l, S[2] + (H[2] - S[2]) * l];
          let o;
          if (mode === 'duotone') o = map;
          else if (mode === 'mono') { const v = l * 255; o = [v * 0.9 + map[0] * 0.1, v * 0.9 + map[1] * 0.1, v * 0.9 + map[2] * 0.1]; }
          else o = [r + (map[0] - r) * strength, gg + (map[1] - gg) * strength, b + (map[2] - b) * strength];
          px[i] = Math.max(0, Math.min(255, o[0])); px[i + 1] = Math.max(0, Math.min(255, o[1])); px[i + 2] = Math.max(0, Math.min(255, o[2]));
        }
        g.putImageData(d, 0, 0);
        return { data: c.toDataURL('image/jpeg', 0.88).split(',')[1], width: c.width, height: c.height };
      },
      { src, mode, shadow, highlight, strength, contrast, aspect, maxWidth },
    );
  });
}
