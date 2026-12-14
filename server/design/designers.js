// Designer taste profiles (server/design/designers/, copied from designer-taste-skills, verified only).
// Every profile holds principles DRAWN FROM a designer's public work: an interpretation, never the person's
// voice. Mini Pen uses them in three places:
// 1. pick: the best-fitting designers for the brief (roster formula + panel rules, then an art-director pick
//    with a reason per designer);
// 2. spec: their weighted rules, do/don't and type hints next to the look and the section composition
//    (owner taste, brief, brand, look and composition win on conflict);
// 3. judge: a panel of full profiles scores the rendered screen on their UI and UX rubrics, next to the rule
//    checks and the taste judge (advisory: shown and fed back as fixes, it does not change the gate).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseJson } from './discover.js';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'designers');
let cached = null;

/** { roster, people:[roster entry], profiles:{id:profile} } — verified profiles only. */
export function loadDesigners(dir = DIR) {
  if (cached && dir === DIR) return cached;
  const roster = JSON.parse(fs.readFileSync(path.join(dir, 'roster.json'), 'utf8'));
  const people = (roster.people || []).filter((p) => p.verified !== false);
  const profiles = {};
  for (const p of people) {
    const f = path.join(dir, `${p.id}.json`);
    if (fs.existsSync(f)) profiles[p.id] = JSON.parse(fs.readFileSync(f, 'utf8'));
  }
  const out = { roster, people: people.filter((p) => profiles[p.id]), profiles };
  if (dir === DIR) cached = out;
  return out;
}

const STOP = new Set(['app', 'apps', 'site', 'page', 'tool', 'tools', 'the', 'and', 'for', 'web', 'untuk', 'dan', 'yang', 'dengan']);
// Indonesian / loose words → the roster's English vocabulary
const SYN = {
  developer: 'dev', pengembang: 'dev', desain: 'design', desainer: 'design', kanvas: 'canvas creative', ai: 'ai', riset: 'research',
  dasbor: 'dashboard', formulir: 'forms form', daftar: 'sign-up onboarding', checkout: 'checkout', bayar: 'checkout', animasi: 'motion animation',
  interaksi: 'interaction gesture', ponsel: 'mobile', mobile: 'mobile', hp: 'mobile', belajar: 'course', kursus: 'course', ujian: 'course',
  dompet: 'wallet fintech', keuangan: 'fintech', toko: 'e-commerce', grafik: 'dataviz data', data: 'data', dokumentasi: 'docs', founder: 'saas',
  premium: 'refined', gelap: 'dark-first', tenang: 'calm', minimal: 'minimal', playful: 'playful', ceria: 'playful friendly', ilustrasi: 'illustrated',
};
const words = (s) => {
  const base = String(s || '').toLowerCase().split(/[^a-z0-9-]+/).filter((w) => w.length >= 2);
  return [...new Set(base.flatMap((w) => [w, ...(SYN[w] ? SYN[w].split(' ') : [])]))];
};
/** Share of phrases (capped at 2 matches = 1.0) that have a significant word prefix-matching the text. */
function phraseOverlap(phrases, textWords) {
  const hits = [];
  for (const ph of phrases || []) {
    const ws = String(ph).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 2 && !STOP.has(w));
    if (ws.some((w) => textWords.some((t) => (t.length >= 3 && w.length >= 3 ? t.startsWith(w) || w.startsWith(t) : t === w)))) hits.push(ph);
  }
  return { score: Math.min(1, hits.length / 2), hits };
}

/** Screen types from the classification and the brief's words (landing, dashboard, app, mobile, motion, docs, brand, forms, dataviz). */
export function screensFor(brief = '', cls = {}) {
  const b = String(brief).toLowerCase();
  const s = new Set([cls.screenType || 'landing']);
  if (/\bmobile|ponsel|\bhp\b|android|ios|aplikasi seluler/.test(b)) s.add('mobile');
  if (/animasi|motion|gerak|transisi|gesture|interaksi/.test(b)) s.add('motion');
  if (/docs|dokumentasi/.test(b)) s.add('docs');
  if (/brand|identitas|logo/.test(b)) s.add('brand');
  if (/formulir|\bform\b|checkout|pendaftaran|daftar akun|onboarding|alur|flow/.test(b)) s.add('forms');
  if (/grafik|chart|visualisasi data|dataviz|analitik/.test(b)) s.add('dataviz');
  return [...s];
}

/**
 * Score every verified designer for the brief (roster formula):
 * 0.5 × best screen fit + 0.3 × product-type overlap + 0.2 × style-trait overlap; light profiles × 0.6.
 * Each entry carries the matched tags as the reason.
 */
