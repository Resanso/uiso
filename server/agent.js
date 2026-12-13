// Claude agent loop: streaming Messages API + the `execute` tool.
import Anthropic from '@anthropic-ai/sdk';
import { systemPrompt, EXECUTE_TOOL, SCREENSHOT_REMINDER } from './prompt.js';
import { execute } from './executor.js';
import { outline } from '../shared/doc.js';

export function hasCredentials() {
  return !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

export function toolResultContent(res) {
  const summary = res.ok
    ? {
        ok: true,
        result: res.result,
        logs: res.logs.length ? res.logs : undefined,
        problems: res.problems.length ? res.problems : 'tidak ada masalah layout',
        problemCount: res.problemCount || undefined,
        exports: res.exports.length ? res.exports.map((e) => e.file) : undefined,
      }
    : { ok: false, error: res.error, note: 'Semua perubahan snippet ini sudah di-rollback.', logs: res.logs.length ? res.logs : undefined };
  const content = [{ type: 'text', text: JSON.stringify(summary, null, 1) }];
  if (res.ok && res.images.length) content.push({ type: 'text', text: SCREENSHOT_REMINDER });
  for (const img of res.images.slice(0, 4)) {
    content.push({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: img.png.toString('base64') } });
  }
  return content;
}

export function resultEvent(toolId, res) {
  return {
    type: 'tool_result',
    toolId,
    ok: res.ok,
    error: res.error,
    problems: res.problems,
    logs: res.logs,
    result: res.result,
    images: res.images.map((i) => `data:image/png;base64,${i.png.toString('base64')}`),
    focus: (res.focus || []).slice(-40),
  };
}

/**
 * session: { doc, messages, exportsDir, abort }
 * userContent: Anthropic content blocks for the new user turn
 */
export async function runAgent(session, userContent, { model, effort = 'high', emit, skillText = '' }) {
  const client = new Anthropic();
  // Tell the model the current document state (cheap outline) with each user turn.
  const stateNote = {
    type: 'text',
    text: `[Status dokumen saat ini]\n${outline(session.doc, null, 2) || '(kosong)'}\nVariabel: ${Object.keys(session.doc.variables || {}).join(', ') || '(belum ada)'}`,
  };
  session.messages.push({ role: 'user', content: [...userContent, stateNote] });
  const useFallback = process.env.MINI_PEN_FALLBACK !== '0';
  let jsonRetries = 0;

  for (let turn = 0; turn < 80; turn++) {
    if (session.abort?.signal.aborted) throw new Error('Dibatalkan');
    const params = {
      model,
      max_tokens: 64000,
      system: [{ type: 'text', text: systemPrompt(skillText), cache_control: { type: 'ephemeral' } }],
      tools: [EXECUTE_TOOL],
      thinking: { type: 'adaptive', display: 'summarized' },
      output_config: { effort },
      cache_control: { type: 'ephemeral' },
      messages: session.messages,
    };
    const stream = useFallback
      ? client.beta.messages.stream({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }, { signal: session.abort?.signal })
      : client.messages.stream(params, { signal: session.abort?.signal });

    let message;
    try {
      for await (const ev of stream) {
        if (ev.type === 'content_block_start') {
          if (ev.content_block.type === 'tool_use') emit({ type: 'tool_start', toolId: ev.content_block.id, title: 'Menulis kode…' });
          if (ev.content_block.type === 'thinking') emit({ type: 'thinking_start' });
        } else if (ev.type === 'content_block_delta') {
          if (ev.delta.type === 'text_delta') emit({ type: 'text_delta', text: ev.delta.text });
          else if (ev.delta.type === 'thinking_delta') emit({ type: 'thinking_delta', text: ev.delta.thinking });
          else if (ev.delta.type === 'input_json_delta') emit({ type: 'tool_input_delta', text: ev.delta.partial_json });
        }
      }
      message = await stream.finalMessage();
      jsonRetries = 0;
    } catch (err) {
      if (err instanceof Anthropic.APIError || session.abort?.signal.aborted || jsonRetries++ >= 2) throw err;
      emit({ type: 'status', text: 'Input tool tidak terbaca / koneksi putus, mengulang giliran…' });
      continue;
    }

    session.messages.push({ role: 'assistant', content: message.content });
    emit({ type: 'usage', usage: message.usage });

    if (message.stop_reason === 'refusal') {
      emit({ type: 'status', text: `Model menolak permintaan (${message.stop_details?.category || 'tanpa kategori'}).` });
      return;
    }
    const tools = message.content.filter((b) => b.type === 'tool_use');
    if (message.stop_reason === 'max_tokens' && tools.length) {
      // truncated tool input: never run it; ask the model to continue with a smaller snippet
      session.messages.push({
        role: 'user',
        content: tools.map((t) => ({ type: 'tool_result', tool_use_id: t.id, is_error: true, content: 'Input terpotong (max_tokens). Pecah menjadi snippet lebih kecil.' })),
      });
      continue;
    }
    if (message.stop_reason === 'pause_turn') continue;
    if (!tools.length) return;

    const results = [];
    for (const t of tools) {
      const input = t.input || {};
      if (typeof input.code !== 'string' || !input.code.trim()) {
        results.push({ type: 'tool_result', tool_use_id: t.id, is_error: true, content: 'Input tidak valid: "code" (string) wajib.' });
        continue;
      }
      emit({ type: 'tool_run', toolId: t.id, title: input.title || 'execute', code: input.code });
      const res = await execute(session, input.code, { title: input.title || 'execute' });
      emit(resultEvent(t.id, res));
      if (res.ok) emit({ type: 'doc', doc: session.doc });
      results.push({ type: 'tool_result', tool_use_id: t.id, is_error: !res.ok, content: toolResultContent(res) });
    }
    session.messages.push({ role: 'user', content: results });
  }
  emit({ type: 'status', text: 'Batas 80 giliran tercapai.' });
}
