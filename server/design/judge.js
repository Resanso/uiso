// Visual judge: a senior-designer read of the rendered result next to the references and the owner's taste anchors.
// Gives a taste score (0–100) that gates passing together with the rule checks and drives the revise loop.
//
// Stability (the score must not swing between rounds on similar designs):
// - a fixed rubric: 8 criteria, each scored 1–10 against written band descriptions;
// - anchored scale: the owner's liked and disliked examples are shown with FIXED reference scores per criterion,
//   so the model places the design relative to known points instead of guessing an absolute number;
// - several independent samples per judgment, combined per criterion with the median;
// - the same render size and crop every time (the caller slices at a fixed width);
// - identical renders reuse the previous judgment (cache by image hash), so an unchanged design cannot flip.
import crypto from 'node:crypto';
import { parseJson } from './discover.js';

export const TASTE_MIN = 80;
export const SAMPLES = 3;
/** A gate pass this close to TASTE_MIN is confirmed by a second, uncached judgment before it counts. */
export const CONFIRM_MARGIN = 3;

/** Narrow taste pass → needs confirmation; the gate holds only if the confirmation also passes. */
export function needsConfirm(taste) {
  return !!taste && !taste.heuristic && taste.pass && taste.score < TASTE_MIN + CONFIRM_MARGIN;
}
export function confirmTaste(first, second) {
  if (!second || !Number.isFinite(second.score)) return first;
  const score = Math.min(first.score, second.score);
  return { ...first, score, pass: score >= TASTE_MIN, confirm: { first: first.score, second: second.score } };
}

/** Rubric: weight (sums to 1) and what a 3 / 5 / 7 / 9 look like. */
export const CRITERIA = [
  { key: 'first_impression', w: 0.18, label: 'Kesan pertama', bands: { 3: 'generic or empty first screen, nothing to look at', 5: 'tidy headline + small product shot, forgettable', 7: 'clear product or subject shown large, one memorable move', 9: 'the first screen is a picture you remember: subject large, composed with the headline, unmistakably this product' } },
  { key: 'imagery', w: 0.16, label: 'Imagery', bands: { 3: 'grey boxes, placeholders or no pictures', 5: 'only small flat UI mockups or stock that does not fit', 7: 'real product/design imagery and fitting photos, mostly consistent', 9: 'art-directed set: photos and product shots share light, palette and crop; mockups show finished work' } },
  { key: 'color', w: 0.12, label: 'Warna', bands: { 3: 'monochrome or random colours', 5: 'one timid accent on neutrals', 7: 'a few colours, each with a recognisable job', 9: 'colour roles are clear and memorable; colour moments structure the page' } },
  { key: 'section_variety', w: 0.12, label: 'Variasi section', bands: { 3: 'every section the same shape', 5: 'some variation, recurring heading + cards/table', 7: 'shapes follow content, 2 visual peaks', 9: 'a deliberate rhythm of full-width visuals, splits, galleries, proof and quiet sections' } },
  { key: 'show_dont_tell', w: 0.12, label: 'Tunjukkan, bukan jelaskan', bands: { 3: 'claims and feature lists only', 5: 'some screenshots supporting claims', 7: 'inspectable proof (before/after, working fragments)', 9: 'every claim is shown at a scale you can inspect, one running example ties it together' } },
  { key: 'completeness', w: 0.1, label: 'Kelengkapan halaman', bands: { 3: 'hero + a few sections', 5: 'missing pricing or FAQ or closing action', 7: 'complete selling page', 9: 'complete and specific: audiences, pricing terms, FAQ answers, strong close' } },
  { key: 'typography', w: 0.1, label: 'Tipografi & hierarki', bands: { 3: 'flat hierarchy, cramped or tiny text', 5: 'default-looking type, readable', 7: 'confident scale and weight contrast', 9: 'characterful, precise type that carries the identity' } },
  { key: 'polish', w: 0.1, label: 'Polish', bands: { 3: 'broken, clipped or misaligned', 5: 'minor misalignments, tiny text in places', 7: 'clean and consistent', 9: 'meticulous detail everywhere' } },
];
const KEYS = CRITERIA.map((c) => c.key);

/**
 * App screens (dashboard / app) are judged on the same keys and weights, but the bands describe a real,
 * dense, usable product screen instead of a selling page (no hero, pricing or FAQ expected).
 */
