// Visual check of the live AI cursor + follow camera using the mock provider (no model quota).
process.env.MINI_PEN_PROVIDER = 'mock';
process.env.PORT ||= '5184';
const { chromium } = await import('playwright');
const fs = await import('node:fs');
const { start } = await import('../server/index.js');
const srv = await start();
const BASE = `http://localhost:${process.env.PORT}`;
const out = process.argv[2] || 'docs/screenshots/cursor';
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1600, height: 950 } });
await fetch(`${BASE}/api/new`, { method: 'POST' });
await p.goto(BASE);
await p.waitForSelector('.canvas');
await fetch(`${BASE}/api/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'demo', preset: 'saas-premium' }) });
let shots = 0;
for (let i = 0; i < 40 && shots < 6; i++) {
  await p.waitForTimeout(700);
  const st = await p.evaluate(() => {
    const cur = document.querySelector('.ai-cursor');
    const c = document.querySelector('.canvas').getBoundingClientRect();
    const tops = [...document.querySelectorAll('.world > .top-host > [data-id]')].map((e) => e.getBoundingClientRect());
    const anyVisible = tops.some((r) => r.right > c.left && r.left < c.right && r.bottom > c.top && r.top < c.bottom);
    return { cursor: !!cur, anyVisible, tag: document.querySelector('.ai-tag')?.textContent };
  });
  if (st.cursor) {
    await p.screenshot({ path: `${out}/cursor-${shots}.png` });
    console.log(shots, JSON.stringify(st));
    shots++;
  }
}
await b.close();
srv.close();
process.exit(0);
