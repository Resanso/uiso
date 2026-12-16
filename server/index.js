// Mini Pen server: Express API + sequenced SSE + Vite (dev middleware) in one process.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as D from '../shared/doc.js';
import { diffDocs, clone } from '../shared/ops.js';
import { PRESETS, presetById, presetVariables, presetPrompt } from '../shared/presets.js';
import { runAgent, hasCredentials } from './agent.js';
import { runMock } from './mock.js';
import { runClaudeCode, detectClaudeCode } from './agent-claude-code.js';
import { exportNodes } from './executor.js';
import { setBaseUrl, captureUrl, sliceImage, imageSize, closeBrowser } from './layout.js';
import { DocStore, writeAtomic } from './docstore.js';
import { ChatLogFile, pushCompact } from './chatlog.js';
import { mountDesignEngine } from './design/routes.js';
import { CACHE_VERSION } from './design/engine.js';
import { critiqueText } from './design/critique.js';
import { brandFromBrief } from './design/brand.js';
import { brandSafeSpec, freePrefix } from './design/brand.js';
import { closeCall, LETTERS, directionFrameName, directionText, continueText, isStalled, pickWeakness, escalationText, escalateTypeScale, adoptPageScale, capAppScale, continueFrameText, ownerNotesText, clampNotes, NOTES_MAX, pageNameFor, betterRound, shouldRestore } from './design/explore.js';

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

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PROJECTS = process.env.MINI_PEN_PROJECTS_DIR ? path.resolve(process.env.MINI_PEN_PROJECTS_DIR) : path.join(ROOT, 'projects');
const ASSETS = path.join(PROJECTS, 'assets');
const EXPORTS = path.join(PROJECTS, 'exports');
const AUTOSAVE = path.join(PROJECTS, '.autosave');
for (const d of [PROJECTS, ASSETS, EXPORTS, AUTOSAVE]) fs.mkdirSync(d, { recursive: true });

const PORT = Number(process.env.PORT || 5178);
const BASE = `http://localhost:${PORT}`;
setBaseUrl(BASE);

const MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5'];
const DEFAULT_MODEL = process.env.MINI_PEN_MODEL || 'claude-opus-5-5';
const SERVER_ID = crypto.randomBytes(6).toString('hex'); // changes on every restart: clients resync

// ---- sequenced event stream ----
// Every event gets a sequence number. The last RING events are kept so a client that reconnects with
// Last-Event-ID gets exactly what it missed; if that is no longer available it is told to resync.
const clients = new Set();
const RING = 1500;
const ring = [];
let seq = 0;
function broadcast(evt) {
  seq++;
  const msg = { ...evt, seq };
  const data = `id: ${SERVER_ID}:${seq}\ndata: ${JSON.stringify(msg)}\n\n`;
  ring.push({ seq, data });
  if (ring.length > RING) ring.splice(0, ring.length - RING);
  for (const c of clients) c.write(data);
}

// ---- the document ----
const store = new DocStore({ dir: AUTOSAVE, initialDoc: D.emptyDoc(), broadcast, log: (m) => console.log('  ' + m) });

// ---- single local session ----
export const session = {
  get doc() {
    return store.doc;
  },
  set doc(d) {
    store.setDoc(d);
  },
  store,
  messages: [],
  // rough per-phase durations (ms) for the progress estimate; learned from finished runs (in memory)
  phaseStats: { riset: 100000, spec: 3000, desain: 300000, kritik: 60000 },
  exportsDir: EXPORTS,
  assetsDir: ASSETS,
  projectsDir: PROJECTS,
  baseUrl: BASE,
  busy: false,
  abort: null,
  reference: null, // { nodeId, info, imageUrl }
  pendingReferences: [],
  get projectFile() {
    return store.projectFile;
  },
  set projectFile(f) {
    store.projectFile = f;
  },
  log: [], // chat transcript for the UI (survives reload and restart)
  ccSessionId: null,
  ccModel: null,
};

// chat log persistence
// full log, compacted (streaming deltas merged) and saved in immutable segments + a small tail
const chatLog = new ChatLogFile(AUTOSAVE);
try {
  if (fs.existsSync(chatLog.file)) {
    const { log, meta: saved } = chatLog.load();
    session.log = log;
    session.ccSessionId = saved.ccSessionId || null;
    session.ccModel = saved.ccModel || null;
    session.pendingReferences = Array.isArray(saved.pendingReferences) ? saved.pendingReferences : [];
    const last = [...session.log].reverse().find((e) => ['user', 'done', 'error'].includes(e.type));
    if (last?.type === 'user') session.log.push({ type: 'error', text: 'Server dimulai ulang saat AI bekerja. Perubahan yang sudah tampil di kanvas tersimpan; kirim instruksi lagi untuk melanjutkan.' });
  }
} catch (e) {
  console.log('  Riwayat chat tidak bisa dibaca:', e.message);
}
let logTimer = null;
function saveLogSoon() {
  // throttle, not debounce: a long streaming run must still reach the disk every second
  if (!logTimer) logTimer = setTimeout(saveLogNow, 1000);
}
function saveLogNow() {
  clearTimeout(logTimer);
  logTimer = null;
  try {
    chatLog.save(session.log, { ccSessionId: session.ccSessionId, ccModel: session.ccModel, pendingReferences: session.pendingReferences });
  } catch (e) {
    console.log('  Gagal menyimpan chat:', e.message);
  }
}

const app = express();
app.use(express.json({ limit: '40mb' }));
app.use('/assets', express.static(ASSETS));
app.use('/exports', express.static(EXPORTS));
app.use('/demo', express.static(path.join(ROOT, 'demo')));
app.get('/__blank', (_req, res) => res.type('html').send('<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>'));

