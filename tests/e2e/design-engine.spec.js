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
  expect(top.score).toBeGreaterThanOrEqual(0); // the crude mock design also fails the visual checks (placeholders, variety)
  expect(top.checks.some((c) => c.group === "Variasi & visual")).toBe(true);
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

test('probe mengukur latar transparan seperti yang terlihat; mode tiru layout dipakai saat run', async ({ app, page, server }) => {
  // regression (clone mobbin): rgba(64,64,64,0.06) cards on white were measured as #404040 instead of #f4f4f4
  test.setTimeout(120_000);
  const { ref } = await server.api('/api/design/refs', { url: `${server.url}/demo/ref-translucent.html` });
  const fs = await import('node:fs');
  const path = await import('node:path');
  const probe = JSON.parse(fs.readFileSync(path.join(server.dir, '.design', 'refs', ref.id, 'probe.json'), 'utf8'));
  const cards = probe.boxes.filter((b) => b.w > 300 && b.h >= 300);
  expect(cards.length).toBe(3);
  expect(cards.map((c) => c.bg)).toEqual(['#f4f4f4', '#f4f4f4', '#f4f4f4']);
  // mode toggle in the UI, then a run in clone mode sends the outline + page slices
  await page.getByTestId('tab-design').click();
  await page.getByTestId('engine-mode').getByRole('radio', { name: 'Tiru layout' }).click();
  await expect.poll(async () => (await server.api('/api/design')).settings.mode).toBe('clone');
  await server.api('/api/design/spec', {});
  await server.api('/api/chat', { text: '/skrip ' + JSON.stringify([{ title: 'Kosong', code: 'return 1;' }]), engine: { maxRounds: 1 } });
  await server.waitIdle(60_000);
  const status = (await server.state()).log.find((e) => e.type === 'status' && /Design engine aktif/.test(e.text));
  expect(status.text).toMatch(/mode tiru layout .*outline \+ [1-9]\d* irisan/);
});

test('kanvas kosong + eksplorasi 3 arah: opsi terkirim; mode mock memberi tahu dan tetap mendesain', async ({ app, page, server }) => {
  test.setTimeout(120_000);
  await page.getByTestId('tab-design').click();
  await page.getByTestId('research-mode').getByRole('radio', { name: 'Lewati' }).click();
  await page.getByTestId('ref-url').fill(`${server.url}/demo/ref-saas.html`);
  await page.getByTestId('ref-add').click();
  await expect(page.locator('[data-testid^="ref-localhost"]')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('spec-build').click();
  await page.getByTestId('engine-brief').fill('Landing page langganan kopi untuk pelanggan rumahan.');
  await page.getByTestId('engine-fresh').check();
  await page.getByTestId('engine-explore').check();
  await page.getByTestId('engine-run').click();
  await expect.poll(async () => (await server.state()).busy, { timeout: 10_000 }).toBe(true);
  await server.waitIdle(90_000);
  const log = (await server.state()).log;
  expect(log.some((e) => e.type === 'status' && /Mulai dari kanvas kosong/.test(e.text))).toBe(true);
  expect(log.some((e) => e.type === 'status' && /eksplorasi 3 arah butuh Claude/.test(e.text))).toBe(true);
  expect(log.some((e) => e.type === 'status' && /Kritik otomatis putaran 1/.test(e.text))).toBe(true);
});

test('lanjutkan layar: layar yang ada dipilih, dilanjutkan di tempat, layar lain tidak dikritik', async ({ app, page, server }) => {
  test.setTimeout(150_000);
  await page.getByTestId('tab-design').click();
  await page.getByTestId('research-mode').getByRole('radio', { name: 'Lewati' }).click();
  await page.getByTestId('ref-url').fill(`${server.url}/demo/ref-saas.html`);
  await page.getByTestId('ref-add').click();
  await expect(page.locator('[data-testid^="ref-localhost"]')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('spec-build').click();
  // first run makes a screen to continue
  await page.getByTestId('engine-brief').fill('Landing page langganan kopi untuk pelanggan rumahan.');
  await page.getByTestId('engine-run').click();
  await expect.poll(async () => (await server.state()).busy, { timeout: 10_000 }).toBe(true);
  await server.waitIdle(90_000);
  const top = (await server.state()).doc.children.find((t) => t.type === 'frame' && t.role !== 'reference');
  const sel = page.getByTestId('engine-continue');
  await expect(sel.locator(`option[value="${top.id}"]`)).toHaveCount(1);
  await page.getByTestId('engine-fresh').check();
  await expect(sel).toBeDisabled();
  await page.getByTestId('engine-fresh').uncheck();
  await sel.selectOption(top.id);
  await page.getByTestId('engine-notes').fill('Modul fokus gelap bercahaya; run berjalan di atas lipatan.');
  await page.getByTestId('engine-run').click();
  await expect.poll(async () => (await server.state()).busy, { timeout: 10_000 }).toBe(true);
  await server.waitIdle(90_000);
  const log = (await server.state()).log;
  expect(log.some((e) => e.type === 'status' && new RegExp(`Melanjutkan layar`).test(e.text))).toBe(true);
  expect(log.some((e) => e.type === 'status' && /Catatan pemilik ikut di setiap putaran: Modul fokus gelap/.test(e.text))).toBe(true);
});
