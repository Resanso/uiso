// M2: layers panel, properties panel, auto layout, drawing tools, rotation, flow reorder.
import { test, expect, frame, rect, text, doc } from './helpers.js';

const seed = () =>
  doc([
    frame('S', 0, 0, 800, 600, {
      name: 'Layar',
      layout: 'none',
      children: [
        rect('r1', 40, 40, 120, 80, { name: 'Kotak satu' }),
        rect('r2', 220, 40, 120, 80, { name: 'Kotak dua' }),
        frame('F', 40, 200, 500, 140, { name: 'Baris', layout: 'none', fill: '#f1f1f1', children: [rect('c1', 20, 20, 80, 60), rect('c2', 140, 20, 80, 60), rect('c3', 260, 20, 80, 60)] }),
      ],
    }),
  ]);

async function setup(app) {
  await app.server.load(seed());
  await app.page.waitForFunction(() => window.__minipen.client.doc.children.length === 1);
  await app.page.waitForTimeout(400);
  await app.ed((e) => e.setView({ x: 60, y: 60, z: 1 }));
  await app.page.waitForTimeout(50);
}
const kids = (app, id) => app.ed((e, c, id) => {
  const walk = (ns) => { for (const n of ns || []) { if (n.id === id) return n; const f = walk(n.children); if (f) return f; } };
  return (walk(c.doc.children).children || []).map((x) => x.id);
}, id);

test('layer: ganti nama, sembunyikan, kunci, seret urutan', async ({ app, page }) => {
  await setup(app);
  // expand the screen in the layers tree by selecting a child on canvas
  const c = await app.center('r1');
  await page.mouse.click(c.x, c.y);
  await expect(page.getByTestId('layer-r1')).toBeVisible();
  // rename
  await page.getByTestId('layer-r1').dblclick();
  await page.getByTestId('rename-input').fill('Kartu utama');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await app.node('r1')).name).toBe('Kartu utama');
  // hide → gone from the canvas; show again
  await page.getByTestId('layer-r2').hover();
  await page.getByTestId('eye-r2').click();
  await expect.poll(async () => (await app.node('r2')).visible).toBe(false);
  await expect(page.locator('[data-testid=world] [data-id="r2"]')).toHaveCount(0);
  await page.getByTestId('eye-r2').click();
  await expect(page.locator('[data-testid=world] [data-id="r2"]')).toHaveCount(1);
  // lock → canvas click on it no longer selects it (selects the screen instead)
  await page.getByTestId('layer-r2').hover();
  await page.getByTestId('lock-r2').click();
  await expect.poll(async () => (await app.node('r2')).locked).toBe(true);
  await page.mouse.click(c.x + 600, c.y + 500); // empty
  const c2 = await app.center('r2');
  await page.mouse.click(c2.x, c2.y);
  expect(await app.selection()).not.toContain('r2');
  // locked layers do not move when dragged
  await page.mouse.move(c2.x, c2.y);
  await page.mouse.down();
  await page.mouse.move(c2.x + 50, c2.y + 50, { steps: 5 });
  await page.mouse.up();
  expect((await app.node('r2')).x).toBe(220);
  // drag-reorder in the layers panel: r1 (bottom of the absolute stack) above F (top)
  expect(await kids(app, 'S')).toEqual(['r1', 'r2', 'F']);
  const src = page.getByTestId('layer-r1');
  const dst = await page.getByTestId('layer-F').boundingBox();
  await src.dragTo(page.getByTestId('layer-F'), { targetPosition: { x: 40, y: 2 } });
  await expect.poll(() => kids(app, 'S')).toEqual(['r2', 'F', 'r1']);
  expect(dst).toBeTruthy();
  await app.expectInSync();
});

test('properti: X/Y/W/H, nama, dan ekspresi matematika', async ({ app, page }) => {
  await setup(app);
  const c = await app.center('r1');
  await page.mouse.click(c.x, c.y);
  await page.getByTestId('prop-x').fill('100');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await app.node('r1')).x).toBe(100);
  await page.getByTestId('prop-w').fill('120*2');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await app.node('r1')).width).toBe(240);
  await page.getByTestId('prop-name').fill('Header');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await app.node('r1')).name).toBe('Header');
  // the canvas reflects the new geometry
  const b = await app.box('r1');
  expect(Math.round(b.width)).toBe(240);
  await app.expectInSync();
});

