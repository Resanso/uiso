// Live progress overlay on the canvas while a run is active: phase stepper (Riset → Spec → Desain → Kritik)
// with elapsed time and a rough estimate, plus a live view of the current phase (research feed, spec tokens,
// build steps, critique checks). It never takes pointer input, so the canvas stays fully usable.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon, api } from './ui.jsx';
import { PHASES, remainingMs, fmtDur, fmtLeft } from '@shared/progress.js';

const ROLE_LABEL = { layout: 'Layout', type: 'Tipografi', details: 'Detail' };

function reducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/** design-engine state, kept live from the 'design' events */
export function useDesignState(client) {
  const [ds, setDs] = useState(null);
  useEffect(() => {
    api('/api/design').then(setDs).catch(() => {});
    return client.onEvent((evt) => {
      if (evt.type === 'design') setDs(evt.state);
      if (evt.type === '__state') api('/api/design').then(setDs).catch(() => {});
    });
  }, [client]);
  return ds;
}

function useNow(active) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

/** A number that counts from its previous value to the new one (instant with reduced motion). */
export function CountUp({ value, ms = 700, testid }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    if (value == null) return;
    const start = from.current ?? 0;
    from.current = value;
    if (reducedMotion() || start === value) return setShown(value);
    const t0 = performance.now();
    let raf;
    const tick = () => {
      const k = Math.min(1, (performance.now() - t0) / ms);
      const e = 1 - Math.pow(1 - k, 3);
      setShown(Math.round(start + (value - start) * e));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return <span data-testid={testid} data-value={value}>{shown ?? '—'}</span>;
}

/** FLIP: children with data-flip keys glide to their new place when the order changes. */
function useFlip(ref, key) {
  const rects = useRef(new Map());
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const next = new Map();
    for (const c of el.querySelectorAll('[data-flip]')) next.set(c.dataset.flip, c.getBoundingClientRect().top);
    if (!reducedMotion()) {
      for (const c of el.querySelectorAll('[data-flip]')) {
        const prev = rects.current.get(c.dataset.flip);
        const dy = prev != null ? prev - next.get(c.dataset.flip) : 0;
        if (Math.abs(dy) < 1) continue;
        c.animate([{ transform: `translateY(${dy}px)` }, { transform: 'translateY(0)' }], { duration: 420, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
      }
    }
    rects.current = next;
  }, [key]);
}

function Thumb({ src, scanning }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div className={`rp-thumb ${loaded ? 'loaded' : ''} ${scanning ? 'scanning' : ''}`}>
      {src && <img src={src} alt="" onLoad={() => setLoaded(true)} />}
      {scanning && <span className="rp-scan" data-testid="rp-scan" />}
    </div>
  );
}

