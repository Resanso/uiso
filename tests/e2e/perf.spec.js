// 60fps budget with hundreds of nodes: pan, zoom and a drag, measured as requestAnimationFrame intervals.
import { test, expect, frame, rect, text, doc } from './helpers.js';

function bigDoc(screens = 24, per = 30) {
  const out = [];
  for (let s = 0; s < screens; s++) {
    const kids = [];
    for (let i = 0; i < per; i++) {
      if (i % 3 === 0) kids.push(text(`t${s}_${i}`, `Label ${i} pada layar ${s}`, { x: 20 + (i % 6) * 150, y: 20 + Math.floor(i / 6) * 120, width: 140 }));
      else kids.push(rect(`r${s}_${i}`, 20 + (i % 6) * 150, 20 + Math.floor(i / 6) * 120, 130, 90, { cornerRadius: 8 }));
    }
    out.push(frame(`S${s}`, (s % 6) * 1000, Math.floor(s / 6) * 700, 920, 620, { layout: 'none', children: kids }));
  }
  return doc(out);
}

/** Run `step(i)` once per animation frame for n frames; return frame-interval stats in ms. */
async function frames(page, n, stepSrc) {
  return page.evaluate(
    async ([n, src]) => {
      const step = new Function('m', 'i', src);
      const m = window.__minipen;
      const ts = [];
      await new Promise((resolve) => {
        let i = 0;
        const tick = (t) => {
          ts.push(t);
          if (i >= n) return resolve();
          step(m, i++);
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      const d = ts.slice(2).map((t, k) => t - ts[k + 1]).sort((a, b) => a - b);
      return { median: d[Math.floor(d.length / 2)], p95: d[Math.floor(d.length * 0.95)], slow: d.filter((x) => x > 25).length / d.length, n: d.length };
    },
    [n, stepSrc],
  );
}

test('pan, zoom, dan seret tetap ~60fps dengan 720 node', async ({ app, page, server }) => {
  await server.load(bigDoc());
  await page.waitForFunction(() => window.__minipen.client.doc.children.length === 24);
  await page.waitForTimeout(600);
  const count = await page.evaluate(() => document.querySelectorAll('[data-testid=world] [data-id]').length);
  expect(count).toBe(24 * 31);
  await app.ed((e) => e.setView({ x: 0, y: 0, z: 0.35 }));
  const pan = await frames(page, 120, `const e = m.editor; e.setView({ ...e.view, x: e.view.x - 6, y: e.view.y - 3 }); e.input.hover({ clientX: 700, clientY: 400, target: e.canvasEl, altKey:false, shiftKey:false, metaKey:false, ctrlKey:false });`);
  const zoom = await frames(page, 120, `const e = m.editor; e.zoomAt(i < 60 ? 1.02 : 1 / 1.02, 400, 300);`);
  // drag one node across a screen full of siblings (snapping against all of them every frame)
  await app.ed((e) => e.setView({ x: 40, y: 40, z: 1 }));
  await page.waitForTimeout(100);
  const c = await app.center('r0_1');
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(c.x + 5, c.y + 5);
  const drag = await frames(page, 90, `const el = m.editor.canvasEl; el.dispatchEvent(new PointerEvent('pointermove', { clientX: ${c.x} + 5 + i * 3, clientY: ${c.y} + 5 + i * 2, bubbles: true, pointerId: 1, buttons: 1 }));`);
  await page.mouse.up();
  const moved = await app.node('r0_1');
  expect(moved.x).toBeGreaterThan(170);
  console.log('frame ms', JSON.stringify({ pan, zoom, drag }));
  for (const [name, r] of Object.entries({ pan, zoom, drag })) {
    expect(r.median, `${name} median frame`).toBeLessThan(20);
    expect(r.slow, `${name} share of frames > 25ms`).toBeLessThan(0.1);
  }
  await app.expectInSync();
});
