import { describe, it, expect } from 'vitest';
import { progressReducer, emptyProgress, remainingMs, fmtDur, fmtLeft, PHASES } from '../../shared/progress.js';

const run = (events) => events.reduce(progressReducer, emptyProgress());
const T = 1_000_000;

describe('progress reducer', () => {
  it('walks Riset → Spec → Desain → Kritik in order and closes each phase', () => {
    const est = { riset: 100000, spec: 3000, desain: 300000, kritik: 60000 };
    const s = run([
      { type: 'user', text: 'brief', at: T },
      { type: 'phase', phase: 'riset', at: T + 10, estimate: est },
      { type: 'phase', phase: 'spec', at: T + 90000 },
      { type: 'phase', phase: 'desain', at: T + 91000 },
      { type: 'tool_start', toolId: 'a', title: 'execute', at: T + 92000 },
      { type: 'tool_run', toolId: 'a', title: 'Menyusun hero', at: T + 92100 },
      { type: 'tool_result', toolId: 'a', ok: true, at: T + 95000 },
      { type: 'phase', phase: 'kritik', round: 1, at: T + 300000 },
    ]);
    expect(s.active).toBe(true);
    expect(s.phase).toBe('kritik');
    expect(s.phases.riset).toEqual({ start: T + 10, end: T + 90000 });
    expect(s.phases.spec.end).toBe(T + 91000);
    expect(s.phases.desain.end).toBe(T + 300000);
    expect(s.steps).toHaveLength(1);
    expect(s.steps[0]).toMatchObject({ title: 'Menyusun hero', status: 'ok', start: T + 92000, end: T + 95000, phase: 'desain' });
    expect(PHASES.map((p) => p.id)).toEqual(['riset', 'spec', 'desain', 'kritik']);
  });

  it('marks jumped-over phases skipped and a skipped research explicitly', () => {
    let s = run([{ type: 'user', at: T }, { type: 'phase', phase: 'riset', skipped: true, label: 'Riset dilewati', at: T + 1 }, { type: 'phase', phase: 'spec', at: T + 2 }]);
    expect(s.phases.riset).toEqual({ skipped: true, note: 'Riset dilewati' });
    expect(s.phase).toBe('spec');
    // plain chat run: straight to Desain; Riset and Spec are skipped, Kritik too once done
    s = run([{ type: 'user', at: T }, { type: 'phase', phase: 'desain', at: T + 5 }, { type: 'phase', phase: 'selesai', at: T + 50 }]);
    expect(s.phases.riset.skipped && s.phases.spec.skipped && s.phases.kritik.skipped).toBe(true);
    expect(s.phases.desain).toEqual({ start: T + 5, end: T + 50 });
    expect(s.active).toBe(false);
    expect(s.outcome).toBe('ok');
  });

  it('critique scores accumulate across rounds; revision is part of Kritik; the auto user turn does not restart the run', () => {
    const s = run([
      { type: 'user', at: T },
      { type: 'phase', phase: 'desain', at: T + 1 },
      { type: 'phase', phase: 'kritik', round: 1, at: T + 10 },
      { type: 'critique', score: 72, pass: false, round: 1, checks: [{ id: 'a', label: 'A', pass: false }], failNodes: ['n1'], at: T + 11 },
      { type: 'phase', phase: 'revisi', round: 1, at: T + 12 },
      { type: 'user', auto: true, text: '(kritik otomatis putaran 1)', at: T + 12 },
      { type: 'tool_run', toolId: 'r1', title: 'Memperbaiki kontras', at: T + 13 },
      { type: 'phase', phase: 'kritik', round: 2, at: T + 20 },
      { type: 'critique', score: 88, pass: true, round: 2, checks: [], at: T + 21 },
      { type: 'done', at: T + 22 },
    ]);
    expect(s.scores.map((x) => x.score)).toEqual([72, 88]);
    expect(s.lastCritique).toMatchObject({ score: 88, pass: true });
    expect(s.steps[0]).toMatchObject({ title: 'Memperbaiki kontras', round: 1 });
    expect(s.startedAt).toBe(T);
    expect(s.phases.kritik).toEqual({ start: T + 10, end: T + 22 });
    expect(s.active).toBe(false);
  });

  it('an error ends the run with the message', () => {
    const s = run([{ type: 'user', at: T }, { type: 'phase', phase: 'riset', at: T + 1 }, { type: 'error', text: 'Riset gagal', at: T + 5 }]);
    expect(s).toMatchObject({ active: false, outcome: 'error', label: 'Riset gagal', endedAt: T + 5 });
  });

  it('estimates the remaining time from per-phase estimates', () => {
    const s = run([{ type: 'user', at: T }, { type: 'phase', phase: 'riset', at: T, estimate: { riset: 100000, spec: 0, desain: 300000, kritik: 60000 } }]);
    expect(remainingMs(s, T + 40000)).toBe(60000 + 300000 + 60000);
    // overrunning the estimate never shows 0 while the phase is still going
    expect(remainingMs(s, T + 500000)).toBe(10000 + 360000);
    expect(remainingMs(emptyProgress())).toBeNull();
    expect(fmtDur(125000)).toBe('2:05');
    expect(fmtLeft(30000)).toBe('< 1 mnt lagi');
    expect(fmtLeft(240000)).toBe('± 4 mnt lagi');
  });
});
