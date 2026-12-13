// Visual judge: a senior-designer read of the rendered result next to the references and the owner's taste anchors.
// Gives a taste score (0–100) that gates passing together with the rule checks and drives the revise loop.
import { parseJson } from './discover.js';

export const TASTE_MIN = 80;

export function judgePrompt({ brief = '', spec = null, refs = [], taste = '', resultNote = '', anchors = [] }) {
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

export function normalizeJudge(j) {
  if (!j || typeof j !== 'object') return null;
  const score = Math.max(0, Math.min(100, Math.round(Number(j.score))));
  if (!Number.isFinite(score)) return null;
  const arr = (x) => (Array.isArray(x) ? x : []);
  return {
    score,
    pass: score >= TASTE_MIN,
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

/** Mock / fallback: a taste estimate from the rule report's visual checks (no model). */
export function heuristicJudge(report) {
  const vis = (report?.checks || []).filter((c) => c.group === 'Variasi & visual');
  const failed = vis.filter((c) => !c.pass);
  const score = Math.max(30, Math.min(95, 88 - failed.reduce((s, c) => s + (c.severity === 'error' ? 14 : 7), 0)));
  return {
    score,
    pass: score >= TASTE_MIN,
    heuristic: true,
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
  const lines = [`JURI VISUAL: skor selera ${j.score}/100 (${j.pass ? 'lulus' : `belum lulus, butuh ≥ ${TASTE_MIN}`}). ${j.verdict}`];
  if (j.missing?.length) lines.push('Yang kurang: ' + j.missing.join('; '));
  const undone = (j.moves || []).filter((m) => !m.done);
  if (undone.length) lines.push('Ciri khas referensi yang belum ada: ' + undone.map((m) => `${m.move}${m.note ? ` (${m.note})` : ''}`).join('; '));
  for (const s of j.sections || []) lines.push(`- ${s.section}: ${s.problem}${s.fix ? ` → ${s.fix}` : ''}`);
  return lines.join('\n');
}