function publicState() {
  const s = store.state();
  return {
    ...s,
    seq,
    serverId: SERVER_ID,
    presets: PRESETS.map(({ id, name, description, fonts, defaultTheme }) => ({ id, name, description, fonts, defaultTheme })),
    models: MODELS,
    defaultModel: DEFAULT_MODEL,
    mock: provider.id === 'mock',
    provider: { id: provider.id, label: provider.label, detail: provider.detail },
    busy: session.busy,
    log: session.log,
    pendingReference: session.pendingReferences.length ? { nodeId: session.pendingReferences[0].nodeId, title: session.pendingReferences.map((r) => (r.kind === 'style' ? 'gaya: ' : '') + (r.info?.title || r.url || r.nodeId)).join(' + ') } : null,
  };
}
app.get('/api/state', (_req, res) => res.json(publicState()));

app.get('/api/events', (req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders?.();
  const last = String(req.headers['last-event-id'] || req.query.since || '');
  const [sid, n] = last.includes(':') ? last.split(':') : [SERVER_ID, last];
  const since = Number(n);
  // hello tells the client which server instance and versions it is talking to
  res.write(`data: ${JSON.stringify({ type: 'hello', serverId: SERVER_ID, seq, docVersion: store.version })}\n\n`);
  if (last && sid === SERVER_ID && Number.isFinite(since)) {
    const missed = ring.filter((e) => e.seq > since);
    if (since < seq && (!missed.length || missed[0].seq !== since + 1)) res.write(`data: ${JSON.stringify({ type: 'resync', reason: 'gap' })}\n\n`);
    else for (const e of missed) res.write(e.data);
  } else if (last) {
    res.write(`data: ${JSON.stringify({ type: 'resync', reason: 'server-restart' })}\n\n`);
  }
  clients.add(res);
  const ping = setInterval(() => res.write(`data: ${JSON.stringify({ type: 'tick', seq, docVersion: store.version })}\n\n`), 10000);
  req.on('close', () => {
    clearInterval(ping);
    clients.delete(res);
  });
});

// test hook: drop every open event stream (simulates a flaky network)
app.post('/api/debug/drop-connections', (_req, res) => {
  for (const c of clients) c.destroy();
  clients.clear();
  res.json({ ok: true });
});

// ---- document transactions (canvas, panels, shortcuts) ----
app.post('/api/tx', async (req, res) => {
  const { ops, label = 'Edit', txId = null, clientId = null } = req.body || {};
  try {
    const r = await store.transact(ops, { label, origin: 'user', txId, clientId });
    res.json({ ok: true, ...r });
  } catch (e) {
    res.status(409).json({ error: e.message, docVersion: store.version });
  }
});
app.post('/api/undo', async (_req, res) => {
  try {
    res.json({ ok: true, ...(await store.undo()) });
  } catch (e) {
    res.status(409).json({ error: e.message });
  }
});
app.post('/api/redo', async (_req, res) => {
  try {
    res.json({ ok: true, ...(await store.redo()) });
  } catch (e) {
    res.status(409).json({ error: e.message });
  }
});

/** Run a mutation on a copy of the document and commit the difference as one transaction. */
async function mutate(label, fn, origin = 'user') {
  const tmp = clone(store.doc);
  const result = fn(tmp);
  const ops = diffDocs(store.doc, tmp);
  await store.transact(ops, { label, origin });
  return result;
}

