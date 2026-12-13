// Blind visual comparison of two full-page renders: Claude vision judges them without labels, in random order,
// several times. Usage: node scripts/blind-judge.mjs a.png b.png [runs=5] [model] > result.json
// Each run gets fresh slices in a shuffled order labelled only "X" and "Y"; the script maps the verdicts back.
import fs from 'node:fs';
import { sliceImage } from '../server/layout.js';
import { makeLlm } from '../server/design/llm.js';
import { parseJson } from '../server/design/discover.js';

const [A, B, runsArg = '5', model = 'claude-opus-5-5'] = process.argv.slice(2);
const runs = Number(runsArg) || 5;
const brief = process.env.BRIEF || '';
const llm = makeLlm({ id: process.env.PROVIDER || 'claude-code' });

async function slices(file) {
  const r = await sliceImage(`data:image/png;base64,${fs.readFileSync(file).toString('base64')}`, { targetWidth: 720, sliceHeight: 1500, maxSlices: 6 });
  return r.slices;
}
const S = { A: await slices(A), B: await slices(B) };
const CRIT = ['first_impression', 'attractiveness', 'imagery', 'color', 'section_variety', 'structure_completeness', 'copy_specificity', 'polish'];
// KIND=app: two app screens (dashboard) instead of two landing pages; criteria for a real, usable product screen
const APP = process.env.KIND === 'app';
if (APP) CRIT.splice(0, CRIT.length, 'first_impression', 'attractiveness', 'visual_content', 'color', 'layout_density', 'data_realism', 'completeness_usability', 'polish');

const out = { a: A, b: B, model, runs: [] };
for (let i = 0; i < runs; i++) {
  const order = Math.random() < 0.5 ? ['A', 'B'] : ['B', 'A'];
  const images = [...S[order[0]], ...S[order[1]]];
  const nx = S[order[0]].length;
  const prompt = [
    APP ? 'Two APP SCREENS (the main screen after login) for the same product brief are shown as full screenshots, each cut into slices from top to bottom. Judge them as real, dense, usable product screens; marketing elements are a flaw.' : 'Two landing pages for the same product brief are shown as full-page screenshots, each cut into slices from top to bottom.',
    brief ? `Brief: ${brief}` : '',
    `Images 1–${nx} = design X. Images ${nx + 1}–${images.length} = design Y.`,
    'You are a senior product designer judging them blind. Score each 1–10 on: ' + CRIT.join(', ') + ', and an overall 1–10. Then say which you prefer and whether they are of comparable quality (within ~1 point overall).',
    'Reply JSON only: {"X":{"attractiveness":n,…,"overall":n},"Y":{…},"prefer":"X"|"Y"|"tie","comparable":true|false,"why":"2-3 sentences","x_best":"…","y_best":"…","x_weak":"…","y_weak":"…"}',
  ]
    .filter(Boolean)
    .join('\n\n');
  const t0 = Date.now();
  try {
    const r = await llm({ prompt, images, model, maxTurns: 1 });
    const j = parseJson(r.text);
    const map = { X: order[0], Y: order[1] };
    out.runs.push({ order: order.join(''), ms: Date.now() - t0, A: j[order[0] === 'A' ? 'X' : 'Y'], B: j[order[0] === 'B' ? 'X' : 'Y'], prefer: map[j.prefer] || 'tie', comparable: !!j.comparable, why: j.why, best: { [map.X]: j.x_best, [map.Y]: j.y_best }, weak: { [map.X]: j.x_weak, [map.Y]: j.y_weak } });
  } catch (e) {
    out.runs.push({ order: order.join(''), error: e.message });
  }
  console.error(`run ${i + 1}/${runs}:`, JSON.stringify(out.runs.at(-1)).slice(0, 300));
}
const ok = out.runs.filter((r) => r.A && r.B);
const avg = (k, s) => Math.round((ok.reduce((n, r) => n + (Number(r[k][s]) || 0), 0) / Math.max(1, ok.length)) * 10) / 10;
out.summary = {
  runs: ok.length,
  preferA: ok.filter((r) => r.prefer === 'A').length,
  preferB: ok.filter((r) => r.prefer === 'B').length,
  ties: ok.filter((r) => r.prefer === 'tie').length,
  comparable: ok.filter((r) => r.comparable).length,
  A: Object.fromEntries([...CRIT, 'overall'].map((c) => [c, avg('A', c)])),
  B: Object.fromEntries([...CRIT, 'overall'].map((c) => [c, avg('B', c)])),
};
console.log(JSON.stringify(out, null, 1));
process.exit(0);
