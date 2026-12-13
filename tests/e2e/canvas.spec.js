import { test, expect, frame, rect, text, doc } from './helpers.js';

const seed = () =>
  doc([
    frame('A', 0, 0, 400, 300, { name: 'Layar A', layout: 'none', children: [rect('r1', 40, 40, 120, 80), rect('r2', 220, 40, 120, 80), text('t1', 'Halo dunia', { x: 40, y: 200, width: 200 })] }),
    frame('B', 600, 0, 300, 300, { name: 'Layar B', layout: 'none' }),
  ]);

async function setup(app) {
  await app.server.load(seed());
  await app.page.waitForFunction(() => window.__minipen.client.doc.children.length === 2);
  await app.page.waitForTimeout(400); // let the initial "fit all" run first
  await app.ed((e) => e.setView({ x: 100, y: 100, z: 1 }));
  await app.page.waitForTimeout(50);
}

test('klik memilih anak langsung layar, shift menambah, Esc ke induk', async ({ app, page }) => {
  await setup(app);
  const c = await app.center('r1');
  await page.mouse.click(c.x, c.y);
  expect(await app.selection()).toEqual(['r1']);
  const c2 = await app.center('r2');
  await page.keyboard.down('Shift');
  await page.mouse.click(c2.x, c2.y);
  await page.keyboard.up('Shift');
  expect((await app.selection()).sort()).toEqual(['r1', 'r2']);
  // click on the screen's empty area selects the screen
  const a = await app.box('A');
  await page.mouse.click(a.x + 380, a.y + 280);
  expect(await app.selection()).toEqual(['A']);
  // click on empty canvas clears
  await page.mouse.click(a.x + 520, a.y + 500);
  expect(await app.selection()).toEqual([]);
});

test('seret memindah, snapping ke tepi saudara, dan undo/redo', async ({ app, page }) => {
  await setup(app);
  const c = await app.center('r2');
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  // drag so r2.y ends ~3px off r1's top (40) → snaps to 40; x moves by 30
  await page.mouse.move(c.x + 15, c.y + 2, { steps: 4 });
  await page.mouse.move(c.x + 30, c.y + 3, { steps: 4 });
  const guides = await app.ed((e) => e.guides.length);
  expect(guides).toBeGreaterThan(0);
  await page.mouse.up();
  let n = await app.node('r2');
  expect(n.x).toBe(250);
  expect(n.y).toBe(40);
  await app.expectInSync();
  await page.keyboard.press('Meta+z');
  await expect.poll(async () => (await app.node('r2')).x).toBe(220);
  await page.keyboard.press('Meta+Shift+z');
  await expect.poll(async () => (await app.node('r2')).x).toBe(250);
  await app.expectInSync();
});

