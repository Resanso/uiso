// Headless end-to-end test without the Anthropic API: runs the scripted mock model through the real
// executor + Playwright layout/screenshot pipeline, then tests rollback, problems, components and export.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { start, session } from '../server/index.js';
import { runMock } from '../server/mock.js';
import { execute, exportNodes } from '../server/executor.js';
import { closeBrowser } from '../server/layout.js';

const out = path.resolve('projects/exports');
const srv = await start({ withVite: false });
const events = [];
const emit = (e) => { events.push(e); if (e.type === 'tool_result') console.log(` • ${e.ok ? 'ok ' : 'ERR'} ${e.problems?.length ? e.problems.length + ' masalah' : ''} ${e.error || ''}`); if (e.type === 'tool_run') console.log(`→ ${e.title}`); };
let failed = 0;
const t = async (name, fn) => { try { await fn(); console.log(`✔ ${name}`); } catch (e) { failed++; console.log(`✘ ${name}\n   ${e.stack}`); } };

await t('mock agent membangun desain lengkap', async () => {
  await runMock(session, 'Buat landing page roastery kopi', { emit, preset: 'editorial-hangat' });
  const results = events.filter((e) => e.type === 'tool_result');
  assert.equal(results.length, 7);
  const { expandRef } = await import('../shared/doc.js');
  const refs = []; (await import('../shared/doc.js')).walk(session.doc.children, (n) => { if (n.type === 'ref' && n.overrides?.ikon) refs.push(n); });
  const icons = refs.map((r) => expandRef(session.doc, r).children[0].name);
  assert.deepEqual(icons, ['sprout', 'calendar-clock'], 'override ikon pada instance diterapkan');
  assert.ok(results.every((r) => r.ok), 'semua langkah ok');
  // step 3 (hero) should have reported the deliberate overflow, step 4 fixes it
  assert.ok(results[2].problems.some((p) => p.includes('meluap')), 'hero overflow terdeteksi');
  assert.ok(results[3].logs[0].includes('[]'), 'hero bersih setelah perbaikan: ' + results[3].logs[0]);
  assert.ok(results[3].images.length === 1, 'screenshot hero');
  assert.ok(results[6].logs[0] === 'Masalah: tidak ada', 'pemeriksaan akhir bersih: ' + results[6].logs[0]);
  fs.writeFileSync(path.join(out, 'test-hero-shot.png'), Buffer.from(results[3].images[0].split(',')[1], 'base64'));
});

await t('snippet atomik: error me-rollback semua perubahan', async () => {
  const before = JSON.stringify(session.doc);
  const r = await execute(session, `Insert(DOC, {type:"frame", name:"sementara", width:100, height:100}); Update("tidak-ada", {fill:"#f00"});`);
  assert.equal(r.ok, false);
  assert.match(r.error, /tidak ditemukan/);
  assert.equal(JSON.stringify(session.doc), before);
});

await t('deteksi partially/fully clipped', async () => {
  const r = await execute(session, `const f = Insert(DOC, {type:"frame", name:"clip-test", width:200, height:100, layout:"none", fill:"#eee"});
    Insert(f, {type:"frame", name:"a", x:150, y:10, width:100, height:40, fill:"#f00"});
    Insert(f, {type:"frame", name:"b", x:400, y:10, width:50, height:40, fill:"#00f"});
    const res = await Get(f, (n, ctx) => n.name ? { name: n.name, p: ctx.partiallyClipped, f: ctx.fullyClipped } : undefined);
    Delete(f);
    return res;`, { autoCheck: false });
  assert.ok(r.ok, r.error);
  const res = JSON.parse(r.result);
  assert.deepEqual(res.find((x) => x.name === 'a'), { name: 'a', p: true, f: false });
  assert.deepEqual(res.find((x) => x.name === 'b'), { name: 'b', p: false, f: true });
});

await t('instance override + Update path id', async () => {
  const r = await execute(session, `const inst = (await Get((n, ctx) => ctx.instanceOf && n.name === "Fitur" ? n.id : undefined))[0];
    const orig = (await Get(inst + "/judul")).content;
    Update(inst + "/judul", { content: "Judul diubah lewat override" });
    const got = (await Get(inst + "/judul")).content;
    Update(inst + "/judul", { content: orig });
    return got;`);
  assert.ok(r.ok, r.error);
  assert.match(r.result, /override/);
});

await t('export html-tailwind, html-css, png', async () => {
  const screen = session.doc.children.find((c) => c.name?.startsWith('Desain'));
  const a = await exportNodes(session, [screen.id], 'html-tailwind');
  const b = await exportNodes(session, [screen.id], 'html-css');
  const c = await exportNodes(session, [screen.id], 'png');
  assert.ok(a.html.includes('cdn.tailwindcss.com') && a.html.includes('flex-col'));
  assert.ok(b.html.includes('display:flex'));
  assert.ok(c.bytes > 50000);
  fs.copyFileSync(c.file, path.join(out, 'sample-design.png'));
  console.log('   ', path.relative(process.cwd(), a.file), '|', path.relative(process.cwd(), c.file));
});

await t('iterasi mock: ganti aksen', async () => {
  await runMock(session, 'ganti warna aksen', { emit, preset: 'editorial-hangat' });
  assert.match(session.doc.variables['color.accent'].value.light, /160/);
});

fs.writeFileSync('projects/contoh-sangrai.json', JSON.stringify(session.doc, null, 2));
await closeBrowser();
srv.close();
console.log(failed ? `\n${failed} test gagal` : '\nSemua test lulus');
process.exit(failed ? 1 : 0);
