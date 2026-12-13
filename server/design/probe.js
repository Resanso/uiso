// Style probe: runs inside a page (page.evaluate) and measures what is actually rendered, from computed
// styles and boxes. The SAME probe runs on reference sites and on Mini Pen's own rendered screens, so the
// spec ("references use 15px body, 40px rows") and the critique ("yours is 18px / 52px") are comparable.
// Must stay self-contained: no imports, no closures over module scope.

export function PROBE(opts = {}) {
  const maxY = opts.maxY || 7000;
  const root = opts.rootSelector ? document.querySelector(opts.rootSelector) : document.body;
  if (!root) return null;
  const rootRect = root.getBoundingClientRect();
  const ox = rootRect.left + window.scrollX;
  const oy = rootRect.top + window.scrollY;
  const pageW = Math.round(rootRect.width);

  const fromLin = (v) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(Math.max(0, v), 1 / 2.4) - 0.055);
  const oklabToRgb = (L, a, b) => {
    const l_ = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
    const m_ = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
    const s_ = Math.pow(L - 0.0894841775 * a - 1.291485548 * b, 3);
    const c = (v) => Math.max(0, Math.min(255, fromLin(v)));
    return { r: c(4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_), g: c(-1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_), b: c(-0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_) };
  };
  // computed colors come back as rgb(), oklch(), oklab() or color(srgb …) depending on how they were written
  const parseColor = (s) => {
    if (!s || s === 'transparent') return null;
    const alphaOf = (str) => {
      const m = str.match(/\/\s*([\d.]+%?)/);
      if (!m) return 1;
      return m[1].endsWith('%') ? parseFloat(m[1]) / 100 : parseFloat(m[1]);
    };
    let m = s.match(/^rgba?\(([^)]+)\)/);
    if (m) {
      const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
      return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
    }
    m = s.match(/^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+|none)/);
    if (m) {
      const L = parseFloat(m[1]) / (m[2] ? 100 : 1);
      const C = parseFloat(m[3]);
      const H = m[4] === 'none' ? 0 : parseFloat(m[4]);
      return { ...oklabToRgb(L, C * Math.cos((H * Math.PI) / 180), C * Math.sin((H * Math.PI) / 180)), a: alphaOf(s) };
    }
    m = s.match(/^oklab\(\s*([\d.]+)(%?)\s+(-?[\d.]+)\s+(-?[\d.]+)/);
    if (m) return { ...oklabToRgb(parseFloat(m[1]) / (m[2] ? 100 : 1), parseFloat(m[3]), parseFloat(m[4])), a: alphaOf(s) };
    m = s.match(/^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/);
    if (m) return { r: parseFloat(m[1]) * 255, g: parseFloat(m[2]) * 255, b: parseFloat(m[3]) * 255, a: alphaOf(s) };
    return null;
  };
  const hex = (c) => '#' + [c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  const blend = (top, under) => {
    const a = top.a;
    return { r: top.r * a + under.r * (1 - a), g: top.g * a + under.g * (1 - a), b: top.b * a + under.b * (1 - a), a: 1 };
  };
  const visible = (el, cs, r) => {
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) return false;
    if (r.width < 1 || r.height < 1) return false;
    const top = r.top + window.scrollY - oy;
    if (top > maxY || r.bottom + window.scrollY - oy < 0) return false;
    if (r.right < rootRect.left || r.left > rootRect.right) return false;
    return true;
  };
  const nodeIdOf = (el) => {
    const n = el.closest('[data-id]');
    return n ? n.getAttribute('data-id') : null;
  };
  // effective background behind an element: first opaque-ish ancestor background (gradients/images = unknown)
  const bgCache = new Map();
  const effectiveBg = (el) => {
    const chain = [];
    let cur = el;
    let base = { r: 255, g: 255, b: 255, a: 1 };
    let unknown = false;
    while (cur && cur.nodeType === 1) {
      if (bgCache.has(cur)) {
        base = bgCache.get(cur).c;
        unknown = unknown || bgCache.get(cur).unknown;
        break;
      }
      const cs = getComputedStyle(cur);
      chain.push(cur);
      if (cs.backgroundImage && cs.backgroundImage !== 'none') {
        unknown = true;
      }
      const c = parseColor(cs.backgroundColor);
      if (c && c.a >= 0.99) {
        base = c;
        break;
      }
      cur = cur.parentElement;
    }
    // apply translucent layers from the found base back up to el
    let col = base;
    for (let i = chain.length - 1; i >= 0; i--) {
      const c = parseColor(getComputedStyle(chain[i]).backgroundColor);
      if (c && c.a > 0 && c.a < 0.99) col = blend(c, col);
      bgCache.set(chain[i], { c: col, unknown });
    }
    return { c: col, unknown };
  };

  const texts = [];
  const boxes = [];
  const buttons = [];
  const containers = [];
  const all = root.querySelectorAll('*');
  let gradients = 0;
  let gradientText = 0;
  let shadows = 0;
  const areaByBg = new Map();
  const borders = new Map();
  let accentLike = 0;
  for (const el of all) {
    const tag = el.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'svg' || tag === 'path' || tag === 'HEAD') continue;
    if (el instanceof SVGElement) continue;
    // inside a product visual (Mini Pen `illustration`): the visual counts as one picture, its insides are not page UI
    const il = el.parentElement && el.parentElement.closest('[data-illus]');
    if (il && root.contains(il)) continue;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (!visible(el, cs, r)) continue;
    const x = Math.round(r.left + window.scrollX - ox);
    const y = Math.round(r.top + window.scrollY - oy);
    const w = Math.round(r.width);
    const h = Math.round(r.height);
    const id = nodeIdOf(el);
    const bgImg = cs.backgroundImage && cs.backgroundImage !== 'none' ? cs.backgroundImage : '';
    if (/gradient/.test(bgImg)) {
      gradients++;
      if (cs.webkitBackgroundClip === 'text' || cs.backgroundClip === 'text') gradientText++;
    }
    if (cs.boxShadow && cs.boxShadow !== 'none') shadows++;
    // translucent backgrounds (rgba(64,64,64,0.06) on white = #f4f4f4) are measured as seen, blended over what is behind
    const bgRaw = parseColor(cs.backgroundColor);
    const bg = bgRaw && bgRaw.a > 0.05 ? (bgRaw.a >= 0.99 ? bgRaw : { ...effectiveBg(el).c, a: 1 }) : bgRaw;
    const bw = ['Top', 'Right', 'Bottom', 'Left'].map((s) => (cs['border' + s + 'Style'] !== 'none' ? parseFloat(cs['border' + s + 'Width']) || 0 : 0));
    const hasBorder = bw.some((v) => v > 0);
    const radius = parseFloat(cs.borderTopLeftRadius) || 0;
    if (bg && bg.a > 0.05) {
      const k = hex(bg);
      areaByBg.set(k, (areaByBg.get(k) || 0) + w * h);
    }
    if (hasBorder) {
      const bc = parseColor(cs.borderTopColor) || parseColor(cs.borderBottomColor);
      if (bc && bc.a > 0.05) {
        const under = effectiveBg(el.parentElement || el).c;
        const k = hex(blend(bc, under));
        borders.set(k, (borders.get(k) || 0) + 1);
      }
    }
    // text leaves: element with its own non-empty text node
    let ownText = '';
    for (const n of el.childNodes) if (n.nodeType === 3) ownText += n.textContent;
    ownText = ownText.replace(/\s+/g, ' ').trim();
    if (ownText.length > 0) {
      const color = parseColor(cs.color);
      const eb = effectiveBg(el);
      const fg = color ? blend(color, eb.c) : null;
      texts.push({
        id,
        tag,
        x, y, w, h,
        text: ownText.slice(0, 160),
        len: ownText.length,
        size: parseFloat(cs.fontSize),
        weight: Number(cs.fontWeight) || 400,
        family: (cs.fontFamily || '').split(',')[0].replace(/["']/g, '').trim(),
        lineHeight: cs.lineHeight === 'normal' ? parseFloat(cs.fontSize) * 1.2 : parseFloat(cs.lineHeight),
        letterSpacing: cs.letterSpacing === 'normal' ? 0 : parseFloat(cs.letterSpacing),
        transform: cs.textTransform,
        align: cs.textAlign,
        italic: cs.fontStyle === 'italic',
        mono: /mono|code|courier|menlo|consolas/i.test(cs.fontFamily),
        tabular: /tabular-nums/.test(cs.fontVariantNumeric || ''),
        color: fg ? hex(fg) : null,
        bg: hex(eb.c),
        bgUnknown: eb.unknown,
        link: !!el.closest('a'),
        decoration: cs.textDecorationLine,
        lines: Math.max(1, Math.round(h / ((cs.lineHeight === 'normal' ? parseFloat(cs.fontSize) * 1.2 : parseFloat(cs.lineHeight)) || 1))),
      });
    }
    // boxes: visual containers (background differs from parent, border, or shadow)
    const parentBg = el.parentElement ? effectiveBg(el.parentElement).c : { r: 255, g: 255, b: 255 };
    const bgDiffers = bg && bg.a > 0.05 && hex(bg) !== hex(parentBg);
    const isBox = (bgDiffers || hasBorder || (cs.boxShadow && cs.boxShadow !== 'none')) && w >= 24 && h >= 16;
    const named = /button|tombol|btn|cta/i.test(el.getAttribute('data-name') || '');
    const shortLabel = (el.innerText || '').trim().length > 0 && (el.innerText || '').trim().length <= 32 && !(el.innerText || '').includes('\n');
    const btnLike = tag === 'BUTTON' || el.getAttribute('role') === 'button' || (tag === 'A' && (bgDiffers || hasBorder) && h >= 24 && h <= 64 && w <= 400) || (el.hasAttribute('data-id') && (named || ((bgDiffers || hasBorder) && radius > 0 && h >= 30 && h <= 60 && w <= 320 && shortLabel)) && h <= 72);
    if (btnLike && ownText.length < 40 && (el.innerText || '').trim().length > 0 && (el.innerText || '').trim().length < 40) {
      buttons.push({ id, x, y, w, h, radius, bg: bg && bg.a > 0.05 ? hex(bg) : null, border: hasBorder, padX: parseFloat(cs.paddingLeft) || 0, size: parseFloat(cs.fontSize), weight: Number(cs.fontWeight) || 400, text: (el.innerText || '').trim().slice(0, 40) });
      if (bg && bg.a > 0.5) {
        const mx = Math.max(bg.r, bg.g, bg.b);
        const mn = Math.min(bg.r, bg.g, bg.b);
        if (mx - mn > 40) accentLike += w * h;
      }
    } else if (isBox) {
      boxes.push({ id, x, y, w, h, radius, bg: bg && bg.a > 0.05 ? hex(bg) : null, border: hasBorder ? bw : null, shadow: cs.boxShadow !== 'none', pad: [parseFloat(cs.paddingTop) || 0, parseFloat(cs.paddingRight) || 0, parseFloat(cs.paddingBottom) || 0, parseFloat(cs.paddingLeft) || 0] });
    }
    // layout containers: flex/grid gaps and paddings
    if ((cs.display.includes('flex') || cs.display.includes('grid')) && el.children.length >= 2) {
      const gap = parseFloat(cs.columnGap) || parseFloat(cs.rowGap) || parseFloat(cs.gap) || 0;
      containers.push({ id, x, y, w, h, dir: cs.display.includes('grid') ? 'grid' : cs.flexDirection, gap, pad: [parseFloat(cs.paddingTop) || 0, parseFloat(cs.paddingRight) || 0, parseFloat(cs.paddingBottom) || 0, parseFloat(cs.paddingLeft) || 0], n: el.children.length, cols: cs.display.includes('grid') ? cs.gridTemplateColumns.split(' ').length : 0 });
    }
  }
  // sections: large horizontal bands directly under the root (descend through wrappers)
  const sections = [];
  const collect = (el, depth) => {
    for (const c of el.children) {
      const r = c.getBoundingClientRect();
      const cs = getComputedStyle(c);
      if (!visible(c, cs, r)) continue;
      if (r.width >= pageW * 0.9 && r.height >= 120) {
        const kids = [...c.children].filter((k) => k.getBoundingClientRect().height > 0);
        if (kids.length === 1 && depth < 6 && kids[0].getBoundingClientRect().height >= r.height - 2) collect(c, depth + 1);
        else if (r.height > 2400 && depth < 6) collect(c, depth + 1);
        else {
          // content box: union of children
          let l = Infinity, t = Infinity, rr = -Infinity, b = -Infinity;
          for (const k of c.querySelectorAll('*')) {
            const kr = k.getBoundingClientRect();
            if (kr.width < 1 || kr.height < 1 || kr.width >= r.width - 1) continue;
            l = Math.min(l, kr.left); t = Math.min(t, kr.top); rr = Math.max(rr, kr.right); b = Math.max(b, kr.bottom);
          }
          sections.push({ id: nodeIdOf(c), y: Math.round(r.top + window.scrollY - oy), h: Math.round(r.height), bg: hex(effectiveBg(c).c), contentW: isFinite(l) ? Math.round(rr - l) : null, padTop: isFinite(t) ? Math.round(t - r.top) : null, padBottom: isFinite(b) ? Math.round(r.bottom - b) : null });
        }
      }
    }
  };
  collect(root, 0);
  const docH = Math.min(maxY, Math.round(root.scrollHeight || rootRect.height));
  return {
    page: { w: pageW, h: docH },
    texts: texts.slice(0, 1500),
    boxes: boxes.slice(0, 800),
    buttons: buttons.slice(0, 120),
    containers: containers.slice(0, 600),
    sections: sections.slice(0, 40),
    bgAreas: [...areaByBg.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20),
    borders: [...borders.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10),
    gradients,
    gradientText,
    shadows,
    accentArea: accentLike,
  };
}
