// Mini Pen server: Express API + SSE + Vite (dev middleware) in one process.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as D from '../shared/doc.js';
import { PRESETS, presetById, presetVariables, presetPrompt } from '../shared/presets.js';
import { runAgent, hasCredentials } from './agent.js';
import { runMock } from './mock.js';
import { runClaudeCode, detectClaudeCode } from './agent-claude-code.js';

// Provider auto-detection: ANTHROPIC_API_KEY -> Claude Code login -> mock. MINI_PEN_PROVIDER=api|claude-code|mock forces one.
export const provider = { id: 'mock', label: 'Mode mock', detail: '' };
export async function detectProvider() {
  const forced = process.env.MINI_PEN_PROVIDER;
  if ((forced === 'api' || !forced) && hasCredentials()) return Object.assign(provider, { id: 'api', label: 'Claude API', detail: 'ANTHROPIC_API_KEY' });
  if (forced !== 'mock') {
    const cc = await detectClaudeCode();
    if (cc.ok) return Object.assign(provider, { id: 'claude-code', label: 'Claude Code (langganan)', detail: `${cc.info.authMethod || ''} ${cc.info.subscriptionType || ''}`.trim() });
    provider.detail = cc.reason || '';
  }
  return Object.assign(provider, { id: 'mock', label: 'Mode mock' });
}
import { exportNodes } from './executor.js';
import { setBaseUrl, captureUrl, sliceImage, imageSize, closeBrowser } from './layout.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PROJECTS = path.join(ROOT, 'projects');
const ASSETS = path.join(PROJECTS, 'assets');
const EXPORTS = path.join(PROJECTS, 'exports');
for (const d of [PROJECTS, ASSETS, EXPORTS]) fs.mkdirSync(d, { recursive: true });

const PORT = Number(process.env.PORT || 5178);
const BASE = `http://localhost:${PORT}`;
setBaseUrl(BASE);

const MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5'];
const DEFAULT_MODEL = process.env.MINI_PEN_MODEL || 'claude-opus-5-5';

// ---- single local session ----
export const session = {
  doc: D.emptyDoc(),
  messages: [],
  exportsDir: EXPORTS,
  baseUrl: BASE,
  busy: false,
  abort: null,
  reference: null, // { nodeId, info, imageUrl }
  pendingReferences: [],
  projectFile: null,
  log: [], // chat transcript for the UI (survives reload)
};

const clients = new Set();
function broadcast(evt) {
  const data = `data: ${JSON.stringify(evt)}\n\n`;
  for (const res of clients) res.write(data);
}

const app = express();
app.use(express.json({ limit: '40mb' }));
app.use('/assets', express.static(ASSETS));
app.use('/exports', express.static(EXPORTS));
app.use('/demo', express.static(path.join(ROOT, 'demo')));
app.get('/__blank', (_req, res) => res.type('html').send('<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>'));

app.get('/api/state', (_req, res) => {
  res.json({
    doc: session.doc,
    presets: PRESETS.map(({ id, name, description, fonts, defaultTheme }) => ({ id, name, description, fonts, defaultTheme })),
    models: MODELS,
    defaultModel: DEFAULT_MODEL,
    mock: provider.id === 'mock',
    provider: { id: provider.id, label: provider.label, detail: provider.detail },
    busy: session.busy,
    projectFile: session.projectFile,
    log: session.log,
    pendingReference: session.pendingReferences.length ? { nodeId: session.pendingReferences[0].nodeId, title: session.pendingReferences.map((r) => (r.kind === 'style' ? 'gaya: ' : '') + (r.info?.title || r.url || r.nodeId)).join(' + ') } : null,
  });
});

app.get('/api/events', (req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.write(': ok\n\n');
  clients.add(res);
  const ping = setInterval(() => res.write(': ping\n\n'), 20000);
  req.on('close', () => {
    clearInterval(ping);
    clients.delete(res);
  });
});

function emitDoc() {
  broadcast({ type: 'doc', doc: session.doc });
}

