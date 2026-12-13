// Runs one brief through the live provider via the HTTP API (same path as the UI) and prints progress.
// Usage: PORT=5180 node scripts/run-brief.js "<brief>" [model] [effort] [preset] [referenceUrl] [saveName]
import fs from 'node:fs';
const [brief, model = 'claude-opus-5-5', effort = 'high', preset = 'auto', refUrl, saveName] = process.argv.slice(2);
// ATTACH=1 talks to an already running server (e.g. the dev server the owner is watching) instead of starting one.
let srv = null;
if (!process.env.ATTACH) {
  const { start, provider } = await import('../server/index.js');
  srv = await start({ withVite: false });
  console.log('provider:', provider.id);
}
const BASE = `http://localhost:${process.env.PORT || 5178}`;
const post = (p, body) => fetch(BASE + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }).then((r) => r.json());
if (refUrl) console.log('reference:', JSON.stringify(await post('/api/reference', { url: refUrl })).slice(0, 300));
const t0 = Date.now();
console.log(await post('/api/chat', { text: brief, model, effort, preset }));
let seen = 0;
for (;;) {
  await new Promise((r) => setTimeout(r, 3000));
  const s = await fetch(BASE + '/api/state').then((r) => r.json());
  for (const e of s.log.slice(seen)) {
    if (e.type === 'tool_run') console.log(`→ ${e.title}`);
    else if (e.type === 'tool_result') console.log(`  ${e.ok ? 'ok' : 'ERR ' + e.error}${e.problems?.length ? ' | ' + e.problems.length + ' masalah: ' + e.problems.slice(0, 3).join(' ; ') : ''}${e.images?.length ? ' | ' + e.images.length + ' screenshot' : ''}`);
    else if (['status', 'error', 'done'].includes(e.type)) console.log(`[${e.type}] ${e.text || ''}`);
  }
  const text = s.log.slice(seen).filter((e) => e.type === 'text_delta').map((e) => e.text).join('');
  if (text.trim()) console.log('  💬', text.trim().replace(/\n+/g, ' ').slice(0, 400));
  seen = s.log.length;
  if (!s.busy) break;
}
console.log(`selesai dalam ${Math.round((Date.now() - t0) / 1000)} dtk`);
if (saveName) console.log(await post('/api/projects/save', { name: saveName }));
srv?.close();
process.exit(0);
