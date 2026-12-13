// Product visuals (padmob landing, richer mockups): vector paths render on the canvas and in exports;
// an `illustration` frame is one picture for the checks: cropped/rotated/bleeding insides and its own
// small UI text and gradients are not page problems, while the same things on the page still are.
import { test, expect, frame, doc } from './helpers.js';
import fs from 'node:fs';
import path from 'node:path';

const art = (sfx) => ({ layout: 'none', width: 400, height: 300, fill: '#0b0b12', clip: true, children: [
  { id: `sky${sfx}`, type: 'frame', x: 0, y: 0, width: 400, height: 300, fill: { type: 'gradient', angle: 180, stops: [{ color: '#1b1f4a', position: 0 }, { color: '#ff8a3d', position: 1 }] } },
  { id: `glow${sfx}`, type: 'frame', x: 250, y: 40, width: 120, height: 120, cornerRadius: 999, fill: { type: 'gradient', kind: 'radial', stops: [{ color: '#ffd36b', position: 0 }, { color: 'rgba(255,211,107,0)', position: 1 }] }, layerBlur: 12 },
  { id: `hills${sfx}`, type: 'path', x: 0, y: 180, width: 400, height: 120, d: 'M0 120 L0 60 C80 10 160 90 240 40 C300 5 360 50 400 30 L400 120 Z', fill: { type: 'gradient', angle: 180, stops: [{ color: '#2a8f5b', position: 0 }, { color: '#145236', position: 1 }] } },
  { id: `card${sfx}`, type: 'frame', x: 300, y: 220, width: 160, height: 120, rotation: -8, fill: '#ffffff', cornerRadius: 12, padding: 8, children: [{ id: `hud${sfx}`, type: 'text', content: 'Terhubung · 24 ms', fontSize: 9, fill: '#8a8a8a' }] },
] });

test('path vektor tampil di kanvas dan ekspor; isi illustration tidak dinilai sebagai UI halaman', async ({ app, page, server }) => {
  test.setTimeout(90_000);
  await app.server.load(doc([frame('S', 0, 0, 1000, 800, { name: 'Landing', layout: 'vertical', gap: 40, padding: 40, children: [
    { id: 'h', type: 'text', content: 'Gamepad di browser HP', fontSize: 44, fontWeight: 600 },
    { id: 'p', type: 'text', content: 'Scan QR dari HP, lalu main game PC tanpa install APK.', fontSize: 16, width: 'fill_container', fill: '#555555' },
    { id: 'row', type: 'frame', layout: 'horizontal', gap: 40, children: [
      { id: 'pic', type: 'frame', illustration: true, ...art('') },
      { id: 'raw', type: 'frame', ...art('-raw') },
    ] },
  ] })]));
  await page.waitForFunction(() => window.__minipen.client.doc.children.length === 1);
  await app.settled();
  // canvas: the path is an inline SVG with the gradient defs; the illustration is marked for the probe
  const svg = await page.evaluate(() => {
    const el = document.querySelector('[data-testid=world] [data-id="hills"]');
    return { path: !!el?.querySelector('svg path'), grad: !!el?.querySelector('linearGradient'), illus: document.querySelector('[data-testid=world] [data-id="pic"]')?.dataset.illus };
  });
  expect(svg).toEqual({ path: true, grad: true, illus: '1' });
  // Check(): the rotated card cropped by the art frame is reported only outside the illustration
  await server.script([{ title: 'Cek', code: 'Print(JSON.stringify(await Check("S"))); return 1;' }]);
  await server.waitIdle();
  const out = JSON.stringify((await server.state()).log);
  expect(out).toMatch(/card-raw: partially clipped/);
  expect(out).not.toMatch(/\\"card: partially clipped/);
  // critique: small HUD text and the art's gradients count only on the page copy
  const { report } = await server.api('/api/design/critique', { topId: 'S' });
  const c = (id) => report.checks.find((x) => x.id === id);
  expect(c('min-size').nodes).toEqual(['hud-raw']);
  expect(c('gradients').detail).toBe('2 gradien');
  // exports keep the vectors, the blur and the rotation
  const r = await server.api('/api/export', { id: 'S', format: 'html-tailwind' });
  const html = fs.readFileSync(path.join(server.dir, 'exports', path.basename(r.file)), 'utf8');
  expect(html).toContain('<path d="M0 120 L0 60 C80 10');
  expect(html).toContain('[filter:blur(12px)]');
  expect(html).toContain('[transform:rotate(-8deg)]');
});