// ---- chat ----
app.post('/api/chat', async (req, res) => {
  if (session.busy) return res.status(409).json({ error: 'Masih memproses permintaan sebelumnya.' });
  const { text = '', preset = 'auto', model = DEFAULT_MODEL, effort = 'high', skill = process.env.MINI_PEN_SKILL || '', surface = '', designDoc = '' } = req.body || {};
  if (!text.trim() && !session.pendingReferences.length) return res.status(400).json({ error: 'Tulis brief dulu.' });
  session.busy = true;
  session.abort = new AbortController();
  res.json({ ok: true, provider: provider.id });

  const emit = (evt) => {
    session.log.push(evt.type === 'doc' ? { type: 'doc' } : evt);
    if (session.log.length > 20000) session.log.splice(0, 5000);
    broadcast(evt);
  };
  emit({ type: 'user', text, preset, model, skill: skill || undefined, surface: surface || undefined });
  try {
    const p = preset !== 'auto' ? presetById(preset) : null;
    let seeded = false;
    if (p && !session.doc.variables['color.bg']) {
      D.setVariables(session.doc, presetVariables(p));
      seeded = true;
      emitDoc();
    }
    const content = await buildUserContent(text, p, seeded);
    // Optional skill layer (toggle): skill:"premium-ui" appends the skill text to the system prompt; designDoc goes in the user turn.
    const skillText = skill ? loadSkillText(skill, surface) : '';
    if (skillText) emit({ type: 'status', text: `Skill aktif: ${skill}${surface ? ' · playbook ' + surface : ''} (${Math.round(skillText.length / 1000)} rb karakter)` });
    if (designDoc && String(designDoc).trim()) content.unshift({ type: 'text', text: `DESIGN.md PROYEK (sumber kebenaran untuk token, komponen, dan aturan brand; ikuti persis):\n${String(designDoc).slice(0, 30000)}` });
    const m = MODELS.includes(model) ? model : DEFAULT_MODEL;
    if (provider.id === 'api') {
      await runAgent(session, content, { model: m, effort, emit, skillText });
    } else if (provider.id === 'claude-code') {
      await runClaudeCode(session, content, { model: m, effort, emit, skillText });
    } else {
      emit({ type: 'status', text: 'Mode mock: tidak ada API key maupun login Claude Code, memakai skrip contoh.' });
      await runMock(session, text, { emit, preset: p?.id || 'editorial-hangat' });
    }
    emit({ type: 'done' });
  } catch (e) {
    emit({ type: 'error', text: String(e?.message || e) });
  } finally {
    session.busy = false;
    session.abort = null;
    emitDoc();
  }
});

// ---- skill toggle ----
// Reads <skillsDir>/<skill>/SKILL.md (+ references/checklist.md + references/<surface>.md) as plain text. Never executes anything.
const SKILLS_DIR = process.env.MINI_PEN_SKILLS_DIR || path.join(process.env.HOME || '', '.claude/skills');
function loadSkillText(skill, surface) {
  const name = String(skill).replace(/[^a-z0-9-]/gi, '');
  const dir = path.join(SKILLS_DIR, name);
  const read = (f) => (fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), 'utf8').replace(/^---[\s\S]*?---\n/, '') : '');
  const main = read('SKILL.md');
  if (!main) return '';
  const parts = [
    `\n## ACTIVE SKILL: ${name}\nThis skill is loaded for this run. Where it conflicts with the taste rules above, the skill wins. Mini Pen adaptation: you have only the execute tool. "Research references" = study the reference board images attached to the user message (name the qualities you borrow per reference). "Build" = Insert/Update via execute. "Screenshot" = TakeScreenshot. Write the art direction in the chat before the first execute, and run the checklist critique on screenshots at least twice, fixing in place.\n`,
    main,
  ];
  const checklist = read('references/checklist.md');
  if (checklist) parts.push(`\n## ${name}: references/checklist.md\n` + checklist);
  const sf = String(surface).replace(/[^a-z0-9-]/gi, '');
  if (sf) {
    const pb = read(`references/${sf}.md`);
    if (pb) parts.push(`\n## ${name}: playbook references/${sf}.md\n` + pb);
  }
  return parts.join('\n');
}

