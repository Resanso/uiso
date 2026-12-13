// The five rough edges from the padmob test (coba design), through the real UI.
import { test, expect, frame, rect, text, doc } from './helpers.js';

const J = JSON.stringify;

test('⌘Z saat AI bekerja hanya membatalkan perubahan user; setelah run, seluruh run AI satu langkah undo', async ({ app, page, server }) => {
  test.setTimeout(90_000);
  await server.load(doc([frame('S', 0, 0, 1200, 800, { name: 'Layar', layout: 'none', children: [rect('u1', 40, 40, 120, 80, { name: 'Milik user' })] })]));
  await page.waitForFunction(() => window.__minipen.client.doc.children.length === 1);
  await page.waitForTimeout(400);
  await app.ed((e) => e.setView({ x: 100, y: 100, z: 0.5 }));
  const step = (from, n) => `for (let i = ${from}; i < ${from + n}; i++) { Insert("S", { id: "ai" + i, type: "rectangle", x: 300 + i * 50, y: 300, width: 40, height: 40, fill: "#d9734a" }); await Pause(i % 6 === 5 ? 1500 : 150); } return 1;`;
  await server.script([
    { title: 'Langkah satu', code: step(0, 6) },
    { title: 'Langkah dua', code: step(6, 6) },
    { title: 'Langkah tiga', code: step(12, 6) },
  ]);
  // wait until the first AI step is finished (in the run group), while the run goes on
  await expect.poll(async () => (await server.state()).doc.children[0].children.length, { timeout: 20_000 }).toBeGreaterThan(7);
  expect((await server.state()).busy).toBe(true);
  const c = await app.center('u1');
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(c.x + 30, c.y + 10, { steps: 4 });
  await page.mouse.move(c.x + 60, c.y + 20, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await server.state()).doc.children[0].children.find((n) => n.id === 'u1').x).toBe(160);
  const aiBefore = (await server.state()).doc.children[0].children.length;
  await page.keyboard.press('Meta+z');
  await expect.poll(async () => (await server.state()).doc.children[0].children.find((n) => n.id === 'u1').x).toBe(40);
  // the AI's nodes were not touched by the user's ⌘Z
  expect((await server.state()).doc.children[0].children.length).toBeGreaterThanOrEqual(aiBefore);
  expect((await server.state()).busy).toBe(true);
  // nothing else of the user's: a second ⌘Z is refused with a message instead of reverting the AI
  const n0 = (await server.state()).doc.children[0].children.length;
  await page.keyboard.press('Meta+z');
  await expect(page.locator('.toast, [role=alert]').filter({ hasText: 'AI sedang bekerja' }).first()).toBeVisible();
  expect((await server.state()).doc.children[0].children.length).toBeGreaterThanOrEqual(n0);
  await server.waitIdle(30_000);
  const s = await server.state();
  expect(s.doc.children[0].children.length).toBe(19);
  expect(s.history.undoLabel).toMatch(/\(3 langkah\)$/);
  await expect(page.getByTestId('undo')).toBeEnabled();
  await page.keyboard.press('Meta+z'); // the whole run at once
  await expect.poll(async () => (await server.state()).doc.children[0].children.map((n) => n.id)).toEqual(['u1']);
  await page.keyboard.press('Meta+Shift+z');
  await expect.poll(async () => (await server.state()).doc.children[0].children.length).toBe(19);
  await app.expectInSync();
});

test('klik ganda pada teks yang bersarang dalam langsung mengedit; Enter juga', async ({ app, page, server }) => {
  const deep = frame('S', 0, 0, 600, 400, {
    name: 'Layar',
    layout: 'vertical',
    padding: 24,
    children: [frame('main', 0, 0, 500, 300, { layout: 'vertical', padding: 16, children: [frame('card', 0, 0, 400, 200, { layout: 'vertical', padding: 16, children: [frame('head', 0, 0, 300, 60, { layout: 'vertical', children: [text('deep', 'Ringkasan hari ini', { fontSize: 20 })] })] })] })],
  });
  await server.load(doc([deep]));
  await page.waitForFunction(() => window.__minipen.client.doc.children.length === 1);
  await page.waitForTimeout(400);
  await app.ed((e) => e.setView({ x: 100, y: 100, z: 1 }));
  const c = await app.center('deep');
  await page.mouse.dblclick(c.x, c.y);
  await expect.poll(() => app.ed((e) => e.editingTextId)).toBe('deep');
  await page.keyboard.press('Meta+a');
  await page.keyboard.type('Ringkasan penjualan');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await app.node('deep')).content).toBe('Ringkasan penjualan');
  // double-click on a frame (not text) still drills one level only
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await app.ed((e) => e.select(['S']));
  const card = await app.box('card');
  await page.mouse.dblclick(card.x + card.width - 6, card.y + card.height - 6);
  expect(await app.ed((e) => e.editingTextId)).toBeFalsy();
  expect(['main', 'card']).toContain((await app.selection())[0]);
  // Enter on a selected text starts editing
  await app.ed((e) => e.select(['deep']));
  await page.keyboard.press('Enter');
  await expect.poll(() => app.ed((e) => e.editingTextId)).toBe('deep');
  await page.keyboard.press('Escape');
  await app.expectInSync();
});

test('tab Design engine tetap terbuka setelah Generate dan menampilkan aktivitas AI', async ({ app, page, server }) => {
  test.setTimeout(120_000);
  await server.api('/api/design/refs', { url: `${server.url}/demo/ref-saas.html` });
  await server.api('/api/design/spec', {});
  await page.getByTestId('tab-design').click();
  await page.getByTestId('engine-brief').fill('/skrip ' + J([{ title: 'Kotak', code: `Insert(DOC, {id:"L", type:"frame", name:"Layar", x:0, y:0, width:800, height:400}); await Pause(1500); return 1;` }]));
  await page.getByTestId('engine-run').click();
  await expect(page.getByTestId('engine-activity')).toBeVisible();
  await expect(page.getByTestId('tab-design')).toHaveAttribute('aria-selected', 'true');
  await server.waitIdle(60_000);
  await expect(page.getByTestId('tab-design')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('design-engine')).toBeVisible();
  // the choice survives a reload
  await page.reload();
  await page.waitForFunction(() => window.__minipen?.client?.status === 'live');
  await expect(page.getByTestId('tab-design')).toHaveAttribute('aria-selected', 'true');
  app.loads = () => 1;
});

test('log chat run panjang utuh setelah restart server', async ({ app, page, server }) => {
  test.setTimeout(90_000);
  // 40 steps; the volume case (13k+ events, far over the old 4000 cut) is in tests/unit/chatlog.test.js
  const steps = Array.from({ length: 40 }, (_, i) => ({ title: 'Langkah ' + i, text: 'Teks langkah ' + i, code: 'return 1;' }));
  await server.script(steps);
  await server.waitIdle(60_000);
  const before = (await server.state()).log;
  await server.restart();
  const after = (await server.state()).log;
  expect(after.slice(0, before.length)).toEqual(before);
  expect(after[0].type).toBe('user');
  await page.reload();
  await page.waitForFunction(() => window.__minipen?.client?.status === 'live');
  await expect(page.locator('.msg.user, [data-kind=user]').first()).toBeVisible();
  await expect(page.getByText('Langkah 39').first()).toBeVisible();
  app.loads = () => 1;
});