export function scoreDesigners({ brief = '', cls = {}, desired = '', data = loadDesigners() } = {}) {
  const screens = screensFor(brief, cls);
  const text = words([brief, cls.productType, cls.audience, ...(cls.searchTerms || [])].join(' '));
  const want = words([desired, cls.tone].join(' '));
  return data.people
    .map((p) => {
      const fit = Math.max(...screens.map((s) => Number(p.screens?.[s]) || 0));
      const bestScreen = screens.slice().sort((a, b) => (p.screens?.[b] || 0) - (p.screens?.[a] || 0))[0];
      const prod = phraseOverlap(p.productTypes, text);
      const style = phraseOverlap(p.styleTraits, want);
      const raw = 0.5 * fit + 0.3 * prod.score + 0.2 * style.score;
      const score = Math.round(raw * (p.depth === 'full' ? 1 : 0.6) * 100) / 100;
      const why = [`${bestScreen} ${p.screens?.[bestScreen] ?? 0}`, prod.hits.length ? `produk: ${prod.hits.join(', ')}` : '', style.hits.length ? `gaya: ${style.hits.join(', ')}` : ''].filter(Boolean).join(' · ');
      return { id: p.id, name: p.name, depth: p.depth, score, fit, product: prod.hits, style: style.hits, screens, why, pickWhen: p.pickWhen, strengths: p.strengths || [], hasJudge: !!p.hasJudge && !!data.profiles[p.id]?.judge };
    })
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}

const UX_JUDGES = ['luke-wroblewski'];
const MOTION_JUDGES = ['emil-kowalski', 'rauno-freiberg'];
/**
 * Panel: 3 full profiles; at least one UX judge for flows/forms, one motion judge when motion matters.
 * `prefer` = ids chosen by the art director (kept in that order when valid).
 */
export function choosePanel(scored, { prefer = [], size = 3 } = {}) {
  const full = scored.filter((d) => d.depth === 'full' && d.hasJudge);
  const byId = Object.fromEntries(full.map((d) => [d.id, d]));
  let panel = [...new Set(prefer)].map((id) => byId[id]).filter(Boolean).slice(0, size);
  for (const d of full) if (panel.length < size && !panel.includes(d)) panel.push(d);
  const screens = scored[0]?.screens || [];
  const ensure = (ids, label) => {
    if (panel.some((d) => ids.includes(d.id))) return;
    const best = ids.map((id) => byId[id]).filter(Boolean).sort((a, b) => b.score - a.score)[0];
    if (!best) return;
    panel = [...panel.slice(0, size - 1), { ...best, rule: label }];
  };
  if (screens.includes('forms')) ensure(UX_JUDGES, 'aturan panel: juri UX untuk alur/formulir');
  if (screens.includes('motion')) ensure(MOTION_JUDGES, 'aturan panel: juri motion karena brief menyebut animasi');
  return panel;
}

