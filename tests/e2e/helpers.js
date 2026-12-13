import { test as base, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** A Mini Pen server in its own temp projects dir. restart() keeps the dir (autosave) like a real crash/restart. */
export class TestServer {
  constructor(port) {
    this.port = port;
    this.url = `http://localhost:${port}`;
    this.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'minipen-e2e-'));
    this.proc = null;
    this.out = '';
  }
  async start() {
    this.proc = spawn(process.execPath, ['server/index.js'], {
      cwd: ROOT,
      env: { ...process.env, PORT: String(this.port), MINI_PEN_PROJECTS_DIR: this.dir, MINI_PEN_PROVIDER: 'mock', MINI_PEN_TEST_HOOKS: '1', MINI_PEN_HMR: '' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    this.proc.stdout.on('data', (d) => (this.out += d));
    this.proc.stderr.on('data', (d) => (this.out += d));
    const t0 = Date.now();
    while (Date.now() - t0 < 30000) {
      try {
        const r = await fetch(this.url + '/api/state');
        if (r.ok) return this;
      } catch {}
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('server did not start:\n' + this.out);
  }
  async stop(signal = 'SIGKILL') {
    if (!this.proc) return;
    const p = this.proc;
    this.proc = null;
    await new Promise((r) => {
      p.once('exit', r);
      p.kill(signal);
    });
  }
  async restart(signal = 'SIGKILL') {
    await this.stop(signal);
    await this.start();
  }
  async api(pathname, body) {
    const r = await fetch(this.url + pathname, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${pathname}: ${r.status} ${JSON.stringify(j)}`);
    return j;
  }
  state() {
    return this.api('/api/state');
  }
  /** Replace the document (writes a project file and opens it, the way the user would). */
  async load(doc, name = 'seed.json') {
    fs.writeFileSync(path.join(this.dir, name), JSON.stringify(doc));
    return this.api('/api/projects/load', { file: name });
  }
  autosave() {
    const f = path.join(this.dir, '.autosave', 'session.json');
    return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
  }
  /** Run scripted AI snippets through the real chat → executor → DocStore pipeline. */
  async script(steps) {
    return this.api('/api/chat', { text: '/skrip ' + JSON.stringify(steps) });
  }
  async waitIdle(timeout = 30000) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      const s = await this.state();
      if (!s.busy) return s;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('AI still busy');
  }
  cleanup() {
    fs.rmSync(this.dir, { recursive: true, force: true });
  }
}

let portBase = 5400;
export const test = base.extend({
  server: [
    async ({}, use, testInfo) => {
      const s = new TestServer(portBase + testInfo.workerIndex * 7 + (testInfo.retry || 0));
      await s.start();
      await use(s);
      await s.stop();
      if (testInfo.status === testInfo.expectedStatus) s.cleanup();
      else await testInfo.attach('server-log', { body: s.out, contentType: 'text/plain' });
    },
    { scope: 'test' },
  ],
  app: async ({ page, server }, use) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    let loads = 0;
    page.on('load', () => loads++);
    await page.goto(server.url);
    await page.waitForFunction(() => window.__minipen?.client?.status === 'live');
    const app = new App(page, server, errors, () => loads);
    await use(app);
    expect(errors, 'no uncaught page errors').toEqual([]);
  },
});
export { expect };

/** JSON with sorted keys: the same document whatever order ops added its properties in. */
export function canon(v) {
  return JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x));
}

export class App {
  constructor(page, server, errors, loads) {
    this.page = page;
    this.server = server;
    this.errors = errors;
    this.loads = loads;
  }
  canvas() {
    return this.page.getByTestId('canvas');
  }
  /** Wait until the client has no unsent/unconfirmed edits. */
  async settled() {
    await this.page.waitForFunction(() => {
      const c = window.__minipen.client;
      return c.status === 'live' && !c.pending.length && !c.outbox.length && !c.resyncing && !c.preview;
    });
  }
  ed(fn, arg) {
    return this.page.evaluate(([f, a]) => new Function('m', 'a', 'return (' + f + ')(m.editor, m.client, a)')(window.__minipen, a), [fn.toString(), arg]);
  }
  selection() {
    return this.ed((e) => e.selection.slice());
  }
  async fit() {
    await this.ed((e) => e.zoomToFit());
    await this.page.waitForTimeout(50);
  }
  /** Screen-space center of a node's rendered element. */
  async center(id) {
    const r = await this.page.locator(`[data-id="${id}"]`).first().boundingBox();
    if (!r) throw new Error('no box for ' + id);
    return { x: r.x + r.width / 2, y: r.y + r.height / 2, box: r };
  }
  async box(id) {
    return (await this.page.locator(`[data-id="${id}"]`).first().boundingBox());
  }
  async node(id) {
    return this.ed((e, c, id) => {
      const walk = (ns) => {
        for (const n of ns || []) {
          if (n.id === id) return n;
          const f = walk(n.children);
          if (f) return f;
        }
      };
      return walk(c.doc.children) || null;
    }, id);
  }
  /**
   * The core sync assertion: what the canvas shows == the client's doc == the server's doc == the autosave
   * on disk, and the page never reloaded.
   */
  async expectInSync({ autosave = true } = {}) {
    await this.settled();
    await expect
      .poll(async () => {
        const s = await this.server.state();
        const local = await this.page.evaluate(() => ({ doc: window.__minipen.client.doc, v: window.__minipen.client.confirmedVersion }));
        return canon(local.doc) === canon(s.doc) && local.v === s.docVersion;
      }, { message: 'client doc equals server doc' })
      .toBe(true);
    const s = await this.server.state();
    // every visible node is on the canvas with the right text, and nothing else is
    const dom = await this.page.evaluate(() => {
      const out = {};
      for (const el of document.querySelectorAll('[data-testid=world] [data-id]')) {
        out[el.getAttribute('data-id')] = el.getAttribute('data-type') === 'text' ? el.textContent : null;
      }
      return out;
    });
    const want = {};
    const walk = (ns, hidden) => {
      for (const n of ns || []) {
        const h = hidden || n.visible === false;
        if (!h) want[n.id] = n.type === 'text' ? String(n.content ?? '') : null;
        if (n.type !== 'ref') walk(n.children, h);
      }
    };
    walk(s.doc.children, false);
    // ref instances render their component's children under composite ids; compare only plain ids
    const plainDom = Object.fromEntries(Object.entries(dom).filter(([k]) => !k.includes('/')));
    expect(plainDom, 'canvas DOM matches the saved document').toEqual(want);
    if (autosave) {
      await expect.poll(() => JSON.stringify(this.server.autosave()?.doc), { message: 'autosave on disk equals server doc' }).toBe(JSON.stringify(s.doc));
    }
    expect(this.loads(), 'page never reloaded').toBe(1);
  }
}

/** Small document builders */
export function frame(id, x, y, w, h, extra = {}) {
  return { id, type: 'frame', name: extra.name || id, x, y, width: w, height: h, fill: '#ffffff', ...extra };
}
export function rect(id, x, y, w, h, extra = {}) {
  return { id, type: 'rectangle', name: extra.name || id, x, y, width: w, height: h, fill: '#4f46e5', ...extra };
}
export function text(id, content, extra = {}) {
  return { id, type: 'text', name: extra.name || id, content, fontSize: 16, fill: '#111111', ...extra };
}
export function doc(children, variables = {}) {
  return { version: 1, name: 'Uji', themes: ['light', 'dark'], variables, children };
}
