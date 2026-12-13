// Scripted AI sessions through the real chat → executor → DocStore → SSE → canvas pipeline.
// Each test ends with app.expectInSync(): canvas DOM == client doc == server doc == autosave on disk, and
// the page was never reloaded.
import { test, expect, frame, rect, doc } from './helpers.js';

const J = JSON.stringify;
const seed = () => doc([frame('S', 0, 0, 1200, 800, { name: 'Layar', layout: 'none', children: [rect('u1', 40, 40, 120, 80, { name: 'Milik user' })] })]);

/** Snippet: insert n rectangles into parent, pausing (a yield point, like a real measurement) every `every`. */
function boxes(parent, from, n, { every = 1, pause = 120 } = {}) {
  return `for (let i = ${from}; i < ${from + n}; i++) {
  Insert(${J(parent)}, { id: "ai" + i, type: "rectangle", name: "AI " + i, x: 200 + (i % 20) * 45, y: 40 + Math.floor(i / 20) * 45, width: 40, height: 40, fill: "#d9734a" });
  if (${every} && (i + 1) % ${every} === 0) await Pause(${pause});
}
return "ok";`;
}

async function setup(app) {
  await app.server.load(seed());
  await app.page.waitForFunction(() => window.__minipen.client.doc.children.length === 1);
  await app.page.waitForTimeout(400);
}
const domCount = (page) => page.evaluate(() => document.querySelectorAll('[data-testid=world] [data-id^="ai"]').length);

test('setiap op AI langsung muncul di kanvas (sebelum langkah selesai) dan kursor AI terlihat', async ({ app, page, server }) => {
  await setup(app);
  await server.script([{ title: 'Kotak satu per satu', code: boxes('S', 0, 8, { every: 1, pause: 300 }) }]);
  // nodes appear one by one while the snippet is still running
  const seen = [];
  const t0 = Date.now();
  while (Date.now() - t0 < 15000) {
    const n = await domCount(page);
    if (!seen.length || seen[seen.length - 1] !== n) seen.push(n);
    if (n >= 3) break;
    await page.waitForTimeout(40);
  }
  const busy = (await server.state()).busy;
  expect(busy, 'snippet still running while nodes are already on the canvas').toBe(true);
  expect(seen.filter((n) => n > 0 && n < 8).length, `incremental counts ${seen}`).toBeGreaterThanOrEqual(2);
  const ai = await app.ed((e) => ({ shown: e.overlay.ai.shown, active: e.overlay.ai.active, target: e.overlay.ai.targetId }));
  expect(ai.active).toBe(true);
  expect(ai.target).toMatch(/^ai\d/);
  await server.waitIdle();
  await expect.poll(() => domCount(page)).toBe(8);
  // one history entry for the whole AI step, shared with the user's undo
  const h = (await server.state()).history;
  expect(h.undoLabel).toBe('AI: Kotak satu per satu');
  await app.expectInSync();
  await page.mouse.click(5, 300); // focus the page, not an input
  await page.getByTestId('canvas').click({ position: { x: 700, y: 850 } });
  await page.keyboard.press('Meta+z');
  await expect.poll(() => domCount(page)).toBe(0);
  await page.keyboard.press('Meta+Shift+z');
  await expect.poll(() => domCount(page)).toBe(8);
  await app.expectInSync();
});

test('burst cepat: ratusan op dalam beberapa langkah beruntun', async ({ app, page, server }) => {
  await setup(app);
  await server.script([
    { title: 'Burst 1', code: boxes('S', 0, 150, { every: 7, pause: 0 }), pause: 0 },
    { title: 'Burst 2', code: boxes('S', 150, 150, { every: 0 }), pause: 0 },
    { title: 'Ubah semua', code: `for (let i = 0; i < 300; i += 2) Update("ai" + i, { fill: "#2b6cb0" }); await Pause(0); for (let i = 1; i < 300; i += 3) Delete("ai" + i); return "ok";`, pause: 0 },
  ]);
  await server.waitIdle(60000);
  await expect.poll(() => domCount(page)).toBe(200);
  await app.expectInSync();
  const blue = await page.evaluate(() => getComputedStyle(document.querySelector('[data-id="ai0"]')).backgroundColor);
  expect(blue).toBe('rgb(43, 108, 176)');
});

test('koneksi putus berkali-kali saat AI bekerja: kanvas menyusul tanpa reload', async ({ app, page, server }) => {
  await setup(app);
  await server.script([{ title: 'Kotak', code: boxes('S', 0, 40, { every: 2, pause: 80 }) }]);
  for (let k = 0; k < 5; k++) {
    await page.waitForTimeout(250);
    await server.api('/api/debug/drop-connections', {});
  }
  await server.waitIdle();
  await expect.poll(() => domCount(page)).toBe(40);
  await app.expectInSync();
  const stats = await app.ed((e, c) => c.stats);
  expect(stats.reconnects || stats.resyncs || 0).toBeGreaterThanOrEqual(0);
});