// ---- chat ----
app.post('/api/chat', async (req, res) => {
  if (session.busy) return res.status(409).json({ error: 'Masih memproses permintaan sebelumnya.' });
  const { text = '', preset = 'auto', model = DEFAULT_MODEL, effort = 'high', skill = process.env.MINI_PEN_SKILL || '', surface = '', designDoc = '', engine = null } = req.body || {};
  if (!text.trim() && !session.pendingReferences.length) return res.status(400).json({ error: 'Tulis brief dulu.' });
  session.busy = true;
  session.abort = new AbortController();
  res.json({ ok: true, provider: provider.id });

  const emit = (evt) => {
    if (evt.type === 'doc') return; // document changes travel as sequenced ops from the DocStore
    // timestamps let the progress overlay rebuild elapsed times exactly after a reload (deltas excluded: they merge)
    if (!/_delta$/.test(evt.type) && !evt.at) evt = { ...evt, at: Date.now() };
    pushCompact(session.log, evt);
    broadcast(evt);
    if (evt.type === 'user') saveLogNow();
    else saveLogSoon();
  };
  emit({ type: 'user', text, preset, model, skill: skill || undefined, surface: surface || undefined });
  // progress: phase events (riset → spec → desain → kritik) with a rough per-phase estimate in ms
  const est = session.phaseStats;
  const phase = (ph, extra = {}) => emit({ type: 'phase', phase: ph, at: Date.now(), ...extra });
  const t = {};
  const mark = (ph) => (t[ph] = Date.now());
  const learn = (ph, ms) => (est[ph] = Math.round(est[ph] * 0.6 + ms * 0.4));
  // the AI's edits of this whole run (incl. tokens and critique revisions) become one undo step
  store.beginRun(String(text).split('\n')[0].trim() || 'run');
  try {
    const p = preset !== 'auto' ? presetById(preset) : null;
    let seeded = false;
    if (p && !store.doc.variables['color.bg']) {
      await mutate(`Gaya: ${p.name}`, (d) => D.setVariables(d, presetVariables(p)), 'ai');
      seeded = true;
    }
    const content = await buildUserContent(text, p, seeded);
    // Design engine (reference-first): seed the spec's tokens, add spec + rules + reference images, and
    // run the automatic critique → revise loop after the model finishes.
    let engineText = '';
    let eng = null;
    if (engine) {
      const de = session.designEngine;
      // automatic research: real shipped UIs for this brief → chosen references with roles → spec
      const wantResearch = engine.research !== false && de.s.settings.research !== 'off';
      const R = de.s.research;
      const needResearch = wantResearch && !(R && R.status === 'selesai' && R.brief === String(text).trim() && (R.v || 1) >= CACHE_VERSION && de.s.spec);
      // the owner's direction steers research (section plan, variant choice) and the directions, so it is set first
      if (engine.fresh || !engine.continueId) de.setDirection(engine.notes);
      const estimate = { riset: needResearch ? est.riset : 0, spec: est.spec, desain: est.desain, kritik: est.kritik };
      if (needResearch) {
        phase('riset', { label: 'Mencari UI nyata untuk brief ini', estimate });
        mark('riset');
        await de.research(text, { onStep: (t) => emit({ type: 'status', text: t }), signal: session.abort?.signal });
        if (!de.s.research.cached) learn('riset', Date.now() - t.riset);
        const c = de.s.research.cost;
        emit({ type: 'status', text: `Riset selesai dalam ${Math.round(de.s.research.ms / 1000)} dtk${de.s.research.cached ? ' (dari cache kategori)' : ''}: ${c.calls} panggilan model, ${c.searches} pencarian web, estimasi ≈ $${c.usd.toFixed(2)}.` });
      }
      else phase('riset', { skipped: true, label: wantResearch ? 'Memakai riset sebelumnya' : 'Riset dilewati', estimate });
      // reused research from before the designer profiles existed (or for another brief): pick them now
      if (wantResearch && !needResearch && de.s.designers?.brief !== String(text).trim()) {
        if (de.s.briefBrand === undefined) de.s.briefBrand = brandFromBrief(text);
        try {
          const d = await de.chooseDesigners({ call: de.llm ? (o) => de.llm(o) : null, brief: String(text).trim() });
          emit({ type: 'status', text: `Desainer dipilih (prinsip dari karya publik): ${d.picks.map((p) => `${p.name} — ${p.why}`).join(' | ')}` });
        } catch (e) {
          emit({ type: 'status', text: 'Pemilihan desainer gagal: ' + e.message });
        }
      }
      // reused research whose section composition was planned under other owner direction: re-plan the sections
      if (wantResearch && !needResearch && de.compositionStale()) {
        emit({ type: 'status', text: 'Arahan pemilik berubah: merencanakan ulang section dan komponen dengan arahan ini…' });
        try {
          await de.researchSections({ call: de.llm ? (o) => de.llm(o) : null, step: (t) => emit({ type: 'status', text: t }), signal: session.abort?.signal });
          de.buildSpec();
        } catch (e) {
          emit({ type: 'status', text: 'Perencanaan ulang section gagal: ' + e.message });
        }
      }
      // reused research with a spec from an older derivation: rebuild it from the same references
      if (!needResearch && de.specStale()) {
        const was = de.s.spec.v || 1;
        de.buildSpec();
        emit({ type: 'status', text: `Spesifikasi dibangun ulang dari referensi yang sama (versi turunan ${was} → ${de.s.spec.v}).` });
      }
      phase('spec', { label: 'Menyusun token spesifikasi dari referensi', estimate });
      // continue one existing screen: its deliberate bold type scale becomes the spec (no shrinking back)
      const cont = !engine.fresh && engine.continueId ? store.doc.children.find((t) => t.id === engine.continueId && t.type === 'frame') : null;
      session.focusId = cont ? cont.id : null;
      const notes = clampNotes(engine.notes);
      session.ownerNotes = notes.text;
      if (notes.cut) emit({ type: 'status', text: `Peringatan: catatan pemilik ${notes.length} karakter, melebihi batas ${NOTES_MAX}; ${notes.length - NOTES_MAX} karakter terakhir tidak ikut. Pindahkan bagian penting ke awal atau ke brief.` });
      // the owner's direction for a continued screen also reaches the judge (stored per screen)
      if (cont && session.ownerNotes) de.setOwnerNotes(cont.id, session.ownerNotes);
      // a fresh run's notes reach the judge for every screen it draws (not only continued screens)
      if (!cont) de.setRunNotes(session.ownerNotes);
      if (cont && !session.ownerNotes) session.ownerNotes = de.ownerNotes(cont.id);
      if (cont) {
        const adopted = adoptPageScale(de.s.spec, store.doc, cont);
        if (adopted) {
          de.s.spec = adopted;
          de.save();
          emit({ type: 'status', text: `Skala tipe ${cont.name} diadopsi ke spesifikasi (display ${adopted.type.scale.find((x) => x.role === 'display').size}, h1 ${adopted.type.scale.find((x) => x.role === 'h1').size}): pilihan berani dipertahankan.` });
        }
      }
      const capped = capAppScale(de.s.spec);
      if (capped) {
        de.s.spec = capped;
        de.save();
        emit({ type: 'status', text: `Skala tipe aplikasi dibatasi (display ${capped.type.scale.find((x) => x.role === 'display')?.size}, h1 ${capped.type.scale.find((x) => x.role === 'h1')?.size}): layar aplikasi tidak memakai ukuran pemasaran.` });
      }
      // a project with existing screens: the new spec inherits the brand and never re-values their tokens
      const existing = store.doc.children.filter((t) => t.type === 'frame' && t.role !== 'reference' && !t.reusable);
      // a fresh landing with its own look keeps the old screens intact through its own token namespace
      const ownLook = !!(engine.fresh && de.s.spec?.look && (de.s.spec.surface || 'landing') === 'landing');
      const safe = brandSafeSpec(de.s.spec, store.doc, existing, ownLook ? { prefix: freePrefix(store.doc, 'look'), inheritBrand: false } : {});
      if (safe.spec !== de.s.spec) {
        de.s.spec = safe.spec;
        de.save();
        emit({ type: 'status', text: ownLook ? `Look baru untuk layar ini di namespace $${safe.prefix}.* (${safe.namespaced.join(', ')}); ${existing.length} layar lama tetap utuh.` : `Token proyek dijaga: ${safe.inherited.length} token warna/font mengikuti brand proyek${safe.namespaced.length ? `; skala layar baru memakai $${safe.prefix}.${safe.namespaced.join('/$' + safe.prefix + '.')}.*` : ''} (${existing.length} layar lama tetap utuh).` });
      }
      eng = await de.briefing({ maxRounds: Number(engine.maxRounds) || undefined });
      await mutate('Design engine: token spesifikasi', (d) => D.setVariables(d, de.s.spec.variables), 'ai');
      engineText = eng.system;
      content.unshift(...eng.blocks);
      emit({ type: 'status', text: eng.status });
    }
    const skillText = (skill ? loadSkillText(skill, surface) : '') + engineText;
    if (skill && skillText) emit({ type: 'status', text: `Skill aktif: ${skill}${surface ? ' · playbook ' + surface : ''} (${Math.round(skillText.length / 1000)} rb karakter)` });
    if (designDoc && String(designDoc).trim()) content.unshift({ type: 'text', text: `DESIGN.md PROYEK (sumber kebenaran untuk token, komponen, dan aturan brand; ikuti persis):\n${String(designDoc).slice(0, 30000)}` });
    const m = MODELS.includes(model) ? model : DEFAULT_MODEL;
    const runProvider = async (blocks, userText) => {
      if (provider.id === 'api') await runAgent(session, blocks, { model: m, effort, emit, skillText });
      else if (provider.id === 'claude-code') await runClaudeCode(session, blocks, { model: m, effort, emit, skillText });
      else {
        emit({ type: 'status', text: 'Mode mock: tidak ada API key maupun login Claude Code, memakai skrip contoh.' });
        await runMock(session, userText, { emit, preset: p?.id || 'editorial-hangat' });
      }
    };
    const before = new Map(store.doc.children.map((t) => [t.id, JSON.stringify(t)]));
    const startedAt = Date.now();
    // every critique pass of this run (server rounds and Claude's own Critique calls) is shown live
    if (session.designEngine)
      session.designEngine.onCritique = (r, top) =>
        emit({
        type: 'critique',
        id: top.id,
        name: top.name || r.name,
        score: r.score,
        taste: r.taste ? { score: r.taste.score, pass: r.taste.pass, criteria: r.taste.criteria || null, verdict: r.taste.verdict, heuristic: !!r.taste.heuristic, sections: (r.taste.sections || []).slice(0, 4) } : null,
        designers: r.designerPanel ? { ui: r.designerPanel.ui, ux: r.designerPanel.ux, score: r.designerPanel.score, judges: r.designerPanel.judges.map((j) => ({ id: j.id, name: j.name, ui: j.ui.score, ux: j.ux.score, verdict: j.verdict })) } : null,
        pass: r.pass,
        round: r.round || 1,
        source: r.source,
        checks: r.checks.map((c) => ({ id: c.id, label: c.label, group: c.group, pass: c.pass, severity: c.severity })),
        failNodes: [...new Set(r.checks.filter((c) => !c.pass).flatMap((c) => c.nodes || []))].slice(0, 24),
      });
    if (eng && session.focusId) {
      const cont = store.doc.children.find((t) => t.id === session.focusId);
      const others = store.doc.children.filter((t) => t.type === 'frame' && t.role !== 'reference' && t.id !== cont.id);
      const last = session.designEngine.s.critiques[cont.id];
      content.unshift({ type: 'text', text: continueFrameText(cont, others, last ? critiqueText(last) : '', session.ownerNotes) });
      emit({ type: 'status', text: `Melanjutkan layar ${cont.name} di tempat (layar lain tidak dikritik).` });
    }
    if (eng && session.ownerNotes && !session.focusId) content.unshift({ type: 'text', text: ownerNotesText(session.ownerNotes) });
    if (eng && session.ownerNotes) emit({ type: 'status', text: `Catatan pemilik ikut di setiap putaran: ${session.ownerNotes.slice(0, 160)}${session.ownerNotes.length > 160 ? '…' : ''}` });
    // fresh start: the old conversation and the old screens are not a starting point (no anchoring)
    if (eng && engine.fresh) {
      session.ccSessionId = null;
      session.messages = [];
      const old = store.doc.children.filter((t) => t.type === 'frame' && t.role !== 'reference').map((t) => t.name || t.id);
      content.unshift({ type: 'text', text: `MULAI DARI KANVAS KOSONG: layar lama di dokumen (${old.join(', ') || 'tidak ada'}) BUKAN titik awal. Jangan membuka (Get/Outline/TakeScreenshot), menyalin, atau mengubahnya. Brief, riset, spesifikasi, dan pustaka selera tetap berlaku; layout lama tidak. Bangun layar baru di ruang kosong (FindEmptySpace).` });
      emit({ type: 'status', text: `Mulai dari kanvas kosong: percakapan dan layout lama tidak dipakai (${old.length} layar lama dibiarkan).` });
    }
    phase('desain', { label: eng && engine.explore && provider.id !== 'mock' ? 'Eksplorasi 3 arah layar pertama' : 'Claude mendesain di kanvas', estimate: eng ? undefined : { riset: 0, spec: 0, desain: est.desain, kritik: 0 } });
    mark('desain');
    if (eng && engine.explore && provider.id !== 'mock') await exploreDirections({ text, content, before, emit, runProvider });
    else {
      if (eng && engine.explore) emit({ type: 'status', text: 'Mode mock: eksplorasi 3 arah butuh Claude; langsung mendesain.' });
      await runProvider(content, text);
    }
    if (provider.id !== 'mock') learn('desain', Date.now() - t.desain);
    if (eng) {
      mark('kritik');
      await critiqueLoop({ before, startedAt, rounds: eng.rounds, emit, runProvider, phase });
      if (provider.id !== 'mock') learn('kritik', Date.now() - t.kritik);
    }
    phase('selesai', { label: 'Selesai' });
    emit({ type: 'done' });
  } catch (e) {
    emit({ type: 'error', text: String(e?.message || e) });
  } finally {
    if (session.designEngine) session.designEngine.onCritique = null;
    store.endRun();
    session.busy = false;
    session.abort = null;
    saveLogNow();
    broadcast({ type: 'busy', busy: false });
  }
});

