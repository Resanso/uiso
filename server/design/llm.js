// Small one-shot model calls for the research step (classify, web-search discovery, ranking with images),
// through the same provider as the design agent: Claude Code (subscription, Agent SDK) or the Messages API.
import { query } from '@anthropic-ai/claude-agent-sdk';
import Anthropic from '@anthropic-ai/sdk';
import { claudePath } from '../agent-claude-code.js';

export const RESEARCH_MODELS = { fast: 'claude-haiku-5-5', judge: 'claude-sonnet-5-5' };

/**
 * @param provider { id: 'claude-code'|'api'|'mock' }
 * @returns llm(opts) → { text, cost, ms, searches } or null when no model is available (mock)
 *   opts: { prompt, images?: [base64 jpeg], model?, web?: bool, maxTurns?, signal? }
 */
export function makeLlm(provider) {
  if (provider.id === 'claude-code') return ccCall;
  if (provider.id === 'api') return apiCall;
  return null;
}

async function ccCall({ prompt, images = [], model = RESEARCH_MODELS.judge, web = false, maxTurns = 3, signal, onTool }) {
  const t0 = Date.now();
  const content = [{ type: 'text', text: prompt }, ...images.map((data) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } }))];
  async function* input() {
    yield { type: 'user', message: { role: 'user', content }, parent_tool_use_id: null };
  }
  const tools = web ? ['WebSearch', 'WebFetch'] : [];
  const abortController = new AbortController();
  signal?.addEventListener('abort', () => abortController.abort());
  let result = null;
  let searches = 0;
  for await (const msg of query({
    prompt: input(),
    options: {
      model,
      tools,
      allowedTools: tools,
      settingSources: [],
      strictMcpConfig: true,
      maxTurns: web ? Math.max(maxTurns, 10) : maxTurns,
      systemPrompt: 'You are a precise design research assistant. Follow the output format exactly.',
      pathToClaudeCodeExecutable: claudePath() || undefined,
      abortController,
      env: { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: 'mini-pen/0.1 research' },
    },
  })) {
    if (msg.type === 'assistant')
      for (const b of msg.message?.content || []) {
        if (b.type !== 'tool_use') continue;
        if (/search/i.test(b.name)) searches++;
        // live feed: the query being searched / the page being checked
        const text = b.input?.query || b.input?.url || '';
        if (text) onTool?.({ kind: /search/i.test(b.name) ? 'search' : 'fetch', text: String(text).slice(0, 200) });
      }
    if (msg.type === 'result') {
      result = msg;
      break;
    }
  }
  if (!result) throw new Error('model tidak memberi jawaban');
  if (result.subtype !== 'success') throw new Error(`model berhenti: ${result.subtype}`);
  return { text: result.result || '', cost: result.total_cost_usd || 0, ms: Date.now() - t0, searches };
}

let client = null;
async function apiCall({ prompt, images = [], model = RESEARCH_MODELS.judge, web = false, signal, onTool, temperature }) {
  const t0 = Date.now();
  client ||= new Anthropic();
  const content = [{ type: 'text', text: prompt }, ...images.map((data) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } }))];
  const body = { model, max_tokens: 4000, messages: [{ role: 'user', content }], ...(web ? { tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 6 }] } : {}) };
  // fixed temperature for the judge where the model accepts it; some models reject the parameter, then retry without
  let res;
  try {
    res = await client.messages.create(temperature != null && !web ? { ...body, temperature } : body, { signal });
  } catch (e) {
    if (temperature == null || !/temperature/i.test(String(e?.message))) throw e;
    res = await client.messages.create(body, { signal });
  }
  for (const b of res.content) if (b.type === 'server_tool_use' && b.input?.query) onTool?.({ kind: 'search', text: String(b.input.query).slice(0, 200) });
  const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
  const u = res.usage || {};
  const searches = u.server_tool_use?.web_search_requests || 0;
  // rough list-price estimate (USD per MTok) for the report; subscription users are not billed per call
  const price = /haiku/.test(model) ? [1, 5] : /opus/.test(model) ? [5, 25] : [3, 15];
  const cost = ((u.input_tokens || 0) * price[0] + (u.output_tokens || 0) * price[1]) / 1e6 + searches * 0.01;
  return { text, cost, ms: Date.now() - t0, searches };
}
