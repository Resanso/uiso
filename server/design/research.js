// Reference research: capture public pages (robots.txt-aware, no login, no clicks), screenshot them and
// measure their rendered styles with the shared probe. Based on design-lab/research/capture.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { withContext } from '../layout.js';
import { PROBE } from './probe.js';
import { summarize } from './metrics.js';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 mini-pen-design-research/0.1';

const robotsCache = new Map();
// full-page capture limit (Mobbin's home page is ~8500px; very long pages are still cut, and say so)
export const MAX_H = 12000;
export async function allowedByRobots(url) {
  const u = new URL(url);
  if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') return true;
  if (!robotsCache.has(u.origin)) {
    let rules = [];
    try {
      const res = await fetch(u.origin + '/robots.txt', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) });
      const txt = res.ok ? await res.text() : '';
      let applies = false;
      let lastWasUA = false;
      for (const raw of txt.split('\n')) {
        const line = raw.replace(/#.*/, '').trim();
        if (!line) continue;
        const [k, ...rest] = line.split(':');
        const v = rest.join(':').trim();
        if (/^user-agent$/i.test(k)) {
          applies = lastWasUA ? applies || v === '*' : v === '*';
          lastWasUA = true;
          continue;
        }
        lastWasUA = false;
        if (applies && /^disallow$/i.test(k) && v) rules.push(v);
        else if (applies && /^allow$/i.test(k) && v) rules.push('!' + v);
      }
    } catch {
      rules = [];
    }
    robotsCache.set(u.origin, rules);
  }
  const rules = robotsCache.get(u.origin);
  let verdict = true;
  let best = -1;
  for (const r of rules) {
    const allow = r.startsWith('!');
    const pat = allow ? r.slice(1) : r;
    const re = new RegExp('^' + pat.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));
    if (re.test(u.pathname) && pat.length > best) {
      best = pat.length;
      verdict = allow;
    }
  }
  return verdict;
}

