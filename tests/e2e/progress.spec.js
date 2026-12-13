// Run progress overlay: phase events arrive in order and render (research feed, spec tokens, build steps,
// critique checks), the screen is never blank during a run, reduced motion turns animation off, and the
// canvas stays fast while the overlay animates.
import { test, expect } from './helpers.js';

/** Record what the overlay shows while a run is going (installed before the run starts). */
async function recordOverlay(page) {
  await page.evaluate(() => {
    const w = window;
    w.__rp = { phases: [], seen: [], samples: 0, blank: 0, from: performance.now() };
    const seen = new Set();
    const check = () => {
      const el = document.querySelector('[data-testid=run-progress]');
      const ph = el?.dataset.phase;
      if (ph && w.__rp.phases[w.__rp.phases.length - 1] !== ph) w.__rp.phases.push(ph);
      for (const t of ['rp-queries', 'rp-cand', 'rp-scan', 'rp-token', 'rp-step', 'rp-check', 'rp-score', 'rp-skeleton', 'canvas-skeleton'])
        if (!seen.has(t) && document.querySelector(`[data-testid=${t}]`)) seen.add(t), w.__rp.seen.push(t);
    };
    new MutationObserver(check).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-phase', 'data-status', 'data-state'] });
    // every 100 ms while the run is going: is something showing progress?
    w.__rpTimer = setInterval(() => {
      if (performance.now() - w.__rp.from < 700 || w.__rp.phases.includes('selesai')) return;
      w.__rp.samples++;
      if (!document.querySelector('[data-testid=run-progress]')) w.__rp.blank++;
    }, 100);
  });
}

test('run dengan riset: fase Riset → Spec → Desain → Kritik tampil berurutan dan isinya muncul live', async ({ app, page, server }) => {
  test.setTimeout(180_000);
  await page.getByTestId('tab-design').click();
  await page.getByTestId('engine-brief').fill('Landing page aplikasi absensi untuk tim lapangan');
  await recordOverlay(page);
  await page.getByTestId('engine-run').click();
  await expect(page.getByTestId('run-progress')).toBeVisible({ timeout: 5000 });
  await expect(page.getByTestId('rp-ph-riset')).toHaveAttribute('data-state', 'now');
  // research feed: the query, then candidate cards (skeleton → card → score)
  await expect(page.getByTestId('rp-queries')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('rp-cand').first()).toBeVisible({ timeout: 30_000 });
  await server.waitIdle(150_000);
  const rp = await page.evaluate(() => window.__rp);
  // order on screen
  const order = ['riset', 'spec', 'desain', 'kritik', 'selesai'].map((p) => rp.phases.indexOf(p));
  expect(order[0]).toBeGreaterThanOrEqual(0);
  expect(order[2]).toBeGreaterThan(order[0]);
  expect(order[3]).toBeGreaterThan(order[2]);
  expect(order[4]).toBeGreaterThan(order[3]);
  if (order[1] >= 0) expect(order[1]).toBeGreaterThan(order[0]), expect(order[1]).toBeLessThan(order[2]);
  // order of the events themselves (server log)
  const log = (await server.state()).log;
  const phases = log.filter((e) => e.type === 'phase').map((e) => e.phase + (e.skipped ? '-' : ''));
  expect(phases.slice(0, 4)).toEqual(['riset', 'spec', 'desain', 'kritik']);
  expect(phases[phases.length - 1]).toBe('selesai');
  const ats = log.filter((e) => e.type === 'phase').map((e) => e.at);
  expect(ats).toEqual(ats.slice().sort((a, b) => a - b));
  expect(log.some((e) => e.type === 'critique' && typeof e.score === 'number' && e.checks.length > 5)).toBe(true);
  // every part rendered at some point
  for (const t of ['rp-queries', 'rp-cand', 'rp-step', 'rp-check', 'rp-score']) expect(rp.seen, t).toContain(t);
  // never a blank state while the run was going
  expect(rp.samples).toBeGreaterThan(20);
  expect(rp.blank).toBe(0);
  // after the run: all phases closed, final score shown, then the overlay fades away by itself
  for (const p of ['riset', 'spec', 'desain', 'kritik']) await expect(page.getByTestId(`rp-ph-${p}`)).toHaveAttribute('data-state', 'done');
  await expect(page.getByTestId('run-progress')).toHaveAttribute('data-phase', 'selesai');
  await expect(page.getByTestId('run-progress')).toContainText('Skor akhir');
  await expect(page.getByTestId('run-progress')).toHaveCount(0, { timeout: 12_000 });
});

