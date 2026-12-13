import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findPhotos, photosInDoc, meshFill, noiseFill, browserFrameNode, phoneFrameNode, creditLine } from '../../server/design/assets.js';
import { TasteLibrary } from '../../server/design/taste.js';
import { normalizeSignature, signatureMoves } from '../../server/design/discover.js';
import { STYLES, styleText, goodieFill, GOODIES } from '../../server/design/styles.js';
import { normalizeJudge, heuristicJudge, judgeText, judgePrompt, TASTE_MIN } from '../../server/design/judge.js';
import { visualChecks } from '../../server/design/variety.js';
import { critiqueText } from '../../server/design/critique.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mp-taste-'));

describe('assets (no image generator)', () => {
  it('findPhotos: Openverse search with commercial license filter, downloads and records credits', async () => {
    const dir = tmp();
    const calls = [];
    const fetchImpl = async (u) => {
      calls.push(String(u));
      if (String(u).startsWith('https://api.openverse.org')) return { ok: true, json: async () => ({ results: [{ id: 'a1', url: 'https://x.test/a.jpg', width: 1600, height: 1000, title: 'Barista', creator: 'Ana', license: 'by', foreign_landing_url: 'https://flickr.test/a' }, { id: 'small', url: 'https://x.test/s.jpg', width: 300 }] }) };
      return { ok: true, arrayBuffer: async () => new Uint8Array(20000).buffer };
    };
    const out = await findPhotos('barista pouring', { dir, count: 2, fetchImpl });
    expect(calls[0]).toContain('license_type=commercial%2Cmodification');
    expect(out).toHaveLength(1);
    expect(out[0].url).toMatch(/^\/assets\/ov-[a-f0-9]{12}\.jpg$/);
    expect(out[0].credit).toContain('Ana');
    const doc = { children: [{ id: 'f', type: 'frame', fill: { type: 'image', url: out[0].url } }] };
    const used = photosInDoc(doc, dir);
    expect(used).toHaveLength(1);
    expect(creditLine(used[0])).toContain('CC BY');
  });
  it('mesh, noise and device frames are plain nodes/fills', () => {
    const m = meshFill(['#ff0000', '#00ff00', '#ffffff'], { seed: 2 });
    expect(m[0]).toBe('#ffffff');
    expect(m.slice(1).every((l) => l.type === 'gradient' && l.kind === 'radial')).toBe(true);
    expect(noiseFill().url).toMatch(/^data:image\/svg\+xml/);
    const b = browserFrameNode({ width: 800, height: 500 });
    expect(b.illustration).toBe(true);
    expect(JSON.stringify(b)).toContain('Isi browser');
    expect(JSON.stringify(phoneFrameNode({}))).toContain('Layar ponsel');
  });
});

describe('styles and goodies', () => {
  it('own-written archetypes and goodie fills', () => {
    expect(STYLES.length).toBeGreaterThanOrEqual(10);
    expect(styleText('bento')).toContain('Composition');
    expect(() => styleText('nope-nothing')).toThrow();
    for (const g of Object.keys(GOODIES)) {
      const f = goodieFill(g, {});
      const list = Array.isArray(f) ? f : [f];
      expect(list.length).toBeGreaterThan(0);
      for (const l of list) if (l.url) expect(l.url).not.toContain('#');
    }
  });
});

describe('taste library', () => {
  it('stores like/dislike with images and feeds text + anchors', () => {
    const dir = tmp();
    const lib = new TasteLibrary(dir);
    expect(() => lib.add({ verdict: 'meh', note: 'x' })).toThrow();
    expect(() => lib.add({ verdict: 'like', note: '' })).toThrow();
    const a = lib.add({ verdict: 'dislike', note: 'flat, monochrome, wireframe-like, repetitive', title: 'uiso v1', brief: 'uiso landing page', images: [Buffer.from('jpg')] });
    lib.add({ verdict: 'like', note: 'real designs inside mockups, colour per example', title: 'pen.dev uiso', images: [Buffer.from('jpg2')] });
    const again = new TasteLibrary(dir);
    expect(again.list()).toHaveLength(2);
    expect(again.text('uiso landing')).toContain('monochrome');
    const anchors = again.anchors('uiso', 2);
    expect(anchors.map((x) => x.item.verdict).sort()).toEqual(['dislike', 'like']);
    expect(fs.existsSync(anchors[0].file)).toBe(true);
    again.remove(a.id);
    expect(again.list()).toHaveLength(1);
  });
});

