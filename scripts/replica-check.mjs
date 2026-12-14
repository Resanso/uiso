// How much does a design read like a replica of one of the researched reference products?
// Usage: node scripts/replica-check.mjs result.png ref1.png[,name] ref2.png[,name] … [runs via RUNS=3] > out.json
// The model sees the result and each reference (top slices), unlabelled as "result" vs "reference N", and scores
// 0–10 how closely the result copies each reference's layout, hero composition and section sequence.
import fs from 'node:fs';
import { sliceImage } from '../server/layout.js';
import { makeLlm } from '../server/design/llm.js';
import { parseJson } from '../server/design/discover.js';

const [result, ...refArgs] = process.argv.slice(2);
const runs = Number(process.env.RUNS) || 3;
const llm = makeLlm({ id: process.env.PROVIDER || 'claude-code' });
const refs = refArgs.map((a) => {
  const [file, name] = a.split(',');
  return { file, name: name || file.split('/').pop() };
});
const sl = async (file, n) => (await sliceImage(`data:image/${file.endsWith('.png') ? 'png' : 'jpeg'};base64,${fs.readFileSync(file).toString('base64')}`, { targetWidth: 560, sliceHeight: 1400, maxSlices: n })).slices;
const R = await sl(result, 4);
const F = [];
for (const r of refs) F.push(await sl(r.file, 2));
const out = { result, refs: refs.map((r) => r.name), runs: [] };
for (let i = 0; i < runs; i++) {
  const images = [...R];
  const notes = [`Images 1–${R.length} = RESULT (top to bottom).`];
  F.forEach((f, k) => {
    notes.push(`Images ${images.length + 1}–${images.length + f.length} = REFERENCE ${k + 1}.`);
    images.push(...f);
  });
  const prompt = `You check whether a new landing page design is a REPLICA of one of the reference products it was researched from. ${notes.join(' ')}
For each reference score 0–10 how closely the RESULT copies it: layout (grid and arrangement), hero composition (what is big, where), section sequence, and visual signature (colour use, imagery style). 0 = clearly its own design, 10 = a re-skin of that reference. Then say whether the result reads as a replica of any one reference.
Reply JSON only: {"refs":[{"i":1,"layout":n,"hero":n,"sequence":n,"signature":n,"overall":n,"note":"…"}],"replica":true|false,"closest":<i or 0>,"why":"1-2 sentences"}`;
  try {
    const r = await llm({ prompt, images, model: process.env.MODEL || 'claude-opus-5-5', maxTurns: 1 });
    out.runs.push(parseJson(r.text));
  } catch (e) {
    out.runs.push({ error: e.message });
  }
}
const ok = out.runs.filter((r) => r?.refs);
out.summary = {
  runs: ok.length,
  replica: ok.filter((r) => r.replica).length,
  maxOverall: Math.max(0, ...ok.flatMap((r) => r.refs.map((x) => Number(x.overall) || 0))),
  perRef: refs.map((r, k) => ({ name: r.name, overall: ok.length ? Math.round((ok.reduce((s, x) => s + (Number(x.refs.find((y) => Number(y.i) === k + 1)?.overall) || 0), 0) / ok.length) * 10) / 10 : null })),
};
console.log(JSON.stringify(out, null, 1));
