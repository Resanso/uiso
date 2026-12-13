// The single source of truth for the document on the server.
//
// - Every change (user transaction, AI snippet, undo/redo, load/new) goes through here and bumps docVersion.
// - Every change is broadcast as a sequenced event ({type:'ops', docVersion, ops} or {type:'doc', docVersion, doc})
//   so open canvases apply exactly the same edits in the same order and can detect gaps.
// - User and AI edits share one undo history. During an AI run (beginRun/endRun) the AI's edits are collected
//   into one group: the user's ⌘Z reaches only their own edits made during the run, and after the run the
//   whole AI run is one undo step.
// - AI snippets run with exclusive access, but yield at every awaited API call (Get/Check/TakeScreenshot/Export):
//   at a yield point the AI's edits so far are streamed to the canvas and queued user transactions are applied,
//   so the user can keep editing while Claude works. If the snippet fails, only the AI's own edits are reverted.
// - The document is autosaved atomically (tmp file + rename) and restored on start. An empty document never
//   silently overwrites a non-empty autosave: the previous state is archived first.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { applyOps, diffDocs, History, clone, invalidateIndex } from '../shared/ops.js';

export class DocStore {
  constructor({ dir, initialDoc, broadcast, log = () => {} }) {
    this.dir = dir; // autosave directory
    this.broadcast = broadcast;
    this.log = log;
    this.history = new History(300);
    this.version = 0;
    this.doc = initialDoc;
    this.projectFile = null;
    this.appliedTx = []; // recent client tx ids (for resync dedupe)
    this.snippet = null; // active AI snippet state
    this.snippetChain = Promise.resolve(); // serializes snippets
    this.queue = []; // user work queued while a snippet holds the document
    this.run = null; // active AI run: { id, label, ops, inverses } (AI edits grouped into one undo step)
    this.saveTimer = null;
    this.dirty = false;
    fs.mkdirSync(path.join(dir, 'archive'), { recursive: true });
    this.restore();
  }

