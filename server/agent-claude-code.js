// Provider "claude-code": runs the design agent through the locally installed, logged-in Claude Code CLI
// using the Claude Agent SDK. Auth is handled entirely by the CLI (subscription login) — this file never
// reads credential files. The `execute` tool is exposed as an in-process MCP tool.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { query, tool, createSdkMcpServer } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { systemPrompt } from './prompt.js';
import { execute } from './executor.js';
import { toolResultContent, resultEvent } from './agent.js';
import { outline } from '../shared/doc.js';

const TOOL_NAME = 'mcp__minipen__execute';

export function claudePath() {
  if (process.env.MINI_PEN_CLAUDE_PATH) return process.env.MINI_PEN_CLAUDE_PATH;
  const candidates = [path.join(os.homedir(), '.local/bin/claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude'];
  for (const c of candidates) if (fs.existsSync(c)) return c;
  const fromPath = (process.env.PATH || '').split(path.delimiter).map((d) => path.join(d, 'claude')).find((p) => fs.existsSync(p));
  return fromPath || null;
}

/** Ask the CLI itself whether it is logged in (`claude auth status`). Returns { ok, info } without secrets. */
export function detectClaudeCode() {
  const bin = claudePath();
  if (!bin) return Promise.resolve({ ok: false, reason: 'CLI claude tidak ditemukan' });
  return new Promise((resolve) => {
    execFile(bin, ['auth', 'status', '--json'], { timeout: 15000 }, (err, stdout) => {
      try {
        const j = JSON.parse(stdout);
        resolve({ ok: !!j.loggedIn, bin, info: { authMethod: j.authMethod, subscriptionType: j.subscriptionType, apiProvider: j.apiProvider } });
      } catch {
        resolve({ ok: false, bin, reason: err ? String(err.message).slice(0, 200) : 'status tidak terbaca' });
      }
    });
  });
}

function toMcpContent(res) {
  return toolResultContent(res).map((b) =>
    b.type === 'image' ? { type: 'image', data: b.source.data, mimeType: b.source.media_type } : { type: 'text', text: b.text },
  );
}

/**
 * Same contract as runAgent(): userContent = Anthropic content blocks. Conversation continuity across chat
 * turns uses the SDK session (resume).
 */
export async function runClaudeCode(session, userContent, { model, effort = 'high', emit, skillText = '' }) {
  const pending = []; // tool_use ids seen in the stream, in order; handler consumes them FIFO
  let toolSeq = 0;
  const server = createSdkMcpServer({
    name: 'minipen',
    version: '1.0.0',
    alwaysLoad: true,
    tools: [
      tool(
        'execute',
        'Run a JavaScript snippet against the Mini Pen design document (see system prompt for the API). Body runs inside an async function; use await for Get/Check/TakeScreenshot/Export and return a value to see it. Atomic: on error every change is rolled back. Returns layout problems for touched screens and attached screenshots.',
        { code: z.string().describe('JavaScript snippet body'), title: z.string().optional().describe('Short Indonesian label for the progress UI') },
        async (args) => {
          const toolId = pending.shift() || `cc_${Date.now()}_${++toolSeq}`;
          if (typeof args.code !== 'string' || !args.code.trim()) {
            return { content: [{ type: 'text', text: 'Input tidak valid: "code" wajib.' }], isError: true };
          }
          emit({ type: 'tool_start', toolId, title: args.title || 'execute' });
          emit({ type: 'tool_run', toolId, title: args.title || 'execute', code: args.code });
          const res = await execute(session, args.code, { title: args.title || 'execute' });
          emit(resultEvent(toolId, res));
          if (res.ok) emit({ type: 'doc', doc: session.doc });
          return { content: toMcpContent(res), isError: !res.ok };
        },
      ),
    ],
  });

  const stateNote = {
    type: 'text',
    text: `[Status dokumen saat ini]\n${outline(session.doc, null, 2) || '(kosong)'}\nVariabel: ${Object.keys(session.doc.variables || {}).join(', ') || '(belum ada)'}`,
  };
  async function* input() {
    yield { type: 'user', message: { role: 'user', content: [...userContent, stateNote] }, parent_tool_use_id: null };
  }

  const options = {
    model,
    effort,
    systemPrompt:
      systemPrompt(skillText) +
      `\n## Tool name in this environment\nThe execute tool is named \`${TOOL_NAME}\`. It is your only tool; you have no file system, shell or web access. Do all work through it.\n`,
    mcpServers: { minipen: server },
    tools: [], // no built-in Claude Code tools (no Bash/Read/Edit/Web)
    allowedTools: [TOOL_NAME],
    settingSources: [], // ignore user/project settings, CLAUDE.md, hooks, plugins
    strictMcpConfig: true,
    includePartialMessages: true,
    maxTurns: 80,
    cwd: process.cwd(),
    pathToClaudeCodeExecutable: claudePath() || undefined,
    abortController: session.abort || undefined,
    env: { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: 'mini-pen/0.1' },
  };
  if (session.ccSessionId && session.ccModel === model) options.resume = session.ccSessionId;

  let result = null;
  for await (const msg of query({ prompt: input(), options })) {
    if (msg.type === 'system' && msg.subtype === 'init') {
      session.ccSessionId = msg.session_id;
      session.ccModel = model;
      emit({ type: 'status', text: `Claude Code: model ${msg.model || model}` });
    } else if (msg.type === 'stream_event' && !msg.parent_tool_use_id) {
      const ev = msg.event;
      if (ev.type === 'content_block_start') {
        if (ev.content_block.type === 'tool_use') {
          pending.push(ev.content_block.id);
          emit({ type: 'tool_start', toolId: ev.content_block.id, title: 'Menulis kode…' });
        } else if (ev.content_block.type === 'thinking') emit({ type: 'thinking_start' });
      } else if (ev.type === 'content_block_delta') {
        if (ev.delta.type === 'text_delta') emit({ type: 'text_delta', text: ev.delta.text });
        else if (ev.delta.type === 'thinking_delta') emit({ type: 'thinking_delta', text: ev.delta.thinking });
        else if (ev.delta.type === 'input_json_delta') emit({ type: 'tool_input_delta', text: ev.delta.partial_json });
      }
    } else if (msg.type === 'result') {
      result = msg;
      break;
    }
  }
  if (result) {
    const u = result.usage || {};
    emit({ type: 'usage', usage: u, cost: result.total_cost_usd, turns: result.num_turns, durationMs: result.duration_ms });
    emit({
      type: 'status',
      text: `Claude Code: ${result.num_turns} giliran, ${Math.round((result.duration_ms || 0) / 1000)} dtk, token in ${u.input_tokens ?? '?'} (+cache ${u.cache_read_input_tokens ?? 0} baca / ${u.cache_creation_input_tokens ?? 0} tulis), out ${u.output_tokens ?? '?'}; estimasi harga API ≈ $${(result.total_cost_usd || 0).toFixed(2)} (dengan langganan dihitung ke kuota, bukan ditagih).`,
    });
    if (result.subtype !== 'success') emit({ type: 'status', text: `Claude Code berhenti: ${result.subtype}${result.errors ? ' — ' + JSON.stringify(result.errors).slice(0, 300) : ''}` });
  }
}
