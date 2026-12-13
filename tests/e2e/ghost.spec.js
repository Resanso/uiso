// Regression (coba design, padmob run): Replace() of a text node by a frame with the same id changes the
// element tag (p -> div). The renderer created the new element but never removed the old one, and with two
// elements carrying one id every later render spawned another copy: "Kanal penjualan" ×8 ghosts in the
// sidebar of the canvas that watched the run.
import { test, expect, frame, doc } from './helpers.js';

const seed = () => doc([frame('S', 0, 0, 600, 800, { name: 'Layar', layout: 'vertical', gap: 8, children: [] })]);

test('teks diganti frame dengan id sama: tidak ada elemen hantu, render ulang tidak menggandakan', async ({ app, page, server }) => {
  await app.server.load(seed());
  await page.waitForFunction(() => window.__minipen.client.doc.children.length === 1);
  await page.waitForTimeout(400);
  await server.script([
    { title: 'Label', code: `Insert("S", {id:"lbl", type:"text", content:"Kanal", fontSize:12}); Insert("S", {type:"text", content:"Di bawah", fontSize:12}); return 1;` },
    { title: 'Jadi frame', code: `Replace("lbl", {type:"frame", layout:"vertical", padding:[8,8,4,8], children:[{type:"text", content:"Kanal penjualan", fontSize:12}]}); return 1;` },
    { title: 'Ubah lagi', code: `for (let i = 0; i < 4; i++) { Update("lbl", {padding:[8 + i * 4, 8, 4, 8]}); await Pause(60); } return 1;` },
  ]);
  await server.waitIdle();
  // a second run (one undo step per run) turns it back into text
  await server.script([{ title: 'Kembali jadi teks', code: `Replace("lbl", {type:"text", content:"Kanal akhir", fontSize:12}); return 1;` }]);
  await server.waitIdle();
  await app.settled();
  const dom = () => page.evaluate(() => ({ ids: [...document.querySelectorAll('[data-testid=world] [data-id="lbl"]')].length, texts: [...document.querySelectorAll('[data-testid=world] [data-type=text]')].map((e) => e.textContent) }));
  expect(await dom()).toEqual({ ids: 1, texts: ['Kanal akhir', 'Di bawah'] });
  // undo back to the frame version: still exactly one element for the id
  await page.keyboard.press('Meta+z');
  await expect.poll(async () => (await dom()).texts).toEqual(['Kanal penjualan', 'Di bawah']);
  expect((await dom()).ids).toBe(1);
  await app.expectInSync();
});