/** Divergent exploration: 3 bold first-screen directions, each scored by the stable taste judge; the winner continues. */
async function exploreDirections({ text, content, before, emit, runProvider }) {
  const de = session.designEngine;
  const dirs = await de.planDirections(text);
  const items = dirs.map((d, i) => ({ ...d, letter: LETTERS[i], frameName: directionFrameName(i, d), status: 'menunggu', score: null }));
  const state = { at: new Date().toISOString(), brief: String(text).trim(), items, winner: null };
  const publish = () => {
    emit({ type: 'directions', items: items.map(({ letter, name, strategy, status, score, criteria, thumb, frameId, verdict, spread }) => ({ letter, name, strategy, status, score, criteria, thumb, frameId, verdict, spread })), winner: state.winner });
    de.setDirections(state);
  };
  if (de.lastCarried) emit({ type: 'status', text: `Arah ${LETTERS[de.lastCarried.index]} dibawa dari run sebelumnya untuk brief ini: "${de.lastCarried.direction.name}" (halaman jadinya mencapai selera ${de.lastCarried.taste}); dua arah lain baru.` });
  emit({ type: 'status', text: `Tiga arah ${de.s.spec?.surface && de.s.spec.surface !== 'landing' ? 'layout layar aplikasi' : 'layar pertama'}: ${items.map((d) => `${d.letter} ${d.name} (${d.strategy})`).join(' · ')}` });
  publish();
  const used = new Set();
  for (let i = 0; i < items.length; i++) {
    if (session.abort?.signal.aborted) break;
    const d = items[i];
    d.status = 'dibangun';
    publish();
    const msg = directionText(d, i, { first: i === 0, surface: de.s.spec?.surface, notes: de.direction() });
    await runProvider(i === 0 ? [...content, { type: 'text', text: msg }] : [{ type: 'text', text: msg }], msg);
    const fresh = store.doc.children.filter((t) => t.type === 'frame' && !before.has(t.id) && !used.has(t.id));
    const f = fresh.find((t) => t.name === d.frameName) || fresh.find((t) => String(t.name || '').startsWith(`Arah ${d.letter}`)) || fresh[fresh.length - 1];
    if (!f) {
      d.status = 'gagal';
      publish();
      continue;
    }
    used.add(f.id);
    d.status = 'dinilai';
    d.frameId = f.id;
    publish();
    try {
      Object.assign(d, await de.judgeDirection(store.doc, f.id), { status: 'selesai' });
    } catch (e) {
      d.status = 'gagal';
      d.verdict = e.message;
    }
    publish();
    emit({ type: 'status', text: `Arah ${d.letter} (${d.name}): skor selera ${d.score ?? '—'}${d.spread != null ? ` (sebaran ${d.spread})` : ''}` });
  }
  const done = items.filter((d) => d.status === 'selesai' && Number.isFinite(d.score));
  if (!done.length) {
    emit({ type: 'status', text: 'Eksplorasi gagal menghasilkan arah yang bisa dinilai; lanjut mendesain langsung.' });
    return runProvider([{ type: 'text', text: 'Lanjutkan: bangun halaman penuh dari brief di frame baru.' }], 'lanjut');
  }
  // a close call is a coin flip for one judging pass: judge the top two again with more samples, then pick
  const close = closeCall(done);
  if (close.length) {
    emit({ type: 'status', text: `Arah ${close[0].letter} (${close[0].score}) dan ${close[1].letter} (${close[1].score}) hampir sama: dinilai ulang dengan 5 sampel.` });
    for (const d of close) {
      try {
        const again = await de.judgeDirection(store.doc, d.frameId, { samples: 5, useCache: false });
        d.firstScore = d.score;
        d.score = Math.round((d.score * 3 + again.score * 5) / 8);
      } catch {}
    }
    publish();
  }
  const winner = done.slice().sort((a, b) => b.score - a.score)[0];
  const surface = de.s.spec?.surface || 'landing';
  winner.pageName = pageNameFor(text, surface, winner.name);
  state.winner = winner.letter;
  // the other directions stay on the canvas as exploration notes; the critique loop skips them
  for (const d of items) if (d !== winner && d.frameId) (session.showcaseSources ||= new Set()).add(d.frameId);
  publish();
  const scores = done.map((d) => `${d.letter} ${d.score}`).join(', ');
  emit({ type: 'status', text: `Pemenang: Arah ${winner.letter} (${winner.name}), skor selera ${winner.score}; semua arah: ${scores}.` });
  const msg = continueText(winner, `skor semua arah: ${scores}`, surface);
  await runProvider([{ type: 'text', text: msg }], msg);
}

