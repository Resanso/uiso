// Exercises the REAL agent loop (server/agent.js + @anthropic-ai/sdk streaming) against a local fake
// Messages API that speaks SSE. Verifies request shape, tool execution, tool_result images, multi-turn.
import http from 'node:http';
import assert from 'node:assert/strict';

const requests = [];
const turns = [
  { text: 'Saya buat layar uji.', tool: { title: 'Layar uji', code: 'const s = Insert(DOC, {type:"frame", name:"Uji", width:400, height:"fit_content", padding:24, fill:"#fff", children:[{type:"text", content:"Halo dari agent", fontSize:24}]}); await TakeScreenshot([s]); return s;' } },
  { text: 'Snippet berikut sengaja error untuk menguji rollback.', tool: { title: 'Error', code: 'Insert(DOC,{type:"frame",name:"Hantu",width:10,height:10}); throw new Error("sengaja");' } },
  { text: 'Selesai. Layar uji sudah dibuat.' },
];
function sse(res, events) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  for (const e of events) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
  res.end();
}
const fake = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const json = JSON.parse(body);
    requests.push({ url: req.url, headers: req.headers, json });
    const t = turns[requests.length - 1];
    const ev = [{ type: 'message_start', message: { id: 'msg_' + requests.length, type: 'message', role: 'assistant', model: json.model, content: [], stop_reason: null, usage: { input_tokens: 10, output_tokens: 0 } } }];
    ev.push({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
    ev.push({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: t.text } });
    ev.push({ type: 'content_block_stop', index: 0 });
    if (t.tool) {
      const input = JSON.stringify(t.tool);
      ev.push({ type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'toolu_' + requests.length, name: 'execute', input: {} } });
      ev.push({ type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: input.slice(0, 20) } });
      ev.push({ type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: input.slice(20) } });
      ev.push({ type: 'content_block_stop', index: 1 });
    }
    ev.push({ type: 'message_delta', delta: { stop_reason: t.tool ? 'tool_use' : 'end_turn' }, usage: { output_tokens: 20 } });
    ev.push({ type: 'message_stop' });
    sse(res, ev);
  });
});
await new Promise((r) => fake.listen(5199, r));
process.env.ANTHROPIC_BASE_URL = 'http://localhost:5199';
process.env.ANTHROPIC_API_KEY = 'sk-test-fake';
process.env.PORT = '5179';

const { start, session } = await import('../server/index.js');
const { runAgent } = await import('../server/agent.js');
const { closeBrowser } = await import('../server/layout.js');
const srv = await start({ withVite: false });
const events = [];
await runAgent(session, [{ type: 'text', text: 'Buat layar uji' }], { model: 'claude-opus-5-5', effort: 'high', emit: (e) => events.push(e) });

assert.equal(requests.length, 3, 'tiga request ke API');
const r0 = requests[0];
assert.match(r0.url, /\/v1\/messages/);
assert.equal(r0.json.model, 'claude-opus-5-5');
assert.equal(r0.json.stream, true);
assert.deepEqual(r0.json.thinking, { type: 'adaptive', display: 'summarized' });
assert.equal(r0.json.output_config.effort, 'high');
assert.equal(r0.json.tools[0].name, 'execute');
assert.equal(r0.json.tools[0].eager_input_streaming, true);
assert.ok(r0.json.system[0].cache_control, 'system di-cache');
assert.equal(r0.json.fallbacks, 'default');
assert.match(String(r0.headers['anthropic-beta']), /server-side-fallback-2026-07-01/);
const tr = requests[1].json.messages.at(-1).content[0];
assert.equal(tr.type, 'tool_result');
assert.ok(tr.content.some((c) => c.type === 'image'), 'screenshot dikirim balik sebagai image');
const tr2 = requests[2].json.messages.at(-1).content[0];
assert.equal(tr2.is_error, true);
assert.match(tr2.content[0].text, /sengaja/);
assert.ok(session.doc.children.some((c) => c.name === 'Uji'));
assert.ok(!session.doc.children.some((c) => c.name === 'Hantu'), 'rollback');
assert.ok(events.some((e) => e.type === 'tool_input_delta'), 'input tool di-stream');
console.log('✔ loop agent asli (SDK streaming + tool execute + rollback) lulus terhadap API palsu');
await closeBrowser();
srv.close();
fake.close();
process.exit(0);