async function buildUserContent(text, preset, seeded) {
  const blocks = [];
  const refs = session.pendingReferences.splice(0);
  const targets = refs.filter((r) => r.kind !== 'style');
  const styles = refs.filter((r) => r.kind === 'style');
  const previous = refs.filter((r) => r.kind === 'previous');
  const sketches = refs.filter((r) => r.kind === 'sketch');
  for (const ref of targets) {
    const node = D.findNode(session.doc, ref.nodeId);
    blocks.push({
      type: 'text',
      text: `MODE REDESIGN. Halaman asli (target redesign) ada di kanvas sebagai node ${ref.nodeId} ("${node?.name || 'Referensi'}", x=${node?.x}, y=${node?.y}, ${node?.width}x${node?.height}). Jangan ubah node referensi. Buat layar redesign baru di ruang kosong sebelah kanan semua referensi (FindEmptySpace).
Langkah pertama: analisis halaman asli (konten nyata, hierarki, masalah desain) sebelum membangun. Pertahankan konten nyata.` +
        (ref.info ? `\n\nTeks yang diekstrak dari halaman (${ref.url || ''}):\n${JSON.stringify({ title: ref.info.title, description: ref.info.description, headings: ref.info.headings, nav: ref.info.nav, buttons: ref.info.buttons, images: ref.info.images?.slice(0, 12) }, null, 1)}\n\nTeks lengkap (dipotong):\n${ref.info.text}` : ''),
    });
    await pushSlices(blocks, ref, 'Screenshot halaman asli', 6);
  }
  for (const ref of styles) {
    const node = D.findNode(session.doc, ref.nodeId);
    blocks.push({
      type: 'text',
      text: `REFERENSI GAYA: ${ref.url || node?.name} (node ${ref.nodeId}, hanya untuk dilihat). Ambil KUALITASNYA saja (tipografi, palet & penggunaan aksen, permukaan, garis tipis, glow/gradient, grid & ritme spasi, densitas, cara menampilkan UI/data). Jangan salin logo, copy, ilustrasi, atau layout persisnya.`,
    });
    await pushSlices(blocks, ref, `Screenshot ${ref.url || 'referensi gaya'}`, 3);
  }
  for (const ref of sketches) {
    blocks.push({ type: 'text', text: `SKETSA DARI PEMILIK (node ${ref.nodeId}): arahan layout yang wajib diikuti. Ini wireframe kasar, jadi ikuti strukturnya, bukan gaya gambarnya.` });
    await pushSlices(blocks, ref, 'Sketsa pemilik', 1);
  }
  for (const ref of previous) {
    const node = D.findNode(session.doc, ref.nodeId);
    blocks.push({
      type: 'text',
      text: `VERSI SEBELUMNYA (node ${ref.nodeId}, "${node?.name || ''}", hanya untuk dilihat): desain yang sudah ada dan harus dikritik lalu dilampaui. Pertahankan yang sudah benar, perbaiki kelemahannya. Jangan menyalinnya mentah-mentah.`,
    });
    await pushSlices(blocks, ref, 'Screenshot versi sebelumnya', 4);
  }
  if (preset) blocks.push({ type: 'text', text: presetPrompt(preset) + (seeded ? '\nVariabel gaya ini sudah ditambahkan ke dokumen.' : '') });
  blocks.push({ type: 'text', text: text.trim() ? `Brief dari pengguna:\n${text}` : 'Brief dari pengguna: redesign referensi ini agar lebih modern, jelas, dan mudah dipakai.' });
  return blocks;
}