/** After a design-engine run: critique every screen the run created/changed; send failures back until pass. */
async function critiqueLoop({ before, startedAt = 0, rounds, emit, runProvider, phase = () => {} }) {
  const de = session.designEngine;
  const touched = () => store.doc.children.filter((t) => t.type === 'frame' && t.role !== 'reference' && !session.showcaseSources?.has(t.id) && !t.reusable && !(t.children || []).every((c) => c.reusable) && before.get(t.id) !== JSON.stringify(t) && (!session.focusId || t.id === session.focusId)).map((t) => t.id);
  const ids = touched().length || !session.focusId ? touched() : [session.focusId];
  if (!ids.length) {
    phase('kritik', { skipped: true, label: 'Tidak ada layar baru' });
    return emit({ type: 'status', text: 'Kritik otomatis: tidak ada layar baru atau berubah.' });
  }
  const run = { at: new Date().toISOString(), screens: ids, rounds: [] };
  const tasteHist = {};
  // the best round per screen (snapshot): a run that ends worse than its best round is rolled back to it
  const best = {};
  const last = {};
  for (let round = 1; round <= rounds; round++) {
    if (session.abort?.signal.aborted) break;
    const reports = [];
    phase('kritik', { round, label: `Kritik otomatis putaran ${round}` });
    for (const id of touched().length ? touched() : ids) reports.push(await de.critique(store.doc, id, { round, judge: true }));
    for (const r of reports) if (r.taste && !r.taste.heuristic) (tasteHist[r.topId] ||= []).push(r.taste.score);
    for (const r of reports) {
      last[r.topId] = { ...r, round };
      if (!best[r.topId] || betterRound(r, best[r.topId].report)) {
        const node = store.doc.children.find((t) => t.id === r.topId);
        if (node) best[r.topId] = { round, report: r, snapshot: JSON.parse(JSON.stringify(node)) };
      }
    }
    run.rounds.push(reports.map((r) => ({ id: r.topId, score: r.score, taste: r.taste?.score, pass: r.pass, errors: r.errors, warnings: r.warnings })));
    const failing = reports.filter((r) => !r.pass);
    emit({ type: 'status', text: `Kritik otomatis putaran ${round}: ${reports.map((r) => `${r.name} ${r.score}/100${r.taste ? ` · selera ${r.taste.score}${r.taste.confirm ? ` (dikonfirmasi ${r.taste.confirm.first}/${r.taste.confirm.second})` : ''}` : ''}${r.pass ? ' ✓' : ''}`).join(' · ')}` });
    if (!failing.length) break;
    if (round === rounds) {
      emit({ type: 'status', text: `Batas ${rounds} putaran tercapai; sisa masalah tercatat di tab Design engine.` });
      break;
    }
    if (provider.id === 'mock') {
      emit({ type: 'status', text: 'Mode mock: revisi otomatis butuh Claude, jadi loop berhenti di sini.' });
      break;
    }
    // escalation: when the taste score stalls, the next round makes a structural change at the biggest weakness
    const escalations = [];
    for (const r of failing) {
      if (!r.taste || r.taste.heuristic) continue;
      const hist = (tasteHist[r.topId] ||= []);
      if (isStalled(hist)) {
        const weak = pickWeakness(r.taste.criteria);
        if (weak === 'typography') {
          const next = escalateTypeScale(de.s.spec);
          if (next) {
            de.s.spec = next;
            de.save();
            await mutate('Design engine: skala tipe dinaikkan (eskalasi)', (d) => D.setVariables(d, next.variables), 'ai');
            emit({ type: 'status', text: `Eskalasi tipografi: skala spesifikasi dinaikkan (display ${next.type.scale.find((x) => x.role === 'display').size}, h1 ${next.type.scale.find((x) => x.role === 'h1').size}) agar aturan dan juri sepakat.` });
          }
        }
        escalations.push(escalationText(weak, r.taste, hist, de.s.spec?.surface, session.ownerNotes));
        run.escalations = [...(run.escalations || []), { round, id: r.topId, weakness: weak, hist: hist.slice() }];
        emit({ type: 'status', text: `Eskalasi ${r.name}: skor selera macet (${hist.join(' → ')}); kelemahan terbesar ${weak}, putaran berikut wajib perubahan struktural.` });
      }
    }
    const notesBlock = session.ownerNotes ? '\n\n' + ownerNotesText(session.ownerNotes) : '';
    const text = failing.map(critiqueText).join('\n\n') + notesBlock + (escalations.length ? '\n\n' + escalations.join('\n\n') + '\n\nKerjakan ESKALASI di atas lebih dulu (perubahan struktural), lalu perbaiki error yang tersisa. Panggil Critique lagi. Tutup dengan ringkasan singkat apa yang diubah.' : '\n\nPerbaiki semua ERROR dan sebanyak mungkin warning DI TEMPAT (Update/Replace, jangan bangun ulang), lalu panggil Critique lagi. Tutup dengan ringkasan singkat.');
    phase('revisi', { round, label: `Memperbaiki ${failing.reduce((n, r) => n + r.errors + r.warnings, 0)} temuan putaran ${round}` });
    emit({ type: 'user', text: `(kritik otomatis putaran ${round}) ${failing.map((r) => `${r.name}: ${r.score}/100${r.taste ? `, selera ${r.taste.score}` : ''}, ${r.errors} error, ${r.warnings} warning`).join('; ')}`, auto: true });
    await runProvider([{ type: 'text', text }], text);
  }
  // keep the best: a run that did not pass and ended clearly worse than an earlier round goes back to that round
  for (const id of Object.keys(best)) {
    const b = best[id];
    const l = last[id];
    if (l?.pass || !shouldRestore(b, l)) continue;
    await mutate(`Design engine: kembali ke putaran terbaik (${b.round})`, (d) => {
      const i = d.children.findIndex((t) => t.id === id);
      if (i >= 0) d.children[i] = b.snapshot;
    }, 'ai');
    de.s.critiques[id] = { ...b.report, restoredFrom: l.round };
    de.save();
    run.restored = [...(run.restored || []), { id, round: b.round, from: l.round, taste: b.report.taste?.score, lastTaste: l.taste?.score }];
    emit({ type: 'status', text: `Hasil terbaik dipertahankan: ${b.report.name} kembali ke putaran ${b.round} (aturan ${b.report.score}, selera ${b.report.taste?.score ?? '—'}) karena putaran ${l.round} lebih buruk (aturan ${l.score}, selera ${l.taste?.score ?? '—'}).` });
  }
  // every score of this run in order: Claude's own Critique() calls and the server passes
  // remember the winning direction with the taste its finished page reached (direction memory for the next run)
  const D = de.s.directions;
  const w = D?.items?.find((x) => x.letter === D.winner);
  if (w?.frameId && (best[w.frameId] || last[w.frameId])) {
    const fin = run.restored?.some((x) => x.id === w.frameId) ? best[w.frameId].report : last[w.frameId];
    if (Number.isFinite(fin?.taste?.score)) de.rememberWinner({ brief: D.brief, surface: de.s.spec?.surface || 'landing', direction: w, taste: fin.taste.score, frameId: w.frameId });
  }
  run.history = Object.fromEntries(ids.map((id) => [id, (de.s.critiques[id]?.history || []).filter((h) => Date.parse(h.at) >= startedAt).map((h) => ({ source: h.source || 'server', round: h.round, score: h.score }))]));
  de.recordRun(run);
}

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
  saveLogSoon();
  const targets = refs.filter((r) => r.kind === 'target');
  const styles = refs.filter((r) => r.kind === 'style');
  const previous = refs.filter((r) => r.kind === 'previous');
  const sketches = refs.filter((r) => r.kind === 'sketch');
  for (const ref of targets) {
    const node = D.findNode(store.doc, ref.nodeId);
    blocks.push({
      type: 'text',
      text: `MODE REDESIGN. Halaman asli (target redesign) ada di kanvas sebagai node ${ref.nodeId} ("${node?.name || 'Referensi'}", x=${node?.x}, y=${node?.y}, ${node?.width}x${node?.height}). Jangan ubah node referensi. Buat layar redesign baru di ruang kosong sebelah kanan semua referensi (FindEmptySpace).
Langkah pertama: analisis halaman asli (konten nyata, hierarki, masalah desain) sebelum membangun. Pertahankan konten nyata.` +
        (ref.info ? `\n\nTeks yang diekstrak dari halaman (${ref.url || ''}):\n${JSON.stringify({ title: ref.info.title, description: ref.info.description, headings: ref.info.headings, nav: ref.info.nav, buttons: ref.info.buttons, images: ref.info.images?.slice(0, 12) }, null, 1)}\n\nTeks lengkap (dipotong):\n${ref.info.text}` : ''),
    });
    await pushSlices(blocks, ref, 'Screenshot halaman asli', 6);
  }
  for (const ref of styles) {
    const node = D.findNode(store.doc, ref.nodeId);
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
    const node = D.findNode(store.doc, ref.nodeId);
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
  saveLogNow();
  broadcast({ type: 'reset' });
  res.json({ ok: true });
});

