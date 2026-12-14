// Renders the JSON node tree to HTML/CSS (flexbox). Pure string output, works in Node and the browser.
import { icons as lucideIcons } from 'lucide';
import { components, expandRef, resolveValue } from './doc.js';

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const JUSTIFY = { start: 'flex-start', center: 'center', end: 'flex-end', space_between: 'space-between', space_around: 'space-around', space_evenly: 'space-evenly' };
const ALIGN = { start: 'flex-start', center: 'center', end: 'flex-end', stretch: 'stretch', baseline: 'baseline' };

export function pascal(name) {
  return String(name)
    .replace(/(^|[-_\s]+)([a-z0-9])/gi, (_, __, c) => c.toUpperCase())
    .replace(/[^a-z0-9]/gi, '');
}

export function iconSvg(name, size = 24, color = 'currentColor', strokeWidth = 2) {
  const node = lucideIcons[pascal(name)];
  const body = node
    ? node.map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${esc(v)}"`).join(' ')}/>`).join('')
    : `<rect x="3" y="3" width="18" height="18" rx="3" stroke-dasharray="3 3"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${esc(color)}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
}

// Vector node -> inline SVG that fills its box. Fills/strokes may be colors, $variables or gradients.
export function pathSvg(node, R) {
  const w = typeof node.width === 'number' ? node.width : 24;
  const h = typeof node.height === 'number' ? node.height : 24;
  const vb = node.viewBox ? String(node.viewBox).trim() : `0 0 ${w} ${h}`;
  const list = node.paths || [{ d: node.d, fill: node.fill, stroke: node.stroke, strokeWidth: node.strokeWidth, fillRule: node.fillRule }];
  const uid = String(node.id || 'p').replace(/[^a-z0-9_-]/gi, '');
  const defs = [];
  const paint = (v, key) => {
    if (v === undefined || v === null) return null;
    if (typeof v === 'object' && v.type === 'gradient') {
      const id = `mpg-${uid}-${key}`;
      const stops = (v.stops || []).map((st) => `<stop offset="${Math.round((st.position ?? 0) * 100)}%" stop-color="${esc(R(st.color))}"/>`).join('');
      if (v.kind === 'radial') defs.push(`<radialGradient id="${id}">${stops}</radialGradient>`);
      else {
        // CSS-style angle (0 = up, 90 = right, 180 = down) on the unit box
        const a = (((v.angle ?? 180) - 90) * Math.PI) / 180;
        const dx = Math.cos(a) / 2, dy = Math.sin(a) / 2;
        const f = (n) => Math.round(n * 1000) / 1000;
        defs.push(`<linearGradient id="${id}" x1="${f(0.5 - dx)}" y1="${f(0.5 - dy)}" x2="${f(0.5 + dx)}" y2="${f(0.5 + dy)}">${stops}</linearGradient>`);
      }
      return `url(#${id})`;
    }
    return esc(R(v));
  };
  const body = list
    .map((q, i) => {
      const fill = paint(q.fill === undefined && q.stroke === undefined ? '#111' : q.fill, `${i}f`) || 'none';
      const stroke = paint(q.stroke && typeof q.stroke === 'object' && q.stroke.type !== 'gradient' ? q.stroke.color : q.stroke, `${i}s`);
      const sw = q.strokeWidth ?? (q.stroke && typeof q.stroke === 'object' ? q.stroke.thickness : undefined) ?? 1;
      const a = [`d="${esc(q.d)}"`, `fill="${fill}"`];
      if (stroke) a.push(`stroke="${stroke}"`, `stroke-width="${sw}"`, 'stroke-linecap="round"', 'stroke-linejoin="round"');
      if (q.opacity !== undefined) a.push(`opacity="${Number(q.opacity)}"`);
      if (q.fillRule === 'evenodd') a.push('fill-rule="evenodd"');
      return `<path ${a.join(' ')}/>`;
    })
    .join('');
  const par = node.fit === 'stretch' ? 'none' : 'xMidYMid meet';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="${esc(vb)}" preserveAspectRatio="${par}" style="display:block;overflow:visible">${defs.length ? `<defs>${defs.join('')}</defs>` : ''}${body}</svg>`;
}

export function hasIcon(name) {
  return !!lucideIcons[pascal(name)];
}

function px(v) {
  return typeof v === 'number' ? `${v}px` : v;
}

function padding(p) {
  if (p === undefined || p === null) return null;
  if (typeof p === 'number') return `${p}px`;
  if (Array.isArray(p)) return p.map(px).join(' ');
  if (typeof p === 'object') return [p.top || 0, p.right || 0, p.bottom || 0, p.left || 0].map(px).join(' ');
  return p;
}

function isFill(v) {
  return typeof v === 'string' && v.startsWith('fill_container');
}

// Turn a fill (color | gradient | image | array) into CSS background layers.
function background(fill, R) {
  if (fill === undefined || fill === null) return null;
  const fills = Array.isArray(fill) ? fill : [fill];
  const layers = [];
  let color = null;
  for (const f of fills) {
    if (typeof f === 'string') {
      const c = R(f);
      // a solid color under other layers becomes background-color; on top it is a flat layer
      if (fills.length === 1) color = c;
      else layers.push(`linear-gradient(${c},${c})`);
    } else if (f && f.type === 'gradient') {
      const stops = (f.stops || []).map((s) => `${R(s.color)}${s.position !== undefined ? ` ${Math.round(s.position * 100)}%` : ''}`).join(', ');
      if (f.kind === 'radial') layers.push(`radial-gradient(${f.shape || 'circle at center'}, ${stops})`);
      else layers.push(`linear-gradient(${f.angle ?? 180}deg, ${stops})`);
    } else if (f && f.type === 'image') {
      layers.push(`url("${String(f.url).replace(/"/g, '%22')}")`);
    }
  }
  if (!layers.length) return { 'background-color': color };
  const imgs = fills.filter((f) => f && f.type === 'image');
  const size = fills
    .filter((f) => typeof f !== 'string' || fills.length > 1)
    .map((f) => (f.type === 'image' ? (f.mode === 'fit' ? 'contain' : f.mode === 'tile' ? 'auto' : 'cover') : 'auto'));
  const out = {
    'background-image': layers.reverse().join(', '),
    'background-size': size.reverse().join(', '),
    'background-position': 'center',
    'background-repeat': imgs.some((i) => i.mode === 'tile') ? 'repeat' : 'no-repeat',
  };
  if (color) out['background-color'] = color;
  return out;
}

