// Opens the running UI in headless Chromium and takes a screenshot every N seconds (proves live sync + AI cursor).
import { chromium } from 'playwright';
import fs from 'node:fs';
const [outDir = 'projects/watch-ui/live', every = '20', max = '60'] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1680, height: 1000 } });
await p.goto('http://localhost:5178');
for (let i = 0; i < Number(max); i++) {
  await p.waitForTimeout(Number(every) * 1000);
  await p.screenshot({ path: `${outDir}/live-${String(i).padStart(2, '0')}.png` });
  const busy = await p.evaluate(() => !!document.querySelector('.status.live'));
  if (!busy && i > 2) break;
}
await b.close();
