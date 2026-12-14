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
  const boxEls = [];
  const textEls = [];
  const all = root.querySelectorAll('*');
  let gradients = 0;
  let gradientText = 0;
  let shadows = 0;
  const illusTexts = [];
  const glows = [];
  const areaByBg = new Map();
  const borders = new Map();
  let accentLike = 0;
  for (const el of all) {
    const tag = el.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'svg' || tag === 'path' || tag === 'HEAD') continue;
    if (el instanceof SVGElement) continue;
    // inside a product visual (Mini Pen `illustration`): the visual counts as one picture, its insides are not page UI
    const il = el.parentElement && el.parentElement.closest('[data-illus]');
    if (il && root.contains(il)) {
      // polish: legibility of the text inside product visuals is still measured (a picture of UI with 9px text reads as cramped)
      if (illusTexts.length < 600 && el.childNodes.length) {
        let own = '';
        for (const n of el.childNodes) if (n.nodeType === 3) own += n.textContent;
        own = own.trim();
        if (own) {
          const cs0 = getComputedStyle(el);
          const r0 = el.getBoundingClientRect();
          if (r0.width > 0 && r0.height > 0 && cs0.visibility !== 'hidden' && cs0.display !== 'none') illusTexts.push({ illus: nodeIdOf(il), id: nodeIdOf(el), size: parseFloat(cs0.fontSize), len: own.length });
        }
      }
      continue;
    }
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
    if (cs.boxShadow && cs.boxShadow !== 'none') {
      shadows++;
      // a glow: a coloured (not grey/black) shadow with a real blur, i.e. a lit object rather than a drop shadow
      for (const sh of cs.boxShadow.split(/,(?![^(]*\))/)) {
        const col = parseColor((sh.match(/(rgba?\([^)]*\)|oklch\([^)]*\)|oklab\([^)]*\)|color\([^)]*\)|#[0-9a-f]{3,8})/i) || [])[1]);
        const nums = sh.replace(/(rgba?|oklch|oklab|color)\([^)]*\)/gi, '').match(/-?[\d.]+px/g) || [];
        const blur = parseFloat(nums[2] || '0');
        if (col && col.a > 0.15 && blur >= 12 && Math.max(col.r, col.g, col.b) - Math.min(col.r, col.g, col.b) > 50 && r.width >= 40 && r.height >= 24) {
          glows.push(nodeIdOf(el));
          break;
        }
      }
    }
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
      textEls.push(el);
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
      boxEls.push(el);
      boxes.push({ id, x, y, w, h, radius, bg: bg && bg.a > 0.05 ? hex(bg) : null, border: hasBorder ? bw : null, shadow: cs.boxShadow !== 'none', pad: [parseFloat(cs.paddingTop) || 0, parseFloat(cs.paddingRight) || 0, parseFloat(cs.paddingBottom) || 0, parseFloat(cs.paddingLeft) || 0] });
    }
    // layout containers: flex/grid gaps and paddings
    if ((cs.display.includes('flex') || cs.display.includes('grid')) && el.children.length >= 2) {
      const gap = parseFloat(cs.columnGap) || parseFloat(cs.rowGap) || parseFloat(cs.gap) || 0;
      containers.push({ id, x, y, w, h, dir: cs.display.includes('grid') ? 'grid' : cs.flexDirection, gap, pad: [parseFloat(cs.paddingTop) || 0, parseFloat(cs.paddingRight) || 0, parseFloat(cs.paddingBottom) || 0, parseFloat(cs.paddingLeft) || 0], n: el.children.length, cols: cs.display.includes('grid') ? cs.gridTemplateColumns.split(' ').length : 0 });
    }
  }
  // ---- structure: how the screen is arranged (nav placement, panels in rows/columns, what each panel is, order,
  // density, recurring patterns). Same schema the vision model returns for screenshot references (server/design/structure.js).
  const STRUCTURE = () => {
    const pageH = Math.min(maxY, Math.round(root.scrollHeight || rootRect.height));
    const vh = Math.min(pageH, 1100);
    const relRect = (el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left + window.scrollX - ox, y: r.top + window.scrollY - oy, w: r.width, h: r.height };
    };
    const inside = (a, b, tol = 2) => a.x >= b.x - tol && a.y >= b.y - tol && a.x + a.w <= b.x + b.w + tol && a.y + a.h <= b.y + b.h + tol;
    const centerIn = (t, b) => t.x + t.w / 2 >= b.x && t.x + t.w / 2 <= b.x + b.w && t.y + t.h / 2 >= b.y && t.y + t.h / 2 <= b.y + b.h;
    const nameOf = (el) => ((el && (el.getAttribute('data-name') || el.getAttribute('aria-label') || el.id || (typeof el.className === 'string' ? el.className : ''))) || '').toLowerCase();
    const sem = [...root.querySelectorAll('nav, aside, header, [role=navigation], [role=banner], table, [role=table], [role=grid], svg, canvas, img, video, input, select, textarea, [role=tab], [role=tablist], [data-illus], [aria-busy=true]')]
      .map((el) => ({ el, tag: el.tagName.toLowerCase(), role: el.getAttribute('role') || '', r: relRect(el) }))
      .filter((o) => o.r.w >= 1 && o.r.h >= 1 && o.r.y < maxY);
    const cands = boxes.map((b, i) => ({ r: { x: b.x, y: b.y, w: b.w, h: b.h }, el: boxEls[i], bg: b.bg, border: b.border }))
      .concat(sem.filter((o) => /^(nav|aside|header)$/.test(o.tag) || /navigation|banner/.test(o.role)).map((o) => ({ r: o.r, el: o.el })));
    const textsIn = (r) => texts.filter((t) => centerIn(t, r));
    // navigation: a tall narrow column on the left edge, and/or a full-width bar at the top
    let sidebar = null;
    for (const c of cands) {
      const r = c.r;
      if (r.x > Math.max(8, pageW * 0.02) || r.w < 48 || r.w > Math.min(360, pageW * 0.3) || r.h < vh * 0.6 || r.y > 90) continue;
      const n = textsIn(r).length + sem.filter((o) => (o.tag === 'svg' || o.tag === 'img') && centerIn(o.r, r)).length;
      if (n >= 4 && (!sidebar || r.h * r.w > sidebar.h * sidebar.w)) sidebar = r;
    }
    const x0 = sidebar ? sidebar.x + sidebar.w : 0;
    let topbar = null;
    for (const c of cands) {
      const r = c.r;
      if (r.y > 12 || r.h < 36 || r.h > 120 || r.w < (pageW - x0) * 0.6 || r.x + r.w < pageW * 0.7) continue;
      if (sidebar && inside(r, sidebar)) continue;
      const n = textsIn(r).length + sem.filter((o) => /input|svg|img/.test(o.tag) && centerIn(o.r, r)).length;
      if (n >= 2 && (!topbar || r.h < topbar.h)) topbar = r;
    }
    const nav = sidebar && topbar ? 'sidebar+topbar' : sidebar ? 'sidebar' : topbar ? 'topbar' : 'none';
    const main = { x: x0, y: topbar ? topbar.y + topbar.h : 0, w: pageW - x0, h: 0 };
    main.h = pageH - main.y;
    const mainArea = Math.max(1, main.w * Math.min(main.h, Math.max(vh, 900)));
    // panels: top-level visual containers in the main area
    const inMain = (r) => centerIn(r, main) && !(sidebar && inside(r, sidebar)) && !(topbar && inside(r, topbar));
    // rows of a table/list drawn as bordered strips are not panels: 3+ boxes with the same x and width,
    // similar height, stacked with small gaps; their common container stands in for them
    const rowLike = new Set();
    const groups = new Map();
    cands.forEach((c, i) => {
      if (!c.el || c.r.h > 140) return;
      const k = Math.round(c.r.x / 6) + ':' + Math.round(c.r.w / 6);
      groups.set(k, [...(groups.get(k) || []), i]);
    });
    const rowContainers = [];
    for (const idx of groups.values()) {
      const g = idx.map((i) => cands[i]).sort((a, b) => a.r.y - b.r.y);
      let run = [g[0]];
      const flush = () => {
        if (run.length >= 3) {
          for (const c of run) rowLike.add(c);
          let anc = run[0].el.parentElement;
          while (anc && anc !== root && !run.every((c) => anc.contains(c.el))) anc = anc.parentElement;
          if (anc && anc !== root) rowContainers.push({ r: relRect(anc), el: anc });
        }
      };
      for (let j = 1; j < g.length; j++) {
        const a = run[run.length - 1], b = g[j];
        if (b.r.y - (a.r.y + a.r.h) <= 20 && b.r.y >= a.r.y + a.r.h - 2 && Math.abs(b.r.h - a.r.h) <= Math.max(a.r.h, b.r.h) * 0.45) run.push(b);
        else {
          flush();
          run = [b];
        }
      }
      flush();
    }
    // titled sections without a box (flat layouts): from each section heading, climb to the largest
    // ancestor that holds no other section heading
    const headEls = [];
    texts.forEach((t, i) => {
      if (!inMain(t) || t.len > 48 || t.lines > 1 || t.size >= 44) return;
      // section titles, not sub-headings inside a panel ("Kunjungan terakhir" 15px stays inside its panel)
      if (!((t.size >= 17 && t.weight >= 600) || t.size >= 20)) return;
      if (/^(rp\s?)?[\d+\-−–]/i.test(t.text)) return; // KPI values, not titles
      if (t.text.replace(/[^\p{L}]/gu, '').length < 3) return; // avatar initials, icons
      headEls.push(textEls[i]);
    });
    const sections2 = [];
    for (const h of headEls) {
      let el = h;
      while (el.parentElement && el.parentElement !== root && root.contains(el.parentElement)) {
        const par = el.parentElement;
        const pr = relRect(par);
        if (!inMain(pr) || headEls.some((o) => o !== h && par.contains(o))) break;
        if (pr.w >= main.w * 0.98 && pr.h >= Math.min(main.h, vh) * 0.9) break;
        el = par;
      }
      const r = relRect(el);
      if (r.w >= 160 && r.h >= 80 && textsIn(r).length >= 4) sections2.push({ r, el, titled: true });
    }
    let panels = cands.filter((c) => !rowLike.has(c)).concat(rowContainers, sections2).filter((c) => {
      const r = c.r;
      if (r.w < 96 || r.h < 52) return false;
      if (!inMain(r)) return false;
      if (r.w >= main.w * 0.9 && r.h >= Math.min(main.h, vh) * 0.75) return false; // the page/main wrapper itself
      return true;
    });
    panels = panels.filter((p, i) => !panels.some((q, j) => q !== p && inside(p.r, q.r) && (q.r.w * q.r.h > p.r.w * p.r.h + 4 || (j < i && Math.abs(q.r.w * q.r.h - p.r.w * p.r.h) <= 4))));
    panels.sort((a, b) => a.r.y - b.r.y || a.r.x - b.r.x);
    const timeRe = /\b([01]?\d|2[0-3])[:.][0-5]\d\b/;
    const dayRe = /^(sen|sel|rab|kam|jum|sab|min|senin|selasa|rabu|kamis|jumat|sabtu|minggu|mon|tue|wed|thu|fri|sat|sun)[.,]?$/i;
    const classify = (p) => {
      const r = p.r;
      const T = textsIn(r);
      const nm = nameOf(p.el);
      const has = (re) => sem.some((o) => re.test(o.tag) && centerIn(o.r, r));
      const bigSvg = sem.some((o) => (o.tag === 'svg' || o.tag === 'canvas') && centerIn(o.r, r) && o.r.w >= Math.min(160, r.w * 0.5) && o.r.h >= 60);
      const media = sem.filter((o) => (o.tag === 'img' || o.tag === 'video' || o.el.hasAttribute('data-illus')) && centerIn(o.r, r)).reduce((s, o) => s + o.r.w * o.r.h, 0);
      // rows of texts (y bands)
      const bands = [];
      for (const t of T.slice().sort((a, b) => a.y - b.y)) {
        const b = bands.find((x) => Math.abs(x.y - (t.y + t.h / 2)) < 8);
        if (b) b.n++;
        else bands.push({ y: t.y + t.h / 2, n: 1 });
      }
      const wideRows = bands.filter((b) => b.n >= 3).length;
      const rows = bands.length;
      const times = T.filter((t) => timeRe.test(t.text)).length;
      const days = T.filter((t) => dayRe.test(t.text)).length;
      const bigNums = T.filter((t) => t.size >= 20 && /\d/.test(t.text) && t.text.length <= 16).length;
      const bigNum = bigNums > 0;
      const btns = buttons.filter((b) => centerIn(b, r)).length;
      const rowsInside = [...rowLike].filter((c) => centerIn(c.r, r)).length;
      const kv = bands.filter((b) => b.n === 2).length;
      const top = T.slice().sort((a, b) => b.size - a.size)[0];
      const topNumeric = top && /^(rp\s?)?[\d+\-−–]/i.test(top.text);
      const timeAxis = bands.some((b) => T.filter((t) => Math.abs(t.y + t.h / 2 - b.y) < 8 && timeRe.test(t.text)).length >= 5);
      const inputs = sem.filter((o) => /input|select|textarea/.test(o.tag) && centerIn(o.r, r)).length;
      const inner = boxes.filter((b) => centerIn(b, r) && b.w < r.w * 0.9);
      const bottoms = new Map();
      for (const b of inner) if (b.w <= 64 && b.h >= 8) bottoms.set(Math.round((b.y + b.h) / 3), (bottoms.get(Math.round((b.y + b.h) / 3)) || 0) + 1);
      const bars = Math.max(0, ...bottoms.values());
      if (/calendar|kalender|jadwal|schedule|agenda|timeline/.test(nm)) return 'schedule';
      if (/chart|grafik|diagram|tren|trend|graph/.test(nm) || bigSvg || bars >= 5) return 'chart';
      if (r.h <= 220 && bigNums >= 2 && r.w >= main.w * 0.5) return 'kpi-row';
      if ((/kpi|stat\b|metric|metrik/.test(nm) && r.h <= 240) || (r.h <= 190 && bigNum && T.length <= 7) || (r.h <= 230 && bigNum && topNumeric && T.length <= 18)) return 'kpi';
      if (timeAxis) return 'schedule';
      if (/detail|terpilih|selected|profil|profile|inspector/.test(nm) || (btns >= 2 && rows >= 6 && r.w <= main.w * 0.45)) return 'detail';
      if (/table|tabel/.test(nm) || has(/^table$/) || sem.some((o) => /table|grid/.test(o.role) && centerIn(o.r, r)) || wideRows >= 4) return 'table';
      if (rowsInside >= 3) return 'list';
      // an entity's detail: its name is the biggest text but not the first one (that is the panel label)
      const first = T.slice().sort((a, b) => a.y - b.y || a.x - b.x)[0];
      if (r.w <= main.w * 0.45 && kv >= 3 && rows >= 5 && top && top.size >= 20 && !topNumeric && first !== top) return 'detail';
      if (days >= 5 || (times >= 6 && rows >= 6 && wideRows < 2 && T.filter((t) => timeRe.test(t.text) && Math.abs(t.x - T.find((u) => timeRe.test(u.text)).x) < 6).length >= 6)) return 'schedule';
      if (inputs >= 2 || /form/.test(nm)) return 'form';
      if (/list|daftar|antre|queue|feed|aktivitas|activity/.test(nm) || rows >= 4) return 'list';
      if (media >= r.w * r.h * 0.45) return 'media';
      return 'card';
    };
    // the page header (title + date + actions) right under the nav is not a content region
    panels = panels.filter((p) => {
      const T = textsIn(p.r);
      const big = Math.max(0, ...T.map((t) => t.size));
      return !(p.r.y <= main.y + 40 && p.r.h <= 200 && T.length <= 8 && big >= 22 && !boxes.some((b) => centerIn(b, p.r) && b.h >= 52 && b.w >= 96 && !buttons.some((x) => Math.abs(x.x - b.x) < 2 && Math.abs(x.y - b.y) < 2)) && !T.some((t) => t.size >= 20 && /^(rp\s?)?\d/i.test(t.text)));
    });
    const items = panels.slice(0, 60).map((p) => ({ kind: classify(p), name: nameOf(p.el).slice(0, 40), x: Math.round(p.r.x), y: Math.round(p.r.y), w: Math.round(p.r.w), h: Math.round(p.r.h) }));
    // rows: panels whose vertical spans overlap by half of the shorter one
    const rowsOut = [];
    for (const it of items) {
      const row = rowsOut.find((rw) => Math.min(rw.y + rw.h, it.y + it.h) - Math.max(rw.y, it.y) >= Math.min(rw.minH, it.h) * 0.5);
      if (row) {
        row.items.push(it);
        const b = Math.max(row.y + row.h, it.y + it.h);
        row.y = Math.min(row.y, it.y);
        row.h = b - row.y;
        row.minH = Math.min(row.minH, it.h);
      } else rowsOut.push({ y: it.y, h: it.h, minH: it.h, items: [it] });
    }
    rowsOut.sort((a, b) => a.y - b.y);
    const rows = rowsOut.map((rw) => {
      const its = rw.items.sort((a, b) => a.x - b.x);
      // panels stacked inside one column of the row count once
      const cols = [];
      for (const it of its) if (!cols.some((c) => Math.min(c.x + c.w, it.x + it.w) - Math.max(c.x, it.x) > Math.min(c.w, it.w) * 0.5)) cols.push(it);
      return { y: rw.y, kinds: its.map((i) => i.kind), cols: cols.length, widths: cols.map((c) => Math.round((c.w / main.w) * 100) / 100) };
    });
    // regions in reading order; a row of KPI tiles is one region
    const regions = [];
    for (const rw of rows) {
      const kinds = rw.kinds;
      if (kinds.filter((k) => k === 'kpi').length >= 2 && !kinds.includes('kpi-row')) {
        regions.push('kpi-row');
        for (const k of kinds) if (k !== 'kpi') regions.push(k);
      } else regions.push(...kinds);
    }
    const columns = Math.max(0, ...rows.map((r) => r.cols));
    const mainTexts = texts.filter((t) => centerIn(t, main) && t.y < main.y + Math.max(vh, 900));
    const perView = Math.round((mainTexts.length / mainArea) * 100000);
    const density = perView >= 9 ? 'high' : perView >= 4 ? 'medium' : 'low';
    // patterns
    const chipLike = boxes.filter((b) => b.h >= 14 && b.h <= 32 && b.w <= 180 && b.radius >= b.h / 2 - 3 && textsIn(b).length === 1 && textsIn(b)[0].text.length <= 22);
    const statusRe = /^(aktif|active|selesai|done|completed|menunggu|waiting|pending|batal|cancel+ed|lunas|paid|unpaid|belum|overdue|terlambat|draft|open|closed|baru|new|in progress|diproses|proses|terjadwal|scheduled|hadir|dirawat|rawat inap|sukses|success|gagal|failed|rendah|low|kritis|critical|habis|menipis|diperiksa|periksa|check-?in|checked in|perlu bayar|darurat|urgent|confirmed|terkonfirmasi|dibatalkan|no-?show)/i;
    const all = texts.map((t) => t.text);
    const patterns = [];
    const add = (k, ok) => ok && !patterns.includes(k) && patterns.push(k);
    add('table', regions.includes('table'));
    add('list', regions.includes('list'));
    add('cards', items.filter((i) => i.kind === 'card' || i.kind === 'media').length >= 3);
    add('chips', chipLike.length >= 2);
    // status badges are often small rounded rectangles rather than pills
    const badgeLike = boxes.filter((b) => b.h >= 14 && b.h <= 30 && b.w <= 180 && (b.bg || b.border) && textsIn(b).length >= 1 && textsIn(b).length <= 2 && textsIn(b).every((t) => t.text.length <= 22));
    add('status-chips', chipLike.concat(badgeLike).filter((b) => textsIn(b).some((t) => statusRe.test(t.text))).length >= 2);
    add('search', sem.some((o) => o.tag === 'input' && /search|cari/i.test((o.el.getAttribute('type') || '') + (o.el.getAttribute('placeholder') || '') + (o.el.getAttribute('aria-label') || ''))) || all.some((t) => /^(cari|search)\b/i.test(t) && t.length <= 40));
    add('filters', sem.some((o) => o.tag === 'select') || all.some((t) => /^(filter|filters|saring|urutkan|sort by|semua status|all status|semua|all)\b/i.test(t) && t.length <= 24) || boxEls.some((el) => /filter/.test(nameOf(el))));
    add('tabs', sem.some((o) => o.role === 'tab' || o.role === 'tablist') || boxEls.some((el) => /\btab/.test(nameOf(el))));
    add('pagination', all.some((t) => /(halaman \d|page \d|\d+\s*(dari|of)\s*\d+|sebelumnya|berikutnya|^prev(ious)?$|^next$)/i.test(t)));
    add('empty-state', all.some((t) => /(belum ada|tidak ada data|tidak ada hasil|no (data|results|items)|nothing (here|yet)|kosong)/i.test(t)));
    add('loading', sem.some((o) => o.el.getAttribute('aria-busy') === 'true') || boxEls.some((el) => /skeleton|loading|memuat/.test(nameOf(el))));
    add('avatars', boxes.filter((b) => b.w >= 20 && b.w <= 56 && Math.abs(b.w - b.h) <= 2 && b.radius >= b.w / 2 - 2).length >= 3);
    add('chart', regions.includes('chart'));
    // landing-type pages: kinds of the full-width sections, top to bottom
    const sectionKinds = sections.slice(0, 20).map((s, i) => {
      const r = { x: 0, y: s.y, w: pageW, h: s.h };
      const T = textsIn(r);
      const big = T.some((t) => t.size >= 36);
      const inner = items.filter((it) => centerIn(it, r));
      const imgs = sem.filter((o) => (o.tag === 'img' || o.tag === 'svg') && centerIn(o.r, r) && o.r.h <= 64).length;
      const cols = Math.max(0, ...rows.filter((rw) => rw.y >= s.y && rw.y < s.y + s.h).map((rw) => rw.cols));
      if (i === 0 && big) return 'hero';
      if (i === sections.length - 1 && T.length >= 8 && T.every((t) => t.size <= 16)) return 'footer';
      if (imgs >= 5 && T.length <= 6) return 'logos';
      if (cols >= 3) return 'grid-' + Math.min(cols, 4);
      if (cols === 2 || inner.some((it) => it.kind === 'media' && it.w < pageW * 0.65)) return 'split';
      if (s.h <= 520 && T.length <= 6) return 'cta';
      return 'text';
    });
    const screen = sidebar || ((nav === 'topbar' || nav === 'none') && density !== 'low' && regions.some((k) => /table|kpi-row|chart|schedule/.test(k))) ? 'app' : 'page';
    return { screen, nav, columns, panels: items.slice(0, 30), rows: rows.slice(0, 16).map(({ kinds, cols, widths }) => ({ kinds, cols, widths })), regions: regions.slice(0, 24), density, perView, patterns, sections: sectionKinds, navWidth: sidebar ? Math.round(sidebar.w) : 0, topbarHeight: topbar ? Math.round(topbar.h) : 0 };
  };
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
  let structure = null;
  try {
    structure = STRUCTURE();
  } catch (e) {
    structure = { error: String(e && e.message) };
  }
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
    glows: [...new Set(glows)].filter(Boolean).slice(0, 40),
    illusTexts,
    accentArea: accentLike,
    structure,
  };
}
