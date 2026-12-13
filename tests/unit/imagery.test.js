import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { combineSamples, weighted, anchorScores, runJudge, normalizeJudge, judgePrompt, CRITERIA, TASTE_MIN } from '../../server/design/judge.js';
import { searchWikimedia, photosInDoc, creditLine } from '../../server/design/assets.js';
import { normalizePick, treatPhoto, pickPhotos } from '../../server/design/imagery.js';
import { contactSheet, closeBrowser } from '../../server/layout.js';

afterAll(() => closeBrowser());
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mp-img-'));
const C = (v) => Object.fromEntries(CRITERIA.map((c) => [c.key, v]));

describe('stable visual judge', () => {
  it('weights sum to 1 and the score is the weighted criterion mean ×10', () => {
    expect(CRITERIA.reduce((s, c) => s + c.w, 0)).toBeCloseTo(1, 5);
    expect(weighted(C(8))).toBe(80);
    expect(normalizeJudge({ criteria: C(7) }).score).toBe(70);
  });
  it('combines samples by median per criterion (one outlier cannot move the score)', () => {
    const j = combineSamples([normalizeJudge({ criteria: C(7) }), normalizeJudge({ criteria: C(7) }), normalizeJudge({ criteria: C(10) })]);
    expect(j.score).toBe(70);
    expect(j.samples).toEqual([70, 70, 100]);
    expect(j.spread).toBe(30);
  });
  it('anchors carry fixed per-criterion scores (calibrated or default)', () => {
    expect(anchorScores({ verdict: 'like' }).imagery).toBe(8.5);
    expect(anchorScores({ verdict: 'dislike', scores: { imagery: 3 } }).imagery).toBe(3);
    const p = judgePrompt({ anchors: [{ verdict: 'like', title: 'pen.dev', note: 'n', imageNote: 'image 5', scores: anchorScores({ verdict: 'like' }) }] });
    expect(p).toContain('FIXED reference scores');
    expect(p).toContain('RUBRIC');
  });
  it('runJudge: parallel samples, extra pair near the gate when samples disagree, cache for identical renders', async () => {
    let calls = 0;
    const seq = [C(7.5), C(8.5), C(8), C(8), C(8)];
    const call = async () => JSON.stringify({ criteria: seq[calls++ % seq.length], verdict: 'ok' });
    const j = await runJudge({ call, prompt: 'p-' + Math.random(), images: ['a'], samples: 3 });
    expect(calls).toBe(5); // 75/85/80 disagree around 80 → two more
    expect(j.score).toBe(TASTE_MIN);
    const again = await runJudge({ call, prompt: 'fixed', images: ['b'], samples: 3 });
    const cached = await runJudge({ call, prompt: 'fixed', images: ['b'], samples: 3 });
    expect(cached.cached).toBe(true);
    expect(cached.score).toBe(again.score);
  });
});

