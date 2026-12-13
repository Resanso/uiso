import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DocStore } from '../../server/docstore.js';
import { applyOps, deepEqual, getNode } from '../../shared/ops.js';
import * as D from '../../shared/doc.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mp-store-'));
const base = () => ({ version: 1, name: 'T', themes: ['light', 'dark'], variables: {}, children: [{ id: 'f', type: 'frame', x: 0, y: 0, width: 100, height: 100, layout: 'none', children: [] }] });

function setup(dir = tmp()) {
  const events = [];
  const store = new DocStore({ dir, initialDoc: base(), broadcast: (e) => events.push(JSON.parse(JSON.stringify(e))) });
  // a "client" that applies the stream in order, like the browser does
  const client = { doc: JSON.parse(JSON.stringify(store.doc)), version: store.version };
  const sync = () => {
    for (const e of events.splice(0)) {
      if (e.type === 'ops') {
        expect(e.docVersion).toBe(client.version + 1);
        client.doc = applyOps(client.doc, e.ops).doc;
        client.version = e.docVersion;
      } else if (e.type === 'doc') {
        client.doc = e.doc;
        client.version = e.docVersion;
      }
    }
  };
  return { store, events, client, sync, dir };
}

describe('DocStore', () => {
  it('applies transactions, streams versioned ops, undo/redo', async () => {
    const { store, client, sync } = setup();
    await store.transact([{ op: 'set', id: 'f', props: { x: 40 } }], { label: 'geser' });
    await store.transact([{ op: 'insert', parent: 'f', node: { id: 't', type: 'text', content: 'a' } }], { label: 'teks' });
    sync();
    expect(deepEqual(client.doc, store.doc)).toBe(true);
    await store.undo();
    sync();
    expect(getNode(client.doc, 't')).toBeNull();
    await store.redo();
    sync();
    expect(getNode(client.doc, 't')).not.toBeNull();
    expect(deepEqual(client.doc, store.doc)).toBe(true);
  });

  it('rejects a bad transaction without changing anything', async () => {
    const { store } = setup();
    const before = JSON.stringify(store.doc);
    await expect(store.transact([{ op: 'set', id: 'f', props: { x: 1 } }, { op: 'delete', id: 'nope' }])).rejects.toThrow();
    expect(JSON.stringify(store.doc)).toBe(before);
  });

  it('AI snippet streams at yield points; user edits during the snippet apply at the yield; one history entry', async () => {
    const { store, client, sync } = setup();
    await store.beginSnippet({ label: 'Bangun' });
    D.insert(store.doc, 'f', { type: 'text', name: 'judul', content: 'Halo' });
    // user edit arrives while the AI holds the document -> queued
    let applied = false;
    const p = store.transact([{ op: 'set', id: 'f', props: { y: 77 } }], { label: 'user' }).then(() => (applied = true));
    await Promise.resolve();
    expect(applied).toBe(false);
    store.flush(); // yield point: AI edits go out, then the queued user edit applies
    await p;
    expect(applied).toBe(true);
    sync();
    expect(client.doc.children[0].y).toBe(77);
    expect(client.doc.children[0].children[0].content).toBe('Halo');
    D.insert(store.doc, 'f', { type: 'text', name: 'sub', content: 'Dua' });
    store.finishSnippet(true);
    sync();
    expect(deepEqual(client.doc, store.doc)).toBe(true);
    const labels = store.history.undoStack.map((e) => e.label);
    expect(labels).toEqual(['user', 'AI: Bangun']);
    // undoing the AI step removes both AI texts and keeps the user's edit
    await store.undo();
    sync();
    expect(client.doc.children[0].children.length).toBe(0);
    expect(client.doc.children[0].y).toBe(77);
  });

  it('failed snippet reverts only AI edits; user edits made meanwhile survive', async () => {
    const { store, client, sync } = setup();
    await store.beginSnippet({ label: 'Gagal' });
    D.insert(store.doc, 'f', { type: 'text', name: 'a', content: 'A' });
    const p = store.transact([{ op: 'set', id: 'f', props: { fill: '#f00' } }], { label: 'warna' });
    store.flush();
    await p;
    D.insert(store.doc, 'f', { type: 'text', name: 'b', content: 'B' }); // never streamed
    store.finishSnippet(false);
    sync();
    expect(store.doc.children[0].children.length).toBe(0);
    expect(store.doc.children[0].fill).toBe('#f00');
    expect(deepEqual(client.doc, store.doc)).toBe(true);
    expect(store.history.undoStack.map((e) => e.label)).toEqual(['warna']);
  });

  it('snippets never overlap', async () => {
    const { store } = setup();
    const order = [];
    const a = (async () => {
      await store.beginSnippet({ label: 'a' });
      order.push('a+');
      await new Promise((r) => setTimeout(r, 20));
      order.push('a-');
      store.finishSnippet(true);
    })();
    const b = (async () => {
      await store.beginSnippet({ label: 'b' });
      order.push('b+');
      store.finishSnippet(true);
    })();
    await Promise.all([a, b]);
    expect(order).toEqual(['a+', 'a-', 'b+']);
  });

  it('autosaves atomically and restores after a restart', async () => {
    const dir = tmp();
    const { store } = setup(dir);
    await store.transact([{ op: 'set', id: 'f', props: { name: 'Layar 1' } }]);
    store.saveNow();
    const again = new DocStore({ dir, initialDoc: D.emptyDoc(), broadcast: () => {} });
    expect(again.doc.children[0].name).toBe('Layar 1');
    expect(again.version).toBe(store.version);
    expect(fs.readdirSync(dir).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });

  it('replacing the document archives the previous one; a corrupt autosave is kept aside', async () => {
    const dir = tmp();
    const { store } = setup(dir);
    await store.replace(D.emptyDoc(), { reason: 'baru' });
    expect(fs.readdirSync(path.join(dir, 'archive')).some((f) => f.endsWith('-baru.json'))).toBe(true);
    fs.writeFileSync(path.join(dir, 'session.json'), '{"doc": {"chil');
    const s2 = new DocStore({ dir, initialDoc: D.emptyDoc(), broadcast: () => {} });
    expect(s2.doc.children).toEqual([]);
    expect(fs.readdirSync(path.join(dir, 'archive')).some((f) => f.startsWith('rusak-'))).toBe(true);
  });
});