describe('reference signatures', () => {
  it('normalizes model output and picks required moves (layout ref leads)', () => {
    const s = normalizeSignature({ hero: 'product large', imagery: 'weird', palette: [{ hex: '#FF5500', job: 'action' }, { hex: 'red' }], moves: ['a', 'b', 'c', 'd'], colorful: 1 });
    expect(s.imagery).toBe('none');
    expect(s.palette).toEqual([{ hex: '#ff5500', job: 'action' }]);
    expect(s.colorful).toBe(true);
    const moves = signatureMoves([
      { name: 'L', signature: { moves: ['l1', 'l2', 'l3', 'l4'] } },
      { name: 'T', signature: { moves: ['t1', 't2'] } },
    ]);
    expect(moves.map((m) => m.move)).toEqual(['l1', 'l2', 'l3', 't1']);
    expect(normalizeSignature(null)).toBe(null);
  });
});

describe('visual judge', () => {
  it('normalizes, gates at TASTE_MIN and renders fixes for the revise loop', () => {
    const j = normalizeJudge({ score: '72', verdict: 'flat', missing: ['colour'], moves: [{ move: 'big hero product', done: false }], sections: [{ section: 'Hero', problem: 'grey box', fix: 'Showcase in BrowserFrame' }] });
    expect(j.score).toBe(72);
    expect(j.pass).toBe(72 >= TASTE_MIN);
    const t = judgeText(j);
    expect(t).toContain('JURI VISUAL');
    expect(t).toContain('Showcase in BrowserFrame');
    expect(t).toContain('big hero product');
    expect(normalizeJudge({ score: 'x' })).toBe(null);
    const r = { name: 'L', round: 1, score: 90, pass: false, checks: [], taste: j };
    expect(critiqueText(r)).toContain('skor selera');
    expect(judgePrompt({ brief: 'b', spec: { signature: { moves: [{ move: 'm1' }] } }, refs: [], resultNote: 'images 1-2' })).toContain('REQUIRED SIGNATURE MOVES');
  });
  it('heuristic judge (mock mode) follows the visual checks', () => {
    const ok = heuristicJudge({ checks: [{ group: 'Variasi & visual', pass: true }] });
    const bad = heuristicJudge({ checks: [{ group: 'Variasi & visual', pass: false, severity: 'error', label: 'x', detail: 'd' }, { group: 'Variasi & visual', pass: false, severity: 'warn', label: 'y', detail: 'd' }] });
    expect(ok.pass).toBe(true);
    expect(bad.score).toBeLessThan(ok.score);
    expect(bad.sections).toHaveLength(2);
  });
});

describe('variety checks', () => {
  const sec = (id, y, h, children) => ({ id, type: 'frame', children });
  const txt = (id) => ({ id, type: 'text', content: 'Judul section' });
  it('flags placeholders and repeated section shapes', () => {
    const ph = { id: 'mock', type: 'frame', illustration: true, children: [{ id: 'box', type: 'frame', children: [{ id: 'ic', type: 'icon', name: 'image' }] }] };
    const secs = [sec('nav', 0, 64, [txt('t0')]), sec('a', 64, 600, [txt('t1'), ph]), sec('b', 664, 500, [txt('t2')]), sec('c', 1164, 500, [txt('t3')]), sec('d', 1664, 500, [txt('t4')]), sec('e', 2164, 500, [txt('t5')])];
    const top = { id: 'top', type: 'frame', children: secs };
    const doc = { children: [top] };
    const bounds = { top: { x: 0, y: 0, width: 1440, height: 2664 } };
    let y = 0;
    for (const s of secs) {
      const h = s.id === 'nav' ? 64 : 500;
      bounds[s.id] = { x: 0, y, width: 1440, height: h };
      for (const c of s.children) bounds[c.id] = { x: 120, y: y + 40, width: 600, height: 40 };
      y += h;
    }
    bounds.mock = { x: 120, y: 160, width: 900, height: 400 };
    bounds.box = { x: 200, y: 200, width: 600, height: 300 };
    bounds.ic = { x: 480, y: 340, width: 24, height: 24 };
    const checks = visualChecks({ doc, top, bounds, spec: { surface: 'landing' } });
    const by = Object.fromEntries(checks.map((c) => [c.id, c]));
    expect(by.placeholders.pass).toBe(false);
    expect(by.placeholders.nodes).toContain('box');
    expect(by['section-variety'].pass).toBe(false);
  });
});
