// Sandboxed, atomic execution of model-written JS against the design document.
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import * as D from '../shared/doc.js';
import { standaloneHtml } from '../shared/render.js';
import { measure, screenshot } from './layout.js';

const MAX_RESULT = 6000;

function safeJson(v) {
  try {
    const s = JSON.stringify(v, null, 1);
    if (s === undefined) return String(v);
    return s.length > MAX_RESULT ? s.slice(0, MAX_RESULT) + `… [dipotong, ${s.length} karakter]` : s;
  } catch {
    return String(v);
  }
}

/**
 * @param state { doc, exportsDir, theme }
 * @returns { ok, error?, result, logs, images:[{id,png}], problems:[], touched:[], exports:[] }
 */
export async function execute(state, code, { autoCheck = true, title = 'execute' } = {}) {
  // With a DocStore the snippet gets exclusive, streamed access (see server/docstore.js); without one
  // (unit tests, scripts) it falls back to snapshot + rollback.
  const store = state.store || null;
  if (store) await store.beginSnippet({ label: title });
  const backup = store ? null : D.clone(state.doc);
  const doc = state.doc;
  const logs = [];
  const images = [];
  const touched = new Set();
  const exportsOut = [];
  const focus = []; // node ids in the order they were inserted/changed (drives the AI cursor in the UI)
  const mark = (id) => { if (id && focus[focus.length - 1] !== id) focus.push(String(id)); };
  const touch = (id) => {
    if (!id) return;
    const t = D.topLevelOf(doc, String(id).split('/')[0]);
    if (t) touched.add(t.id);
  };
  const themeOf = (topId) => D.findNode(doc, topId)?.theme || state.theme || 'light';

  // Stream the edits so far to open canvases and let queued user edits in before any slow awaited call.
  const yieldPoint = () => store?.flush(focus);

  async function measureFor(ids) {
    yieldPoint();
    const tops = new Set();
    for (const id of ids) {
      const t = D.topLevelOf(doc, String(id).split('/')[0]);
      if (t) tops.add(t.id);
    }
    if (!tops.size) return { bounds: {}, warnings: [] };
    // cache within one snippet: re-measure only when the document actually changed
    const key = [...tops].sort().join(',') + '|' + JSON.stringify(doc);
    if (measureCache.key === key) return measureCache.value;
    const value = await measure(doc, [...tops], 'light');
    measureCache.key = key;
    measureCache.value = value;
    return value;
  }
  const measureCache = { key: null, value: null };

  const parentArg = (p) => (p === undefined || p === null || p === 'document' ? null : typeof p === 'object' ? p.id : p);
  const idArg = (x) => (x && typeof x === 'object' ? x.id : x);

  const api = {
    DOC: 'document',
    Insert(parent, node, index) {
      const p = parentArg(parent);
      const id = D.insert(doc, p, D.clone(node), index);
      touch(id);
      mark(id);
      return id;
    },
    Update(id, props) {
      id = idArg(id);
      D.update(doc, id, D.clone(props));
      touch(id);
      mark(id);
      return id;
    },
    Replace(id, node) {
      id = idArg(id);
      touch(id);
      const nid = D.replace(doc, id, D.clone(node));
      touch(nid);
      mark(nid);
      return nid;
    },
    Copy(id, parent, overrides) {
      const nid = D.copy(doc, idArg(id), parent === undefined ? undefined : parentArg(parent), D.clone(overrides || {}));
      touch(nid);
      mark(nid);
      return nid;
    },
    Move(id, parent, index) {
      id = idArg(id);
      touch(id);
      D.move(doc, id, parentArg(parent), index);
      touch(id);
      return id;
    },
    Delete(id) {
      id = idArg(id);
      touch(id);
      const t = D.topLevelOf(doc, id);
      if (t && t.id === id) touched.delete(id);
      return D.remove(doc, id);
    },
    async Get(a, b) {
      // Get() -> outline; Get(id) -> node+bounds; Get(id, visitor) / Get(visitor)
      if (a === undefined) return D.outline(doc, null, 2);
      const visitor = typeof a === 'function' ? a : typeof b === 'function' ? b : null;
      const rootId = typeof a === 'function' ? null : idArg(a);
      const roots = rootId ? [findAny(rootId)] : doc.children;
      if (rootId && !roots[0]) throw new Error(`Get: node "${rootId}" tidak ditemukan`);
      const { bounds } = await measureFor(rootId ? [rootId] : doc.children.map((c) => c.id));
      const comps = D.components(doc);
      if (!visitor) {
        const out = D.clone(roots[0]);
        const annotate = (n) => {
          const bb = bounds[n.id];
          if (bb) {
            n.bounds = { x: bb.x, y: bb.y, width: bb.width, height: bb.height };
            if (bb.problems.length) n.problems = bb.problems;
          }
          (n.children || []).forEach(annotate);
        };
        annotate(out);
        return out;
      }
      const results = [];
      const visit = (n, parent, depth) => {
        const node = n.type === 'ref' ? D.expandRef(doc, n, comps) || n : n;
        const bb = bounds[node.id];
        const ctx = {
          bounds: bb ? { x: bb.x, y: bb.y, width: bb.width, height: bb.height } : null,
          problems: bb ? bb.problems : [],
          partiallyClipped: !!bb?.problems.some((p) => p.startsWith('partially')),
          fullyClipped: !!bb?.problems.some((p) => p.startsWith('fully')),
          parent: parent ? parent.id : null,
          depth,
          instanceOf: node.__instanceOf || null,
        };
        const { children, ...shallow } = node;
        const r = visitor(shallow, ctx);
        if (r !== undefined) results.push(r);
        if (r === false) return;
        for (const c of node.children || []) visit(c, node, depth + 1);
      };
      for (const r of roots) visit(r, null, 0);
      return results.filter((r) => r !== false);
    },
    async Check(id) {
      const ids = id ? [idArg(id)] : doc.children.map((c) => c.id);
      const { bounds, warnings } = await measureFor(ids);
      const scope = id ? collectIds(idArg(id), bounds) : null;
      const list = [];
      for (const [nid, bb] of Object.entries(bounds)) {
        if (scope && !scope.has(nid)) continue;
        for (const p of bb.problems) list.push(`${nid}: ${p}`);
      }
      return [...warnings, ...list];
    },
    SetVariables(vars, opts) {
      return D.setVariables(doc, D.clone(vars), opts || {});
    },
    GetVariables() {
      return D.clone(doc.variables);
    },
    FindEmptySpace(width = 1440, height = 900, opts = {}) {
      return D.findEmptySpace(doc, width, height, opts);
    },
    Outline(id, depth = 3) {
      return D.outline(doc, id ? idArg(id) : null, depth);
    },
    Components() {
      return Object.values(D.components(doc)).map((c) => ({ id: c.id, name: c.name }));
    },
    // design engine: automatic critique of one screen (spec tokens + anti-slop + contrast + alignment)
    async Critique(id) {
      const de = state.designEngine;
      if (!de) throw new Error('Critique: design engine tidak tersedia');
      const top = D.topLevelOf(doc, String(idArg(id)).split('/')[0]);
      if (!top) throw new Error(`Critique: node "${idArg(id)}" tidak ditemukan`);
      yieldPoint();
      const prev = de.s.critiques[top.id];
      const r = await de.critique(doc, top.id, { round: (prev?.round || 0) + 1, source: 'ai' });
      const { critiqueText } = await import('./design/critique.js');
      return critiqueText(r);
    },
    // test hook only (MINI_PEN_TEST_HOOKS=1): a slow awaited call, like a real measurement
    ...(process.env.MINI_PEN_TEST_HOOKS === '1' ? { async Pause(ms = 50) { yieldPoint(); await new Promise((r) => setTimeout(r, Math.min(Number(ms) || 0, 10000))); } } : {}),
    Print(...args) {
      logs.push(args.map((a) => (typeof a === 'string' ? a : safeJson(a))).join(' '));
    },
    async TakeScreenshot(ids, opts = {}) {
      const list = (Array.isArray(ids) ? ids : [ids]).map(idArg);
      if (list.length > 4) throw new Error('TakeScreenshot: maksimal 4 node per panggilan');
      yieldPoint();
      const shots = await screenshot(doc, list, { scale: opts.scale || 1, theme: themeOf(list[0]) });
      for (const s of shots) images.push(s);
      return shots.map((s) => `${s.id}: ${s.width}x${s.height}${s.truncated ? ' (dipotong)' : ''} — gambar dilampirkan`);
    },
    async Export(ids, format = 'html-tailwind') {
      const list = (Array.isArray(ids) ? ids : [ids]).map(idArg);
      yieldPoint();
      const res = await exportNodes(state, list, format);
      exportsOut.push(res);
      if (format === 'png') res.shots.forEach((s) => images.push(s));
      return { file: res.file, bytes: res.bytes };
    },
  };

  function findAny(id) {
    const n = D.findNode(doc, id);
    if (n) return n;
    const [instId, local] = String(id).split('/');
    const inst = D.findNode(doc, instId);
    if (inst?.type === 'ref') {
      const ex = D.expandRef(doc, inst);
      let hit = null;
      D.walk([ex], (m) => {
        if (m.id === id || (m.slot && `${instId}/${m.slot}` === id)) hit = hit || m;
      });
      return hit;
    }
    return null;
  }
  function collectIds(rootId, bounds) {
    const s = new Set([rootId]);
    for (const k of Object.keys(bounds)) if (k.startsWith(rootId + '/')) s.add(k);
    const n = D.findNode(doc, rootId);
    if (n) D.walk([n], (m) => s.add(m.id));
    // include instance children
    for (const k of Object.keys(bounds)) if ([...s].some((x) => k.startsWith(x + '/'))) s.add(k);
    return s;
  }

  const context = vm.createContext({ ...api, console: { log: api.Print }, JSON, Math, Object, Array, String, Number, Boolean, Date, Promise, Error, Map, Set });
  try {
    const script = new vm.Script(`(async () => {\n${code}\n})()`, { filename: 'snippet.js' });
    const p = script.runInContext(context, { timeout: 5000 });
    const result = await Promise.race([
      p,
      new Promise((_, rej) => setTimeout(() => rej(new Error('Timeout: snippet berjalan > 180 detik. Pecah menjadi snippet lebih kecil, dan ambil screenshot per bagian.')), 180000)),
    ]);
    let problems = [];
    yieldPoint();
    if (autoCheck && touched.size) {
      const { bounds, warnings } = await measure(doc, [...touched], 'light');
      problems = [...new Set(warnings)];
      for (const [id, bb] of Object.entries(bounds)) for (const pr of bb.problems) problems.push(`${id}: ${pr}`);
    }
    store?.finishSnippet(true, focus);
    return { ok: true, result: result === undefined ? undefined : safeJson(result), logs, images, problems: problems.slice(0, 30), problemCount: problems.length, touched: [...touched], exports: exportsOut, focus };
  } catch (e) {
    if (store) store.finishSnippet(false);
    else state.doc = backup; // atomic rollback
    const msg = (e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n') : String(e)).replace(/\(file:.*?\)/g, '');
    return { ok: false, error: msg, logs, images: [], problems: [], touched: [], exports: [] };
  }
}

export async function exportNodes(state, ids, format) {
  const nodes = ids.map((id) => {
    const n = D.findNode(state.doc, id);
    if (!n) throw new Error(`Export: node "${id}" tidak ditemukan`);
    return n;
  });
  const dir = state.exportsDir;
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const base = `${(nodes[0].name || nodes[0].id).replace(/[^\w-]+/g, '_').slice(0, 40)}-${stamp}`;
  if (format === 'png') {
    const shots = await screenshot(state.doc, ids, { scale: 2, theme: nodes[0].theme || 'light', maxPx: 16000 });
    const file = path.join(dir, `${base}.png`);
    fs.writeFileSync(file, shots[0].png);
    return { file, bytes: shots[0].png.length, shots, format };
  }
  const mode = format === 'html-css' ? 'export' : 'tailwind';
  const html = standaloneHtml(state.doc, nodes.map((n) => ({ ...n, x: 0, y: 0 })), { mode, theme: nodes[0].theme || 'light', title: nodes[0].name || 'Mini Pen', baseUrl: state.baseUrl });
  const file = path.join(dir, `${base}.${format === 'html-css' ? 'css' : 'tailwind'}.html`);
  fs.writeFileSync(file, html);
  return { file, bytes: html.length, html, format };
}