const APP_BANDS = {
  first_impression: { label: 'Kesan pertama layar', bands: { 3: 'a generic admin template, nothing stands out', 5: 'tidy but forgettable panels of equal weight', 7: 'one clear focal module and a recognisable brand world', 9: 'at a glance you see what matters now; a composed, branded screen you remember' } },
  imagery: { label: 'Konten visual', bands: { 3: 'grey boxes, empty thumbnails, placeholder avatars', 5: 'some real content but flat or inconsistent', 7: 'real thumbnails, avatars, charts and status visuals, mostly consistent', 9: 'thumbnails show finished work, data visuals are crafted, everything shares one art direction' } },
  section_variety: { label: 'Struktur & kepadatan', bands: { 3: 'every module the same card', 5: 'a grid of similar cards with some tables', 7: 'module shapes follow their content (table, list, progress, chart), clear zones', 9: 'a deliberate layout: primary work area, secondary rails, density tuned per module' } },
  show_dont_tell: { label: 'Data nyata & status', bands: { 3: 'lorem ipsum or vague labels', 5: 'plausible data, few states', 7: 'specific, consistent data with live states (running, done, failed) and numbers', 9: 'one coherent dataset across modules; states, progress and scores you could act on' } },
  completeness: { label: 'Kelengkapan layar', bands: { 3: 'only a few of the requested modules', 5: 'requested modules present but no navigation or actions', 7: 'all requested modules, navigation, primary actions', 9: 'complete and usable: navigation, search, actions per item, empty/limit states, nothing marketing-like' } },
};
/**
 * Focused app screens: when the owner asks for ONE main device and few components (e.g. a learning path map),
 * the density bands above reward exactly what the owner ruled out (measured on Jurus: a card dashboard that ignored
 * the direction scored 70, the map that followed it 65). These bands are as strict, but measure the focused screen.
 */
const FOCUS_BANDS = {
  first_impression: { label: 'Kesan pertama layar', bands: { 3: 'no clear main device, or a generic template', 5: 'the main device is there but competes with panels of similar weight', 7: 'the main device dominates at first glance in a recognisable brand world', 9: 'one composed, memorable main device; you instantly see where you are and what to do next' } },
  imagery: { label: 'Visual perangkat utama', bands: { 3: 'the main device is drawn with default shapes, placeholder icons or grey boxes', 5: 'a plain diagram of the device, generic icons, flat ground', 7: 'a crafted device: custom nodes/icons, designed ground, consistent illustration style', 9: 'an art-directed device: every node, path, mascot and ground share one illustration language at a finished level' } },
  section_variety: { label: 'Fokus & struktur', bands: { 3: 'many competing cards, lists and panels (what the owner ruled out)', 5: 'one main device but still crowded by rails, rows or panels of equal weight', 7: 'one main device carries the screen; the few companions are clearly subordinate', 9: 'the single device IS the screen; each companion earns its place and sits in or beside it with deliberate rhythm' } },
  show_dont_tell: { label: 'Data nyata & status', bands: { 3: 'lorem ipsum or vague labels', 5: 'plausible data, states unclear on the device', 7: 'specific data and states (done, current, locked, reward) readable on the device itself', 9: 'one coherent dataset; progress, current step and next action are shown by the device, not explained beside it' } },
  completeness: { label: 'Kelengkapan layar', bands: { 3: 'the requested journey is missing parts', 5: 'everything present but spread over extra panels', 7: 'everything the brief requires is reachable from the main device plus navigation and one primary action', 9: 'complete without extra panels: navigation, primary action, empty/guest states folded into the device' } },
};
/** Owner direction that asks for a focused screen (one main device, few components). */
export function wantsFocus(direction) {
  const t = String(direction || '').toLowerCase();
  return /(sedikit|kurangi|hindari banyak) (komponen|kartu|panel)|satu (peta|perangkat utama|perangkat)|one main device|fewer components|few components|single (map|device)/.test(t);
}
const isApp = (surface) => !!surface && surface !== 'landing';
/** Rubric for a surface: landing = CRITERIA; app/dashboard = same keys and weights, app bands. */
export function criteriaFor(surface, { focus = false } = {}) {
  if (!isApp(surface)) return CRITERIA;
  const B = focus ? FOCUS_BANDS : APP_BANDS;
  return CRITERIA.map((c) => (B[c.key] ? { ...c, ...B[c.key] } : c));
}
// reference scores for anchors without calibration data (liked / disliked)
const DEFAULT_ANCHOR = { like: 8.5, dislike: 4.5 };