describe('imagery without a generator', () => {
  it('Wikimedia: only open licenses, BY/BY-SA need a named author', async () => {
    const page = (id, short, artist) => ({ pageid: id, title: `File:p${id}.jpg`, imageinfo: [{ mime: 'image/jpeg', width: 2000, height: 1300, url: `https://u/${id}.jpg`, thumburl: `https://u/1600px-${id}.jpg`, descriptionurl: `https://c/${id}`, extmetadata: { LicenseShortName: { value: short }, ...(artist ? { Artist: { value: `<a href="x">${artist}</a>` } } : {}) } }] });
    const fetchImpl = async () => ({ ok: true, json: async () => ({ query: { pages: { 1: page(1, 'CC BY-SA 4.0', 'Ana'), 2: page(2, 'CC BY-SA 3.0', ''), 3: page(3, 'CC BY-NC 2.0', 'Bo'), 4: page(4, 'Public domain', '') } } }) });
    const r = await searchWikimedia('coffee', { n: 8, fetchImpl });
    expect(r.map((x) => x.license)).toEqual(['by-sa', 'pdm']);
    expect(r[0].creator).toBe('Ana');
    expect(creditLine({ ...r[0], from: 'wikimedia' })).toContain('Wikimedia Commons');
  });
  it('photo editor answer is validated', () => {
    const p = normalizePick({ pick: [3, 3, 9, 1, 'x'], grade: { shadow: '#102030', highlight: '#f0e0d0', strength: 2 } }, 5, 2);
    expect(p.pick).toEqual([3, 1]);
    expect(p.grade.strength).toBe(0.6);
    expect(normalizePick({ grade: { shadow: 'red' } }, 5, 2).grade).toBe(null);
  });
  it('treatPhoto grades a photo in Chromium, keeps the credit, and the page credits the original once', async () => {
    const dir = tmp();
    const svg = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="150" fill="#3a7bd5"/><rect y="150" width="400" height="150" fill="#f4c542"/></svg>')}`;
    const jpg = await contactSheet([svg], { cols: 1, cell: 300 });
    fs.writeFileSync(path.join(dir, 'ov-aaaaaaaaaaaa.jpg'), Buffer.from(jpg, 'base64'));
    fs.writeFileSync(path.join(dir, 'credits.json'), JSON.stringify({ 'ov-aaaaaaaaaaaa.jpg': { file: 'ov-aaaaaaaaaaaa.jpg', title: 'T', creator: 'Ana', license: 'by' } }));
    const t = await treatPhoto({ url: '/assets/ov-aaaaaaaaaaaa.jpg', dir, mode: 'duotone', shadow: '#10301f', highlight: '#f6efe0', aspect: '1/1' });
    expect(t.url).toMatch(/^\/assets\/tr-[a-f0-9]{12}\.jpg$/);
    expect(t.width).toBe(t.height);
    const doc = { children: [{ id: 'a', fill: { type: 'image', url: t.url } }, { id: 'b', fill: { type: 'image', url: '/assets/ov-aaaaaaaaaaaa.jpg' } }] };
    const used = photosInDoc(doc, dir);
    expect(used).toHaveLength(1);
    expect(used[0].creator).toBe('Ana');
  }, 30000);
  it('pickPhotos without a model takes the first usable candidates and grades them', async () => {
    const dir = tmp();
    const svg = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#7a5c3c"/><circle cx="200" cy="150" r="90" fill="#e8d4b0"/></svg>')}`;
    const jpg = Buffer.from(await contactSheet([svg], { cols: 1, cell: 300 }), 'base64');
    const big = Buffer.concat([jpg, Buffer.alloc(9000)]);
    const fetchImpl = async (u) => {
      const s = String(u);
      if (s.includes('openverse')) return { ok: true, json: async () => ({ results: [1, 2, 3].map((i) => ({ id: 'id' + i, url: `https://x.test/${i}.jpg`, thumbnail: `https://x.test/t${i}.jpg`, width: 1600, height: 1000, title: 'P' + i, creator: 'C' + i, license: 'cc0' })) }) };
      if (s.includes('wikimedia')) return { ok: true, json: async () => ({ query: { pages: {} } }) };
      return { ok: true, headers: { get: () => 'image/jpeg' }, arrayBuffer: async () => big.buffer.slice(big.byteOffset, big.byteOffset + big.length) };
    };
    const r = await pickPhotos({ query: 'coffee', count: 2, dir, fetchImpl });
    expect(r.photos).toHaveLength(2);
    expect(r.photos.every((p) => p.url.startsWith('/assets/tr-') && p.original.startsWith('/assets/ov-'))).toBe(true);
  }, 30000);
});

describe('photo query fallback', () => {
  it('shortQuery keeps the subject words', async () => {
    const { shortQuery } = await import('../../server/design/imagery.js');
    expect(shortQuery('young asian woman software engineer working at laptop in office')).toBe('engineer laptop office');
  });
});