async function pushSlices(blocks, ref, label, maxSlices) {
  try {
    const sl = await sliceImage(`${BASE}${ref.imageUrl}`, { maxSlices });
    blocks.push({ type: 'text', text: `${label} (${sl.width}x${sl.height}px), ${sl.slices.length} potongan berurutan dari atas ke bawah${sl.truncated ? ' (bagian bawah tidak disertakan)' : ''}:` });
    for (const s of sl.slices) blocks.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: s } });
  } catch (e) {
    blocks.push({ type: 'text', text: `(Gagal memuat gambar referensi: ${e.message})` });
  }
}

app.post('/api/stop', (_req, res) => {
  session.abort?.abort();
  res.json({ ok: true });
});

app.post('/api/reset-chat', (_req, res) => {
  if (session.busy) return res.status(409).json({ error: 'Sedang memproses.' });
  session.messages = [];
  session.ccSessionId = null;
  session.log = [];
  session.mockBuilt = false;
  broadcast({ type: 'reset' });
  res.json({ ok: true });
});

// ---- direct edits from the properties panel ----
app.patch('/api/node/:id', (req, res) => {
  if (session.busy) return res.status(409).json({ error: 'AI sedang mengedit; tunggu selesai.' });
  const backup = D.clone(session.doc);
  try {
    D.update(session.doc, req.params.id, req.body || {});
    emitDoc();
    res.json({ ok: true });
  } catch (e) {
    session.doc = backup;
    res.status(400).json({ error: e.message });
  }
});

app.post('/api/node/:id/replace', (req, res) => {
  if (session.busy) return res.status(409).json({ error: 'AI sedang mengedit; tunggu selesai.' });
  const backup = D.clone(session.doc);
  try {
    D.replace(session.doc, req.params.id, req.body);
    emitDoc();
    res.json({ ok: true });
  } catch (e) {
    session.doc = backup;
    res.status(400).json({ error: e.message });
  }
});

