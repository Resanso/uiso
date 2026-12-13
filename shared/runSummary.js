/** Design-engine run → "Claude 51 → 76 → 88 → 100 · server 100": every score in order, consecutive repeats collapsed. */
export function runSummary(r) {
  const parts = [];
  for (const [id, hist] of Object.entries(r.history || {})) {
    const ai = hist.filter((h) => h.source === 'ai').map((h) => h.score).filter((v, i, a) => i === 0 || v !== a[i - 1]);
    const srv = hist.filter((h) => h.source !== 'ai').map((h) => h.score);
    const pre = Object.keys(r.history).length > 1 ? `${id}: ` : '';
    parts.push(pre + [ai.length ? `Claude ${ai.join(' → ')}` : '', srv.length ? `server ${srv.join(' → ')}` : ''].filter(Boolean).join(' · '));
  }
  if (parts.some(Boolean)) return parts.join(' | ');
  return r.rounds.map((rd, k) => `P${k + 1}: ${rd.map((x) => x.score).join('/')}`).join(' → ');
}