function ResearchFeed({ R }) {
  const listRef = useRef(null);
  const cands = (R?.candidates || []).map((c, i) => ({ ...c, i }));
  const scored = cands.some((c) => c.total != null && c.status === 'ok');
  const ordered = scored ? cands.slice().sort((a, b) => (b.status === 'ok') - (a.status === 'ok') || (b.total ?? -1) - (a.total ?? -1) || a.i - b.i) : cands;
  useFlip(listRef, ordered.map((c) => c.url).join('|'));
  const queries = (R?.queries || []).slice(-3);
  const chosenRoles = R?.chosen?.roles || {};
  return (
    <div className="rp-body" data-testid="rp-research">
      {queries.length > 0 && (
        <ul className="rp-queries" data-testid="rp-queries">
          {queries.map((q, i) => (
            <li key={`${q.ms}-${i}`} className="rp-in">
              <Icon name={q.kind === 'search' ? 'search' : 'globe'} size={12} />
              <span>{q.text}</span>
            </li>
          ))}
        </ul>
      )}
      {!cands.length ? (
        <div className="rp-cands">
          <div className="rp-hint">{R?.steps?.length ? R.steps[R.steps.length - 1].text : 'Membaca brief…'}</div>
          {[0, 1, 2].map((i) => (
            <div key={i} className="rp-cand skel" data-testid="rp-skeleton">
              <div className="rp-thumb" />
              <div className="rp-lines">
                <i />
                <i />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rp-cands" ref={listRef}>
          {ordered.slice(0, 8).map((c) => {
            const roles = Object.entries(chosenRoles).filter(([, id]) => id && id === c.refId).map(([r]) => r);
            const off = c.status === 'dilewati' || c.status === 'gagal';
            return (
              <div key={c.url} data-flip={c.url} className={`rp-cand rp-in ${roles.length ? 'chosen' : ''} ${off ? 'off' : ''}`} data-testid="rp-cand" data-status={c.status}>
                <Thumb src={c.refId ? `/api/design/ref-file/${c.refId}/${c.thumb || 'view.jpg'}` : null} scanning={c.status === 'menangkap'} />
                <div className="rp-cand-main">
                  <div className="rp-cand-head">
                    <strong>{c.name}</strong>
                    {c.status === 'ok' && c.total != null ? (
                      <span className="rp-score">
                        <CountUp value={c.total} />
                      </span>
                    ) : (
                      <span className="rp-meta">{{ antre: 'antre', menangkap: 'mengukur…', ok: 'terukur', dilewati: 'dilewati', gagal: 'gagal' }[c.status] || c.status}</span>
                    )}
                  </div>
                  {roles.length > 0 ? (
                    <div className="rp-roles">
                      {roles.map((r) => (
                        <span key={r} className="rp-role">
                          {ROLE_LABEL[r]}
                        </span>
                      ))}
                      <span className="rp-reason">{R.chosen?.reasons?.[c.refId] || ''}</span>
                    </div>
                  ) : (
                    <div className="rp-meta rp-clip">{off ? c.note || '' : c.metricsLine || c.why || ''}</div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function colorOf(v) {
  const x = v?.value;
  if (typeof x === 'string') return x;
  if (x && typeof x === 'object') return x.light || x.dark || Object.values(x)[0];
  return null;
}

function SpecTokens({ spec, compact }) {
  const vars = spec?.variables || {};
  const colors = Object.entries(vars).filter(([k]) => k.startsWith('color.')).map(([k, v]) => [k.slice(6), colorOf(v)]).filter(([, c]) => c).slice(0, compact ? 10 : 14);
  const sizes = Object.entries(vars).filter(([k]) => k.startsWith('size.')).map(([k, v]) => [k.slice(5), Number(v.value)]).sort((a, b) => b[1] - a[1]).slice(0, compact ? 0 : 6);
  const space = Object.entries(vars).filter(([k]) => /^space\.\d/.test(k)).map(([, v]) => Number(v.value)).slice(0, 8);
  const radii = ['sm', 'md', 'lg'].map((r) => Number(vars[`radius.${r}`]?.value)).filter((r) => !Number.isNaN(r));
  if (!colors.length && !sizes.length) {
    return (
      <div className="rp-body" data-testid="rp-spec">
        <div className="rp-hint">Mengekstrak token dari referensi…</div>
        <div className="rp-swatches">{[0, 1, 2, 3, 4, 5].map((i) => <span key={i} className="rp-swatch skel" data-testid="rp-skeleton" />)}</div>
      </div>
    );
  }
  let n = 0;
  const d = () => ({ animationDelay: `${n++ * 45}ms` });
  return (
    <div className={`rp-body ${compact ? 'compact' : ''}`} data-testid="rp-spec">
      <div className="rp-swatches">
        {colors.map(([k, c]) => (
          <span key={k} className="rp-swatch rp-pop" style={{ background: c, ...d() }} title={`${k} ${c}`} data-testid="rp-token" />
        ))}
      </div>
      {!compact && sizes.length > 0 && (
        <div className="rp-scale">
          {sizes.map(([k, px]) => (
            <div key={k} className="rp-scale-row rp-pop" style={d()} data-testid="rp-token">
              <span className="rp-aa" style={{ fontSize: Math.min(26, Math.max(10, px * 0.42)) }}>
                Aa
              </span>
              <span className="rp-meta">
                {k} · {px}px
              </span>
            </div>
          ))}
        </div>
      )}
      {!compact && (space.length > 0 || radii.length > 0) && (
        <div className="rp-spaces">
          {space.map((s, i) => (
            <span key={i} className="rp-space rp-pop" style={{ width: Math.min(56, s), ...d() }} title={`${s}px`} data-testid="rp-token" />
          ))}
          {radii.map((r, i) => (
            <span key={`r${i}`} className="rp-radius rp-pop" style={{ borderTopLeftRadius: Math.min(16, r), ...d() }} title={`radius ${r}px`} data-testid="rp-token" />
          ))}
        </div>
      )}
    </div>
  );
}

function Steps({ steps, now, hint }) {
  if (!steps.length) {
    return (
      <div className="rp-steps">
        <div className="rp-hint">{hint}</div>
        {[0, 1, 2].map((i) => (
          <div key={i} className="rp-step skel" data-testid="rp-skeleton">
            <i />
          </div>
        ))}
      </div>
    );
  }
  return (
    <ol className="rp-steps" data-testid="rp-steps">
      {steps.slice(-6).map((s) => (
        <li key={s.id} className={`rp-step rp-in ${s.status}`} data-testid="rp-step" data-status={s.status}>
          <span className="rp-dot">{s.status === 'ok' ? <Icon name="check" size={11} /> : s.status === 'error' ? <Icon name="x" size={11} /> : <span className="rp-pulse" />}</span>
          <span className="rp-step-title">{s.title}</span>
          <span className="rp-meta">{fmtDur((s.end || now) - s.start)}</span>
        </li>
      ))}
    </ol>
  );
}

function Critique({ p, now }) {
  const last = p.lastCritique;
  const scores = p.scores;
  const revSteps = p.steps.filter((s) => s.round && s.round === p.round);
  return (
    <div className="rp-body" data-testid="rp-critique">
      <div className="rp-crit-head">
        <div className={`rp-bigscore ${last?.pass ? 'pass' : ''}`}>
          {last ? <CountUp value={last.score} testid="rp-score" /> : <span className="rp-skel-num" data-testid="rp-skeleton" />}
          <small>/100</small>
        </div>
        {last?.taste && (
          <div className={`rp-bigscore rp-taste ${last.taste.pass ? 'pass' : ''}`} data-testid="rp-taste" title={last.taste.verdict}>
            <CountUp value={last.taste.score} />
            <small>selera{last.taste.heuristic ? '*' : ''}</small>
          </div>
        )}
        <div className="rp-history" data-testid="rp-history">
          {scores.slice(-6).map((s, i) => (
            <span key={i} className={`rp-hchip rp-in ${s.pass ? 'pass' : ''}`}>
              {s.score}
            </span>
          ))}
        </div>
      </div>
      {last ? (
        <ul className="rp-checks" key={scores.length}>
          {last.checks
            .slice()
            .sort((a, b) => a.pass - b.pass)
            .slice(0, 9)
            .map((c, i) => (
              <li key={c.id} className={`rp-check rp-pop ${c.pass ? 'pass' : c.severity === 'error' ? 'error' : 'warn'}`} style={{ animationDelay: `${i * 55}ms` }} data-testid="rp-check" data-pass={c.pass ? '1' : '0'}>
                <Icon name={c.pass ? 'check' : c.severity === 'error' ? 'x' : 'circle-alert'} size={11} />
                <span>{c.label}</span>
              </li>
            ))}
        </ul>
      ) : (
        <div className="rp-hint">Mengukur layar: tipografi, spasi, kontras, kesetiaan pada referensi…</div>
      )}
      {last?.taste?.verdict && <div className="rp-hint rp-judge" data-testid="rp-judge">{last.taste.verdict}</div>}
      {p.revising && <Steps steps={revSteps} now={now} hint="Claude memperbaiki temuan di tempat…" />}
    </div>
  );
}

const DIR_STATUS = { menunggu: 'menunggu', dibangun: 'dibangun…', dinilai: 'dinilai juri…', selesai: '', gagal: 'gagal' };
/** Three first-screen directions side by side: thumbnail, strategy, taste score; the winner is marked. */
export function Directions({ items, winner }) {
  return (
    <div className="rp-dirs" data-testid="rp-directions">
      {items.map((d) => (
        <div key={d.letter} className={`rp-dir ${d.status} ${winner === d.letter ? 'win' : ''}`} data-testid="rp-dir" data-status={d.status}>
          <div className="rp-dir-img">{d.thumb ? <img src={d.thumb} alt="" /> : <span className="rp-skel-img" />}</div>
          <div className="rp-dir-meta">
            <b>
              {d.letter} · {d.name}
            </b>
            <span>{d.strategy}</span>
          </div>
          <div className="rp-dir-score">{Number.isFinite(d.score) ? <CountUp value={d.score} /> : <em>{DIR_STATUS[d.status] ?? d.status}</em>}</div>
          {winner === d.letter && <span className="rp-dir-win">dipilih</span>}
        </div>
      ))}
    </div>
  );
}

export function RunProgress({ progress: p, ds, activity }) {
  const [hidden, setHidden] = useState(false);
  const now = useNow(p.active);
  // after the run the summary stays a few seconds, then fades away
  const [linger, setLinger] = useState(false);
  useEffect(() => {
    if (p.active) {
      setHidden(false);
      setLinger(false);
      return;
    }
    if (!p.endedAt || Date.now() - p.endedAt > 8000) return;
    setLinger(true);
    const t = setTimeout(() => setLinger(false), 7000);
    return () => clearTimeout(t);
  }, [p.active, p.endedAt]);
  if (!p.active && !linger) return null;
  const end = p.active ? now : p.endedAt;
  const left = p.active ? remainingMs(p, now) : null;
  const elapsed = end - p.startedAt;
  const frac = p.active ? (left != null ? Math.min(0.97, elapsed / (elapsed + left)) : 0.5) : 1;
  const ph = p.phase;
  const desainSteps = p.steps.filter((s) => !s.round);
  return (
    <div className={`rp ${p.active ? 'on' : 'done'} ${hidden ? 'min' : ''}`} data-testid="run-progress" data-phase={p.active ? ph || 'mulai' : 'selesai'} aria-live="polite">
      <div className="rp-top">
        <ol className="rp-stepper" data-testid="rp-stepper">
          {PHASES.map((x, i) => {
            const st = p.phases[x.id];
            const state = st?.skipped ? 'skip' : st?.end ? 'done' : ph === x.id && p.active ? 'now' : 'todo';
            return (
              <li key={x.id} className={`rp-ph ${state}`} data-testid={`rp-ph-${x.id}`} data-state={state} title={st?.skipped ? st.note || 'dilewati' : ''}>
                {i > 0 && <span className="rp-line" />}
                <span className="rp-ph-dot">{state === 'done' ? <Icon name="check" size={10} /> : state === 'skip' ? <Icon name="minus" size={10} /> : null}</span>
                <span className="rp-ph-label">{x.label}</span>
              </li>
            );
          })}
        </ol>
        <button className="rp-min" onClick={() => setHidden(!hidden)} aria-label={hidden ? 'Tampilkan progres' : 'Ringkas progres'} title={hidden ? 'Tampilkan progres' : 'Ringkas'}>
          <Icon name={hidden ? 'chevron-down' : 'chevron-up'} size={14} />
        </button>
      </div>
      <div className="rp-sub">
        <span className="rp-label" data-testid="rp-label">
          {p.active ? (ph === 'kritik' && p.revising ? `Revisi putaran ${p.round}` : p.label || activity || 'Memulai…') : p.outcome === 'error' ? `Gagal: ${p.label}` : 'Selesai'}
        </span>
        <span className="rp-time" data-testid="rp-elapsed">
          {fmtDur(elapsed)}
          {left != null && <em> · {fmtLeft(left)}</em>}
        </span>
      </div>
      <div className="rp-bar">
        <span style={{ transform: `scaleX(${frac})` }} />
      </div>
      {!hidden && p.active && (
        <>
          {(!ph || ph === 'riset') && (ph === 'riset' ? <ResearchFeed R={ds?.research} /> : <Steps steps={[]} now={now} hint={activity || 'Menyiapkan run…'} />)}
          {ph === 'spec' && <SpecTokens spec={ds?.spec} />}
          {ph === 'desain' && (
            <div className="rp-body">
              {ds?.spec && p.phases.spec && !p.phases.spec.skipped && <SpecTokens spec={ds.spec} compact />}
              {p.directions?.length > 0 && <Directions items={p.directions} winner={p.directionWinner} />}
              <Steps steps={desainSteps} now={now} hint={activity || 'Claude membaca brief dan spesifikasi…'} />
              {p.lastCritique && (
                // Claude checks its own work while building: the score moves up live between checks
                <div className="rp-inline-crit" data-testid="rp-inline-critique">
                  <span className={`rp-midscore ${p.lastCritique.pass ? 'pass' : ''}`}>
                    <CountUp value={p.lastCritique.score} testid="rp-score" />
                    <small>/100</small>
                  </span>
                  <span className="rp-meta">
                    cek sendiri · {p.lastCritique.checks.filter((c) => !c.pass).length} belum lulus
                  </span>
                  <span className="rp-history">
                    {p.scores.slice(-5).map((x, i) => (
                      <span key={i} className={`rp-hchip rp-in ${x.pass ? 'pass' : ''}`}>
                        {x.score}
                      </span>
                    ))}
                  </span>
                </div>
              )}
            </div>
          )}
          {ph === 'kritik' && <Critique p={p} now={now} />}
        </>
      )}
      {!hidden && !p.active && p.lastCritique && (
        <>
          <div className="rp-body rp-final">
            <span>
              Skor akhir <strong>{p.lastCritique.score}/100</strong>
              {p.scores.length > 1 && <span className="rp-meta"> · {p.scores.map((s) => s.score).join(' → ')}</span>}
            </span>
          </div>
          <Critique p={{ ...p, revising: false }} now={now} />
        </>
      )}
    </div>
  );
}