function shadows(sh, R) {
  if (!sh) return null;
  const arr = Array.isArray(sh) ? sh : [sh];
  return arr
    .map((s) => `${s.inset ? 'inset ' : ''}${s.x || 0}px ${s.y || 0}px ${s.blur || 0}px ${s.spread || 0}px ${R(s.color || 'rgba(0,0,0,0.12)')}`)
    .join(', ');
}

function sizeCss(st, axis, v, parentLayout) {
  const main = parentLayout === 'horizontal' ? 'width' : parentLayout === 'vertical' ? 'height' : null;
  if (typeof v === 'number') {
    st[axis] = `${v}px`;
    if (axis === main) st['flex-shrink'] = '0';
    return;
  }
  if (isFill(v)) {
    if (!main) st[axis] = '100%';
    else if (axis === main) {
      st.flex = '1 1 0px';
      st[`min-${axis}`] = '0';
    } else st['align-self'] = 'stretch';
  }
}

/**
 * Compute how one node renders: element tag, attributes, inline style, leaf content and child layout.
 * Shared by the string renderer (export, headless measurement) and the incremental DOM renderer (canvas),
 * so the canvas and the exports can never disagree.
 * ctx: { doc, theme, comps, fonts:Map<family,Set<weight>>, warnings:[], mode:'canvas'|'export'|'tailwind' }
 * Returns null for hidden nodes. For instances (ref) the expanded node is returned as spec.node.
 */
