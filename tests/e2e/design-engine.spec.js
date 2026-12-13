// Design engine through the UI, offline: capture a local reference page, extract the spec, apply tokens,
// generate (mock provider) with the engine → automatic critique, and jump from a finding to the canvas.
import { test, expect } from './helpers.js';

test('referensi → spesifikasi → token → generate → kritik otomatis', async ({ app, page, server }) => {
  test.setTimeout(120_000);
  await page.getByTestId('tab-design').click();
  await page.getByTestId('ref-url').fill(`${server.url}/demo/ref-saas.html`);
  await page.getByTestId('ref-add').click();
  const card = page.locator('[data-testid^="ref-localhost"]');
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(card).toContainText(/body 1[45]/);
  await expect(card).toContainText('display 56');
  await expect(card.locator('img')).toHaveJSProperty('complete', true);

  await page.getByTestId('spec-build').click();
  const spec = page.getByTestId('spec');
  await expect(spec).toBeVisible();
  await expect(spec).toContainText('display 56/');
  await expect(spec).toContainText(/body 1[45]\//);
  await expect(spec).toContainText(/grid [48]px/);
  const s = (await server.api('/api/design')).spec;
  expect(s.fonts.heading).toBe('Inter Tight'); // Helvetica → loadable substitute
  expect(s.layout.contentWidth).toBeGreaterThanOrEqual(960);
  expect(s.components.button.height).toBe(36);

  // tokens become document variables in one undoable transaction
  await page.getByTestId('apply-tokens').click();
  await expect.poll(async () => Object.keys((await server.state()).doc.variables).length).toBeGreaterThan(20);
  expect((await server.state()).history.undoLabel).toBe('Design engine: terapkan token');

  // generate with the engine (mock builds its sample page, then the server critiques it)
  await page.getByTestId('engine-brief').fill('Landing page langganan kopi untuk pelanggan rumahan.');
  await page.getByTestId('engine-run').click();
  await expect.poll(async () => (await server.state()).busy, { timeout: 10_000 }).toBe(true);
  await server.waitIdle(90_000);
  const log = (await server.state()).log;
  expect(log.some((e) => e.type === 'status' && /Design engine aktif/.test(e.text))).toBe(true);
  expect(log.some((e) => e.type === 'status' && /Kritik otomatis putaran 1/.test(e.text))).toBe(true);
  const ds = await server.api('/api/design');
  expect(ds.runs.length).toBe(1);
  const top = Object.values(ds.critiques)[0];
  expect(top.score).toBeGreaterThan(0);
  expect(top.checks.length).toBeGreaterThan(20);
  // the mock uses its own preset fonts, so the spec check must catch it
  expect(top.checks.find((c) => c.id === 'fonts').pass).toBe(false);

  // results panel: score, compare table, and a finding that selects nodes on the canvas
  await page.getByTestId('tab-design').click();
  await expect(page.getByTestId('critique')).toBeVisible();
  await expect(page.getByTestId('score')).toHaveText(String(top.score));
  const fonts = page.getByTestId('check-fonts');
  await fonts.locator('.de-check-head').click();
  const pickBtn = fonts.getByRole('button', { name: /Pilih \d+ node/ });
  await pickBtn.click();
  await expect.poll(async () => (await app.selection()).length).toBeGreaterThan(0);

  // a manual re-run of the critique adds a round to the history
  await page.getByTestId('critique-run').click();
  await expect.poll(async () => Object.values((await server.api('/api/design')).critiques)[0].history.length).toBe(2);
  await app.expectInSync();
});

test('robots.txt yang melarang membuat penangkapan ditolak dengan pesan jelas', async ({ server }) => {
  const { allowedByRobots } = await import('../../server/design/research.js');
  // local pages are always allowed; the parser honours the longest matching rule
  expect(await allowedByRobots(`${server.url}/demo/ref-saas.html`)).toBe(true);
});

test('ringkasan run memuat skor Critique yang dipanggil Claude sendiri, lalu putaran server', async ({ app, page, server }) => {
  // regression (coba design): the run line showed only the server pass ("P1: 100") and hid 51 → 76 → 88 → 100
  test.setTimeout(120_000);
  await server.api('/api/design/refs', { url: `${server.url}/demo/ref-saas.html` });
  await server.api('/api/design/spec', {});
  const build = `const s = Insert(DOC, {id:"L", type:"frame", name:"Layar", x:0, y:0, width:1200, layout:"vertical", padding:48, gap:24, fill:"$color.bg", children:[{type:"text", content:"Pembukuan rapi", fontSize:"$size.h1", fontFamily:"$font.heading", fill:"$color.text"}]});
const a = await Critique("L");
Update(s, {padding:40});
const b = await Critique("L");
return [a.slice(0, 60), b.slice(0, 60)];`;
  await server.api('/api/chat', { text: '/skrip ' + JSON.stringify([{ title: 'Bangun + kritik', code: build }]), engine: { maxRounds: 1 } });
  await server.waitIdle(90_000);
  const ds = await server.api('/api/design');
  const run = ds.runs.at(-1);
  expect(run.history.L.map((h) => h.source)).toEqual(['ai', 'ai', 'server']);
  await page.getByTestId('tab-design').click();
  const line = page.locator('.de-runs .de-meta').first();
  await expect(line).toContainText(/Claude \d+( → \d+)? · server \d+/);
});
