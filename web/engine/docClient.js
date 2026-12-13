// Browser side of the document sync.
//
// confirmed = the server's document at confirmedVersion (built only from the server's ordered event stream)
// pending   = local transactions sent (or about to be sent) but not yet seen in that stream
// doc       = confirmed + pending (+ an optional gesture preview) — what the canvas shows
//
// Server events carry a stream sequence number (seq) and documents a version number (docVersion). Any gap,
// a server restart or an unexpected version triggers a resync (fetch the full state) — never a page reload.
// Local edits are optimistic: they show immediately, are rebased on top of whatever the AI streams in, and
// are re-sent until the server confirms them (the server ignores a transaction id it already applied).
import { applyOps } from '@shared/ops.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class DocClient {
  constructor() {
    this.clientId = Math.random().toString(36).slice(2, 10);
    this.txCounter = 0;
    this.confirmed = null;
    this.confirmedVersion = -1;
    this.pending = []; // [{ txId, ops, label }]
    this.preview = null; // ops applied on top while a gesture is in progress
    this.doc = null;
    this.serverId = null;
    this.lastSeq = 0;
    this.history = { canUndo: false, canRedo: false };
    this.status = 'connecting'; // connecting | live | reconnecting
    this.listeners = new Set();
    this.eventListeners = new Set();
    this.outbox = [];
    this.sending = false;
    this.resyncing = null;
    this.es = null;
    this.stats = { resyncs: 0, applied: 0 };
  }

  // ---------- subscriptions ----------
  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  onEvent(fn) {
    this.eventListeners.add(fn);
    return () => this.eventListeners.delete(fn);
  }
  notify(info = {}) {
    for (const fn of this.listeners) fn(this.doc, info);
  }
  emitEvent(evt) {
    for (const fn of this.eventListeners) fn(evt);
  }
  setStatus(s) {
    if (this.status === s) return;
    this.status = s;
    this.emitEvent({ type: '__status', status: s });
  }

  // ---------- startup / resync ----------
  async start() {
    const state = await this.fetchState();
    this.applyState(state, true);
    this.connect();
    return state;
  }
  async fetchState() {
    for (let attempt = 0; ; attempt++) {
      try {
        const r = await fetch('/api/state', { cache: 'no-store' });
        if (!r.ok) throw new Error(r.statusText);
        return await r.json();
      } catch (e) {
        this.setStatus('reconnecting');
        await sleep(Math.min(2000, 200 * 2 ** attempt));
      }
    }
  }
  applyState(state, initial = false) {
    this.serverId = state.serverId;
    this.lastSeq = state.seq;
    this.confirmed = state.doc;
    this.confirmedVersion = state.docVersion;
    this.history = state.history || this.history;
    // drop local transactions the server already has
    const done = new Set(state.appliedTx || []);
    this.pending = this.pending.filter((p) => !done.has(p.txId));
    this.outbox = this.outbox.filter((o) => !(o.kind === 'tx' && done.has(o.txId)));
    this.rebase();
    this.notify({ origin: 'resync', initial });
    this.emitEvent({ type: '__state', state, initial });
  }
  resync(reason) {
    if (this.resyncing) return this.resyncing;
    this.stats.resyncs++;
    this.resyncing = (async () => {
      try {
        const state = await this.fetchState();
        this.applyState(state);
        this.emitEvent({ type: '__resynced', reason });
        this.kick();
      } finally {
        this.resyncing = null;
      }
    })();
    return this.resyncing;
  }

  connect() {
    this.es?.close();
    const es = new EventSource(`/api/events?since=${encodeURIComponent(`${this.serverId}:${this.lastSeq}`)}`);
    this.es = es;
    es.onopen = () => this.setStatus('live');
    es.onerror = () => {
      // EventSource reconnects by itself (sending Last-Event-ID); the hello/resync messages heal any gap
      this.setStatus('reconnecting');
    };
    es.onmessage = (m) => {
      let evt;
      try {
        evt = JSON.parse(m.data);
      } catch {
        return;
      }
      this.handle(evt);
    };
  }

  handle(evt) {
    if (evt.type === 'hello') {
      this.setStatus('live');
      if (evt.serverId !== this.serverId) return this.resync('server baru');
      if (evt.seq < this.lastSeq) return this.resync('urutan mundur');
      return;
    }
    if (evt.type === 'resync') return this.resync(evt.reason);
    if (evt.type === 'tick') {
      // everything seen but the versions disagree -> something was lost
      if (evt.seq === this.lastSeq && evt.docVersion !== this.confirmedVersion && !this.resyncing) this.resync('versi berbeda');
      return;
    }
    if (typeof evt.seq !== 'number') return this.emitEvent(evt);
    if (this.resyncing) return; // the fresh state supersedes anything in flight
    if (evt.seq <= this.lastSeq) return; // duplicate (replay overlap)
    if (evt.seq !== this.lastSeq + 1) return this.resync(`celah event ${this.lastSeq}→${evt.seq}`);
    this.lastSeq = evt.seq;
    if (evt.type === 'ops') {
      if (evt.docVersion !== this.confirmedVersion + 1) return this.resync(`celah versi ${this.confirmedVersion}→${evt.docVersion}`);
      try {
        this.confirmed = applyOps(this.confirmed, evt.ops).doc;
      } catch (e) {
        return this.resync('op server gagal diterapkan: ' + e.message);
      }
      this.confirmedVersion = evt.docVersion;
      this.stats.applied++;
      if (evt.history) this.history = evt.history;
      if (evt.txId) this.pending = this.pending.filter((p) => p.txId !== evt.txId);
      const dropped = this.rebase();
      this.notify({ origin: evt.origin, focus: evt.focus, provisional: evt.provisional, label: evt.label, mine: evt.clientId === this.clientId, dropped });
      this.emitEvent({ type: '__ops', origin: evt.origin, focus: evt.focus, label: evt.label, rollback: evt.rollback });
      return;
    }
    if (evt.type === 'doc') {
      this.confirmed = evt.doc;
      this.confirmedVersion = evt.docVersion;
      this.pending = [];
      this.outbox = this.outbox.filter((o) => o.kind !== 'tx');
      this.preview = null;
      this.rebase();
      this.notify({ origin: 'replace', reason: evt.reason });
      this.emitEvent({ type: '__docReplaced', reason: evt.reason });
      return;
    }
    if (evt.type === 'history') {
      this.history = evt.history;
      this.emitEvent({ type: '__history' });
      return;
    }
    this.emitEvent(evt);
  }

  /** Recompute doc = confirmed + pending (+ preview). Pending txs that no longer apply are dropped. */
  rebase() {
    let d = this.confirmed;
    const dropped = [];
    const keep = [];
    for (const p of this.pending) {
      try {
        d = applyOps(d, p.ops).doc;
        keep.push(p);
      } catch (e) {
        dropped.push({ ...p, error: e.message });
      }
    }
    this.pending = keep;
    if (dropped.length) {
      const ids = new Set(dropped.map((p) => p.txId));
      this.outbox = this.outbox.filter((o) => !(o.kind === 'tx' && ids.has(o.txId)));
      this.emitEvent({ type: '__conflict', dropped });
    }
    if (this.preview) {
      try {
        d = applyOps(d, this.preview).doc;
      } catch {
        this.preview = null;
      }
    }
    this.doc = d;
    return dropped;
  }

  /** confirmed + pending, without the gesture preview. */
  confirmedPlusPending() {
    let d = this.confirmed;
    for (const p of this.pending) d = applyOps(d, p.ops).doc;
    return d;
  }

  // ---------- local edits ----------
  /** Show ops without committing them (live gesture preview). Pass null to clear. */
  setPreview(ops) {
    this.preview = ops && ops.length ? ops : null;
    this.rebase();
    this.notify({ origin: 'preview' });
  }

  /** Commit a transaction. Throws (and changes nothing) if the ops do not apply locally. */
  commit(ops, label = 'Edit') {
    this.preview = null;
    if (!ops || !ops.length) {
      this.rebase();
      this.notify({ origin: 'local' });
      return null;
    }
    applyOps(this.confirmedPlusPending(), ops); // validate before queueing
    const txId = `${this.clientId}-${++this.txCounter}`;
    this.pending.push({ txId, ops, label });
    this.rebase();
    this.notify({ origin: 'local', label });
    this.outbox.push({ kind: 'tx', txId, body: { ops, label, txId, clientId: this.clientId } });
    this.kick();
    return txId;
  }
  undo() {
    this.outbox.push({ kind: 'undo' });
    this.kick();
  }
  redo() {
    this.outbox.push({ kind: 'redo' });
    this.kick();
  }
  /** Resolves when every queued request has been answered. */
  async flushed() {
    while (this.outbox.length || this.sending) await sleep(20);
  }

  async kick() {
    if (this.sending) return;
    this.sending = true;
    try {
      while (this.outbox.length) {
        const item = this.outbox[0];
        const url = item.kind === 'tx' ? '/api/tx' : `/api/${item.kind}`;
        let res;
        try {
          res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(item.body || {}) });
        } catch {
          // network down / server restarting: keep the item and retry
          this.setStatus('reconnecting');
          await sleep(Math.min(3000, 250 * 2 ** (item.tries = (item.tries || 0) + 1)));
          continue;
        }
        if (res.status >= 500) {
          await sleep(500);
          continue;
        }
        this.outbox.shift();
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          if (item.kind === 'tx') {
            this.pending = this.pending.filter((p) => p.txId !== item.txId);
            this.rebase();
            this.notify({ origin: 'rejected' });
          }
          this.emitEvent({ type: '__error', text: data.error || res.statusText });
        }
      }
    } finally {
      this.sending = false;
    }
  }
}
