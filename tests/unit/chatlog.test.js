import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ChatLogFile, pushCompact, compact } from '../../server/chatlog.js';
import { chatReducer } from '../../web/components/Chat.jsx';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mp-chatlog-'));
/** A long run like the padmob one: thousands of streaming deltas around tool calls. */
function longRun(n = 300) {
  const ev = [{ type: 'user', text: 'Dashboard admin padmob' }, { type: 'status', text: 'Design engine aktif' }];
  for (let i = 0; i < n; i++) {
    ev.push({ type: 'thinking_start' });
    for (let k = 0; k < 6; k++) ev.push({ type: 'thinking_delta', text: `p${i}.${k} ` });
    for (let k = 0; k < 6; k++) ev.push({ type: 'text_delta', text: `t${i}.${k} ` });
    ev.push({ type: 'tool_start', toolId: 't' + i, title: 'Menulis kode…' });
    for (let k = 0; k < 4; k++) ev.push({ type: 'tool_input_delta', text: `{${k}` });
    ev.push({ type: 'tool_run', toolId: 't' + i, title: 'Langkah ' + i, code: 'Insert()' });
    ev.push({ type: 'tool_result', toolId: 't' + i, ok: true, result: String(i) });
  }
  ev.push({ type: 'done' });
  return ev;
}

describe('chat log', () => {
  it('compaction keeps exactly what the chat shows', () => {
    const ev = longRun(50);
    const log = [];
    for (const e of ev) pushCompact(log, e);
    expect(ev.length).toBeGreaterThan(1000);
    expect(log.length).toBeLessThan(ev.length / 2.5);
    expect(log.reduce(chatReducer, [])).toEqual(ev.reduce(chatReducer, []));
  });
  it('a run far over 4000 events survives a save/load (restart) intact, start included', () => {
    const dir = tmp();
    const ev = longRun(600); // 13k+ events
    expect(ev.length).toBeGreaterThan(4000 * 3);
    const f = new ChatLogFile(dir, { segSize: 200 });
    const log = [];
    ev.forEach((e, i) => {
      pushCompact(log, e);
      if (i % 997 === 0) f.save(log, { ccSessionId: 'abc' }); // periodic saves while streaming
    });
    f.save(log, { ccSessionId: 'abc' });
    expect(fs.readdirSync(path.join(dir, 'chat-log')).length).toBeGreaterThan(3);
    const back = new ChatLogFile(dir, { segSize: 200 }).load();
    expect(back.meta.ccSessionId).toBe('abc');
    expect(back.log).toEqual(log);
    expect(back.log[0]).toEqual({ type: 'user', text: 'Dashboard admin padmob' });
    expect(back.log.reduce(chatReducer, [])).toEqual(ev.reduce(chatReducer, []));
  });
  it('segments are written once; a reset removes the old segments; legacy chat.json loads', () => {
    const dir = tmp();
    const f = new ChatLogFile(dir, { segSize: 10 });
    const log = compact(Array.from({ length: 35 }, (_, i) => ({ type: 'status', text: 's' + i })));
    f.save(log);
    const seg0 = path.join(dir, 'chat-log', 'seg-00000.json');
    fs.utimesSync(seg0, new Date(0), new Date(0));
    log.push({ type: 'status', text: 'baru' });
    f.save(log);
    expect(fs.statSync(seg0).mtimeMs).toBe(0);
    f.save([]); // reset chat
    expect(fs.readdirSync(path.join(dir, 'chat-log'))).toEqual([]);
    expect(new ChatLogFile(dir).load().log).toEqual([]);
    fs.writeFileSync(path.join(dir, 'chat.json'), JSON.stringify({ log: [{ type: 'user', text: 'lama' }, { type: 'text_delta', text: 'a' }, { type: 'text_delta', text: 'b' }], ccModel: 'm' }));
    const legacy = new ChatLogFile(dir).load();
    expect(legacy.log).toEqual([{ type: 'user', text: 'lama' }, { type: 'text_delta', text: 'ab' }]);
    expect(legacy.meta.ccModel).toBe('m');
  });
});