// ---- legacy direct-edit endpoints (scripts); they go through the same transactions ----
function updateOps(id, props) {
  // "<instance>/<child>" writes the instance's overrides
  if (String(id).includes('/')) {
    const tmp = clone(store.doc);
    D.update(tmp, id, props);
    return diffDocs(store.doc, tmp);
  }
  const tmp = clone(store.doc);
  D.update(tmp, id, props); // validates
  return diffDocs(store.doc, tmp);
}
app.patch('/api/node/:id', async (req, res) => {
  try {
    await store.transact(updateOps(req.params.id, req.body || {}), { label: 'Ubah properti' });
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});
app.post('/api/node/:id/replace', async (req, res) => {
  try {
    await mutate('Ganti node', (d) => D.replace(d, req.params.id, req.body));
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});
app.delete('/api/node/:id', async (req, res) => {
  try {
    await store.transact([{ op: 'delete', id: req.params.id }], { label: 'Hapus' });
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});
app.post('/api/move-top/:id', async (req, res) => {
  try {
    await store.transact([{ op: 'set', id: req.params.id, props: { x: Math.round(req.body.x), y: Math.round(req.body.y) } }], { label: 'Geser layar' });
    res.json({ ok: true });
  } catch (e) {
    res.status(404).json({ error: e.message });
  }
});
app.post('/api/preset/:id', async (req, res) => {
  const p = presetById(req.params.id);
  if (!p) return res.status(404).json({ error: 'preset tidak ada' });
  await mutate(`Gaya: ${p.name}`, (d) => D.setVariables(d, presetVariables(p)), 'ai');
  res.json({ ok: true });
});

// ---- reference (redesign input) ----
app.post('/api/reference', async (req, res) => {
  const { url, image, name, kind = 'target' } = req.body || {};
  try {
    const { nodeId, info } = await addReference({ url, image, name, kind });
    res.json({ ok: true, nodeId, info: info ? { title: info.title, headings: info.headings.slice(0, 8) } : null });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

export async function addReference({ url, image, name, kind = 'target', pending = true, at = null }) {
  let file, info = null, width, height;
  const id = Date.now().toString(36) + crypto.randomBytes(2).toString('hex');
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
  const scale = width > 1440 ? 1440 / width : 1;
  const nodeId = await mutate('Tambah referensi', (d) => {
    const pos = at || D.findEmptySpace(d, 1440, 900);
    return D.insert(d, null, {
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
  });
  const ref = { nodeId, info, imageUrl: `/assets/${file}`, url, kind: ['style', 'previous', 'sketch'].includes(kind) ? kind : 'target' };
  if (ref.kind === 'target') session.reference = ref;
  if (pending) session.pendingReferences.push(ref);
  saveLogSoon();
  return { nodeId, info, imageUrl: ref.imageUrl, file, width, height };
}

// ---- pasted / dropped images ----
app.post('/api/asset', async (req, res) => {
  try {
    const m = String(req.body?.image || '').match(/^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/);
    if (!m) throw new Error('Format gambar harus PNG/JPG/WEBP/GIF');
    const file = `img-${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}.${m[1].replace('jpeg', 'jpg')}`;
    fs.writeFileSync(path.join(ASSETS, file), Buffer.from(m[2], 'base64'));
    const { width, height } = await imageSize(`${BASE}/assets/${file}`);
    res.json({ ok: true, url: `/assets/${file}`, width, height });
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

app.post('/api/projects/save', async (req, res) => {
  const name = String(req.body?.name || store.doc.name || 'desain').trim();
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'desain';
  const file = `${slug}.json`;
  if (store.doc.name !== name) await store.transact([{ op: 'doc', props: { name } }], { label: 'Ganti nama dokumen' });
  writeAtomic(path.join(PROJECTS, file), JSON.stringify(store.doc, null, 2));
  store.projectFile = file;
  store.scheduleSave();
  res.json({ ok: true, file: `projects/${file}` });
});

app.post('/api/projects/load', async (req, res) => {
  if (session.busy) return res.status(409).json({ error: 'AI sedang bekerja. Hentikan dulu sebelum membuka proyek lain.' });
  const file = path.basename(String(req.body?.file || ''));
  const p = path.join(PROJECTS, file);
  if (!file.endsWith('.json') || !fs.existsSync(p)) return res.status(404).json({ error: 'File tidak ditemukan' });
  try {
    const doc = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (!Array.isArray(doc.children)) throw new Error('Bukan dokumen Mini Pen');
    doc.variables = doc.variables || {};
    await store.replace(doc, { reason: 'buka-' + file.replace(/\.json$/, ''), projectFile: file });
    resetChat();
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post('/api/new', async (_req, res) => {
  if (session.busy) return res.status(409).json({ error: 'AI sedang bekerja. Hentikan dulu sebelum membuat dokumen baru.' });
  await store.replace(D.emptyDoc(), { reason: 'baru' });
  resetChat();
  res.json({ ok: true });
});

function resetChat() {
  session.messages = [];
  session.ccSessionId = null;
  session.log = [];
  session.reference = null;
  session.pendingReferences = [];
  session.mockBuilt = false;
  saveLogNow();
  broadcast({ type: 'reset' });
}

// ---- design engine (research -> spec -> generate -> critique) ----
mountDesignEngine(app, { session, store, projectsDir: PROJECTS, baseUrl: BASE, addReference, broadcast, mutate, provider });

// ---- frontend ----
export async function start({ withVite = true } = {}) {
  await detectProvider();
  session.designEngine?.setProvider(provider);
  if (withVite && process.env.MINI_PEN_HMR === '1') {
    // UI development: Vite dev middleware with hot reload
    const { createServer } = await import('vite');
    const vite = await createServer({ root: path.join(ROOT, 'web'), configFile: path.join(ROOT, 'vite.config.js'), server: { middlewareMode: true, hmr: { port: Number(process.env.MINI_PEN_HMR_PORT || 24678) } }, appType: 'spa' });
    app.use(vite.middlewares);
  } else if (withVite) {
    // Normal use: a built bundle. No dev websocket, so an open tab never reloads by itself (the Vite
    // client reloads the page when its server restarts, and loops when its port is taken).
    await ensureBuilt();
    app.use(express.static(DIST, { index: false, maxAge: 0 }));
    app.get(/^\/(?!api\/|assets\/|exports\/|demo\/).*/, (_req, res) => res.sendFile(path.join(DIST, 'index.html')));
  }
  return new Promise((resolve) => {
    const srv = app.listen(PORT, () => {
      console.log(`\n  Mini Pen berjalan di ${BASE}`);
      console.log(`  Provider AI: ${provider.label}${provider.detail ? ' — ' + provider.detail : ''}`);
      resolve(srv);
    });
  });
}

const DIST = path.join(ROOT, '.build', 'web');
function newestMtime(dir) {
  let t = 0;
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) t = Math.max(t, newestMtime(p));
    else t = Math.max(t, fs.statSync(p).mtimeMs);
  }
  return t;
}
async function ensureBuilt() {
  const stamp = path.join(DIST, 'index.html');
  const src = Math.max(newestMtime(path.join(ROOT, 'web')), newestMtime(path.join(ROOT, 'shared')), fs.statSync(path.join(ROOT, 'vite.config.js')).mtimeMs);
  if (fs.existsSync(stamp) && fs.statSync(stamp).mtimeMs >= src && process.env.MINI_PEN_REBUILD !== '1') return;
  console.log('  Membangun UI (vite build)…');
  const { build } = await import('vite');
  await build({ root: path.join(ROOT, 'web'), configFile: path.join(ROOT, 'vite.config.js'), logLevel: 'warn', build: { outDir: DIST, assetsDir: '_app', emptyOutDir: true, sourcemap: true, chunkSizeWarningLimit: 4000 } });
}

function shutdown() {
  try {
    store.saveNow();
    saveLogNow();
  } catch {}
}
process.on('exit', shutdown);
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => {
    shutdown();
    await closeBrowser().catch(() => {});
    process.exit(0);
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) start();
