// Run progress: one pure reducer over the run's event stream (the same events the chat log replays),
// so the progress overlay can be rebuilt exactly after a reload. Phases: riset → spec → desain → kritik.
// Server events used: user, phase, tool_start/tool_run/tool_result, status, done, error.

export const PHASES = [
  { id: 'riset', label: 'Riset' },
  { id: 'spec', label: 'Spec' },
  { id: 'desain', label: 'Desain' },
  { id: 'kritik', label: 'Kritik' },
];
const ORDER = Object.fromEntries(PHASES.map((p, i) => [p.id, i]));

export function emptyProgress() {
  return { active: false, startedAt: 0, endedAt: 0, phase: null, phases: {}, round: 0, revising: false, estimate: {}, steps: [], scores: [], lastCritique: null, outcome: null, label: '' };
}

/** phase id of a server 'phase' event; 'revisi' counts as part of Kritik. */
function phaseKey(p) {
  return p === 'revisi' ? 'kritik' : p;
}

export function progressReducer(s, evt) {
  if (!evt || !evt.type) return s;
  const at = evt.at || Date.now();
  switch (evt.type) {
    case 'reset':
      return emptyProgress();
    case 'user':
      // an automatic critique round is part of the running run, not a new one
      if (evt.auto && s.active) return s;
      return { ...emptyProgress(), active: true, startedAt: at, phase: null, label: 'Memulai…' };
    case 'phase': {
      if (!s.active && evt.phase !== 'selesai') s = { ...emptyProgress(), active: true, startedAt: at };
      const phases = { ...s.phases };
      // close the current phase
      const cur = s.phase && phases[s.phase];
      if (evt.phase === 'selesai') {
        if (cur && !cur.end) phases[s.phase] = { ...cur, end: at };
        for (const p of PHASES) if (!phases[p.id]) phases[p.id] = { skipped: true };
        return { ...s, phases, active: false, endedAt: at, outcome: 'ok', revising: false, label: evt.label || 'Selesai' };
      }
      const key = phaseKey(evt.phase);
      // phases that were jumped over are marked skipped (e.g. research off → straight to Spec)
      for (const p of PHASES) {
        if (ORDER[p.id] >= ORDER[key]) break;
        if (!phases[p.id]) phases[p.id] = { skipped: true };
        else if (!phases[p.id].end && !phases[p.id].skipped) phases[p.id] = { ...phases[p.id], end: at };
      }
      if (evt.skipped) {
        phases[key] = { skipped: true, note: evt.label || '' };
        return { ...s, phases };
      }
      if (cur && s.phase !== key && !cur.end) phases[s.phase] = { ...cur, end: at };
      phases[key] = phases[key] && s.phase === key ? phases[key] : { start: at };
      const estimate = { ...s.estimate, ...(evt.estimate || {}) };
      return { ...s, phases, phase: key, revising: evt.phase === 'revisi', round: evt.round || s.round, estimate, label: evt.label || s.label };
    }
    case 'tool_start':
    case 'tool_run': {
      const title = evt.title && evt.title !== 'execute' && evt.title !== 'Menulis kode…' ? evt.title : null;
      const i = s.steps.findIndex((x) => x.id === evt.toolId);
      if (i >= 0) {
        if (!title || s.steps[i].title === title) return s;
        const steps = s.steps.slice();
        steps[i] = { ...steps[i], title };
        return { ...s, steps, label: title };
      }
      const step = { id: evt.toolId, title: title || 'Menulis kode…', status: 'running', start: at, phase: s.phase || 'desain', round: s.revising ? s.round : 0 };
      return { ...s, steps: [...s.steps, step].slice(-60), label: step.title };
    }
    case 'tool_result': {
      const i = s.steps.findIndex((x) => x.id === evt.toolId);
      if (i < 0) return s;
      const steps = s.steps.slice();
      steps[i] = { ...steps[i], status: evt.ok ? 'ok' : 'error', end: at };
      return { ...s, steps };
    }
    case 'critique': {
      // one score per critique pass (server passes and Claude's own Critique calls)
      const scores = [...s.scores, { round: evt.round || s.round || 1, score: evt.score, taste: evt.taste?.score ?? null, pass: !!evt.pass, name: evt.name || '' }];
      const lastCritique = { score: evt.score, pass: !!evt.pass, round: evt.round || 1, name: evt.name || '', checks: evt.checks || [], failNodes: evt.failNodes || [], taste: evt.taste || null };
      return { ...s, scores, lastCritique };
    }
    case 'directions':
      // divergent exploration: three first-screen directions with their taste scores and the winner
      return { ...s, directions: evt.items || [], directionWinner: evt.winner || null };
    case 'done':
      if (!s.active) return s;
      return progressReducer(s, { type: 'phase', phase: 'selesai', at });
    case 'error':
      if (!s.active) return s;
      return { ...s, active: false, endedAt: at, outcome: 'error', label: evt.text || 'Gagal' };
    default:
      return s;
  }
}

/** Rough remaining time (ms) from the per-phase estimates the server sends; null when unknown. */
export function remainingMs(s, now = Date.now()) {
  if (!s.active || !s.phase) return null;
  let left = 0;
  let known = false;
  for (const p of PHASES) {
    const ph = s.phases[p.id];
    const est = s.estimate[p.id];
    if (ph?.skipped || ph?.end) continue;
    if (!est) continue;
    known = true;
    if (p.id === s.phase && ph?.start) left += Math.max(est - (now - ph.start), Math.min(est * 0.1, 15000));
    else if (ORDER[p.id] > ORDER[s.phase]) left += est;
  }
  return known ? left : null;
}

export function fmtDur(ms) {
  const t = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(t / 60);
  const sec = t % 60;
  return `${m}:${String(sec).padStart(2, '0')}`;
}

export function fmtLeft(ms) {
  if (ms == null) return '';
  if (ms < 60000) return '< 1 mnt lagi';
  return `± ${Math.round(ms / 60000)} mnt lagi`;
}
