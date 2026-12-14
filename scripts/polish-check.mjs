// Polish checks (server/design/critique.js polishChecks) on frames of a saved project, rendered like the engine does.
// Usage: BASE=http://localhost:5178 node scripts/polish-check.mjs projects/x.json frameId [frameId …]
import fs from 'node:fs';
import { probeDoc, setBaseUrl, closeBrowser } from '../server/layout.js';
import { polishChecks } from '../server/design/critique.js';

const [file, ...ids] = process.argv.slice(2);
setBaseUrl(process.env.BASE || 'http://localhost:5178');
const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
const doc = raw.doc || raw;
const out = {};
for (const id of ids) {
  const top = doc.children.find((c) => c.id === id);
  const probe = await probeDoc(doc, id, { theme: top?.theme });
  const checks = polishChecks(probe);
  out[id] = { name: top?.name, failed: checks.filter((c) => !c.pass).length, checks: checks.map((c) => ({ id: c.id, pass: c.pass, detail: c.detail })) };
  console.error(`${id} ${top?.name}: ${checks.filter((c) => !c.pass).map((c) => c.id).join(', ') || 'semua lulus'}`);
}
console.log(JSON.stringify(out, null, 1));
await closeBrowser();
