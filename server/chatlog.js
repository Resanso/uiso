// Chat log: compact in memory, persisted in full across restarts.
//
// - Streaming deltas (text_delta, thinking_delta, tool_input_delta) are merged into the previous entry of the
//   same kind, so one long run is a few hundred entries instead of thousands. The chat reducer concatenates
//   deltas, so a merged entry renders exactly like the stream it replaces.
// - The full log is saved as immutable segments (chat-log/seg-NNNNN.json, written once) plus a small tail in
//   chat.json that is rewritten on every save. Nothing is cut: the start of a long run survives a restart.
import fs from 'node:fs';
import path from 'node:path';
import { writeAtomic } from './docstore.js';

export const DELTAS = new Set(['text_delta', 'thinking_delta', 'tool_input_delta']);

/** Append an event to the log, merging it into the previous entry when both are deltas of the same stream. */
export function pushCompact(log, evt) {
  const last = log[log.length - 1];
  if (DELTAS.has(evt.type) && last && last.type === evt.type && last.toolId === evt.toolId) {
    log[log.length - 1] = { ...last, text: String(last.text || '') + String(evt.text || '') };
    return log;
  }
  log.push({ ...evt });
  return log;
}

export function compact(list) {
  const out = [];
  for (const e of list || []) pushCompact(out, e);
  return out;
}

export class ChatLogFile {
  constructor(dir, { segSize = 500 } = {}) {
    this.file = path.join(dir, 'chat.json');
    this.segDir = path.join(dir, 'chat-log');
    this.segSize = segSize;
    this.written = []; // written[i] = first entry object of segment i as last saved (identity check)
  }
  seg(i) {
    return path.join(this.segDir, `seg-${String(i).padStart(5, '0')}.json`);
  }
  /** Returns { log, meta } (meta: everything else saved with the log). Legacy chat.json ({log}) loads as-is. */
  load() {
    if (!fs.existsSync(this.file)) return { log: [], meta: {} };
    const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    const { log: tail = [], segments = 0, ...meta } = saved || {};
    const parts = [];
    for (let i = 0; i < segments; i++) parts.push(...JSON.parse(fs.readFileSync(this.seg(i), 'utf8')));
    this.written = [];
    return { log: compact([...parts, ...(Array.isArray(tail) ? tail : [])]), meta };
  }
  save(log, meta = {}) {
    // the last entry may still grow (delta merge), so it always stays in the tail
    const sealed = Math.max(0, Math.floor((log.length - 1) / this.segSize));
    if (sealed) fs.mkdirSync(this.segDir, { recursive: true });
    for (let i = 0; i < sealed; i++) {
      const first = log[i * this.segSize];
      if (this.written[i] === first) continue;
      writeAtomic(this.seg(i), JSON.stringify(log.slice(i * this.segSize, (i + 1) * this.segSize)));
      this.written[i] = first;
    }
    this.written.length = sealed;
    // segments of a longer, older log (after a chat reset) are removed
    if (fs.existsSync(this.segDir)) {
      for (const f of fs.readdirSync(this.segDir)) {
        const m = /^seg-(\d+)\.json$/.exec(f);
        if (m && Number(m[1]) >= sealed) fs.rmSync(path.join(this.segDir, f), { force: true });
      }
    }
    writeAtomic(this.file, JSON.stringify({ ...meta, segments: sealed, log: log.slice(sealed * this.segSize) }));
  }
}
