// Automatic research (mock provider, local demo pages as the "web"): brief → candidates → capture →
// ranking → chosen references with roles, shown live in the panel; swap/pin; cache per category;
// research inside a generate run; skipping research.
import { test, expect } from './helpers.js';

test('riset otomatis dari brief: kandidat, skor, pilihan per peran, tukar, sematkan, cache', async ({ app, page, server }) => {
  test.setTimeout(180_000);
  await page.getByTestId('tab-design').click();
  await page.getByTestId('engine-brief').fill('Landing page aplikasi absensi untuk tim lapangan');
  await page.getByTestId('research-run').click();
  await expect(page.getByTestId('research-chosen')).toBeVisible({ timeout: 90_000 });
  let d = await server.api('/api/design');
  const R = d.research;
  expect(R.status).toBe('selesai');
  expect(R.cls.screenType).toBe('landing');
  expect(R.candidates.length).toBe(3);
  const ok = R.candidates.filter((c) => c.status === 'ok');
  expect(ok.length).toBeGreaterThanOrEqual(2);
  for (const c of ok) expect(c.total).toBeGreaterThan(0);
  // sorted by score, chosen set = selection, spec built with roles
  expect(ok.map((c) => c.total)).toEqual(ok.map((c) => c.total).slice().sort((a, b) => b - a));
  expect(d.selected).toEqual(R.chosen.ids);
  expect(d.spec.roles.layout.id).toBe(R.chosen.roles.layout);
  expect(d.refs.filter((r) => r.auto).length).toBe(ok.length);
  await expect(page.getByTestId('research-steps')).toContainText('kandidat ditemukan');
  await expect(page.getByTestId('cand-score-0')).toHaveText(String(R.candidates[0].total));
  // swap: make another candidate the typography reference
  const other = R.candidates.findIndex((c) => c.status === 'ok' && c.refId !== R.chosen.roles.type);
  await page.getByTestId(`choose-type-${other}`).click();
  await expect.poll(async () => (await server.api('/api/design')).spec.roles.type.id).toBe(R.candidates[other].refId);
  // pin keeps a reference in every later choice
  await page.getByTestId(`pin-${other}`).click();
  await expect.poll(async () => (await server.api('/api/design')).pinned).toEqual([R.candidates[other].refId]);
  // same category again: served from the cache, fast
  const t0 = Date.now();
  await server.api('/api/design/research', { brief: 'Landing page aplikasi absensi untuk tim lapangan' });
  d = await server.api('/api/design');
  expect(d.research.cached).toBe(true);
  expect(Date.now() - t0).toBeLessThan(5000);
  expect(d.selected).toContain(R.candidates[other].refId);
  await expect(page.getByTestId('research-panel')).toContainText('dari cache');
});

test('generate dengan riset otomatis: riset jalan di dalam run, kritik memeriksa kesetiaan; riset bisa dilewati', async ({ app, page, server }) => {
  test.setTimeout(180_000);
  await page.getByTestId('tab-design').click();
  await page.getByTestId('engine-brief').fill('Landing page jasa servis AC rumahan');
  // no spec yet: generate is allowed because research runs first
  await expect(page.getByTestId('engine-run')).toBeEnabled();
  await page.getByTestId('engine-run').click();
  await server.waitIdle(150_000);
  const log = (await server.state()).log.filter((e) => e.type === 'status').map((e) => e.text);
  expect(log.some((t) => /^Kategori: /.test(t))).toBe(true);
  expect(log.some((t) => /^Riset selesai dalam \d+ dtk: \d+ panggilan model, \d+ pencarian web/.test(t))).toBe(true);
  expect(log.findIndex((t) => /^Riset selesai/.test(t))).toBeLessThan(log.findIndex((t) => /Design engine aktif/.test(t)));
  const d = await server.api('/api/design');
  expect(d.spec.roles).toBeTruthy();
  const rep = Object.values(d.critiques)[0];
  expect(rep.checks.some((c) => c.group === 'Kesetiaan referensi' && c.id === 'fidelity-type')).toBe(true);
  // skip research: the next run uses the current references without researching again
  await page.getByTestId('research-mode').getByRole('radio', { name: 'Lewati' }).click();
  await expect.poll(async () => (await server.api('/api/design')).settings.research).toBe('off');
  const before = (await server.state()).log.length;
  await page.getByTestId('engine-brief').fill('Landing page toko bunga online');
  await page.getByTestId('engine-run').click();
  await server.waitIdle(120_000);
  const after = (await server.state()).log.slice(before).filter((e) => e.type === 'status').map((e) => e.text);
  expect(after.some((t) => /Design engine aktif/.test(t))).toBe(true);
  expect(after.some((t) => /^Riset|^Kategori/.test(t))).toBe(false);
});