export function nodeSpec(node, ctx, parentLayout, isTop) {
  if (node.visible === false || node.enabled === false) return null;
  if (node.type === 'ref') {
    const ex = expandRef(ctx.doc, node, ctx.comps);
    if (!ex) {
      ctx.warnings.push(`${node.id}: komponen "${node.ref}" tidak ditemukan`);
      return null;
    }
    return nodeSpec(ex, ctx, parentLayout, isTop);
  }
  const theme = node.theme || ctx.theme;
  const sub = theme !== ctx.theme ? { ...ctx, theme } : ctx;
  const R = (v) => {
    const r = resolveValue(ctx.doc, v, theme);
    if (typeof r === 'string' && r.startsWith('$')) {
      ctx.warnings.push(`${node.id}: variabel ${r} tidak ada`);
      return 'transparent';
    }
    return r;
  };
  const absolute = isTop || parentLayout === 'none' || (node.position === 'absolute' && parentLayout);
  const st = { 'box-sizing': 'border-box' };
  if (absolute) {
    st.position = 'absolute';
    st.left = `${node.x || 0}px`;
    st.top = `${node.y || 0}px`;
  } else st.position = 'relative';
  if (node.opacity !== undefined) st.opacity = String(node.opacity);
  if (node.rotation) st.transform = `rotate(${node.rotation}deg)`;
  // entrance animation: exported HTML only (the canvas shows the final state)
  if (node.animate && ctx.mode !== 'canvas') {
    const a = node.animate;
    st.animation = `mp-${a.type === 'fade' ? 'fade' : 'rise'} ${a.duration || 600}ms cubic-bezier(0.22,1,0.36,1) ${a.delay || 0}ms both`;
  }

  const attrs = ctx.mode === 'export' || ctx.mode === 'tailwind' ? {} : { 'data-id': node.id, 'data-type': node.type };
  if (node.name && attrs['data-id']) attrs['data-name'] = node.name;
  // product visuals / mockups: measured as one picture by the critique (like a screenshot on a real page)
  if (node.illustration && attrs['data-id']) attrs['data-illus'] = '1';
  const spec = { node, tag: 'div', attrs, st, ctx: sub, layout: null, html: null, text: null, children: null };

  if (node.type === 'icon') {
    const size = node.size || node.width || 24;
    Object.assign(st, { width: `${size}px`, height: `${size}px`, 'flex-shrink': '0', display: 'block' });
    if (!hasIcon(node.name)) ctx.warnings.push(`${node.id}: ikon Lucide "${node.name}" tidak ada`);
    spec.html = iconSvg(node.name, size, R(node.color || node.fill || 'currentColor'), node.strokeWidth || 2);
    return spec;
  }

  const flowParent = absolute ? null : parentLayout;
  sizeCss(st, 'width', node.width, flowParent);
  sizeCss(st, 'height', node.height, flowParent);
  if (node.minWidth) st['min-width'] = px(node.minWidth);
  if (node.maxWidth) st['max-width'] = px(node.maxWidth);
  if (node.minHeight) st['min-height'] = px(node.minHeight);
  if (node.maxHeight) st['max-height'] = px(node.maxHeight);

  if (node.cornerRadius !== undefined) {
    st['border-radius'] = Array.isArray(node.cornerRadius) ? node.cornerRadius.map((v) => px(R(v))).join(' ') : px(R(node.cornerRadius));
  }
  if (node.stroke && node.type !== 'path') {
    const s = node.stroke;
    const c = R(s.color || s.fill || '#000');
    const t = s.thickness ?? 1;
    if (typeof t === 'object') {
      for (const side of ['top', 'right', 'bottom', 'left']) if (t[side]) st[`border-${side}`] = `${t[side]}px ${s.style || 'solid'} ${c}`;
    } else st.border = `${t}px ${s.style || 'solid'} ${c}`;
  }
  const filters = [];
  if (node.layerBlur) filters.push(`blur(${node.layerBlur}px)`);
  if (node.type === 'path') {
    // a vector's shadow follows its outline, not its bounding box
    const arr = node.shadow ? (Array.isArray(node.shadow) ? node.shadow : [node.shadow]) : [];
    for (const s of arr) filters.push(`drop-shadow(${s.x || 0}px ${s.y || 0}px ${s.blur || 0}px ${R(s.color || 'rgba(0,0,0,0.12)')})`);
  } else {
    const sh = shadows(node.shadow || node.effect, R);
    if (sh) st['box-shadow'] = sh;
  }
  if (filters.length) st.filter = filters.join(' ');
  if (node.blur) st['backdrop-filter'] = `blur(${node.blur}px)`;

  if (node.type === 'path') {
    Object.assign(st, { 'flex-shrink': '0', display: 'block' });
    spec.html = pathSvg(node, R);
    return spec;
  }

  if (node.type === 'text') {
    const family = R(node.fontFamily || 'Inter');
    const weight = String(R(node.fontWeight || 400));
    if (!ctx.fonts.has(family)) ctx.fonts.set(family, new Set());
    ctx.fonts.get(family).add(weight + (node.fontStyle === 'italic' ? 'i' : ''));
    const fixed = node.textGrowth === 'fixed-width' || node.textGrowth === 'fixed-width-height' || isFill(node.width) || typeof node.width === 'number';
    Object.assign(st, {
      margin: '0',
      'font-family': `'${family}', system-ui, sans-serif`,
      'font-size': `${R(node.fontSize || 16)}px`,
      'font-weight': weight,
      'line-height': String(node.lineHeight || 1.4),
      color: R(node.fill || node.color || '#111'),
      'white-space': fixed ? 'pre-wrap' : 'pre',
    });
    if (fixed) st['text-wrap'] = node.textWrap || (R(node.fontSize) >= 28 ? 'balance' : 'pretty');
    if (node.textGrowth === 'auto' || (!fixed && node.width === undefined)) delete st.width;
    if (node.letterSpacing !== undefined) st['letter-spacing'] = px(node.letterSpacing);
    if (node.textAlign) st['text-align'] = node.textAlign;
    if (node.fontStyle) st['font-style'] = node.fontStyle;
    if (node.textDecoration) st['text-decoration'] = node.textDecoration;
    if (node.textCase === 'upper') st['text-transform'] = 'uppercase';
    if (node.fontVariantNumeric) st['font-variant-numeric'] = node.fontVariantNumeric;
    if (node.maxLines) {
      Object.assign(st, { display: '-webkit-box', '-webkit-line-clamp': String(node.maxLines), '-webkit-box-orient': 'vertical', overflow: 'hidden' });
    }
    const bg = background(node.background, R);
    if (bg) Object.assign(st, bg);
    spec.tag = 'p';
    spec.text = node.content;
    return spec;
  }

  // frame / image
  const fill = node.type === 'image' ? { type: 'image', url: node.url, mode: node.mode } : node.fill;
  const bg = background(fill, R);
  if (bg) Object.assign(st, bg);
  const layout = node.layout || (node.type === 'image' ? 'none' : 'vertical');
  if (layout !== 'none') {
    st.display = 'flex';
    st['flex-direction'] = layout === 'horizontal' ? 'row' : 'column';
    if (node.wrap) st['flex-wrap'] = 'wrap';
    if (node.gap !== undefined) st.gap = Array.isArray(node.gap) ? node.gap.map((v) => px(R(v))).join(' ') : px(R(node.gap));
    st['justify-content'] = JUSTIFY[node.justifyContent] || 'flex-start';
    st['align-items'] = ALIGN[node.alignItems] || 'flex-start';
  }
  const pad = padding(Array.isArray(node.padding) ? node.padding.map(R) : R(node.padding));
  if (pad) st.padding = pad;
  const clip = node.clip ?? (isTop ? true : false);
  if (clip) {
    st.overflow = 'hidden';
    if (attrs['data-id']) attrs['data-clip'] = '1';
  }
  if (isTop && ctx.mode === 'export') {
    st.position = 'relative';
    delete st.left;
    delete st.top;
  }
  spec.layout = layout;
  spec.children = node.children || [];
  return spec;
}

