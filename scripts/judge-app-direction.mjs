// Stable judge on app-screen images with the owner's direction, outside a project (for rubric experiments).
// Usage: BRIEF_FILE=brief.txt NOTES_FILE=notes.txt node scripts/judge-app-direction.mjs a.png [b.png …]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DesignEngine } from '../server/design/engine.js';
import { makeLlm } from '../server/design/llm.js';
import { closeBrowser } from '../server/layout.js';

const files = process.argv.slice(2);
const de = new DesignEngine({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'judge-app-')) });
de.llm = makeLlm({ id: process.env.PROVIDER || 'claude-code' });
de.s.spec = { surface: process.env.SURFACE || 'app' };
de.s.research = { brief: process.env.BRIEF_FILE ? fs.readFileSync(process.env.BRIEF_FILE, 'utf8').trim() : '' };
const direction = process.env.NOTES_FILE ? fs.readFileSync(process.env.NOTES_FILE, 'utf8').trim() : '';
const out = [];
for (const f of files) {
  const src = `data:image/png;base64,${fs.readFileSync(f).toString('base64')}`;
  const j = await de.judgeImage(src, { samples: Number(process.env.SAMPLES || 3), useCache: false, direction });
  out.push({ file: path.basename(f), score: j.score, samples: j.samples, criteria: j.criteria });
  console.error(`${path.basename(f)}: ${j.score} (${(j.samples || []).join(', ')}) ${JSON.stringify(j.criteria)}`);
}
console.log(JSON.stringify(out, null, 1));
await closeBrowser();