test('kanvas kosong saat run: skeleton + overlay, bukan layar kosong; reload di tengah run memulihkan progres', async ({ app, page, server }) => {
  test.setTimeout(60_000);
  await recordOverlay(page);
  await server.script([
    { title: 'Menyusun hero', pause: 1500, code: 'return 1' },
    { title: 'Membuat tabel antrean', pause: 1500, code: 'Insert(null, { type: "frame", name: "Layar", width: 400, height: 300, fill: "#ffffff" }); return 2' },
    { title: 'Cek kualitas', pause: 300, code: 'const s = (await Get((n, ctx) => ctx.depth === 0 && n.name === "Layar" ? n.id : undefined))[0]; return await Critique(s)' },
    { title: 'Merapikan spasi', pause: 4000, code: 'return 3' },
  ]);
  await expect(page.getByTestId('canvas-skeleton')).toBeVisible();
  await expect(page.getByTestId('run-progress')).toHaveAttribute('data-phase', 'desain');
  await expect(page.getByTestId('rp-ph-riset')).toHaveAttribute('data-state', 'skip');
  await expect(page.getByTestId('rp-step').filter({ hasText: 'Menyusun hero' })).toBeVisible();
  await expect(page.getByTestId('rp-step').filter({ hasText: 'Membuat tabel antrean' })).toBeVisible({ timeout: 5000 });
  await expect(page.getByTestId('canvas-skeleton')).toHaveCount(0);
  // Claude's own Critique() while building shows up live inside the Desain view
  await expect(page.getByTestId('rp-inline-critique')).toBeVisible({ timeout: 8000 });
  expect(Number(await page.getByTestId('rp-score').getAttribute('data-value'))).toBeGreaterThan(0);
  // reload mid-run: the overlay comes back with the steps so far and the original start time
  await page.reload();
  await page.waitForFunction(() => window.__minipen?.client?.status === 'live');
  await expect(page.getByTestId('rp-step').filter({ hasText: 'Menyusun hero' })).toHaveAttribute('data-status', 'ok');
  const el = await page.getByTestId('rp-elapsed').textContent();
  expect(Number(el.split(':')[1].slice(0, 2)) + 60 * Number(el.split(':')[0])).toBeGreaterThanOrEqual(2);
  await server.waitIdle(20_000);
  await expect(page.getByTestId('run-progress')).toHaveAttribute('data-phase', 'selesai');
});

test('prefers-reduced-motion: overlay tanpa animasi, tetap tampil lengkap', async ({ app, page, server }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await server.script([
    { title: 'Menyusun hero', pause: 1200, code: 'return 1' },
    { title: 'Detail', pause: 1200, code: 'return 2' },
  ]);
  await expect(page.getByTestId('rp-step').first()).toBeVisible();
  const anims = await page.evaluate(() => {
    const q = (s) => document.querySelector(s);
    const name = (el) => (el ? getComputedStyle(el).animationName : 'missing');
    return { rp: name(q('.rp')), dot: name(q('.rp-ph.now .rp-ph-dot')), step: name(q('.rp-step')), sk: name(q('.sk-frame i')), bar: getComputedStyle(q('.rp-bar span')).transitionDuration };
  });
  expect(anims).toEqual({ rp: 'none', dot: 'none', step: 'none', sk: 'none', bar: '0s' });
  // without reduced motion the same elements do animate
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('.rp-ph.now .rp-ph-dot')).animationName)).toBe('rp-breathe');
  await server.waitIdle(10_000);
});

test('kinerja: pan/zoom tetap ~60fps dan kanvas bisa dipakai selama overlay beranimasi', async ({ app, page, server }) => {
  const steps = Array.from({ length: 8 }, (_, i) => ({ title: `Langkah ${i + 1}`, pause: 500, code: `Insert(null, { type: "frame", name: "F${i}", x: ${i * 420}, y: 0, width: 400, height: 300, fill: "#ffffff", layout: "vertical", padding: 20, gap: 8, children: Array.from({ length: 20 }, (_, k) => ({ type: "text", content: "Baris " + k })) }); return ${i}` }));
  await server.script(steps);
  await expect(page.getByTestId('rp-step').first()).toBeVisible();
  const stats = await page.evaluate(async () => {
    const e = window.__minipen.editor;
    const ts = [];
    await new Promise((resolve) => {
      let i = 0;
      const tick = (t) => {
        ts.push(t);
        if (i >= 150) return resolve();
        if (i < 75) e.setView({ ...e.view, x: e.view.x - 4, y: e.view.y - 2 });
        else e.zoomAt(i < 112 ? 1.01 : 1 / 1.01, 400, 300);
        i++;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    const d = ts.slice(2).map((t, k) => t - ts[k + 1]).sort((a, b) => a - b);
    return { median: d[Math.floor(d.length / 2)], p95: d[Math.floor(d.length * 0.95)] };
  });
  expect(stats.median).toBeLessThan(20);
  expect(stats.p95).toBeLessThan(40);
  // the overlay never takes pointer input: a click through it reaches the canvas
  const box = await page.getByTestId('run-progress').boundingBox();
  const target = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('[data-testid=canvas]') != null, [box.x + 20, box.y + box.height - 10]);
  expect(target).toBe(true);
  await server.waitIdle(20_000);
});
