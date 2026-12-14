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
  // landing brief: no app-UI/marketing label (it only applies to app screens)
  for (const c of ok) expect(c.ui).toBeFalsy();
  await expect(page.locator('[data-testid^="cand-ui-"]')).toHaveCount(0);
  // sorted by score, chosen set = selection, spec built with roles
  expect(ok.map((c) => c.total)).toEqual(ok.map((c) => c.total).slice().sort((a, b) => b - a));
  expect(d.selected).toEqual(R.chosen.ids);
  expect(d.spec.roles.layout.id).toBe(R.chosen.roles.layout);
  expect(d.refs.filter((r) => r.auto).length).toBe(ok.length);
  await expect(page.getByTestId('research-steps')).toContainText('kandidat unik ditemukan');
  await expect(page.getByTestId('research-pool')).toContainText('lolos mutu');
  await expect(page.getByTestId('spec-look')).toBeVisible();
  // section/component research (mock: catalog plan): section → chosen variant, with the counts
  expect(d.composition.sections.length).toBeGreaterThanOrEqual(4);
  expect(d.spec.composition.sections[0].kind).toBe('hero');
  expect(d.spec.markdown).toMatch(/KOMPOSISI PER SECTION/);
  await expect(page.getByTestId('composition')).toBeVisible();
  await expect(page.getByTestId('comp-hero')).toContainText('hero');
  await expect(page.getByTestId('composition-stats')).toContainText('section');
  // designer profiles: 3 picked per brief (verified full profiles), reasons shown, principles in the spec
  expect(d.designers.picks).toHaveLength(3);
  expect(d.designers.skipped).toContain('ryo-lu');
  expect(d.spec.designers.picks[0].rules.length).toBeGreaterThan(0);
  expect(d.spec.markdown).toMatch(/PRINSIP DESAINER TERPILIH/);
  await expect(page.getByTestId('designers')).toBeVisible();
  await expect(page.getByTestId(`designer-${d.designers.picks[0].id}`)).toContainText(d.designers.picks[0].name);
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