test('server restart di tengah AI: desain tidak hilang, kanvas sama dengan dokumen tersimpan', async ({ app, page, server }) => {
  await setup(app);
  await server.script([{ title: 'Kotak lambat', code: boxes('S', 0, 30, { every: 1, pause: 150 }) }]);
  await expect.poll(() => domCount(page)).toBeGreaterThanOrEqual(5);
  await server.restart('SIGKILL'); // hard crash
  await expect.poll(() => page.evaluate(() => window.__minipen.client.status)).toBe('live');
  const s = await server.state();
  expect(s.busy).toBe(false);
  // the user's layer and the screen are still there; whatever the AI had streamed and saved is consistent
  const ids = JSON.stringify(s.doc);
  expect(ids).toContain('"u1"');
  expect(ids).toContain('"S"');
  await app.expectInSync();
  // the chat log says the run was interrupted
  expect(s.log.some((e) => e.type === 'error')).toBe(true);
  // and the app keeps working after the restart: a user edit and a new AI step
  await app.ed((e) => e.select(['u1']));
  await page.getByTestId('canvas').focus();
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(async () => (await app.node('u1')).x).toBe(50);
  await server.script([{ title: 'Setelah restart', code: `Insert("S", { id: "after", type: "rectangle", x: 10, y: 600, width: 50, height: 50, fill: "#000" }); return 1;` }]);
  await server.waitIdle();
  await expect.poll(async () => !!(await app.node('after'))).toBe(true);
  await app.expectInSync();
});

test('restart normal (SIGTERM) saat idle: dokumen dipulihkan apa adanya', async ({ app, page, server }) => {
  await setup(app);
  await server.script([{ title: 'Kotak', code: boxes('S', 0, 10, { every: 0 }) }]);
  await server.waitIdle();
  const before = (await server.state()).doc;
  await server.restart('SIGTERM');
  await expect.poll(() => page.evaluate(() => window.__minipen.client.status)).toBe('live');
  expect((await server.state()).doc).toEqual(before);
  await app.expectInSync();
});

test('user tetap bisa mengedit saat AI bekerja; edit user tidak tertimpa', async ({ app, page, server }) => {
  await setup(app);
  await server.script([{ title: 'Kotak lambat', code: boxes('S', 0, 20, { every: 1, pause: 150 }) }]);
  await expect.poll(() => domCount(page)).toBeGreaterThanOrEqual(2);
  // drag the user's rectangle while the AI is inserting
  const b = await app.box('u1');
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2 + 300, { steps: 12 });
  await page.mouse.up();
  const moved = await app.node('u1');
  expect(moved.y).toBeGreaterThan(200);
  // rename via the layers panel while the AI still runs
  await page.getByTestId('layer-u1').dblclick();
  await page.getByTestId('rename-input').fill('Diubah saat AI jalan');
  await page.keyboard.press('Enter');
  expect((await server.state()).busy).toBe(true);
  await server.waitIdle();
  await expect.poll(() => domCount(page)).toBe(20);
  const s = await server.state();
  const u1 = s.doc.children[0].children.find((n) => n.id === 'u1');
  expect(u1.y).toBe(moved.y);
  expect(u1.name).toBe('Diubah saat AI jalan');
  await app.expectInSync();
});

test('langkah AI yang gagal hanya membatalkan edit AI, edit user di tengahnya tetap', async ({ app, page, server }) => {
  await setup(app);
  await server.script([{ title: 'Gagal', code: boxes('S', 0, 6, { every: 1, pause: 200 }).replace('return "ok";', 'throw new Error("sengaja gagal");') }]);
  await expect.poll(() => domCount(page)).toBeGreaterThanOrEqual(2);
  await app.ed((e) => e.select(['u1']));
  await page.getByTestId('canvas').focus();
  await page.keyboard.press('Shift+ArrowDown');
  await expect.poll(async () => (await app.node('u1')).y).toBe(50);
  await server.waitIdle();
  await expect.poll(() => domCount(page)).toBe(0);
  expect((await server.state()).doc.children[0].children.find((n) => n.id === 'u1').y).toBe(50);
  await app.expectInSync();
});

test('dua tab: edit di satu tab tampil di tab lain, AI tampil di keduanya', async ({ app, page, server, context }) => {
  await setup(app);
  const p2 = await context.newPage();
  await p2.goto(server.url);
  await p2.waitForFunction(() => window.__minipen?.client?.status === 'live');
  await app.ed((e) => e.select(['u1']));
  await page.getByTestId('canvas').focus();
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(() => p2.evaluate(() => window.__minipen.client.doc.children[0].children[0].x)).toBe(50);
  await server.script([{ title: 'Kotak', code: boxes('S', 0, 5, { every: 1, pause: 50 }) }]);
  await server.waitIdle();
  await expect.poll(() => domCount(p2)).toBe(5);
  await app.expectInSync();
  await p2.close();
});