test('resize lewat handle, shift menjaga rasio, alt dari tengah', async ({ app, page }) => {
  await setup(app);
  const c = await app.center('r1');
  await page.mouse.click(c.x, c.y);
  const b = await app.box('r1');
  // bottom-right handle
  await page.mouse.move(b.x + b.width, b.y + b.height);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width + 40, b.y + b.height + 20, { steps: 5 });
  await page.mouse.up();
  let n = await app.node('r1');
  expect([n.width, n.height]).toEqual([160, 100]);
  // shift: keep ratio 160:100
  const b2 = await app.box('r1');
  await page.mouse.move(b2.x + b2.width, b2.y + b2.height);
  await page.keyboard.down('Shift');
  await page.mouse.down();
  await page.mouse.move(b2.x + b2.width + 80, b2.y + b2.height + 5, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  n = await app.node('r1');
  expect(n.width / n.height).toBeCloseTo(1.6, 1);
  // alt: from center → x shifts left by the same amount the width grows on the right
  const before = await app.node('r1');
  const b3 = await app.box('r1');
  await page.mouse.move(b3.x + b3.width, b3.y + b3.height / 2);
  await page.keyboard.down('Alt');
  await page.mouse.down();
  await page.mouse.move(b3.x + b3.width + 10, b3.y + b3.height / 2, { steps: 3 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  n = await app.node('r1');
  expect(n.width).toBe(before.width + 20);
  expect(n.x).toBe(before.x - 10);
  await app.expectInSync();
});

test('marquee memilih node yang tersentuh', async ({ app, page }) => {
  await setup(app);
  const a = await app.box('A');
  const b = await app.box('B');
  // start on empty canvas above-left of A and cover A and part of B
  await page.mouse.move(a.x - 30, a.y - 30);
  await page.mouse.down();
  await page.mouse.move(b.x + 20, b.y + 50, { steps: 6 });
  await page.mouse.up();
  expect((await app.selection()).sort()).toEqual(['A', 'B']);
  // marquee inside a screen selects its children
  await page.mouse.click(a.x + 520, a.y + 500); // clear
  await page.mouse.move(a.x + 20, a.y + 20);
  await page.mouse.down();
  await page.mouse.move(a.x + 240, a.y + 140, { steps: 6 });
  await page.mouse.up();
  expect((await app.selection()).sort()).toEqual(['r1', 'r2']);
});

test('pan (spasi+seret, scroll) dan zoom (ctrl+scroll, shift+1, shift+0)', async ({ app, page }) => {
  await setup(app);
  const v0 = await app.ed((e) => ({ ...e.view }));
  const cv = await app.canvas().boundingBox();
  await page.mouse.move(cv.x + 400, cv.y + 400);
  await page.keyboard.down('Space');
  await page.mouse.down();
  await page.mouse.move(cv.x + 450, cv.y + 430, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up('Space');
  let v = await app.ed((e) => ({ ...e.view }));
  expect([v.x - v0.x, v.y - v0.y]).toEqual([50, 30]);
  await page.mouse.wheel(0, 100);
  await page.waitForTimeout(50);
  v = await app.ed((e) => ({ ...e.view }));
  expect(v.y).toBeCloseTo(v0.y + 30 - 100, 0);
  // ctrl+wheel zooms around the cursor: the world point under the cursor stays put
  const p = { x: cv.x + 300, y: cv.y + 250 };
  const [w0x, w0y] = await app.ed((e, c, p) => e.screenToWorld(p.x, p.y), p);
  await page.mouse.move(p.x, p.y);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -200);
  await page.keyboard.up('Control');
  await page.waitForTimeout(50);
  const z1 = await app.ed((e) => e.view.z);
  expect(z1).toBeGreaterThan(1);
  const [w1x, w1y] = await app.ed((e, c, p) => e.screenToWorld(p.x, p.y), p);
  expect(w1x).toBeCloseTo(w0x, 0);
  expect(w1y).toBeCloseTo(w0y, 0);
  await page.keyboard.press('Shift+0');
  await expect.poll(() => app.ed((e) => e.view.z)).toBe(1);
  await page.keyboard.press('Shift+1');
  await expect.poll(async () => {
    const a = await app.box('A');
    const b = await app.box('B');
    return a.x >= cv.x && b.x + b.width <= cv.x + cv.width;
  }).toBe(true);
});

test('edit teks di tempat: klik ganda, ketik, Esc menyimpan', async ({ app, page }) => {
  await setup(app);
  const c = await app.center('t1');
  await page.mouse.dblclick(c.x, c.y);
  await expect.poll(() => app.ed((e) => e.editingTextId)).toBe('t1');
  await page.keyboard.press('Meta+a');
  await page.keyboard.type('Teks baru');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await app.node('t1')).content).toBe('Teks baru');
  expect(await app.selection()).toEqual(['t1']);
  await app.expectInSync();
  await page.keyboard.press('Meta+z');
  await expect.poll(async () => (await app.node('t1')).content).toBe('Halo dunia');
});

test('nudge panah, duplikat, hapus, group/ungroup, urutan-z', async ({ app, page }) => {
  await setup(app);
  const c = await app.center('r1');
  await page.mouse.click(c.x, c.y);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  await expect.poll(async () => { const n = await app.node('r1'); return [n.x, n.y]; }).toEqual([41, 50]);
  await page.keyboard.press('Meta+d');
  await expect.poll(async () => (await app.ed((e, c) => c.doc.children[0].children.length))).toBe(4);
  const dup = (await app.selection())[0];
  expect(dup).not.toBe('r1');
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await app.ed((e, c) => c.doc.children[0].children.length))).toBe(3);
  // group r1 + r2
  const c1 = await app.center('r1');
  await page.mouse.click(c1.x, c1.y);
  await expect.poll(() => app.selection()).toEqual(['r1']);
  const c2 = await app.center('r2');
  await page.keyboard.down('Shift');
  await page.mouse.click(c2.x, c2.y);
  await page.keyboard.up('Shift');
  await expect.poll(async () => (await app.selection()).sort()).toEqual(['r1', 'r2']);
  await page.keyboard.press('Meta+g');
  await expect.poll(async () => (await app.node('r1')) && (await app.ed((e, c) => c.doc.children[0].children.length))).toBe(2);
  const g = (await app.selection())[0];
  expect((await app.node(g)).children.map((x) => x.id)).toEqual(['r1', 'r2']);
  await page.keyboard.press('Meta+Shift+g');
  await expect.poll(async () => (await app.ed((e, c) => c.doc.children[0].children.map((x) => x.id)))).toEqual(['r1', 'r2', 't1']);
  // send r1 to front
  await page.mouse.click(c1.x, c1.y);
  await expect.poll(() => app.selection()).toEqual(['r1']);
  await page.keyboard.press('Meta+Alt+]');
  await expect.poll(async () => (await app.ed((e, c) => c.doc.children[0].children.map((x) => x.id)))).toEqual(['r2', 't1', 'r1']);
  await app.expectInSync();
});

test('salin/tempel antar layar', async ({ app, page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await setup(app);
  const c = await app.center('r1');
  await page.mouse.click(c.x, c.y);
  await page.keyboard.press('Meta+c');
  const b = await app.box('B');
  await page.mouse.click(b.x + 150, b.y + 150);
  expect(await app.selection()).toEqual(['B']);
  await page.keyboard.press('Meta+v');
  await expect.poll(async () => ((await app.node('B')).children || []).length).toBe(1);
  await app.expectInSync();
});
