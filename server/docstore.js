// The single source of truth for the document on the server.
//
// - Every change (user transaction, AI snippet, undo/redo, load/new) goes through here and bumps docVersion.
// - Every change is broadcast as a sequenced event ({type:'ops', docVersion, ops} or {type:'doc', docVersion, doc})
//   so open canvases apply exactly the same edits in the same order and can detect gaps.
// - User and AI edits share one undo history.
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
    this.history.push({ label, ops, inverse: r.inverse, origin });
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
    this.setDoc(r.doc);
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
          this.history.push({ label: `AI: ${s.label}`, ops, inverse, origin: 'ai' });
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