export function pickPrompt({ brief, cls, shortlist, look = null, taste = '' }) {
  return [
    'You are the art director of a design tool. Pick the 3 designer profiles whose principles fit THIS product best. Each profile holds principles drawn from that designer\'s public work (not the person). They will shape the spec and act as a judge panel.',
    `BRIEF: ${brief}`,
    `Category: ${cls.productType || '?'} · screen ${cls.screenType || '?'} · audience ${cls.audience || '?'} · tone ${cls.tone || '?'}`,
    look ? `Chosen look: ${look.pair?.name} + ${look.world?.name}.` : '',
    taste ? `Owner taste (wins on conflict): ${String(taste).slice(0, 800)}` : '',
    'SHORTLIST (roster score; tags that matched):',
    shortlist.map((d) => `- ${d.id} (${d.name}, ${d.depth}) score ${d.score}: ${d.why}; strengths ${d.strengths.join(', ')}; pick when ${d.pickWhen}`).join('\n'),
    'Pick from FULL profiles only. Prefer complementary lenses (e.g. page craft + product UI + detail/UX) over three people with the same lens. The reason must name what in the brief or audience the profile serves, in Indonesian, one sentence.',
    'Reply JSON only: {"picks":[{"id":"…","why":"…"}]}',
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** Final pick: panel + reasons (model reason, else the matched tags). */
export function resolvePicks(scored, reply = null) {
  const picks = Array.isArray(reply?.picks) ? reply.picks.filter((p) => p && p.id) : [];
  const reason = Object.fromEntries(picks.map((p) => [p.id, String(p.why || '').slice(0, 300)]));
  const panel = choosePanel(scored, { prefer: picks.map((p) => p.id) });
  return panel.map((d) => ({
    id: d.id,
    name: d.name,
    score: d.score,
    why: d.rule ? `${d.rule}. ${reason[d.id] || d.why}` : reason[d.id] || `Cocok: ${d.why}`,
    tags: d.why,
    by: reason[d.id] ? 'model' : d.rule ? 'aturan' : 'skor',
  }));
}

/** Font/colour hints from the picked profiles, for the look scorer. */
export function designerHints(picks, data = loadDesigners()) {
  const pairs = {};
  const worlds = {};
  for (const p of picks || []) {
    const mp = data.profiles[p.id]?.minipen || {};
    if (mp.fontPairHint) (pairs[mp.fontPairHint] ||= []).push(p.name);
    if (mp.colorWorldHint) (worlds[mp.colorWorldHint] ||= []).push(p.name);
  }
  return { pairs, worlds };
}

const AREA_ORDER = ['layout', 'typography', 'spacing', 'copy', 'ux', 'components', 'motion', 'color'];
/**
 * Spec block: per picked designer the strongest rules (by weight), do/don't. With a fixed look, colour rules are
 * left out (the look and brand decide colour); every line keeps its source ids.
 */
export function designerSpecText(picks, { data = loadDesigners(), look = false, perDesigner = 5 } = {}) {
  if (!picks?.length) return '';
  const lines = ['PRINSIP DESAINER TERPILIH (ditarik dari karya publik mereka, interpretasi, bukan suara orangnya; selera pemilik, brief, brand, LOOK dan KOMPOSISI PER SECTION menang bila bertentangan):'];
  for (const p of picks) {
    const prof = data.profiles[p.id];
    if (!prof) continue;
    const rules = (prof.rules || [])
      .filter((r) => !(look && r.area === 'color'))
      .slice()
      .sort((a, b) => (b.weight || 0) - (a.weight || 0) || AREA_ORDER.indexOf(a.area) - AREA_ORDER.indexOf(b.area))
      .slice(0, perDesigner);
    lines.push(`- ${prof.name} (${p.why}):`);
    for (const r of rules) lines.push(`  · [${r.id}, ${r.area}] ${r.rule}${r.check ? ` — cek: ${r.check}` : ''}`);
    if (prof.do?.length) lines.push(`  · Lakukan: ${prof.do.slice(0, 4).join('; ')}`);
    if (prof.dont?.length) lines.push(`  · Hindari: ${prof.dont.slice(0, 4).join('; ')}`);
  }
  return lines.join('\n');
}

/** Spec-side summary (stored in spec.designers). */
export function designerSpec(picks, { data = loadDesigners(), look = false } = {}) {
  if (!picks?.length) return null;
  return {
    picks: picks.map((p) => {
      const prof = data.profiles[p.id] || {};
      const rules = (prof.rules || []).filter((r) => !(look && r.area === 'color')).sort((a, b) => (b.weight || 0) - (a.weight || 0)).slice(0, 5);
      return { id: p.id, name: p.name, why: p.why, by: p.by, score: p.score, rules: rules.map((r) => ({ id: r.id, area: r.area, rule: r.rule, sources: r.sources || [] })), sources: (prof.sources || []).map((s) => ({ id: s.id, title: s.title, url: s.url })) };
    }),
    framing: 'Prinsip yang ditarik dari karya publik tiap desainer; interpretasi, bukan suara mereka.',
  };
}

// ---------- judge panel ----------
const rubricText = (r) =>
  (r?.criteria || []).map((c) => `- ${c.id} (${c.name}, weight ${c.weight}): 3 = ${c.anchors?.['3'] || '?'}; 6 = ${c.anchors?.['6'] || '?'}; 9 = ${c.anchors?.['9'] || '?'}. Praise: ${(c.praise || []).join(', ')}. Flag: ${(c.flag || []).join(', ')}.`).join('\n');

export function designerJudgePrompt(prof, { brief = '', surface = 'landing', resultNote = '' } = {}) {
  const j = prof.judge;
  const rules = (prof.rules || []).slice().sort((a, b) => (b.weight || 0) - (a.weight || 0)).slice(0, 8);
  return [
    j.persona,
    'Judge only what the static render shows. Interaction, speed, keyboard and theme switching are not visible in a still image: score such criteria null and say why, unless the screen itself shows evidence (e.g. visible shortcuts, a theme toggle).',
    brief ? `BRIEF: ${brief}` : '',
    `SCREEN: ${surface}. IMAGES: ${resultNote}`,
    `PRINCIPLES (with rule ids you cite):\n${rules.map((r) => `- [${r.id}] ${r.rule}${r.check ? ` (check: ${r.check})` : ''}`).join('\n')}`,
    `UI RUBRIC (integer 1–10 or null):\n${rubricText(j.ui)}`,
    `UX RUBRIC (integer 1–10 or null):\n${rubricText(j.ux)}`,
    ...(j.rules || []),
    'Write evidence, flags and fixes in Indonesian; fixes must be concrete changes to this design (sizes, spacing, copy, layout).',
    `Reply JSON only: {"ui":{${(j.ui?.criteria || []).map((c) => `"${c.id}":{"score":n|null,"evidence":"…","flag":"…","fix":"…"}`).join(',')}},"ux":{${(j.ux?.criteria || []).map((c) => `"${c.id}":{"score":n|null,"evidence":"…","flag":"…","fix":"…"}`).join(',')}},"verdict":"one sentence in Indonesian"}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** Weighted mean (1–10) over the scored criteria; null criteria are left out and the weights re-normalised. */
export function rubricScore(rubric, scores) {
  let s = 0;
  let w = 0;
  const per = [];
  for (const c of rubric?.criteria || []) {
    const v = scores?.[c.id];
    const n = v && typeof v === 'object' ? v.score : v;
    const num = n === null || n === undefined || n === '' ? NaN : Number(n);
    const item = { id: c.id, name: c.name, weight: c.weight, score: Number.isFinite(num) ? Math.max(1, Math.min(10, num)) : null, evidence: String(v?.evidence || '').slice(0, 300), flag: String(v?.flag || '').slice(0, 300), fix: String(v?.fix || '').slice(0, 300) };
    per.push(item);
    if (item.score == null) continue;
    s += item.score * c.weight;
    w += c.weight;
  }
  return { score: w ? Math.round((s / w) * 10) / 10 : null, coverage: Math.round(w * 100) / 100, criteria: per };
}

export function normalizeDesignerVerdict(prof, j) {
  if (!j || typeof j !== 'object') return null;
  const ui = rubricScore(prof.judge.ui, j.ui);
  const ux = rubricScore(prof.judge.ux, j.ux);
  if (ui.score == null && ux.score == null) return null;
  const both = [ui.score, ux.score].filter((x) => x != null);
  const fixes = [...ui.criteria, ...ux.criteria].filter((c) => c.score != null && c.score < 7 && c.fix).sort((a, b) => a.score - b.score).slice(0, 3);
  return { id: prof.id, name: prof.name, ui, ux, score: Math.round((both.reduce((a, b) => a + b, 0) / both.length) * 10), verdict: String(j.verdict || '').slice(0, 300), fixes: fixes.map((c) => ({ criterion: c.name, score: c.score, flag: c.flag, fix: c.fix })) };
}

const cache = new Map();
/** Run the panel on one rendered page (slices). `call(prompt, images)` → text. Identical renders reuse verdicts. */
export async function runDesignerPanel({ call, picks, images, brief = '', surface = 'landing', resultNote = '', data = loadDesigners(), useCache = true }) {
  const imgKey = crypto.createHash('sha1').update(images.join('|')).digest('hex');
  const one = async (p) => {
    const prof = data.profiles[p.id];
    if (!prof?.judge) return null;
    const key = `${p.id}:${imgKey}:${brief.length}`;
    if (useCache && cache.has(key)) return { ...cache.get(key), cached: true };
    try {
      const v = normalizeDesignerVerdict(prof, parseJson(await call(designerJudgePrompt(prof, { brief, surface, resultNote }), images)));
      if (v && useCache) {
        cache.set(key, v);
        if (cache.size > 100) cache.delete(cache.keys().next().value);
      }
      return v;
    } catch {
      return null;
    }
  };
  const judges = (await Promise.all((picks || []).map(one))).filter(Boolean);
  if (!judges.length) return null;
  const mean = (xs) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
  return {
    judges,
    ui: mean(judges.map((j) => j.ui.score).filter((x) => x != null)),
    ux: mean(judges.map((j) => j.ux.score).filter((x) => x != null)),
    score: Math.round(mean(judges.map((j) => j.score))),
    advisory: true,
  };
}

/** Critique text lines for the reviser. */
export function designerPanelText(panel) {
  if (!panel?.judges?.length) return '';
  const lines = [`PANEL DESAINER (prinsip dari karya publik; saran, bukan gerbang): UI ${panel.ui ?? '–'}/10 · UX ${panel.ux ?? '–'}/10.`];
  for (const j of panel.judges) {
    lines.push(`- Prinsip ${j.name}: UI ${j.ui.score ?? '–'} · UX ${j.ux.score ?? '–'}. ${j.verdict}`);
    for (const f of j.fixes) lines.push(`  · ${f.criterion} ${f.score}: ${f.flag ? f.flag + ' → ' : ''}${f.fix}`);
  }
  return lines.join('\n');
}