const brandName = (host) => {
  const parts = host.replace(/^www\./, '').split('.');
  const core = parts.length > 2 && parts[parts.length - 2].length <= 3 ? parts[parts.length - 3] : parts[parts.length - 2] || parts[0];
  return core.charAt(0).toUpperCase() + core.slice(1);
};
export const slug = (s) => String(s).toLowerCase().replace(/^https?:\/\//, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50);

/**
 * Capture one reference. Writes <dir>/<id>/{full.png, view.jpg, probe.json, ref.json}.
 * @returns ref record { id, url, name, mobile, title, description, capturedAt, height, metrics, files }
 */
export async function captureReference(url, { dir, mobile = false, name = '', note = '', uiImage = null, onStatus = () => {} }) {
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol)) throw new Error('URL harus http(s)');
  onStatus(`Memeriksa robots.txt ${u.origin}…`);
  if (!(await allowedByRobots(url))) throw new Error(`robots.txt ${u.origin} melarang halaman ini untuk perayap umum, jadi tidak ditangkap.`);
  const id = `${slug(u.hostname.replace(/^www\./, '') + u.pathname)}-${mobile ? 'm' : 'd'}`;
  const out = path.join(dir, id);
  fs.mkdirSync(out, { recursive: true });
  fs.rmSync(path.join(out, 'ui.jpg'), { force: true });
  const width = mobile ? 390 : 1440;
  onStatus(`Membuka ${url} (${width}px)…`);
  const res = await withContext(
    {
      viewport: { width, height: mobile ? 844 : 900 },
      deviceScaleFactor: 1,
      userAgent: mobile ? UA.replace('Macintosh; Intel Mac OS X 10_15_7', 'iPhone; CPU iPhone OS 18_0 like Mac OS X') : UA,
      isMobile: mobile,
      hasTouch: mobile,
      colorScheme: 'light',
      locale: 'en-US',
    },
    async (ctx) => {
      const page = await ctx.newPage();
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForTimeout(2500);
      // pages rendered by JavaScript (docs portals, live demos): give them time to fill in
      if (await page.evaluate(() => (document.body?.innerText || '').trim().length < 600)) {
        await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {});
        await page.waitForTimeout(2000);
      }
      await page.evaluate(async () => {
        for (let y = 0; y < Math.min(document.body.scrollHeight, 9000); y += 700) {
          window.scrollTo(0, y);
          await new Promise((r) => setTimeout(r, 120));
        }
        window.scrollTo(0, 0);
      });
      await page.waitForTimeout(800);
      // hide cookie/consent overlays so they do not pollute the screenshot or the metrics
      await page.evaluate(() => {
        for (const el of document.querySelectorAll('body *')) {
          const cs = getComputedStyle(el);
          if ((cs.position === 'fixed' || cs.position === 'sticky') && /cookie|consent|privacy|gdpr/i.test(el.innerText || '') && el.getBoundingClientRect().height < window.innerHeight * 0.8) el.style.display = 'none';
          // promo pop-ups / modals and their dimmed backdrops (they cover the hero being studied)
          else if (cs.position === 'fixed') {
            const r = el.getBoundingClientRect();
            const big = r.width * r.height > window.innerWidth * window.innerHeight * 0.12;
            const modal = el.getAttribute('role') === 'dialog' || el.getAttribute('aria-modal') === 'true' || /modal|popup|pop-up|overlay|lightbox|newsletter/i.test(el.className && el.className.baseVal === undefined ? el.className : '');
            const backdrop = r.width >= window.innerWidth * 0.95 && r.height >= window.innerHeight * 0.95 && /rgba\(.*,\s*0?\.\d+\)/.test(cs.backgroundColor) && el.children.length <= 1;
            if ((modal && big) || backdrop) {
              el.style.display = 'none';
              // a modal usually locks page scroll
              document.documentElement.style.overflow = '';
              document.body.style.overflow = '';
            }
          }
        }
      });
      const height = Math.min(await page.evaluate(() => document.documentElement.scrollHeight), MAX_H);
      await page.screenshot({ path: path.join(out, 'full.png'), fullPage: true, clip: { x: 0, y: 0, width, height } });
      await page.screenshot({ path: path.join(out, 'view.jpg'), type: 'jpeg', quality: 78, fullPage: true, clip: { x: 0, y: 0, width, height: Math.min(height, mobile ? 1700 : 2400) } });
      // product UI shown as a picture (help-center / changelog / gallery screenshots, the app shot inside a
      // marketing page): crop the largest screen-shaped image so the product UI is studied, not its wrapper
      const ui = await page.evaluate((maxH) => {
        const H = Math.min(document.documentElement.scrollHeight, maxH);
        const out = [];
        const consider = (el, kind, src, nat) => {
          const r = el.getBoundingClientRect();
          if (r.width < 480 || r.height < 250) return;
          const a = nat ? nat.w / nat.h : r.width / r.height;
          if (a < 1.15 || a > 2.6) return;
          const y = r.top + window.scrollY;
          if (y < 0 || y + r.height > H) return;
          const cs = getComputedStyle(el);
          if (cs.visibility === 'hidden' || Number(cs.opacity) < 0.2) return;
          if (/avatar|logo|icon|portrait|team|people|unsplash|stock|photo/i.test(src || '')) return;
          out.push({ x: Math.round(r.left + window.scrollX), y: Math.round(y), w: Math.round(r.width), h: Math.round(r.height), kind, src: String(src || '').slice(0, 2000), nw: nat ? nat.w : Math.round(r.width), nh: nat ? nat.h : Math.round(r.height) });
        };
        for (const el of document.querySelectorAll('img')) if (el.complete && el.naturalWidth >= 600) consider(el, 'img', el.currentSrc || el.src, { w: el.naturalWidth, h: el.naturalHeight });
        for (const el of document.querySelectorAll('video[poster]')) consider(el, 'video', el.poster);
        let n = 0;
        for (const el of document.querySelectorAll('div, figure, section, a, span')) {
          if (++n > 5000) break;
          const bi = getComputedStyle(el).backgroundImage;
          if (bi && bi.startsWith('url(')) consider(el, 'background', bi.slice(4, -1).replace(/["']/g, ''));
        }
        // biggest real screenshot first (source pixels, not how small the article column shows it)
        out.sort((a, b) => b.nw * b.nh - a.nw * a.nh || a.y - b.y);
        return { best: out[0] || null, count: out.length };
      }, MAX_H);
      // the screenshot file is sharper than its rendering in an article column: capture it at source size
      if (ui.best && ui.best.kind === 'img' && ui.best.nw > ui.best.w * 1.25 && /^https?:/.test(ui.best.src)) {
        try {
          const ip = await ctx.newPage();
          await ip.setViewportSize({ width: Math.min(2400, ui.best.nw), height: Math.min(1600, ui.best.nh) });
          await ip.goto(ui.best.src, { waitUntil: 'load', timeout: 30000 });
          const img = await ip.$('img');
          if (img) {
            await img.screenshot({ path: path.join(out, 'ui.jpg'), type: 'jpeg', quality: 85 });
            ui.best = { ...ui.best, kind: 'img-source' };
          }
          await ip.close();
        } catch {}
      }
      if (ui.best && ui.best.kind !== 'img-source') {
        try {
          const b = ui.best;
          await page.screenshot({ path: path.join(out, 'ui.jpg'), type: 'jpeg', quality: 85, fullPage: true, clip: { x: Math.max(0, b.x), y: b.y, width: Math.min(b.w, width - Math.max(0, b.x)), height: b.h } });
        } catch {
          ui.best = null;
        }
      }
      // no screen-shaped image found on the page, but discovery named the page's app screenshot: open it directly
      if (!ui.best && uiImage && /^https?:/.test(uiImage) && (await allowedByRobots(uiImage).catch(() => false))) {
        try {
          const ip = await ctx.newPage();
          await ip.goto(uiImage, { waitUntil: 'load', timeout: 30000 });
          const img = await ip.$('img');
          const nat = img && (await img.evaluate((el) => ({ w: el.naturalWidth, h: el.naturalHeight })));
          if (nat && nat.w >= 600 && nat.w / nat.h >= 1.1 && nat.w / nat.h <= 2.8) {
            await img.screenshot({ path: path.join(out, 'ui.jpg'), type: 'jpeg', quality: 85 });
            ui.best = { x: 0, y: 0, w: nat.w, h: nat.h, nw: nat.w, nh: nat.h, kind: 'image-url', src: uiImage.slice(0, 300) };
          }
          await ip.close();
        } catch {}
      }
      const probe = await page.evaluate(PROBE, { maxY: MAX_H });
      const meta = await page.evaluate(() => ({ title: document.title, description: document.querySelector('meta[name=description]')?.content || '', login: !!document.querySelector('input[type=password]') && (document.body.innerText || '').length < 4000 }));
      return { probe, meta, height, ui };
    },
  );
  onStatus('Mengukur tipografi, warna, spasi, dan komponen…');
  const metrics = summarize(res.probe);
  fs.writeFileSync(path.join(out, 'probe.json'), JSON.stringify(res.probe));
  const ref = {
    id,
    url,
    name: name || brandName(u.hostname),
    note,
    mobile,
    title: res.meta.title,
    description: res.meta.description,
    capturedAt: new Date().toISOString(),
    height: res.height,
    login: !!res.meta.login,
    metrics,
    files: { full: `full.png`, view: `view.jpg`, ...(res.ui?.best ? { ui: 'ui.jpg' } : {}) },
    ...(res.ui?.best ? { uiBox: { ...res.ui.best, src: String(res.ui.best.src || '').slice(0, 300) }, uiImages: res.ui.count } : {}),
  };
  fs.writeFileSync(path.join(out, 'ref.json'), JSON.stringify(ref, null, 1));
  return ref;
}