  // ---------- persistence ----------
  get file() {
    return path.join(this.dir, 'session.json');
  }
  restore() {
    try {
      if (!fs.existsSync(this.file)) return;
      const data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (!data?.doc || !Array.isArray(data.doc.children)) throw new Error('autosave rusak');
      this.doc = data.doc;
      this.doc.variables = this.doc.variables || {};
      this.version = data.version || 0;
      this.projectFile = data.projectFile || null;
      this.appliedTx = Array.isArray(data.appliedTx) ? data.appliedTx : [];
      this.log(`Dokumen dipulihkan dari autosave (${this.doc.children.length} layar, versi ${this.version}).`);
    } catch (e) {
      this.log(`Autosave tidak bisa dibaca: ${e.message}. Disimpan sebagai arsip, mulai dari dokumen kosong.`);
      try {
        fs.renameSync(this.file, path.join(this.dir, 'archive', `rusak-${Date.now()}.json`));
      } catch {}
    }
  }
  scheduleSave() {
    this.dirty = true;
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.saveNow(), 300);
  }
  saveNow() {
    clearTimeout(this.saveTimer);
    if (!this.dirty) return;
    this.dirty = false;
    const data = JSON.stringify({ version: this.version, projectFile: this.projectFile, savedAt: new Date().toISOString(), appliedTx: this.appliedTx.slice(-200), doc: this.doc });
    writeAtomic(this.file, data);
  }
  /** Keep a copy of the current document before it is replaced wholesale (load / new / restore). */
  archive(reason) {
    if (!this.doc.children.length) return null;
    const f = path.join(this.dir, 'archive', `${new Date().toISOString().replace(/[:.]/g, '-')}-${reason}.json`);
    writeAtomic(f, JSON.stringify(this.doc));
    // keep the newest 30 archives
    const files = fs.readdirSync(path.join(this.dir, 'archive')).filter((x) => x.endsWith('.json')).sort();
    for (const old of files.slice(0, Math.max(0, files.length - 30))) fs.rmSync(path.join(this.dir, 'archive', old), { force: true });
    return f;
  }

  // ---------- events ----------
  emitOps(ops, meta) {
    this.version++;
    this.broadcast({ type: 'ops', docVersion: this.version, ops, ...meta });
    this.scheduleSave();
  }
  emitDoc(reason) {
    this.version++;
    this.broadcast({ type: 'doc', docVersion: this.version, doc: this.doc, reason });
    this.scheduleSave();
  }
  state() {
    return { doc: this.doc, docVersion: this.version, history: this.history.summary(), appliedTx: this.appliedTx.slice(-200), projectFile: this.projectFile };
  }

  // ---------- user transactions ----------
  /** Apply a transaction from a client. Resolves { docVersion } or rejects (nothing applied). */
  transact(ops, { label = 'Edit', origin = 'user', clientId = null, txId = null } = {}) {
    return this.runOrQueue(() => this.applyTx(ops, { label, origin, clientId, txId }));
  }
  applyTx(ops, { label, origin, clientId, txId }) {
    if (!Array.isArray(ops) || !ops.length) return { docVersion: this.version, empty: true };
    // a retried request (client did not see the response) must not apply twice
    if (txId && this.appliedTx.includes(txId)) return { docVersion: this.version, duplicate: true };
    invalidateIndex(this.doc);
    const r = applyOps(this.doc, ops); // throws -> rejected, doc untouched
    this.setDoc(r.doc);
    this.record({ label, ops, inverse: r.inverse, origin });
    if (txId) {
      this.appliedTx.push(txId);
      if (this.appliedTx.length > 500) this.appliedTx.splice(0, 250);
    }
    this.emitOps(ops, { origin, clientId, txId, label, history: this.history.summary() });
    this.saveNow(); // user edits are written immediately (they are infrequent: one per gesture)
    return { docVersion: this.version };
  }
  undo() {
    return this.runOrQueue(() => this.step('undo'));
  }
  redo() {
    return this.runOrQueue(() => this.step('redo'));
  }
  // ---------- AI run grouping ----------
  /** Start an AI run: from now on AI edits are grouped and undo/redo reach only edits made during the run. */
  beginRun(label = 'run') {
    if (this.run) this.endRun();
    this.run = { id: `run-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, label, ops: [], inverses: [], labels: [] };
    this.history.scope = { id: this.run.id };
    this.broadcast({ type: 'history', history: this.history.summary() });
  }
  /** End the run: the AI's edits become one undoable entry on top of the history. */
  endRun() {
    const run = this.run;
    if (!run) return;
    this.run = null;
    this.history.scope = null;
    if (run.ops.length) {
      const inverse = run.inverses.slice().reverse().flat();
      const one = run.labels.length === 1 ? run.labels[0] : `AI: ${String(run.label).slice(0, 60)} (${run.labels.length} langkah)`;
      this.history.push({ label: one, ops: run.ops, inverse, origin: 'ai', tolerant: true, steps: run.labels.slice() });
    }
    this.broadcast({ type: 'history', history: this.history.summary() });
  }
  /** Add a finished change to the history, or to the active run's AI group. */
  record(entry) {
    if (this.run && entry.origin === 'ai') {
      this.run.ops.push(...clone(entry.ops));
      this.run.inverses.push(clone(entry.inverse));
      this.run.labels.push(entry.label);
      return;
    }
    this.history.push(entry);
  }

  step(kind) {
    invalidateIndex(this.doc);
    let r;
    try {
      r = kind === 'undo' ? this.history.undo(this.doc) : this.history.redo(this.doc);
    } catch (e) {
      // the entry no longer applies (its nodes are gone): it was dropped from the stack
      this.broadcast({ type: 'history', history: this.history.summary() });
      throw new Error(`Tidak bisa ${kind === 'undo' ? 'membatalkan' : 'mengulang'}: ${e.message}`);
    }
    if (!r) return { docVersion: this.version, empty: true };
    if (r.blocked) {
      const e = new Error(kind === 'undo' ? 'AI sedang bekerja: ⌘Z hanya membatalkan perubahanmu sendiri selama run. Langkah AI bisa di-undo sekaligus setelah run selesai.' : 'Tidak ada perubahanmu selama run ini yang bisa diulang.');
      e.blocked = true;
      throw e;
    }
    this.setDoc(r.doc);
    if (!r.ops.length) {
      this.broadcast({ type: 'history', history: this.history.summary() });
      return { docVersion: this.version, label: r.entry.label };
    }
    this.emitOps(r.ops, { origin: kind, label: r.entry.label, history: this.history.summary() });
    return { docVersion: this.version, label: r.entry.label };
  }
  /** Replace the whole document (load project, new document). Archives the previous one first. */
  replace(doc, { reason = 'replace', projectFile = null } = {}) {
    return this.runOrQueue(() => {
      this.archive(reason);
      this.setDoc(doc);
      this.projectFile = projectFile;
      this.history = new History(300);
      if (this.run) {
        // edits before a wholesale replace cannot be undone: the run's group restarts on the new document
        this.run.ops = [];
        this.run.inverses = [];
        this.history.scope = { id: this.run.id };
      }
      this.emitDoc(reason);
      return { docVersion: this.version };
    });
  }

  // Keep the root object identity stable: a running AI snippet holds a reference to it.
  setDoc(next) {
    if (next === this.doc) return;
    for (const k of Object.keys(this.doc)) if (!(k in next)) delete this.doc[k];
    Object.assign(this.doc, next);
    invalidateIndex(this.doc);
  }

  runOrQueue(fn) {
    if (!this.snippet) {
      try {
        return Promise.resolve(fn());
      } catch (e) {
        return Promise.reject(e);
      }
    }
    return new Promise((resolve, reject) => this.queue.push({ fn, resolve, reject }));
  }
  drainQueue() {
    const q = this.queue.splice(0);
    for (const job of q) {
      try {
        job.resolve(job.fn());
      } catch (e) {
        job.reject(e);
      }
    }
  }

  // ---------- AI snippets ----------
  /** Called by the executor. Returns hooks { yieldPoint, finish }. Snippets run one at a time. */
  async beginSnippet({ label, onFocus }) {
    let release;
    const prev = this.snippetChain;
    this.snippetChain = new Promise((r) => (release = r));
    await prev;
    const snap = { label, onFocus, lastSent: clone(this.doc), segments: [], release, focus: [] };
    this.snippet = snap;
    return snap;
  }
  /** Stream the AI's edits since the last flush, then let queued user work in. */
  flush(focus = []) {
    const s = this.snippet;
    if (!s) return;
    invalidateIndex(this.doc);
    const ops = diffDocs(s.lastSent, this.doc);
    if (ops.length) {
      const inverse = applyOps(s.lastSent, ops).inverse;
      s.segments.push({ ops, inverse });
      this.emitOps(ops, { origin: 'ai', provisional: true, label: s.label, focus: focus.slice(-40) });
    }
    if (this.queue.length) this.drainQueue();
    s.lastSent = clone(this.doc);
  }
  /** End the snippet. ok=false reverts only the AI's own edits (user edits made meanwhile survive). */
  finishSnippet(ok, focus = []) {
    const s = this.snippet;
    if (!s) return;
    try {
      if (ok) {
        this.flush(focus);
        const ops = s.segments.flatMap((g) => g.ops);
        const inverse = s.segments.slice().reverse().flatMap((g) => g.inverse);
        if (ops.length) {
          this.record({ label: `AI: ${s.label}`, ops, inverse, origin: 'ai' });
          this.broadcast({ type: 'history', history: this.history.summary() });
        }
      } else {
        // unflushed AI edits: go back to the last streamed state (no user edits happen between flushes)
        invalidateIndex(this.doc);
        this.setDoc(clone(s.lastSent));
        // flushed AI edits: undo segment by segment, op by op, skipping ops the user made impossible
        const revert = [];
        let cur = this.doc;
        for (const seg of s.segments.slice().reverse()) {
          for (const op of seg.inverse) {
            try {
              cur = applyOps(cur, [op]).doc;
              revert.push(op);
            } catch {}
          }
        }
        this.setDoc(cur);
        if (revert.length) this.emitOps(revert, { origin: 'ai', rollback: true, label: s.label });
      }
    } finally {
      this.snippet = null;
      this.drainQueue();
      s.release();
    }
  }
}

export function writeAtomic(file, data) {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  const fd = fs.openSync(tmp, 'w');
  try {
    fs.writeSync(fd, data);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, file);
}