app.delete('/api/node/:id', (req, res) => {
  if (session.busy) return res.status(409).json({ error: 'AI sedang mengedit; tunggu selesai.' });
  try {
    D.remove(session.doc, req.params.id);
    emitDoc();
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post('/api/move-top/:id', (req, res) => {
  const n = D.findNode(session.doc, req.params.id);
  if (!n) return res.status(404).json({ error: 'tidak ditemukan' });
  n.x = Math.round(req.body.x);
  n.y = Math.round(req.body.y);
  emitDoc();
  res.json({ ok: true });
});

app.post('/api/preset/:id', (req, res) => {
  const p = presetById(req.params.id);
  if (!p) return res.status(404).json({ error: 'preset tidak ada' });
  D.setVariables(session.doc, presetVariables(p));
  emitDoc();
  res.json({ ok: true });
});

// ---- reference (redesign input) ----
app.post('/api/reference', async (req, res) => {
  if (session.busy) return res.status(409).json({ error: 'Sedang memproses.' });
  const { url, image, name, kind = 'target' } = req.body || {};
  try {
    let file, info = null, width, height;
    const id = Date.now().toString(36);
    if (image) {
      const m = String(image).match(/^data:image\/(png|jpe?g|webp);base64,(.+)$/);
      if (!m) throw new Error('Format gambar harus PNG/JPG/WEBP');
      file = `ref-${id}.${m[1].replace('jpeg', 'jpg')}`;
      fs.writeFileSync(path.join(ASSETS, file), Buffer.from(m[2], 'base64'));
      ({ width, height } = await imageSize(`${BASE}/assets/${file}`));
    }
    if (url) {
      if (!/^https?:\/\//i.test(url)) throw new Error('URL harus diawali http:// atau https://');
      const cap = await captureUrl(url);
      info = cap.info;
      if (!file) {
        file = `ref-${id}.png`;
        fs.writeFileSync(path.join(ASSETS, file), cap.png);
        width = cap.width;
        height = cap.height;
      }
    }
    if (!file) throw new Error('Kirim screenshot dan/atau URL.');
    // show reference at 1440 wide (or natural size if smaller)
    const scale = width > 1440 ? 1440 / width : 1;
    const pos = D.findEmptySpace(session.doc, 1440, 900);
    const nodeId = D.insert(session.doc, null, {
      type: 'frame',
      name: `${kind === 'style' ? 'Referensi gaya' : kind === 'previous' ? 'Versi sebelumnya' : kind === 'sketch' ? 'Sketsa pemilik' : 'Referensi'} — ${(name || info?.title || url || 'gambar').slice(0, 60)}`,
      role: 'reference',
      x: pos.x,
      y: pos.y,
      width: Math.round(width * scale),
      height: Math.round(height * scale),
      layout: 'none',
      fill: { type: 'image', url: `/assets/${file}`, mode: 'fill' },
    });
    const ref = { nodeId, info, imageUrl: `/assets/${file}`, url, kind: ['style', 'previous', 'sketch'].includes(kind) ? kind : 'target' };
    if (ref.kind === 'target') session.reference = ref;
    session.pendingReferences.push(ref);
    emitDoc();
    res.json({ ok: true, nodeId, info: info ? { title: info.title, headings: info.headings.slice(0, 8) } : null });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---- export ----
app.post('/api/export', async (req, res) => {
  const { id, format = 'html-tailwind' } = req.body || {};
  try {
    const r = await exportNodes(session, [id], format);
    res.json({ ok: true, file: path.relative(ROOT, r.file), url: `/exports/${path.basename(r.file)}` });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---- projects ----
app.get('/api/projects', (_req, res) => {
  const files = fs
    .readdirSync(PROJECTS)
    .filter((f) => f.endsWith('.json'))
    .map((f) => ({ file: f, mtime: fs.statSync(path.join(PROJECTS, f)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
  res.json(files);
});

app.post('/api/projects/save', (req, res) => {
  const name = String(req.body?.name || session.doc.name || 'desain').trim();
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'desain';
  const file = `${slug}.json`;
  session.doc.name = name;
  fs.writeFileSync(path.join(PROJECTS, file), JSON.stringify(session.doc, null, 2));
  session.projectFile = file;
  res.json({ ok: true, file: `projects/${file}` });
});

app.post('/api/projects/load', (req, res) => {
  if (session.busy) return res.status(409).json({ error: 'Sedang memproses.' });
  const file = path.basename(String(req.body?.file || ''));
  const p = path.join(PROJECTS, file);
  if (!file.endsWith('.json') || !fs.existsSync(p)) return res.status(404).json({ error: 'File tidak ditemukan' });
  try {
    const doc = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (!Array.isArray(doc.children)) throw new Error('Bukan dokumen Mini Pen');
    doc.variables = doc.variables || {};
    session.doc = doc;
    session.messages = [];
  session.ccSessionId = null;
    session.log = [];
    broadcast({ type: "reset" });
    session.reference = null;
    session.pendingReferences = [];
    session.projectFile = file;
    emitDoc();
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post('/api/new', (_req, res) => {
  if (session.busy) return res.status(409).json({ error: 'Sedang memproses.' });
  session.doc = D.emptyDoc();
  session.messages = [];
  session.ccSessionId = null;
  session.log = [];
  broadcast({ type: "reset" });
  session.reference = null;
    session.pendingReferences = [];
  session.projectFile = null;
  session.mockBuilt = false;
  emitDoc();
  res.json({ ok: true });
});

// ---- frontend ----
export async function start({ withVite = true } = {}) {
  await detectProvider();
  if (withVite) {
    const { createServer } = await import('vite');
    const vite = await createServer({ root: path.join(ROOT, 'web'), configFile: path.join(ROOT, 'vite.config.js'), server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  }
  return new Promise((resolve) => {
    const srv = app.listen(PORT, () => {
      console.log(`\n  Mini Pen berjalan di ${BASE}`);
      console.log(`  Provider AI: ${provider.label}${provider.detail ? ' — ' + provider.detail : ''}`);
      resolve(srv);
    });
  });
}

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => {
    await closeBrowser().catch(() => {});
    process.exit(0);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) start();