// ---------- app screens ----------
const T = (content, o = {}) => ({ type: 'text', content, fontSize: o.size || 14, fontWeight: o.weight || 400, fill: o.fill || '#1c2430', ...(o.extra || {}) });
const card = (name, children, o = {}) => ({ type: 'frame', name, layout: 'vertical', gap: o.gap ?? 8, padding: o.padding ?? 16, fill: '#ffffff', cornerRadius: 8, stroke: { color: '#e4e7ec', thickness: 1 }, width: o.width || 'fill_container', ...(o.height ? { height: o.height } : {}), children });
const chip = (s) => ({ type: 'frame', layout: 'horizontal', padding: [2, 9], cornerRadius: 999, fill: '#ecfdf3', children: [T(s, { size: 12, fill: '#067647' })] });
function dashboardDoc() {
  const row = (cells) => ({ type: 'frame', layout: 'horizontal', gap: 16, width: 'fill_container', padding: [9, 0], alignItems: 'center', children: cells.map((c) => (typeof c === 'string' ? { ...T(c, { size: 13 }), width: 'fill_container' } : c)) });
  return {
    version: 1,
    name: 'app',
    variables: {},
    children: [
      {
        type: 'frame', id: 'dash', name: 'Klinik — Dasbor', x: 0, y: 0, width: 1440, height: 900, layout: 'horizontal', alignItems: 'stretch', fill: '#f5f6f8',
        children: [
          { type: 'frame', name: 'Sidebar', width: 232, height: 'fill_container', layout: 'vertical', gap: 4, padding: [20, 14], fill: '#ffffff', stroke: { color: '#e4e7ec', thickness: { right: 1 } }, children: ['Klinik', 'Dasbor', 'Janji temu', 'Pasien', 'Rekam medis', 'Kasir', 'Stok obat'].map((s) => ({ type: 'frame', padding: [8, 10], width: 'fill_container', children: [T(s)] })) },
          {
            type: 'frame', name: 'Main', width: 'fill_container', layout: 'vertical',
            children: [
              { type: 'frame', name: 'Topbar', width: 'fill_container', height: 60, layout: 'horizontal', alignItems: 'center', gap: 16, padding: [0, 24], fill: '#ffffff', stroke: { color: '#e4e7ec', thickness: { bottom: 1 } }, children: [{ type: 'frame', name: 'Pencarian', width: 320, height: 34, padding: [0, 10], layout: 'horizontal', alignItems: 'center', stroke: { color: '#d0d5dd', thickness: 1 }, cornerRadius: 6, children: [T('Cari pasien, pemilik…', { fill: '#667085' })] }, T('drh. Sari · Kemang')] },
              {
                type: 'frame', name: 'Konten', width: 'fill_container', layout: 'vertical', gap: 20, padding: 24,
                children: [
                  { type: 'frame', name: 'Ringkasan KPI', width: 'fill_container', layout: 'horizontal', gap: 16, children: [['Janji temu', '38'], ['Antrean', '7'], ['Pendapatan', 'Rp 12,4 jt'], ['Stok menipis', '5 item']].map(([l, v]) => card('KPI ' + l, [T(l, { size: 13, fill: '#667085' }), T(v, { size: 26, weight: 700 })])) },
                  {
                    type: 'frame', name: 'Baris utama', width: 'fill_container', layout: 'horizontal', gap: 16, alignItems: 'start',
                    children: [
                      card('Tabel janji temu', [T('Janji temu', { size: 15, weight: 600 }), { type: 'frame', name: 'Filter', layout: 'horizontal', gap: 8, children: [card('f1', [T('Semua dokter', { size: 13 })], { width: 140, padding: [6, 10] }), card('f2', [T('Semua status', { size: 13 })], { width: 140, padding: [6, 10] })] }, row(['Jam', 'Pasien', 'Pemilik', 'Dokter', 'Status']), ...[['08.30', 'Milo', 'Rina A.', 'drh. Sari', 'Selesai'], ['09.00', 'Bento', 'Dimas P.', 'drh. Yoga', 'Menunggu'], ['09.30', 'Kiki', 'Ayu L.', 'drh. Sari', 'Menunggu'], ['10.00', 'Oyen', 'Fajar N.', 'drh. Yoga', 'Hadir']].map((r) => row([...r.slice(0, 4), chip(r[4])]))]),
                      card('Antrean', [T('Antrean', { size: 15, weight: 600 }), ...['Bento · vaksin', 'Kiki · kontrol', 'Luna · steril', 'Max · luka', 'Tom · cek darah'].map((s, i) => row([`${i + 1}. ${s}`, `09.${10 + i * 10}`]))], { width: 380 }),
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
      // the same arrangement drawn flat: titled sections without boxes, table rows as bordered strips
      {
        type: 'frame', id: 'flat', name: 'Klinik — Dasbor datar', x: 0, y: 1000, width: 1440, height: 900, layout: 'horizontal', alignItems: 'stretch', fill: '#ffffff',
        children: [
          { type: 'frame', name: 'Sidebar', width: 232, height: 'fill_container', layout: 'vertical', gap: 4, padding: [20, 14], fill: '#f7f7f8', stroke: { color: '#e4e7ec', thickness: { right: 1 } }, children: ['Klinik', 'Dasbor', 'Janji temu', 'Pasien', 'Rekam medis', 'Kasir', 'Stok obat'].map((s) => ({ type: 'frame', padding: [8, 10], width: 'fill_container', children: [T(s)] })) },
          {
            type: 'frame', name: 'Main', width: 'fill_container', layout: 'vertical',
            children: [
              { type: 'frame', name: 'Topbar', width: 'fill_container', height: 60, layout: 'horizontal', alignItems: 'center', gap: 16, padding: [0, 24], stroke: { color: '#e4e7ec', thickness: { bottom: 1 } }, children: [{ type: 'frame', name: 'Pencarian', width: 320, height: 34, padding: [0, 10], layout: 'horizontal', alignItems: 'center', stroke: { color: '#d0d5dd', thickness: 1 }, cornerRadius: 6, children: [T('Cari pasien, pemilik…', { fill: '#667085' })] }, T('drh. Sari · Kemang')] },
              {
                type: 'frame', name: 'Konten', width: 'fill_container', layout: 'vertical', gap: 32, padding: 24,
                children: [
                  { type: 'frame', name: 'Ringkasan', width: 'fill_container', layout: 'vertical', gap: 12, children: [T('Ringkasan hari ini', { size: 20, weight: 600 }), { type: 'frame', layout: 'horizontal', gap: 48, children: [['Janji temu', '38'], ['Antrean', '7'], ['Pendapatan', 'Rp 12,4 jt'], ['Stok menipis', '5 item']].map(([l, v]) => ({ type: 'frame', layout: 'vertical', gap: 4, children: [T(l, { size: 13, fill: '#667085' }), T(v, { size: 26, weight: 700 })] })) }] },
                  {
                    type: 'frame', name: 'Baris utama', width: 'fill_container', layout: 'horizontal', gap: 40, alignItems: 'start',
                    children: [
                      { type: 'frame', name: 'Bagian janji temu', width: 'fill_container', layout: 'vertical', gap: 8, children: [T('Janji temu hari ini', { size: 20, weight: 600 }), ...[['08.30', 'Milo', 'Rina A.', 'drh. Sari', 'Selesai'], ['09.00', 'Bento', 'Dimas P.', 'drh. Yoga', 'Menunggu'], ['09.30', 'Kiki', 'Ayu L.', 'drh. Sari', 'Menunggu'], ['10.00', 'Oyen', 'Fajar N.', 'drh. Yoga', 'Hadir']].map((r) => ({ type: 'frame', layout: 'horizontal', gap: 16, width: 'fill_container', padding: [12, 0], alignItems: 'center', stroke: { color: '#eeeeee', thickness: { bottom: 1 } }, children: [...r.slice(0, 4).map((c) => ({ ...T(c, { size: 13 }), width: 'fill_container' })), chip(r[4])] }))] },
                      { type: 'frame', name: 'Bagian antrean', width: 380, layout: 'vertical', gap: 8, children: [T('Antrean pasien', { size: 20, weight: 600 }), ...['Bento · vaksin', 'Kiki · kontrol', 'Luna · steril', 'Max · luka'].map((s, i) => ({ type: 'frame', layout: 'horizontal', width: 'fill_container', padding: [12, 0], justifyContent: 'space_between', stroke: { color: '#eeeeee', thickness: { bottom: 1 } }, children: [T(`${i + 1}. ${s}`), T(`09.${10 + i * 10}`)] }))] },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        type: 'frame', id: 'promo', name: 'Klinik — Promo', x: 1600, y: 0, width: 1440, height: 1400, layout: 'vertical', gap: 0, fill: '#ffffff',
        children: [
          { type: 'frame', name: 'Nav', width: 'fill_container', height: 64, layout: 'horizontal', alignItems: 'center', gap: 28, padding: [0, 48], stroke: { color: '#eeeeee', thickness: { bottom: 1 } }, children: [T('Klinik', { size: 17, weight: 700 }), T('Fitur'), T('Harga'), T('Masuk')] },
          { type: 'frame', name: 'Hero', width: 'fill_container', height: 600, layout: 'vertical', padding: [140, 160], gap: 24, children: [T('Klinik yang tenang dimulai dari jadwal yang rapi', { size: 56, weight: 700, extra: { width: 900 } }), T('Satu tempat untuk janji temu, rekam medis, dan kasir.', { size: 20 })] },
          { type: 'frame', name: 'Keunggulan', width: 'fill_container', layout: 'horizontal', gap: 24, padding: [80, 160], children: ['Janji temu', 'Rekam medis', 'Kasir'].map((s) => card(s, [T(s, { size: 20, weight: 600 }), T('Penjelasan singkat fitur ini untuk klinik hewan.', { size: 16 })], { height: 220, padding: 32 })) },
        ],
      },
    ],
  };
}

test('riset layar aplikasi: UI aplikasi vs pemasaran, crop screenshot, struktur acuan, kritik kesetiaan susunan', async ({ app, page, server }) => {
  test.setTimeout(180_000);
  await page.getByTestId('tab-design').click();
  await page.getByTestId('engine-brief').fill('Dashboard admin klinik hewan: janji temu per dokter, antrean pasien, stok obat');
  await page.getByTestId('research-run').click();
  await expect(page.getByTestId('research-chosen')).toBeVisible({ timeout: 90_000 });
  const d = await server.api('/api/design');
  const R = d.research;
  expect(R.cls.screenType).toBe('dashboard');
  const by = (f) => R.candidates.find((c) => c.url.endsWith(`/demo/${f}.html`));
  const live = by('ref-app'), help = by('ref-help'), mkt = by('ref-saas');
  // the live app screen: measured from the DOM as an app screen
  expect(live).toMatchObject({ status: 'ok', ui: 'app', uiWhere: 'page', kind: 'demo', structureSource: 'dom' });
  expect(live.structure).toMatchObject({ nav: 'sidebar+topbar', screen: 'app' });
  expect(live.structure.regions.slice(0, 3)).toEqual(['kpi-row', 'table', 'list']);
  expect(live.structure.patterns).toEqual(expect.arrayContaining(['status-chips', 'search', 'filters', 'tabs']));
  // the help article: its product screenshot is cropped out and used as the thumbnail
  expect(help).toMatchObject({ status: 'ok', ui: 'app', uiWhere: 'image', kind: 'help', thumb: 'ui.jpg' });
  const helpRef = d.refs.find((r) => r.id === help.refId);
  expect(helpRef.files.ui).toBe('ui.jpg');
  // rendered at 960×600 in the article column, captured from the 1440×900 source file
  expect(helpRef.uiBox).toMatchObject({ w: 960, h: 600, nw: 1440, nh: 900, kind: 'img-source' });
  // marketing pages rank below real app UI for an app brief
  expect(mkt.ui).toBe('marketing');
  expect(mkt.total).toBeLessThan(live.total);
  expect(R.chosen.roles.layout).toBe(live.refId);
  expect(d.spec.fidelity.structure).toMatchObject({ nav: 'sidebar+topbar', name: live.name });
  expect(d.spec.markdown).toContain('Struktur layout (ikuti susunannya');
  // panel: badges per candidate, crop thumbnail, structure of the layout reference
  const i = R.candidates.indexOf(help);
  await expect(page.getByTestId(`cand-ui-${i}`)).toHaveText('UI aplikasi · screenshot');
  await expect(page.getByTestId(`cand-kind-${i}`)).toHaveText('pusat bantuan');
  await expect(page.getByTestId(`cand-${i}`).locator('img')).toHaveAttribute('src', new RegExp(`${help.refId}/ui\\.jpg$`));
  await expect(page.getByTestId(`cand-ui-${R.candidates.indexOf(mkt)}`)).toHaveText('pemasaran');
  await expect(page.getByTestId('research-structure')).toContainText('navigasi sidebar kiri + bilah atas');
  // critique: a screen arranged like the reference passes the structure check; a promo page does not
  await server.load(dashboardDoc());
  const good = (await server.api('/api/design/critique', { topId: 'dash' })).report || (await server.api('/api/design')).critiques.dash;
  const g = good.checks.find((c) => c.id === 'fidelity-structure');
  expect(g.group).toBe('Kesetiaan referensi');
  expect(g.pass).toBe(true);
  // flat layout: sections are found from their titles, bordered row strips are rows (not panels)
  await server.api('/api/design/critique', { topId: 'flat' });
  const flat = (await server.api('/api/design')).critiques.flat.checks.find((c) => c.id === 'fidelity-structure');
  expect(flat.pass).toBe(true);
  expect(flat.detail).toMatch(/Hasil: navigasi sidebar kiri \+ bilah atas \(\d+px\); 2 kolom isi; urutan: baris KPI → tabel \| (daftar|tabel)/);
  await server.api('/api/design/critique', { topId: 'promo' });
  const bad = (await server.api('/api/design')).critiques.promo.checks.find((c) => c.id === 'fidelity-structure');
  expect(bad.pass).toBe(false);
  expect(bad.detail).toMatch(/navigasi: hasil bilah atas, referensi sidebar kiri \+ bilah atas/);
  expect(bad.fix).toMatch(/sidebar kiri/);
});