function renderNode(node, ctx, parentLayout, isTop) {
  const spec = nodeSpec(node, ctx, parentLayout, isTop);
  if (!spec) return '';
  let inner = '';
  if (spec.html != null) inner = spec.html;
  else if (spec.text != null) inner = esc(spec.text);
  else if (spec.children) inner = spec.children.map((c) => renderNode(c, spec.ctx, spec.layout, false)).join('');
  return el(spec.tag, spec.attrs, spec.st, inner, ctx);
}

function el(tag, attrs, st, inner, ctx) {
  if (ctx.mode === 'tailwind') {
    const cls = toTailwind(st);
    return `<${tag} class="${esc(cls)}">${inner}</${tag}>`;
  }
  const a = Object.entries(attrs)
    .map(([k, v]) => ` ${k}="${esc(v)}"`)
    .join('');
  const s = Object.entries(st)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${k}:${v}`)
    .join(';');
  return `<${tag}${a} style="${esc(s)}">${inner}</${tag}>`;
}

export function makeCtx(doc, opts = {}) {
  return { doc, theme: opts.theme || 'light', comps: opts.comps || components(doc), fonts: new Map(), warnings: [], mode: opts.mode || 'canvas' };
}

/** CSS text for a style object (used by the DOM renderer). */
export function styleText(st) {
  let out = '';
  for (const k in st) {
    const v = st[k];
    if (v === undefined || v === null || v === '') continue;
    out += `${k}:${v};`;
  }
  return out;
}

export function renderTop(doc, node, ctx) {
  return renderNode(node, ctx, null, true);
}

export function renderSubtree(doc, node, ctx, asTop = true) {
  return renderNode(node, ctx, null, asTop);
}

// weight ranges of families whose range is narrower than 100–900 (kept in step with server/design/looks.js)
export const FONT_WEIGHT_RANGE = { 'Instrument Serif': [400, 400], 'DM Serif Text': [400, 400], 'DM Serif Display': [400, 400], 'Archivo Black': [400, 400], 'Space Grotesk': [300, 700], 'Instrument Sans': [400, 700], 'Familjen Grotesk': [400, 700], 'Schibsted Grotesk': [400, 900], 'Bricolage Grotesque': [200, 800], 'IBM Plex Sans': [100, 700], 'IBM Plex Mono': [100, 700], 'Syne': [400, 800], 'Sora': [100, 800], 'Manrope': [200, 800], 'Plus Jakarta Sans': [200, 800], 'Newsreader': [200, 800], 'JetBrains Mono': [100, 800], 'Bodoni Moda': [400, 900], 'Unbounded': [200, 900] };

export function fontLinks(fonts) {
  const links = [];
  for (const [family, weights] of fonts) {
    const ws = [...weights].map((w) => w.replace('i', '')).filter(Boolean);
    // request only weights the family has (Google Fonts rejects the whole family for one missing weight)
    const r = FONT_WEIGHT_RANGE[family];
    const uniq = [...new Set(ws.map(Number).map((w) => (r ? Math.max(r[0], Math.min(r[1], w)) : w)))].sort((a, b) => a - b);
    const url = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, '+')}:wght@${uniq.join(';')}&display=swap`;
    links.push(url);
  }
  return links;
}

