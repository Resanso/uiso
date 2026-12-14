// Designer judge panel on finished renders (outside a run), to compare screens on the same panel.
// Usage: BRIEF="…" PICKS=steve-schoger,karri-saarinen,jakub-krehel [SURFACE=landing|app] node scripts/designer-panel.mjs a.png [b.png …] > out.json
// Each panel member = principles drawn from that designer's public work (server/design/designers/), never the person.
import fs from 'node:fs';
import { sliceImage } from '../server/layout.js';
import { makeLlm } from '../server/design/llm.js';
import { runDesignerPanel, loadDesigners } from '../server/design/designers.js';

const files = process.argv.slice(2);
const brief = process.env.BRIEF || '';
const surface = process.env.SURFACE || 'landing';
const model = process.env.MODEL || 'claude-opus-5-5';
const picks = (process.env.PICKS || '').split(',').filter(Boolean).map((id) => ({ id, name: loadDesigners().profiles[id]?.name || id }));
const llm = makeLlm({ id: process.env.PROVIDER || 'claude-code' });
const call = async (prompt, images) => (await llm({ prompt, images, model, maxTurns: 1, temperature: 0 })).text;
const out = { brief: brief.slice(0, 200), picks: picks.map((p) => p.id), results: [] };
for (const f of files) {
  const res = await sliceImage(`data:image/png;base64,${fs.readFileSync(f).toString('base64')}`, { targetWidth: 800, sliceHeight: 1500, maxSlices: 9 });
  const panel = await runDesignerPanel({ call, picks, images: res.slices, brief, surface, resultNote: `images 1–${res.slices.length} = the design, top to bottom${res.truncated ? ' (cut off)' : ''}.`, useCache: false });
  out.results.push({ file: f, ui: panel?.ui ?? null, ux: panel?.ux ?? null, score: panel?.score ?? null, judges: (panel?.judges || []).map((j) => ({ id: j.id, ui: j.ui.score, ux: j.ux.score, verdict: j.verdict, fixes: j.fixes })) });
  console.error(f, panel?.ui, panel?.ux);
}
console.log(JSON.stringify(out, null, 1));
process.exit(0);
