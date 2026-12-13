// Mini Pen's style archetypes: a vocabulary of visual directions (identity, composition, type, imagery,
// colour roles, depth) that Claude picks from before building, then adapts to the subject and the researched
// references. Written for Mini Pen; references and a brand always win over an archetype.
// Also the "goodies": ready-made backgrounds and textures as plain fills (no shaders in Mini Pen).

export const STYLES = [
  {
    name: 'Product In Use',
    identity: 'The working product is the hero: a believable screen caught mid-task, large, with the claim set tight beside it.',
    composition: 'First screen: short headline + one-line support + action, then a browser or device window at near full width showing a specific state (a selection, a half-finished result, a live value). Later sections zoom into parts of that same screen.',
    type: 'Confident grotesque for display (Bricolage Grotesque, Schibsted Grotesk, Hanken Grotesk), a calm reading sans (Instrument Sans, Inter Tight), mono only for real data.',
    imagery: 'Showcase() of a real design inside BrowserFrame/PhoneFrame; zoomed crops of the same design later; Photos() only for people using it.',
    color: 'Cool neutral ground (white or blue-grey), one action colour, one colour for the product\'s own voice (e.g. the AI or the research), status colours only in the product UI.',
    depth: 'Layered soft shadows under windows, hairline borders inside the UI, a faint dot grid on the working canvas.',
  },
  {
    name: 'Source → Result Lookbook',
    identity: 'Shows where something came from, what was done, and what came out, with notes pointing at the exact detail.',
    composition: 'Small source tiles converging on one large result; numbered references with leader lines and short handwritten-style notes; a before/after pair at the same scale later on the page.',
    type: 'Tall heavy display or a dense grotesque, functional sans for copy, a handwriting face (Caveat) for 3–6 word notes only.',
    imagery: 'Showcase({ref}) crops as sources, a Showcase({frame}) or Photos() result; the same subject reappears across sections.',
    color: 'White/cool grey ground, ink text, one colour for actions and selection, a second warm colour only for annotations and "where it came from".',
    depth: 'Mostly flat with soft lift on the result; dashed leader lines and selection boxes as the graphic language.',
  },
  {
    name: 'Modular Bento',
    identity: 'A varied grid of tiles, each tile proving one capability with a fragment of the real thing.',
    composition: 'Unequal tiles (2×1, 1×2, 1×1) in one grid; each holds a live fragment (a chart, a control, a photo, a number with its unit) and a two-line caption. Never all tiles the same size.',
    type: 'Rounded or neutral grotesque display, compact sans body, tabular figures in data.',
    imagery: 'UI fragments built natively, Showcase crops, one or two Photos tiles for the human side.',
    color: 'Light ground with tonal tile steps; each colour role maps to one capability and stays consistent.',
    depth: 'Soft tonal steps between tiles, gentle shadow only on the focal tile.',
  },
  {
    name: 'Dark Workspace Platform',
    identity: 'A credible product workspace glowing on an atmospheric dark ground.',
    composition: 'Centered short statement above a wide product window; a colour haze behind the window; logos and numbers in a quiet band; later sections alternate dark and one light band.',
    type: 'Tight grotesque display with negative tracking, neutral sans body, mono for code and IDs.',
    imagery: 'Showcase inside BrowserFrame, Goodie("haze") or Mesh behind it.',
    color: 'Deep blue-black or green-black (not pure black) ground, two or three luminous colours with jobs (action, AI, highlight). Avoid the near-black + one accent reflex: give colour real area in the haze and the product.',
    depth: 'Glow and haze around the focal object, hairlines at low contrast, glassy panels sparingly.',
  },
  {
    name: 'Color Block Stack',
    identity: 'Confident solid colour fields carry the identity; type is big and direct.',
    composition: 'Full-width bands of different solid colours, each band one idea with one strong visual; the closing call to action is its own saturated block.',
    type: 'Heavy geometric or grotesque display, friendly sans body.',
    imagery: 'Photos cut to clean crops inside the bands, product Showcase on contrasting fields.',
    color: '3–4 saturated colours, each assigned to a section role; text colour chosen per field for contrast.',
    depth: 'Flat; depth from overlap between bands and images.',
  },
  {
    name: 'Editorial Photo Story',
    identity: 'Authored photography sets the scene, then specific people, places and numbers tell the story.',
    composition: 'Large photograph opening with the headline on a calm area; alternating photo/text spreads at different scales; captions next to what they describe.',
    type: 'Expressive serif or high-contrast grotesque display, readable sans body.',
    imagery: 'Photos() as one coherent set (same light, similar palette), real names and places in captions.',
    color: 'Taken from the photographs: a ground that brings out their warmth or coolness, one action colour.',
    depth: 'Flat paper-like layout, no boxes around photos.',
  },
  {
    name: 'Blueprint Technical',
    identity: 'An exact technical surface: diagrams, measurements and drafting grids explain the idea before decoration.',
    composition: 'Construction diagram or annotated schematic as the hero; ruled sections; numbered specs aligned to a grid.',
    type: 'Grotesque display, mono for measurements and labels, readable sans for prose.',
    imagery: 'Native paths for diagrams, Goodie("line-grid"/"dot-grid") grounds, Showcase crops with dimension lines.',
    color: 'One ink colour on a pale or deep ground, one highlight colour for the measured thing.',
    depth: 'Hairlines only; no shadows.',
  },
  {
    name: 'Aurora Prompt',
    identity: 'An input or conversation surface floats in a shaped field of light.',
    composition: 'Large prompt/input box at the centre of the first screen with a real example typed in, results appearing below; colour field behind it fades into a calm reading surface.',
    type: 'Dense grotesque display, neutral sans body.',
    imagery: 'Mesh/Goodie("color-field") behind the input, Showcase results in cards.',
    color: 'A deliberate 3–4 colour field (not purple→blue), a white reading surface, one action colour.',
    depth: 'Soft glow around the input, glassy surface only on the input.',
  },
  {
    name: 'Device Cascade',
    identity: 'A centred statement meets a composed cascade of product surfaces at different sizes.',
    composition: 'Statement centred, below it 3–5 windows/phones overlapping in depth (back ones smaller, slightly faded); later sections pick one surface each and explain it.',
    type: 'Clean grotesque display, sans body.',
    imagery: 'Several Showcase images of different screens in BrowserFrame and PhoneFrame.',
    color: 'Light ground, colour comes from the product screens themselves; one action colour.',
    depth: 'Layered shadows by depth, subtle tilt (rotation 2–6°) only on back layers.',
  },
  {
    name: 'Swiss Precision',
    identity: 'Strict grid, decisive type and generous intervals; evidence and text share one grid.',
    composition: 'Asymmetric 12-column layout, big numerals and short statements, images aligned to columns, rules separating sections.',
    type: 'Neutral grotesque (Inter Tight, Hanken Grotesk) at big contrast between display and body.',
    imagery: 'Photos or Showcase crops cut exactly to column widths.',
    color: 'White ground, black ink, one strong signal colour used on few but large shapes.',
    depth: 'None; rules and space only.',
  },
  {
    name: 'Warm Precision',
    identity: 'A checkable claim meets its subject up close: tactile detail plus readable measurements.',
    composition: 'Close-up photo or product detail with measurement callouts; a comparison table that follows the photo; quiet ground.',
    type: 'Humanist sans or soft serif display, readable sans body, tabular figures.',
    imagery: 'Photos() close-ups, native callout lines.',
    color: 'Neutral cool or warm-grey ground (not beige by reflex), colours from the subject\'s material.',
    depth: 'Soft natural shadows, no glass.',
  },
  {
    name: 'Split Showcase',
    identity: 'Two contrasting surfaces: one for the proposition, one for the demonstrated product.',
    composition: 'Each section split into a text side and a product side whose ground contrasts (light/dark or two colours); sides swap every section; final section unites them.',
    type: 'Grotesque display, sans body.',
    imagery: 'Showcase in frames on the product side, Photos for testimonials.',
    color: 'Two grounds with jobs (story vs product), one action colour shared by both.',
    depth: 'Product side has depth (shadows, haze); story side is flat.',
  },
];