test('auto layout: Shift+A, arah, gap, padding, isi/peluk, perataan', async ({ app, page }) => {
  await setup(app);
  await app.ed((e) => e.select(['F']));
  await page.getByTestId('canvas').focus();
  await page.keyboard.press('Shift+a');
  await expect.poll(async () => (await app.node('F')).layout).toBe('horizontal');
  let f = await app.node('F');
  expect(f.gap).toBe(40); // inferred from the existing spacing: 140 - (20 + 80)
  expect(await kids(app, 'F')).toEqual(['c1', 'c2', 'c3']);
  // gap via the panel
  await page.getByTestId('al-gap').fill('16');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await app.node('F')).gap).toBe(16);
  const b1 = await app.box('c1');
  const b2 = await app.box('c2');
  expect(Math.round(b2.x - (b1.x + b1.width))).toBe(16);
  // vertical
  await page.getByTestId('al-direction').getByRole('radio', { name: 'Vertikal' }).click();
  await expect.poll(async () => (await app.node('F')).layout).toBe('vertical');
  // padding
  await page.getByTestId('al-pad-h').fill('24');
  await page.keyboard.press('Enter');
  await expect.poll(async () => JSON.stringify((await app.node('F')).padding)).toContain('24');
  // frame hugs its content in both directions
  await page.getByTestId('sizing-y').selectOption('hug');
  await expect.poll(async () => (await app.node('F')).height).toBe('fit_content');
  // child fills the width
  await app.ed((e) => e.select(['c2']));
  await page.getByTestId('sizing-x').selectOption('fill');
  await expect.poll(async () => (await app.node('c2')).width).toBe('fill_container');
  const fb = await app.box('F');
  const cb = await app.box('c2');
  expect(Math.round(cb.width)).toBe(Math.round(fb.width - 48));
  // alignment: center
  await app.ed((e) => e.select(['F']));
  await page.getByTestId('al-align').getByRole('button', { name: 'Ratakan tengah tengah' }).click();
  await expect.poll(async () => (await app.node('F')).alignItems).toBe('center');
  // remove auto layout keeps positions
  const before = await app.box('c3');
  await page.getByTestId('al-remove').click();
  await expect.poll(async () => (await app.node('F')).layout).toBe('none');
  const after = await app.box('c3');
  expect(Math.round(after.x)).toBe(Math.round(before.x));
  expect(Math.round(after.y)).toBe(Math.round(before.y));
  await app.expectInSync();
});

test('seret di dalam auto layout mengubah urutan (garis sisip)', async ({ app, page }) => {
  await setup(app);
  await app.ed((e) => e.select(['F']));
  await page.getByTestId('canvas').focus();
  await page.keyboard.press('Shift+a');
  await expect.poll(async () => (await app.node('F')).layout).toBe('horizontal');
  await page.waitForTimeout(100);
  const a = await app.center('c1');
  const c = await app.center('c3');
  await page.mouse.dblclick(a.x, a.y); // enter the selected frame
  await expect.poll(() => app.selection()).toEqual(['c1']);
  await page.waitForTimeout(400);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(c.x + 30, c.y, { steps: 10 });
  const ins = await app.ed((e) => !!e.insertion);
  expect(ins).toBe(true);
  await page.mouse.up();
  await expect.poll(() => kids(app, 'F')).toEqual(['c2', 'c3', 'c1']);
  await app.expectInSync();
});

test('alat: R menggambar persegi, F frame, T teks baru', async ({ app, page }) => {
  await setup(app);
  await app.ed((e) => e.setView({ x: 60, y: 60, z: 0.5 })); // world = 2 × screen offset
  await page.waitForTimeout(50);
  const s = await app.box('S');
  await page.getByTestId('canvas').focus();
  await page.keyboard.press('r');
  await page.mouse.move(s.x + 200, s.y + 200);
  await page.mouse.down();
  await page.mouse.move(s.x + 250, s.y + 230, { steps: 5 });
  await page.mouse.up();
  let sel = await app.selection();
  expect(sel.length).toBe(1);
  let n = await app.node(sel[0]);
  expect([n.type, n.x, n.y, n.width, n.height]).toEqual(['rectangle', 400, 400, 100, 60]);
  expect(await kids(app, 'S')).toContain(sel[0]);
  expect(await app.ed((e) => e.tool)).toBe('select');
  // frame on the empty canvas → new top-level frame
  await page.keyboard.press('f');
  await page.mouse.move(s.x + 450, s.y + 0);
  await page.mouse.down();
  await page.mouse.move(s.x + 550, s.y + 75, { steps: 5 });
  await page.mouse.up();
  sel = await app.selection();
  n = await app.node(sel[0]);
  expect(n.type).toBe('frame');
  expect(await app.ed((e, c) => c.doc.children.length)).toBe(2);
  // text: click → edit → type → escape
  await page.keyboard.press('t');
  await page.mouse.click(s.x + 200, s.y + 260);
  await expect.poll(() => app.ed((e) => e.editingTextId)).toBeTruthy();
  await page.keyboard.type('Judul baru');
  await page.keyboard.press('Escape');
  sel = await app.selection();
  await expect.poll(async () => (await app.node(sel[0]))?.content).toBe('Judul baru');
  await app.expectInSync();
});

test('rotasi lewat zona di luar sudut, dan lewat panel', async ({ app, page }) => {
  await setup(app);
  const c = await app.center('r1');
  await page.mouse.click(c.x, c.y);
  const b = await app.box('r1');
  // top-right corner, 12px outside
  await page.mouse.move(b.x + b.width + 10, b.y - 10);
  await page.mouse.down();
  await page.mouse.move(c.x + 80, c.y + 60, { steps: 8 });
  await page.mouse.up();
  const r = (await app.node('r1')).rotation;
  expect(Math.abs(r)).toBeGreaterThan(20);
  await page.getByTestId('prop-rotation').fill('45');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await app.node('r1')).rotation).toBe(45);
  await app.expectInSync();
});