export const BASE_CSS = `*,*::before,*::after{box-sizing:border-box}p{margin:0}`;
export const MOTION_CSS = `@keyframes mp-rise{from{opacity:0;transform:translateY(28px)}to{opacity:1;transform:none}}@keyframes mp-fade{from{opacity:0}to{opacity:1}}@media (prefers-reduced-motion: reduce){*{animation:none!important}}`;

// Full standalone HTML for a set of top-level nodes.
export function standaloneHtml(doc, nodes, { mode = 'export', theme = 'light', title = 'Mini Pen export', baseUrl = '' } = {}) {
  const ctx = makeCtx(doc, { mode, theme });
  const body = nodes
    .map((n) => {
      const h = renderNode(n, ctx, null, true);
      return h;
    })
    .join('\n');
  const links = fontLinks(ctx.fonts)
    .map((u) => `<link rel="stylesheet" href="${u}">`)
    .join('\n');
  const tw = mode === 'tailwind' ? '<script src="https://cdn.tailwindcss.com"></script>' : '';
  const fixed = baseUrl ? body.replace(/url\(&quot;\/assets\//g, `url(&quot;${baseUrl}/assets/`).replace(/url\("\/assets\//g, `url("${baseUrl}/assets/`) : body;
  return `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
${links}
${tw}
<style>${BASE_CSS}${MOTION_CSS}body{margin:0}</style>
</head>
<body>
${fixed}
</body>
</html>`;
}

// ---------- tailwind conversion ----------
const arb = (v) => String(v).trim().replace(/\s+/g, '_');
const TW_DIRECT = {
  'display:flex': 'flex',
  'flex-direction:row': 'flex-row',
  'flex-direction:column': 'flex-col',
  'flex-wrap:wrap': 'flex-wrap',
  'justify-content:flex-start': 'justify-start',
  'justify-content:center': 'justify-center',
  'justify-content:flex-end': 'justify-end',
  'justify-content:space-between': 'justify-between',
  'justify-content:space-around': 'justify-around',
  'justify-content:space-evenly': 'justify-evenly',
  'align-items:flex-start': 'items-start',
  'align-items:center': 'items-center',
  'align-items:flex-end': 'items-end',
  'align-items:stretch': 'items-stretch',
  'align-items:baseline': 'items-baseline',
  'align-self:stretch': 'self-stretch',
  'position:relative': 'relative',
  'position:absolute': 'absolute',
  'overflow:hidden': 'overflow-hidden',
  'flex-shrink:0': 'shrink-0',
  'flex:1 1 0px': 'flex-1',
  'min-width:0': 'min-w-0',
  'min-height:0': 'min-h-0',
  'white-space:pre': 'whitespace-pre',
  'white-space:pre-wrap': 'whitespace-pre-wrap',
  'text-align:center': 'text-center',
  'text-align:left': 'text-left',
  'text-align:right': 'text-right',
  'text-wrap:balance': 'text-balance',
  'text-wrap:pretty': 'text-pretty',
  'text-transform:uppercase': 'uppercase',
  'font-style:italic': 'italic',
  'display:block': 'block',
  'background-repeat:no-repeat': 'bg-no-repeat',
  'background-position:center': 'bg-center',
  'background-size:cover': 'bg-cover',
  'background-size:contain': 'bg-contain',
  'margin:0': 'm-0',
};
const TW_PREFIX = {
  width: 'w', height: 'h', 'min-width': 'min-w', 'max-width': 'max-w', gap: 'gap', padding: 'p', left: 'left', top: 'top',
  'border-radius': 'rounded', 'font-size': 'text', 'font-weight': 'font', 'line-height': 'leading', 'letter-spacing': 'tracking',
  color: 'text', 'background-color': 'bg', opacity: 'opacity', 'box-shadow': 'shadow', 'background-image': 'bg', 'font-family': 'font',
};
function toTailwind(st) {
  const out = [];
  for (const [k, v] of Object.entries(st)) {
    if (v === undefined || v === null || v === '' || k === 'box-sizing') continue;
    const key = `${k}:${v}`;
    if (TW_DIRECT[key]) out.push(TW_DIRECT[key]);
    else if (k === 'color' || k === 'background-color') out.push(`${TW_PREFIX[k]}-[color:${arb(v)}]`);
    else if (k === 'font-size') out.push(`text-[length:${arb(v)}]`);
    else if (k === 'font-family') out.push(`[font-family:${arb(v.replace(/'/g, '"'))}]`);
    else if (k === 'background-image') out.push(`[background-image:${arb(v)}]`);
    else if (TW_PREFIX[k]) out.push(`${TW_PREFIX[k]}-[${arb(v)}]`);
    else out.push(`[${k}:${arb(v)}]`);
  }
  return out.join(' ');
}