export function styleList() {
  return STYLES.map((s) => `- ${s.name}: ${s.identity}`).join('\n');
}

export function styleText(name) {
  const s = STYLES.find((x) => x.name.toLowerCase() === String(name || '').toLowerCase()) || STYLES.find((x) => x.name.toLowerCase().includes(String(name || '').toLowerCase()));
  if (!s) throw new Error(`Style "${name}" tidak ada. Pilihan: ${STYLES.map((x) => x.name).join(', ')}`);
  return `STYLE ${s.name}\nIdentity: ${s.identity}\nComposition: ${s.composition}\nType: ${s.type}\nImagery: ${s.imagery}\nColour roles: ${s.color}\nDepth: ${s.depth}\nAdapt it: the subject, the researched references and any brand win over this archetype; it gives a vocabulary, not a template (no fixed section count).`;
}

// ---------- goodies: backgrounds and textures as fills ----------
const enc = (svg) => `data:image/svg+xml;utf8,${svg.replace(/"/g, "'").replace(/#/g, '%23').replace(/</g, '%3C').replace(/>/g, '%3E').replace(/\n\s*/g, '')}`;

export const GOODIES = {
  'color-field': 'soft drifting fields of 3 colours (mesh) + light grain: opts {colors:[a,b,ground], seed}',
  haze: 'one or two colours glowing out of an edge into the ground: opts {color, ground, from:"top"|"bottom"|"left"|"right"|"center"}',
  'dot-grid': 'fine dot grid for working/technical surfaces: opts {ground, dot, size:16}',
  'line-grid': 'drafting grid: opts {ground, line, size:24}',
  // colours inside dot-grid/line-grid/halftone must be literal (hex/rgb), not $variables
  grain: 'film grain over a colour or photo (add as the last fill): opts {opacity:0.08}',
  halftone: 'print halftone dots of one ink: opts {ground, ink, size:10}',
};

