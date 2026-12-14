// Stability test of the visual judge: judge the same image N times and report the spread.
// Usage: node scripts/judge-stability.mjs <asset.png> [N=6] [mode=new|legacy] [samples=3] > out.json
// mode legacy = the previous single-sample prompt; new = rubric + anchors + median of `samples` calls.
// Every judgment bypasses the cache, so each one is a fresh model read.
const [asset, nArg = '6', mode = 'new', samplesArg = '3'] = process.argv.slice(2);
const N = Number(nArg) || 6;
const base = process.env.MINI_PEN_URL || 'http://localhost:5178';
const runs = [];
for (let i = 0; i < N; i++) {
  const t0 = Date.now();
  const r = await fetch(`${base}/api/design/judge-image`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ asset, legacy: mode === 'legacy', samples: Number(samplesArg) || 3, cache: false, frameId: process.env.FRAME || undefined }),
  }).then((x) => x.json());
  const j = r.judge || {};
  runs.push({ score: j.score, criteria: j.criteria || null, samples: j.samples || null, spread: j.spread ?? null, ms: Date.now() - t0, error: r.error || null });
  console.error(`${mode} ${i + 1}/${N}: ${j.score ?? r.error}${j.samples ? ` (sampel ${j.samples.join(', ')})` : ''}`);
}
const s = runs.map((r) => r.score).filter(Number.isFinite);
const mean = s.reduce((a, b) => a + b, 0) / Math.max(1, s.length);
const sd = Math.sqrt(s.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, s.length));
console.log(JSON.stringify({ asset, mode, n: s.length, scores: s, min: Math.min(...s), max: Math.max(...s), range: Math.max(...s) - Math.min(...s), mean: Math.round(mean * 10) / 10, sd: Math.round(sd * 10) / 10, runs }, null, 1));