export function anchorScores(item) {
  const s = item?.scores || {};
  const d = DEFAULT_ANCHOR[item?.verdict] ?? 6;
  return Object.fromEntries(KEYS.map((k) => [k, Number.isFinite(Number(s[k])) ? Number(s[k]) : d]));
}

export function judgePrompt({ brief = '', spec = null, refs = [], taste = '', resultNote = '', anchors = [], keys = null, direction = '' }) {
  const moves = spec?.signature?.moves || [];
  const app = isApp(spec?.surface);
  const focus = app && wantsFocus(direction);
  const all = criteriaFor(spec?.surface, { focus });
  const crit = keys ? all.filter((c) => keys.includes(c.key)) : all;
  const rubric = crit.map((c) => `- ${c.key}: ${Object.entries(c.bands).map(([n, t]) => `${n} = ${t}`).join('; ')}`).join('\n');
  const anch = anchors.map((a) => `${a.verdict === 'like' ? 'LIKED' : 'DISLIKED'} anchor "${a.title}" (${a.imageNote}), owner's note: ${a.note}.${app ? '' : ` Its FIXED reference scores: ${KEYS.map((k) => `${k} ${a.scores?.[k] ?? '?'}`).join(', ')}.`}`);
  return [
    app
      ? `You are a senior product designer judging an APP SCREEN (${spec.surface}) produced by a design tool: ${focus ? "a real, usable product screen that the owner wants FOCUSED on one main device (see OWNER DIRECTION); density and extra modules are not a merit here, and competing cards/lists/panels the owner ruled out are a flaw" : 'a real, dense, usable product screen'}, not a marketing page. Score it with the rubric below. Be consistent: the same design must always get the same scores. Marketing elements (hero claims, pricing, FAQ, sales CTAs) are a flaw here.`
      : 'You are a senior product/brand designer judging a landing page or app screen produced by a design tool. Score it with the rubric below. Be consistent: the same design must always get the same scores.',
    brief ? `BRIEF: ${brief}` : '',
    `IMAGES: ${resultNote}${refs.length ? ' Then the researched references: ' + refs.map((r) => `${r.name} (${r.imageNote})`).join('; ') + '.' : ''}`,
    anch.length && !app ? 'CALIBRATION ANCHORS (judge the design RELATIVE to these fixed points; a criterion equal to the liked anchor gets its score, equal to the disliked anchor gets that score, in between interpolate, better than the liked anchor may go above it):\n' + anch.join('\n') : '',
    anch.length && app ? "BRAND/TASTE ANCHORS (the owner's examples are marketing pages of the same product; use them ONLY for brand world, colour and quality bar, not as score points; score the app screen on the app rubric against the researched app references):\n" + anch.join('\n') : '',
    `RUBRIC (integer 1–10 per criterion; the descriptions fix what 3/5/7/9 mean):\n${rubric}`,
    moves.length
      ? spec?.composition
        ? `REFERENCE MOOD (context only, NOT required: the layout follows the researched section composition and the brief; do not penalise a design for not copying a reference's structure, e.g. its path or node layout): ${moves.map((m, i) => `${i + 1}. ${m.move || m}`).join(' ')}`
        : `REQUIRED SIGNATURE MOVES (from the references): ${moves.map((m, i) => `${i + 1}. ${m.move || m}`).join(' ')}`
      : '',
    taste || '',
    direction ? `OWNER DIRECTION FOR THIS SCREEN (deliberate choices by the owner, part of the brief): ${String(direction).slice(0, 6000)}${String(direction).length > 6000 ? ' […catatan lebih panjang dipotong untuk juri]' : ''}\nDo NOT penalise these choices themselves (e.g. a dark, glowing focus module where the researched references are light); judge how well they are executed, and every other criterion as usual.` : '',
    'For each criterion first compare with the anchors, then give the integer. Then list concrete fixes for the weakest criteria.',
    keys ? (app ? 'PARTIAL DESIGN: this is one DIRECTION for the screen (its main layout above the fold), not the finished screen. Judge only the criteria listed.' : 'PARTIAL DESIGN: this is one DIRECTION for the first screen only (hero + the section after it), not a whole page. Judge only the criteria listed; compare the first screens of the anchors.') : '',
    `Reply with JSON only: {"criteria":{${crit.map((c) => `"${c.key}":n`).join(',')}},"verdict":"one sentence","attractive":"what works visually","missing":["what a senior designer would add"],"moves":[{"move":"…","done":true|false,"note":"…"}],"sections":[{"section":"name or position","problem":"…","fix":"concrete change in this tool (frames, fills, PickPhotos/Treat/Showcase/BrowserFrame, sizes)"}],"vsRefs":"how it compares with the references and the liked anchor"}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** Weighted 0–100 score from criterion scores (1–10). */
export function weighted(criteria) {
  let s = 0;
  let w = 0;
  for (const c of CRITERIA) {
    const v = Number(criteria?.[c.key]);
    if (!Number.isFinite(v)) continue;
    s += Math.max(1, Math.min(10, v)) * c.w;
    w += c.w;
  }
  return w ? Math.round((s / w) * 10) : null;
}

export function normalizeJudge(j) {
  if (!j || typeof j !== 'object') return null;
  const criteria = j.criteria && typeof j.criteria === 'object' ? Object.fromEntries(KEYS.filter((k) => Number.isFinite(Number(j.criteria[k]))).map((k) => [k, Number(j.criteria[k])])) : null;
  const score = criteria && Object.keys(criteria).length >= 4 ? weighted(criteria) : Math.round(Number(j.score));
  if (!Number.isFinite(score)) return null;
  const s = Math.max(0, Math.min(100, score));
  const arr = (x) => (Array.isArray(x) ? x : []);
  return {
    score: s,
    pass: s >= TASTE_MIN,
    criteria: criteria || null,
    verdict: String(j.verdict || '').slice(0, 400),
    attractive: String(j.attractive || '').slice(0, 600),
    missing: arr(j.missing).map(String).filter(Boolean).slice(0, 8),
    moves: arr(j.moves).map((m) => ({ move: String(m?.move || ''), done: !!m?.done, note: String(m?.note || '') })).filter((m) => m.move).slice(0, 8),
    sections: arr(j.sections)
      .map((s) => ({ section: String(s?.section || ''), problem: String(s?.problem || ''), fix: String(s?.fix || '') }))
      .filter((s) => s.problem || s.fix)
      .slice(0, 10),
    vsRefs: String(j.vsRefs || '').slice(0, 600),
  };
}

const median = (xs) => {
  const a = xs.filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

/**
 * Combine several samples into one stable judgment: median per criterion → weighted score.
 * The notes come from the sample closest to the combined score.
 */
export function combineSamples(samples) {
  const ok = samples.filter(Boolean);
  if (!ok.length) return null;
  const withC = ok.filter((s) => s.criteria);
  let criteria = null;
  let score;
  if (withC.length) {
    criteria = Object.fromEntries(KEYS.map((k) => [k, median(withC.map((s) => s.criteria[k]))]).filter(([, v]) => v != null));
    score = weighted(criteria);
  } else score = Math.round(median(ok.map((s) => s.score)));
  const scores = ok.map((s) => s.score);
  const rep = ok.slice().sort((a, b) => Math.abs(a.score - score) - Math.abs(b.score - score))[0];
  return { ...rep, score, pass: score >= TASTE_MIN, criteria, samples: scores, spread: Math.max(...scores) - Math.min(...scores) };
}

/**
 * Run the judge: `samples` independent calls in parallel, median-combined; one extra pair when the samples
 * disagree near the gate. `call(prompt, images)` → text. Identical inputs reuse the cached judgment.
 */
const cache = new Map();
export async function runJudge({ call, prompt, images, samples = SAMPLES, useCache = true }) {
  const key = crypto.createHash('sha1').update(prompt).update(images.join('|')).digest('hex');
  if (useCache && cache.has(key)) return { ...cache.get(key), cached: true };
  const one = async () => {
    try {
      return normalizeJudge(parseJson(await call(prompt, images)));
    } catch {
      return null;
    }
  };
  let got = (await Promise.all(Array.from({ length: samples }, one))).filter(Boolean);
  if (!got.length) throw new Error('jawaban juri tidak terbaca');
  let j = combineSamples(got);
  // close to the gate and the samples disagree: two more samples before deciding
  if (samples > 1 && j.spread > 6 && Math.abs(j.score - TASTE_MIN) <= 4) {
    got = got.concat((await Promise.all([one(), one()])).filter(Boolean));
    j = combineSamples(got);
  }
  if (useCache) {
    cache.set(key, j);
    if (cache.size > 200) cache.delete(cache.keys().next().value);
  }
  return j;
}

/** Mock / fallback: a taste estimate from the rule report's visual checks (no model). */
export function heuristicJudge(report) {
  const vis = (report?.checks || []).filter((c) => c.group === 'Variasi & visual');
  const failed = vis.filter((c) => !c.pass);
  const score = Math.max(30, Math.min(95, 88 - failed.reduce((s, c) => s + (c.severity === 'error' ? 14 : 7), 0)));
  return {
    score,
    pass: score >= TASTE_MIN,
    heuristic: true,
    criteria: null,
    verdict: failed.length ? `Perkiraan tanpa model: ${failed.length} pemeriksaan visual belum lulus.` : 'Perkiraan tanpa model: pemeriksaan visual lulus.',
    attractive: '',
    missing: failed.map((c) => c.label),
    moves: [],
    sections: failed.map((c) => ({ section: c.label, problem: c.detail, fix: c.fix || '' })),
    vsRefs: '',
  };
}

export function parseJudge(text) {
  return normalizeJudge(parseJson(text));
}

export function judgeText(j) {
  if (!j) return '';
  const crit = j.criteria ? ' Per kriteria: ' + CRITERIA.filter((c) => j.criteria[c.key] != null).map((c) => `${c.label} ${j.criteria[c.key]}`).join(', ') + '.' : '';
  const lines = [`JURI VISUAL: skor selera ${j.score}/100 (${j.pass ? 'lulus' : `belum lulus, butuh ≥ ${TASTE_MIN}`}${j.samples?.length > 1 ? `; median ${j.samples.length} sampel, sebaran ${j.spread}` : ''}). ${j.verdict}${crit}`];
  if (j.missing?.length) lines.push('Yang kurang: ' + j.missing.join('; '));
  const undone = (j.moves || []).filter((m) => !m.done);
  if (undone.length) lines.push('Ciri khas referensi yang belum ada: ' + undone.map((m) => `${m.move}${m.note ? ` (${m.note})` : ''}`).join('; '));
  for (const s of j.sections || []) lines.push(`- ${s.section}: ${s.problem}${s.fix ? ` → ${s.fix}` : ''}`);
  return lines.join('\n');
}

/** The previous prompt (single sample, no rubric, no fixed anchor scores), kept only to measure the stability gain. */
export function legacyJudgePrompt({ brief = '', spec = null, refs = [], taste = '', resultNote = '', anchors = [] }) {
  const moves = spec?.signature?.moves || [];
  return [
    'You are a senior product/brand designer reviewing a landing page or app screen produced by a design tool. Judge it the way you would in a design critique at a studio known for taste: is it attractive, specific to this product, and would it hold up next to the references?',
    brief ? `BRIEF: ${brief}` : '',
    `IMAGES: ${resultNote}${refs.length ? ' Then the references the design was meant to learn from: ' + refs.map((r) => `${r.name} (${r.imageNote})`).join('; ') + '.' : ''}${anchors.length ? ' Then the owner\'s taste anchors: ' + anchors.map((a) => `${a.verdict === 'like' ? 'LIKED' : 'DISLIKED'} "${a.title}" (${a.imageNote}): ${a.note}`).join('; ') + '.' : ''}`,
    moves.length ? `REQUIRED SIGNATURE MOVES (from the references): ${moves.map((m, i) => `${i + 1}. ${m}`).join(' ')}` : '',
    taste ? taste : '',
    'Score honestly. 90+ = would ship at a top studio; 80 = good, minor fixes; 65 = competent but generic or wireframe-like; <55 = flat, monochrome, repetitive or broken. Penalise: grey placeholder boxes, empty mockups, sections that are only a heading + table/list, the same section shape repeated, timid monochrome when the references use colour, no visual peaks, filler copy, cramped or broken text. Reward: the product shown large and in use, real designs inside mockups, colour moments with a job, varied section shapes, a running example, proof you can inspect.',
    'Reply with JSON only: {"score":0-100,"verdict":"one sentence","attractive":"what works visually","missing":["what a senior designer would add"],"moves":[{"move":"…","done":true|false,"note":"…"}],"sections":[{"section":"name or position","problem":"…","fix":"concrete change in this tool (frames, fills, Photos/Showcase/BrowserFrame, sizes)"}],"vsRefs":"how it compares with the references"}',
  ]
    .filter(Boolean)
    .join('\n\n');
}