export function goodieFill(name, o = {}) {
  switch (name) {
    case 'color-field': {
      const [a = '#5b8cff', b = '#ff9a62', g = '#f4f6fb'] = o.colors || [];
      let s = Number(o.seed) || 3;
      const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
      const blob = (c) => ({ type: 'gradient', kind: 'radial', shape: `circle at ${Math.round(10 + rnd() * 80)}% ${Math.round(10 + rnd() * 80)}%`, stops: [{ color: c, position: 0 }, { color: 'transparent', position: 0.55 + rnd() * 0.15 }] });
      return [g, blob(a), blob(b), blob(a), goodieFill('grain', { opacity: o.grain ?? 0.06 })];
    }
    case 'haze': {
      const c = o.color || '#4f7cff';
      const pos = { top: '50% -10%', bottom: '50% 110%', left: '-10% 50%', right: '110% 50%', center: '50% 50%' }[o.from || 'top'] || '50% -10%';
      const layers = [o.ground || '#0b1020', { type: 'gradient', kind: 'radial', shape: `ellipse 70% 60% at ${pos}`, stops: [{ color: c, position: 0 }, { color: 'transparent', position: 0.7 }] }];
      if (o.color2) layers.push({ type: 'gradient', kind: 'radial', shape: `ellipse 45% 40% at ${o.from === 'bottom' ? '20% 100%' : '85% 0%'}`, stops: [{ color: o.color2, position: 0 }, { color: 'transparent', position: 0.7 }] });
      layers.push(goodieFill('grain', { opacity: 0.07 }));
      return layers;
    }
    case 'dot-grid': {
      const n = Number(o.size) || 16;
      return [o.ground || '#f7f8fa', { type: 'image', mode: 'tile', url: enc(`<svg xmlns="http://www.w3.org/2000/svg" width="${n}" height="${n}"><circle cx="1.5" cy="1.5" r="1" fill="${o.dot || '#c9ced6'}"/></svg>`) }];
    }
    case 'line-grid': {
      const n = Number(o.size) || 24;
      return [o.ground || '#f7f8fa', { type: 'image', mode: 'tile', url: enc(`<svg xmlns="http://www.w3.org/2000/svg" width="${n}" height="${n}"><path d="M${n} 0H0V${n}" fill="none" stroke="${o.line || '#e2e5ea'}" stroke-width="1"/></svg>`) }];
    }
    case 'grain': {
      const op = Math.max(0.01, Math.min(0.4, Number(o.opacity) || 0.08));
      return { type: 'image', mode: 'tile', url: enc(`<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 ${op} 0"/></filter><rect width="100%" height="100%" filter="url(#n)"/></svg>`) };
    }
    case 'halftone': {
      const n = Number(o.size) || 10;
      return [o.ground || '#ffffff', { type: 'image', mode: 'tile', url: enc(`<svg xmlns="http://www.w3.org/2000/svg" width="${n}" height="${n}"><circle cx="${n / 2}" cy="${n / 2}" r="${n * 0.28}" fill="${o.ink || '#1a1a1a'}"/></svg>`) }];
    }
    default:
      throw new Error(`Goodie "${name}" tidak ada. Pilihan: ${Object.keys(GOODIES).join(', ')}`);
  }
}
