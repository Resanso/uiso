// Drives the real UI in headless Chromium: adds the demo reference by URL, sends a brief, waits for the
// agent (mock or live) to finish, and saves screenshots to docs/screenshots/.
import { chromium } from 'playwright';
import fs from 'node:fs';
import { exportNodes } from '../server/executor.js';
import { closeBrowser } from '../server/layout.js';

process.env.MINI_PEN_PROVIDER ||= 'mock'; // scripted demo by default; set MINI_PEN_PROVIDER=claude-code to use the real model
process.env.PORT ||= '5181';
const { start, session } = await import('../server/index.js');
const srv = await start();
const BASE = `http://localhost:${process.env.PORT}`;
const out = 'docs/screenshots';
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1680, height: 1000 }, deviceScaleFactor: 2 });
p.on('pageerror', (e) => console.log('pageerror', e.message));
p.on('dialog', (d) => d.accept());
await fetch(`${BASE}/api/new`, { method: 'POST' });
await p.goto(BASE);
await p.waitForSelector('.chat');
await p.screenshot({ path: `${out}/01-kosong.png` });

await p.fill('input[type=url]', `${BASE}/demo/halaman-lama.html`);
await p.click('button:has-text("Tambah referensi")');
await p.waitForSelector('.pending', { timeout: 60000 });
await p.fill('.composer textarea', 'Redesign halaman langganan kopi ini supaya terasa premium dan tenang. Target: pekerja kantoran 25–40 tahun. Pertahankan semua konten asli, buang kesan promo norak.');
await p.selectOption('.composer select >> nth=0', 'editorial-hangat');
await p.click('.composer button.primary');
await p.waitForSelector('.donebar', { timeout: 300000 });
await p.waitForTimeout(1500);
await p.click('button:has-text("Paskan")');
await p.waitForTimeout(1200);
await p.screenshot({ path: `${out}/02-redesign-selesai.png` });

// select the hero headline of the redesign to show the properties panel
const design = session.doc.children.find((c) => c.name?.startsWith('Desain'));
await p.evaluate((id) => {
  const el = document.querySelector(`.world [data-id="${id}"] [data-name="Judul"]`);
  el?.scrollIntoView();
}, design.id);
const box = await p.locator(`.world [data-id="${design.id}"] [data-name="Judul"]`).boundingBox();
await p.mouse.click(box.x + 20, box.y + 10);
await p.waitForTimeout(500);
// open first tool card to show code + verification
await p.locator('.tool-head').nth(3).click();
await p.waitForTimeout(400);
await p.screenshot({ path: `${out}/03-properti-dan-verifikasi.png` });

const png = await exportNodes(session, [design.id], 'png');
fs.copyFileSync(png.file, `${out}/04-hasil-redesign.png`);
const ref = session.doc.children.find((c) => c.role === 'reference');
const refShot = await exportNodes(session, [ref.id], 'png');
fs.copyFileSync(refShot.file, `${out}/00-referensi-lama.png`);
fs.writeFileSync('projects/contoh-redesign.json', JSON.stringify(session.doc, null, 2));
console.log('Screenshots in', out);
await b.close();
await closeBrowser();
srv.close();
process.exit(0);
