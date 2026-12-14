// Design engine panel: reference board → extracted spec → generate → automatic critique results.
import React, { useEffect, useMemo, useState } from 'react';
import { Icon, api, useEditor, Segmented } from './ui.jsx';
import { Directions } from './RunProgress.jsx';
import { runSummary } from '@shared/runSummary.js';

const QUICK = ['https://linear.app', 'https://vercel.com', 'https://stripe.com'];
const GROUPS = ['Selera visual', 'Kesetiaan referensi', 'Variasi & visual', 'Token & spesifikasi', 'Anti-slop', 'Hierarki & ritme', 'Perataan', 'Kontras & aksesibilitas'];

// owner notes limit (same as server/design/explore.js NOTES_MAX)
const NOTES_MAX = 12000;

function host(u) {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return u;
  }
}

const ROLE_LABEL = { layout: 'Layout', type: 'Tipografi', details: 'Detail' };
const STATUS_LABEL = { antre: 'antre', menangkap: 'menangkap…', ok: 'terukur', dilewati: 'dilewati', gagal: 'gagal' };
const KIND_LABEL = { help: 'pusat bantuan', docs: 'dokumentasi', changelog: 'changelog', demo: 'demo publik', gallery: 'galeri layar', tour: 'tur produk', marketing: 'situs pemasaran' };

/** Section/component research: stage 1 (similar products studied) and stage 2 (section → chosen variant → why → sources). */
function Designers({ D }) {
  if (!D?.picks?.length) return null;
  return (
    <div className="de-composition" data-testid="designers">
      <div className="de-sub">Desainer terpilih (prinsip dari karya publik, bukan suara orangnya)</div>
      <ol className="de-comp-list">
        {D.picks.map((p) => (
          <li key={p.id} data-testid={`designer-${p.id}`}>
            <div>
              <strong>{p.name}</strong> <span className="de-meta">skor roster {p.score}{p.by === 'model' ? ' · dipilih model' : p.by === 'aturan' ? ' · aturan panel' : ''}</span>
            </div>
            <div className="de-reason">{p.why}</div>
            {p.tags && <div className="de-meta">{p.tags}</div>}
          </li>
        ))}
      </ol>
      {D.shortlist?.length > 0 && (
        <div className="de-meta">Daftar pendek: {D.shortlist.map((d) => `${d.name} ${d.score}${d.depth === 'light' ? ' (ringan)' : ''}`).join(' · ')}</div>
      )}
    </div>
  );
}

function DesignerPanel({ P }) {
  if (!P?.judges?.length) return null;
  return (
    <div className="de-judge" data-testid="designer-panel">
      <div className="de-sub">
        Panel juri desainer <span className="de-meta">UI {P.ui ?? '–'}/10 · UX {P.ux ?? '–'}/10 · saran, bukan gerbang</span>
      </div>
      {P.judges.map((j) => (
        <div key={j.id} className="de-meta" data-testid={`panel-${j.id}`}>
          <b>Prinsip {j.name}</b>: UI {j.ui?.score ?? '–'} · UX {j.ux?.score ?? '–'}. {j.verdict}
          {j.fixes?.map((f, i) => (
            <div key={i}>
              · {f.criterion} {f.score}: {f.fix}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function Composition({ C }) {
  if (!C?.sections?.length) return null;
  const st = C.stats || {};
  const src = (list) =>
    list.map((x) =>
      x.url ? (
        <a key={x.product} className="tag" href={x.url} target="_blank" rel="noreferrer" title={x.why || x.note || ''}>
          {x.product}
        </a>
      ) : (
        <span key={x.product} className="tag">
          {x.product}
        </span>
      ),
    );
  return (
    <div className="de-composition" data-testid="composition">
      <div className="de-sub">Riset per section dan komponen</div>
      {C.studied?.length > 0 && (
        <div className="de-reason" data-testid="composition-stage1">
          <strong>Tahap 1, produk mirip dipelajari:</strong> {C.studied.map((x) => x.name).join(', ')}
          {C.learned ? `. ${C.learned}` : ''}
        </div>
      )}
      <div className="de-chips" data-testid="composition-stats">
        <span className="tag">{st.sections} section</span>
        <span className="tag">{st.components} komponen</span>
        <span className="tag">{st.variantsPerSection} varian/section</span>
        <span className="tag">{st.products} produk contoh</span>
        <span className="tag ok">
          {st.withSources}/{st.decisions} keputusan bersumber
        </span>
      </div>
      <ol className="de-comp-list">
        {C.sections.map((s) => (
          <li key={s.key} data-testid={`comp-${s.key}`}>
            <div>
              <strong>{s.kind}</strong> <span className="de-meta">{s.key}</span> → <strong>{s.label || s.variant}</strong>{' '}
              <span className="de-meta">
                ({s.researched}/{s.considered} varian berbukti{s.by === 'model' ? ', dipilih model' : ''})
              </span>
            </div>
            <div className="de-reason">{s.why}</div>
            {s.sources?.length > 0 && <div className="de-chips">{src(s.sources)}</div>}
            {s.components?.map((c) => (
              <div key={c.kind} className="de-comp-sub">
                <span className="de-meta">{c.kind}</span> → {c.variant}
                {c.why ? <span className="de-meta"> · {c.why}</span> : null} {c.sources?.length > 0 && src(c.sources)}
              </div>
            ))}
          </li>
        ))}
      </ol>
    </div>
  );
}

function Research({ R, pinned, busy, onChoose, onPin }) {
  if (!R) return null;
  const c = R.cost || {};
  return (
    <div className="de-research" data-testid="research-panel">
      {R.cls && (
        <div className="de-chips">
          <span className="tag">{R.cls.productType}</span>
          <span className="tag">layar {R.cls.screenType}</span>
          <span className="tag">{R.cls.audience}</span>
          {R.cached && <span className="tag">dari cache</span>}
        </div>
      )}
      <ol className="de-steps" data-testid="research-steps">
        {R.steps.slice(-8).map((s, i) => (
          <li key={i}>
            <span className="de-meta">{Math.round(s.ms / 1000)}s</span> {s.text}
          </li>
        ))}
      </ol>
      {R.status === 'gagal' && <div className="de-check error">{R.error}</div>}
      {R.pool && (
        <div className="de-chips" data-testid="research-pool" title={Object.entries(R.pool.byStrategy || {}).map(([k, v]) => `${k}: ${v}`).join(' · ')}>
          <span className="tag">{R.pool.found} ditemukan</span>
          {R.pool.rejected ? <span className="tag muted">{R.pool.rejected} ditolak (template/artikel)</span> : null}
          <span className="tag">{R.pool.captured} tertangkap</span>
          <span className="tag ok">{R.pool.passed} lolos mutu</span>
        </div>
      )}
      {R.chosen && (
        <div className="de-chosen" data-testid="research-chosen">
          <strong>Dipilih:</strong> {R.chosen.text}
          {(() => {
            const L = R.candidates.find((x) => x.refId && x.refId === R.chosen.roles?.layout);
            return L?.structureText ? (
              <div className="de-structure" data-testid="research-structure">
                <strong>Struktur acuan ({L.name}, {L.structureSource === 'vision' ? 'dibaca dari screenshot' : 'diukur dari DOM'}):</strong> {L.structureText}
              </div>
            ) : null;
          })()}
        </div>
      )}
      <div className="de-cands">
        {R.candidates.map((x, i) => {
          const chosen = x.roles?.length > 0;
          const isPinned = x.refId && pinned.includes(x.refId);
          return (
            <div key={x.url} className={`de-cand ${chosen ? 'on' : ''} ${x.status !== 'ok' ? 'off' : ''}`} data-testid={`cand-${i}`}>
              {x.refId ? (
                <a className="de-thumb sm" href={`/api/design/ref-file/${x.refId}/full.png`} target="_blank" rel="noreferrer" title="Buka screenshot penuh">
                  <img src={`/api/design/ref-file/${x.refId}/${x.thumb || 'view.jpg'}`} alt={`Screenshot ${x.name}`} loading="lazy" />
                </a>
              ) : (
                <div className="de-thumb sm empty" />
              )}
              <div className="de-ref-body">
                <div className="de-ref-head">
                  <strong>{x.name}</strong>
                  {x.status === 'ok' ? (
                    <span className="de-score-sm" title={`model ${x.llmTotal ?? '—'} · terukur ${x.heur}`} data-testid={`cand-score-${i}`}>
                      {x.total}
                    </span>
                  ) : (
                    <span className="de-meta">{STATUS_LABEL[x.status] || x.status}</span>
                  )}
                </div>
                <div className="de-meta">
                  {host(x.url)} · {x.source}
                </div>
                {(x.ui || x.kind) && (
                  <div className="de-chips">
                    {x.ui && (
                      <span className={`tag ${x.ui === 'app' ? 'ok' : 'muted'}`} data-testid={`cand-ui-${i}`} title={x.uiBy === 'model' ? 'dinilai model dari screenshot' : 'dari pengukuran halaman'}>
                        {x.ui === 'app' ? (x.uiWhere === 'image' ? 'UI aplikasi · screenshot' : 'UI aplikasi · halaman langsung') : x.ui === 'none' ? 'tanpa layar aplikasi' : 'pemasaran'}
                      </span>
                    )}
                    {x.kind && (
                      <span className="tag" data-testid={`cand-kind-${i}`}>
                        {KIND_LABEL[x.kind] || x.kind}
                      </span>
                    )}
                    {x.adjust ? <span className="tag">{x.adjust > 0 ? '+' : ''}{x.adjust}</span> : null}
                  </div>
                )}
                {x.roles?.length > 0 && (
                  <div className="de-chips">
                    {x.roles.map((r) => (
                      <span key={r} className="tag accent">
                        {ROLE_LABEL[r]}
                      </span>
                    ))}
                  </div>
                )}
                <div className="de-reason">{x.status === 'ok' ? x.reason : x.note || x.why}</div>
                {x.status === 'ok' && (
                  <div className="row gap wrap">
                    {Object.keys(ROLE_LABEL).map((r) => (
                      <button key={r} className="chip xs" disabled={busy || x.roles?.includes(r)} onClick={() => onChoose(r, x.refId)} data-testid={`choose-${r}-${i}`}>
                        {ROLE_LABEL[r]}
                      </button>
                    ))}
                    <button className={`chip xs ${isPinned ? 'on' : ''}`} disabled={busy} onClick={() => onPin(x.refId, !isPinned)} title="Sematkan: selalu dipakai" data-testid={`pin-${i}`}>
                      <Icon name={isPinned ? 'pin-off' : 'pin'} size={11} /> {isPinned ? 'Lepas' : 'Sematkan'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {R.status !== 'berjalan' && (
        <div className="de-meta" data-testid="research-cost">
          {Math.round((R.ms || 0) / 1000)} dtk · {c.calls || 0} panggilan model · {c.searches || 0} pencarian web · ≈ ${(c.usd || 0).toFixed(2)}
        </div>
      )}
    </div>
  );
}

function RefCard({ r, on, onToggle, onRemove, pinned, onPin }) {
  const m = r.metrics || {};
  const chips = [
    m.type?.body && `body ${m.type.body}`,
    m.type?.display && `display ${Math.round(m.type.display)}`,
    m.spacing && `grid ${m.spacing.grid8 >= 75 ? 8 : 4}px`,
    m.layout?.contentWidth && `konten ${Math.round(m.layout.contentWidth)}`,
    m.button?.height && `tombol ${m.button.height}${m.button.pill ? ' pill' : ''}`,
  ].filter(Boolean);
  const sw = [m.color?.bg, m.color?.text, m.color?.muted, m.color?.border, m.color?.accent].filter(Boolean);
  return (
    <div className={`de-ref ${on ? 'on' : ''}`} data-testid={`ref-${r.id}`}>
      <a className="de-thumb" href={`/api/design/ref-file/${r.id}/full.png`} target="_blank" rel="noreferrer" title="Buka screenshot penuh">
        <img src={`/api/design/ref-file/${r.id}/view.jpg`} alt={`Screenshot ${r.name}`} loading="lazy" />
      </a>
      <div className="de-ref-body">
        <div className="de-ref-head">
          <label className="check">
            <input type="checkbox" checked={on} onChange={onToggle} /> <strong>{r.name}</strong>
          </label>
          <button className={`iconbtn ${pinned ? 'on' : ''}`} title={pinned ? 'Lepas sematan' : 'Sematkan: selalu dipakai riset otomatis'} aria-label={`Sematkan ${r.name}`} onClick={onPin} data-testid={`refpin-${r.id}`}>
            <Icon name={pinned ? 'pin-off' : 'pin'} size={13} />
          </button>
          <button className="iconbtn" title="Hapus referensi" aria-label={`Hapus ${r.name}`} onClick={onRemove}>
            <Icon name="trash-2" size={13} />
          </button>
        </div>
        <div className="de-meta">
          {host(r.url)}
          {r.mobile ? ' · mobile' : ''} · {m.type?.headingFamily || '?'}
          {r.auto ? ' · riset' : ''}
        </div>
        <div className="de-swatches">
          {sw.map((c, i) => (
            <span key={i} className="de-sw" style={{ background: c }} title={c} />
          ))}
        </div>
        <div className="de-chips">
          {chips.map((c) => (
            <span key={c} className="tag">
              {c}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function SpecView({ spec, onApply }) {
  const theme = spec.theme === 'dark' ? 'dark' : 'light';
  const tok = spec.color.tokens;
  const b = spec.components.button;
  return (
    <div className="de-spec" data-testid="spec">
      {spec.look && (
        <div className="de-look" data-testid="spec-look">
          <div className="de-sub">Look (pustaka selera{spec.look.by === 'model' ? ', dipilih art director model' : spec.look.by === 'pemilik' ? ', dipilih pemilik' : ''})</div>
          <div className="de-look-row">
            <span className="de-look-sample" style={{ fontFamily: `"${spec.look.pair.display}", serif`, fontWeight: spec.look.pair.displayWeight, letterSpacing: `${spec.look.pair.track}em` }}>
              Aa
            </span>
            <span className="de-look-swatches">
              {[spec.look.world.accent, ...(spec.look.world.roles || []).map((r) => r.hex)].map((h) => (
                <span key={h} className="de-swatch" style={{ background: h }} title={h} />
              ))}
            </span>
          </div>
          <div className="de-meta">
            {spec.look.pair.name} · {spec.look.world.name} ({spec.look.world.theme})
          </div>
          {spec.look.reason && <div className="de-reason">{spec.look.reason}</div>}
        </div>
      )}
      <div className="de-sub">Tipografi</div>
      <div className="de-type">
        {spec.type.scale.map((s) => (
          <div key={s.role} className="de-type-row">
            <span className="de-type-sample" style={{ fontFamily: `"${spec.fonts.heading}", system-ui`, fontSize: Math.min(s.size, 34), fontWeight: s.weight }}>
              Ag
            </span>
            <span className="de-type-meta">
              <strong>{s.role}</strong> {s.size}/{Math.round(s.size * s.lineHeight)} · {s.weight}
              {s.letterSpacing ? ` · ${s.letterSpacing}` : ''}
            </span>
          </div>
        ))}
        <div className="de-meta">
          {spec.fonts.heading} + {spec.fonts.body}
          {spec.fonts.mono ? ` + ${spec.fonts.mono}` : ''} · terukur: {spec.fonts.measured.heading}
        </div>
      </div>
      <div className="de-sub">Spasi · grid {spec.spacing.base}px</div>
      <div className="de-space">
        {spec.spacing.scale.map((v) => (
          <span key={v} className="de-space-item" title={`${v}px`}>
            <span className="de-space-bar" style={{ width: Math.min(v, 120) }} />
            <span className="de-type-meta">{v}</span>
          </span>
        ))}
      </div>
      <div className="de-meta">
        Padding section {spec.spacing.sectionPad} · lebar konten {spec.layout.contentWidth}
        {spec.layout.gridColumns.length ? ` · grid ${spec.layout.gridColumns.join('/')} kolom` : ''}
      </div>
      <div className="de-sub">Warna ({theme === 'dark' ? 'gelap' : 'terang'})</div>
      <div className="de-colors">
        {Object.entries(tok).map(([k, v]) => (
          <div key={k} className="de-color" title={`${v.light}  ·  gelap: ${v.dark}`}>
            <span className="de-sw lg" style={{ background: v[theme] }} />
            <span>{k}</span>
          </div>
        ))}
      </div>
      <div className="de-meta">Aksen maksimal {spec.color.accentShareMax}% area layar</div>
      <div className="de-sub">Komponen</div>
      <div className="de-comp" style={{ background: tok.bg[theme], color: tok.text[theme], fontFamily: `"${spec.fonts.body}", system-ui` }}>
        <span className="de-btn" style={{ height: b.height, borderRadius: b.radius, padding: `0 ${b.padX}px`, fontSize: b.size, fontWeight: b.weight, background: b.style === 'accent' ? tok.accent[theme] : tok.text[theme], color: b.style === 'accent' ? tok['accent-text'][theme] : tok.bg[theme] }}>
          Tombol utama
        </span>
        <span className="de-btn" style={{ height: b.height, borderRadius: b.radius, padding: `0 ${b.padX}px`, fontSize: b.size, fontWeight: b.weight, color: tok.text[theme], boxShadow: `inset 0 0 0 1px ${tok.border[theme]}` }}>
          Sekunder
        </span>
        <div className="de-card" style={{ borderRadius: spec.radius.md, border: `1px solid ${tok.border[theme]}`, background: tok.raised[theme], boxShadow: spec.components.card.shadow === 'soft' ? '0 1px 2px rgba(0,0,0,.06)' : 'none' }}>
          <div style={{ fontSize: 12, color: tok.muted[theme] }}>Kartu · radius {spec.radius.md}</div>
          <div style={{ fontSize: 18, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>1.284</div>
        </div>
      </div>
      <div className="de-meta">
        Tombol {b.height}px, radius {b.radius >= 999 ? 'pill' : b.radius}, primer {b.style === 'accent' ? 'aksen' : 'gelap'} · radius {spec.radius.sm}/{spec.radius.md}/{spec.radius.lg} · input {spec.components.input.height}px
      </div>
      <button className="ghost" onClick={onApply} data-testid="apply-tokens">
        <Icon name="paintbrush" size={14} /> Terapkan token ke dokumen
      </button>
    </div>
  );
}

function Critique({ report, editor }) {
  const [open, setOpen] = useState(null);
  const failed = report.checks.filter((c) => !c.pass);
  const pick = (ids) => {
    const doc = editor.client.doc;
    const s = JSON.stringify(doc);
    const real = [...new Set(ids.map((id) => id.split('/')[0]))].filter((id) => s.includes(`"id":"${id}"`));
    if (!real.length) return;
    editor.select(real);
    editor.zoomToSelection();
  };
  return (
    <div className="de-crit" data-testid="critique">
      <div className="de-score">
        <span className={`de-score-num ${report.pass ? 'pass' : 'fail'}`} data-testid="score">
          {report.score}
        </span>
        <div className="grow">
          <div className={`de-pill ${report.pass ? 'ok' : 'bad'}`}>{report.pass ? 'Lulus' : 'Belum lulus'}</div>
          <div className="de-meta">
            {report.name} · putaran {report.round} · {report.errors} error · {report.warnings} warning
          </div>
        </div>
        {report.history?.length > 1 && (
          <div className="de-hist" title="Skor per putaran">
            {report.history.map((h, i) => (
              <span key={i} className={h.pass ? 'pass' : ''} style={{ height: 4 + (h.score / 100) * 24 }} title={`${h.source === 'ai' ? 'Claude' : 'Server'} putaran ${h.round}: ${h.score}`} />
            ))}
          </div>
        )}
      </div>
      {report.taste && (
        <div className={`de-judge ${report.taste.pass ? 'ok' : 'bad'}`} data-testid="judge">
          <div className="de-sub">
            Juri visual <span className="de-meta">selera {report.taste.score}/100{report.taste.heuristic ? ' (perkiraan tanpa model)' : ''} · aturan {report.score}/100</span>
          </div>
          {report.taste.samples?.length > 1 && <div className="de-meta" data-testid="judge-spread">median {report.taste.samples.length} sampel ({report.taste.samples.join(' · ')}), sebaran {report.taste.spread}{report.taste.cached ? ' · dari cache (render sama)' : ''}</div>}
          {report.taste.criteria && (
            <div className="de-crit-grid" data-testid="judge-criteria">
              {Object.entries(report.taste.criteria).map(([k, v]) => (
                <span key={k} className={v >= 8 ? 'ok' : v < 6 ? 'bad' : ''}>
                  {CRIT_LABEL[k] || k} <b>{v}</b>
                </span>
              ))}
            </div>
          )}
          {report.taste.verdict && <div>{report.taste.verdict}</div>}
          {report.taste.attractive && <div className="de-meta">Yang sudah bagus: {report.taste.attractive}</div>}
          {report.taste.missing?.length > 0 && <div className="de-meta">Yang kurang: {report.taste.missing.join('; ')}</div>}
          {report.taste.moves?.length > 0 && (
            <ul className="de-moves">
              {report.taste.moves.map((m, i) => (
                <li key={i} className={m.done ? 'ok' : 'bad'}>
                  <Icon name={m.done ? 'check' : 'x'} size={11} /> {m.move}
                </li>
              ))}
            </ul>
          )}
          {report.taste.sections?.map((x, i) => (
            <div key={i} className="de-meta">
              <b>{x.section}</b>: {x.problem} {x.fix && `→ ${x.fix}`}
            </div>
          ))}
        </div>
      )}
      <DesignerPanel P={report.designerPanel} />
      {report.compare?.length > 0 && (
        <table className="de-compare">
          <thead>
            <tr>
              <th>Ukuran</th>
              <th>Desain</th>
              <th>Spek</th>
            </tr>
          </thead>
          <tbody>
            {report.compare.map((c) => {
              const off = c.ours != null && c.ref != null && (c.max ? c.ours > c.ref : Math.abs(c.ours - c.ref) / Math.max(1, Math.abs(c.ref)) > 0.15);
              return (
                <tr key={c.metric} className={off ? 'off' : ''}>
                  <td>{c.metric}</td>
                  <td>
                    {c.ours ?? '—'}
                    {c.ours != null ? c.unit || '' : ''}
                  </td>
                  <td>
                    {c.ref}
                    {c.unit || ''}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {GROUPS.map((g) => {
        const cs = report.checks.filter((c) => c.group === g);
        if (!cs.length) return null;
        const bad = cs.filter((c) => !c.pass).length;
        return (
          <div key={g} className="de-group">
            <div className="de-sub">
              {g} <span className="de-meta">{bad ? `${bad} gagal` : 'semua lulus'}</span>
            </div>
            {cs.map((c) => (
              <div key={c.id} className={`de-check ${c.pass ? 'ok' : c.severity}`} data-testid={`check-${c.id}`}>
                <button className="de-check-head" onClick={() => setOpen(open === c.id ? null : c.id)} aria-expanded={open === c.id}>
                  <Icon name={c.pass ? 'check' : c.severity === 'error' ? 'circle-x' : 'triangle-alert'} size={13} />
                  <span>{c.label}</span>
                </button>
                {(open === c.id || (!c.pass && failed.length <= 6)) && (
                  <div className="de-check-body">
                    <div>{c.detail}</div>
                    {!c.pass && c.fix && <div className="de-meta">Perbaikan: {c.fix}</div>}
                    {c.nodes?.length > 0 && (
                      <button className="linkbtn" onClick={() => pick(c.nodes)}>
                        Pilih {c.nodes.length} node di kanvas
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

const CRIT_LABEL = { first_impression: 'Kesan pertama', imagery: 'Imagery', color: 'Warna', section_variety: 'Variasi', show_dont_tell: 'Tunjukkan', completeness: 'Kelengkapan', typography: 'Tipografi', polish: 'Polish' };

function Taste({ items, screenId, screens, work, run }) {
  const [note, setNote] = useState('');
  const name = screens.find((s) => s.id === screenId)?.name || '';
  const add = (verdict) =>
    run('Menyimpan selera…', async () => {
      await api('/api/design/taste', { body: { verdict, note, frameId: screenId } });
      setNote('');
    });
  return (
    <section className="de-section" data-testid="taste">
      <div className="de-title">
        <Icon name="heart" size={14} /> Selera pemilik
      </div>
      <p className="de-help">Suka/tidak suka dengan catatan. Dipakai saat memilih referensi, menyusun spesifikasi, dan oleh juri visual.</p>
      <textarea className="de-input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder={`Catatan untuk ${name || 'layar terpilih'}: apa yang disukai/tidak`} aria-label="Catatan selera" data-testid="taste-note" />
      <div className="row gap">
        <button className="ghost sm" disabled={!!work || !screenId || !note.trim()} onClick={() => add('like')} data-testid="taste-like">
          <Icon name="thumbs-up" size={13} /> Suka
        </button>
        <button className="ghost sm" disabled={!!work || !screenId || !note.trim()} onClick={() => add('dislike')} data-testid="taste-dislike">
          <Icon name="thumbs-down" size={13} /> Tidak suka
        </button>
      </div>
      {items.map((t) => (
        <div key={t.id} className={`de-taste ${t.verdict}`} data-testid="taste-item">
          {t.images?.[0] && <img src={`/api/design/taste-file/${t.images[0]}`} alt="" loading="lazy" />}
          <div className="grow">
            <div>
              <b>{t.verdict === 'like' ? 'Suka' : 'Tidak suka'}</b> · {t.title || t.kind}
            </div>
            <div className="de-meta">{t.note}</div>
          </div>
          <button className="linkbtn" onClick={() => run('Menghapus…', () => api(`/api/design/taste/${t.id}`, { method: 'DELETE' }))} aria-label="Hapus selera" data-testid="taste-remove">
            <Icon name="x" size={12} />
          </button>
        </div>
      ))}
    </section>
  );
}

export function DesignEngine({ state, busy, toast, editor, client, activity, onOpenChat }) {
  const ui = useEditor(editor);
  const [ds, setDs] = useState(null);
  const [url, setUrl] = useState('');
  const [mobile, setMobile] = useState(false);
  const [status, setStatus] = useState('');
  const [work, setWork] = useState(null);
  const [brief, setBrief] = useState('');
  const [rounds, setRounds] = useState(3);
  const [model, setModel] = useState(state.defaultModel);
  const [target, setTarget] = useState('');
  const [explore, setExplore] = useState(false);
  const [fresh, setFresh] = useState(false);
  const [continueId, setContinueId] = useState('');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    api('/api/design').then(setDs).catch(() => {});
    return client.onEvent((evt) => {
      if (evt.type === 'design') setDs(evt.state);
      if (evt.type === 'design-status') setStatus(evt.text);
      if (evt.type === '__state') api('/api/design').then(setDs).catch(() => {});
    });
  }, []);

  const screens = useMemo(() => (ui.doc?.children || []).filter((t) => t.type === 'frame' && t.role !== 'reference' && !t.reusable && !((t.children || []).length && t.children.every((c) => c.reusable))), [ui.doc]);
  const selTop = ui.selection.length ? screens.find((s) => s.id === ui.selection[0] || JSON.stringify(s).includes(`"id":"${ui.selection[0]}"`)) : null;
  const screenId = (target && screens.some((s) => s.id === target) ? target : '') || selTop?.id || screens[screens.length - 1]?.id || '';
  const report = ds?.critiques?.[screenId];

  const run = async (label, fn) => {
    setWork(label);
    try {
      return await fn();
    } catch (e) {
      toast(e.message);
    } finally {
      setWork(null);
      setStatus('');
    }
  };
  const addRef = (u) =>
    run('Menangkap referensi…', async () => {
      await api('/api/design/refs', { body: { url: u, mobile } });
      setUrl('');
    });
  if (!ds) return <div className="pad muted">Memuat design engine…</div>;
  const settings = ds.settings;
  const setSettings = (patch) => api('/api/design/settings', { body: patch }).catch((e) => toast(e.message));
  const selected = new Set(ds.selected);

  return (
    <div className="de" data-testid="design-engine">
      <section className="de-section">
        <div className="de-title">
          <span className="de-step">0</span> Brief + riset otomatis
        </div>
        <textarea className="de-input" rows={4} value={brief} onChange={(e) => setBrief(e.target.value)} placeholder="Brief: produk, pengguna, layar yang dibutuhkan, batasan." aria-label="Brief untuk design engine" data-testid="engine-brief" />
        <div className="de-field">
          <span>Riset</span>
          <Segmented
            testid="research-mode"
            value={settings.research || 'auto'}
            onChange={(v) => setSettings({ research: v })}
            options={[
              { value: 'auto', label: 'Otomatis', title: 'Cari UI nyata yang sudah rilis untuk brief ini, nilai, pilih 1–3 referensi' },
              { value: 'off', label: 'Lewati', title: 'Pakai referensi sendiri di langkah 1' },
            ]}
          />
        </div>
        {(settings.research || 'auto') === 'auto' ? (
          <>
            <p className="de-help">Sebelum mendesain, engine mencari UI nyata sekategori (galeri situs yang sudah rilis + situs produk sejenis lewat pencarian web), menangkap dan mengukurnya, lalu memilih referensi terbaik per peran. Referensi yang disematkan selalu ikut. Hasil disimpan per kategori.</p>
            <div className="row gap">
              <button className="ghost" disabled={!!work || busy || !!ds.busy || !brief.trim()} onClick={() => run('Riset…', () => api('/api/design/research', { body: { brief } }))} data-testid="research-run">
                <Icon name="search" size={14} /> Riset dari brief
              </button>
              {ds.research && (
                <button className="linkbtn" disabled={!!work || busy || !!ds.busy || !brief.trim()} onClick={() => run('Riset ulang…', () => api('/api/design/research', { body: { brief, force: true } }))}>
                  riset ulang (abaikan cache)
                </button>
              )}
            </div>
            <Designers D={ds.designers} />
            <Composition C={ds.composition} />
            <Research R={ds.research} pinned={ds.pinned || []} busy={!!work || busy || !!ds.busy} onChoose={(role, id) => api('/api/design/research/choose', { body: { role, id } }).catch((e) => toast(e.message))} onPin={(id, on) => api('/api/design/pin', { body: { id, on } }).catch((e) => toast(e.message))} />
          </>
        ) : (
          <p className="de-help">Riset dilewati: generate memakai referensi yang kamu centang di langkah 1.</p>
        )}
      </section>

      <section className="de-section">
        <div className="de-title">
          <span className="de-step">1</span> Referensi
        </div>
        <p className="de-help">Tangkap halaman publik (robots.txt dihormati, tanpa login). Engine mengukur tipografi, warna, spasi, dan komponen dari style yang benar-benar dirender.</p>
        <form
          className="row gap"
          onSubmit={(e) => {
            e.preventDefault();
            if (url.trim()) addRef(url.trim());
          }}
        >
          <input className="grow de-input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://linear.app" aria-label="URL referensi" data-testid="ref-url" />
          <button className="primary sm" disabled={!!work || !url.trim()} data-testid="ref-add">
            Tangkap
          </button>
        </form>
        <div className="row gap wrap">
          <label className="check">
            <input type="checkbox" checked={mobile} onChange={(e) => setMobile(e.target.checked)} /> Mobile (390px)
          </label>
          {QUICK.filter((q) => !ds.refs.some((r) => r.url === q)).map((q) => (
            <button key={q} className="chip" disabled={!!work} onClick={() => addRef(q)}>
              + {host(q)}
            </button>
          ))}
        </div>
        {(work || ds.busy) && (
          <div className="de-status" role="status">
            <Icon name="loader" size={13} /> {status || work || ds.busy}
          </div>
        )}
        <div className="de-board" data-testid="ref-board">
          {ds.refs.length === 0 && <div className="de-empty">Belum ada referensi. Mulai dari 2–3 produk yang kualitasnya ingin ditiru.</div>}
          {ds.refs.map((r) => (
            <RefCard
              key={r.id}
              r={r}
              on={selected.has(r.id)}
              onToggle={() => api('/api/design/select', { body: { ids: selected.has(r.id) ? ds.selected.filter((x) => x !== r.id) : [...ds.selected, r.id] } })}
              onRemove={() => api(`/api/design/refs/${encodeURIComponent(r.id)}`, { method: 'DELETE' })}
              pinned={(ds.pinned || []).includes(r.id)}
              onPin={() => api('/api/design/pin', { body: { id: r.id, on: !(ds.pinned || []).includes(r.id) } })}
            />
          ))}
        </div>
      </section>

      <section className="de-section">
        <div className="de-title">
          <span className="de-step">2</span> Spesifikasi
        </div>
        <div className="de-field">
          <span>Jenis layar</span>
          <Segmented value={settings.surface} onChange={(v) => setSettings({ surface: v })} options={[{ value: 'landing', label: 'Landing' }, { value: 'dashboard', label: 'Dashboard' }, { value: 'app', label: 'Aplikasi' }]} />
        </div>
        <div className="de-field">
          <span>Mode</span>
          <Segmented
            testid="engine-mode"
            value={settings.mode || 'inspire'}
            onChange={(v) => setSettings({ mode: v })}
            options={[
              { value: 'inspire', label: 'Terinspirasi', title: 'Ambil kualitas terukur referensi (tipe, spasi, warna), layout sendiri' },
              { value: 'clone', label: 'Tiru layout', title: 'Buat ulang layout referensi utama section demi section, dengan isi dan brand sendiri' },
            ]}
          />
        </div>
        <div className="de-field">
          <span>Tema</span>
          <Segmented value={settings.theme} onChange={(v) => setSettings({ theme: v })} options={[{ value: 'auto', label: 'Ikut ref' }, { value: 'light', label: 'Terang' }, { value: 'dark', label: 'Gelap' }]} />
        </div>
        <div className="de-field">
          <span>Font brand</span>
          <input
            type="text"
            placeholder={ds.briefBrand?.heading ? `${ds.briefBrand.heading} (dari brief)` : 'dari look / referensi'}
            defaultValue={settings.brand?.heading || ''}
            key={settings.brand?.heading || ''}
            onBlur={(e) => setSettings({ brand: { heading: e.target.value.trim(), body: e.target.value.trim() } })}
            aria-label="Font brand (mengikat)"
            data-testid="brand-font"
          />
          <input
            type="text"
            placeholder={ds.briefBrand?.mono ? `${ds.briefBrand.mono} (dari brief)` : 'mono (opsional)'}
            defaultValue={settings.brand?.mono || ''}
            key={'m' + (settings.brand?.mono || '')}
            onBlur={(e) => setSettings({ brand: { mono: e.target.value.trim() } })}
            aria-label="Font mono brand"
            data-testid="brand-mono"
          />
        </div>
        <div className="de-field">
          <span>Aksen brand</span>
          <input type="color" value={settings.brand?.accent || '#5b5bd6'} onChange={(e) => setSettings({ brand: { accent: e.target.value } })} aria-label="Warna aksen brand" />
          {settings.brand?.accent ? (
            <button className="linkbtn" onClick={() => setSettings({ brand: { accent: '' } })}>
              pakai aksen referensi
            </button>
          ) : (
            <span className="de-meta">dari referensi utama</span>
          )}
        </div>
        <button className="primary" disabled={!!work || !ds.selected.length} onClick={() => run('Mengekstrak…', () => api('/api/design/spec', { body: {} }))} data-testid="spec-build">
          <Icon name="ruler" size={14} /> Ekstrak spesifikasi dari {ds.selected.length} referensi
        </button>
        {ds.spec && (
          <SpecView
            spec={ds.spec}
            onApply={() =>
              run('Menerapkan…', async () => {
                const r = await api('/api/design/apply-tokens', { body: {} });
                toast(`${r.count} token ditambahkan ke dokumen (bisa di-undo).`);
              })
            }
          />
        )}
      </section>

      <section className="de-section">
        <div className="de-title">
          <span className="de-step">3</span> Generate + kritik otomatis
        </div>
        <div className="row gap">
          <select value={rounds} onChange={(e) => setRounds(Number(e.target.value))} aria-label="Putaran kritik maksimal">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <option key={n} value={n}>
                maks {n} putaran
              </option>
            ))}
          </select>
          <select value={model} onChange={(e) => setModel(e.target.value)} aria-label="Model">
            {state.models.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </div>
        <label className="de-check-row">
          <input type="checkbox" checked={fresh} onChange={(e) => setFresh(e.target.checked)} data-testid="engine-fresh" /> Mulai dari kanvas kosong (layout dan percakapan lama tidak dipakai)
        </label>
        <label className="de-check-row">
          Lanjutkan layar
          <select value={fresh ? '' : continueId} disabled={fresh} onChange={(e) => setContinueId(e.target.value)} data-testid="engine-continue" aria-label="Lanjutkan layar">
            <option value="">— layar baru / bebas —</option>
            {screens.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name || t.id}
              </option>
            ))}
          </select>
        </label>
        <textarea
          className="de-notes"
          rows={3}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Catatan pemilik untuk run ini (opsional), mis. modul fokus gelap bercahaya, run berjalan di atas lipatan…"
          aria-label="Catatan pemilik"
          data-testid="engine-notes"
        />
        <div className={`de-meta ${notes.length > NOTES_MAX ? 'de-warn' : ''}`} data-testid="engine-notes-count">
          {notes.length.toLocaleString('id-ID')} / {NOTES_MAX.toLocaleString('id-ID')} karakter
          {notes.length > NOTES_MAX ? ` — ${(notes.length - NOTES_MAX).toLocaleString('id-ID')} karakter terakhir tidak akan ikut; pindahkan yang penting ke awal atau ke brief` : ''}
        </div>
        <label className="de-check-row">
          <input type="checkbox" checked={explore} onChange={(e) => setExplore(e.target.checked)} data-testid="engine-explore" /> Jelajahi 3 arah layar pertama dulu, juri memilih pemenang
        </label>
        <button
          className="primary"
          disabled={busy || !!ds.busy || (!ds.spec && (settings.research || 'auto') !== 'auto') || !brief.trim()}
          data-testid="engine-run"
          onClick={() =>
            run('Mengirim…', async () => {
              await api('/api/chat', { body: { text: brief, engine: { maxRounds: rounds, explore, fresh, continueId: fresh || explore ? undefined : continueId || undefined, notes: notes.trim() || undefined }, model, effort: 'high', preset: 'auto' } });
            })
          }
        >
          <Icon name="sparkles" size={14} /> Generate dengan design engine
        </button>
        {(settings.research || 'auto') === 'auto' ? <div className="de-meta">Riset otomatis berjalan dulu bila brief ini belum diriset.</div> : !ds.spec && <div className="de-meta">Ekstrak spesifikasi dulu.</div>}
        {busy && (
          <div className="de-status" role="status" data-testid="engine-activity">
            <Icon name="loader" size={13} /> <span className="grow">{activity || 'AI sedang bekerja…'}</span>
            <button className="linkbtn" onClick={onOpenChat}>
              Lihat di Chat
            </button>
          </div>
        )}
      </section>

      {ds.directions?.items?.length > 0 && (
        <section className="de-section" data-testid="directions">
          <div className="de-title">
            <Icon name="git-branch" size={14} /> Arah layar pertama
          </div>
          <p className="de-help">Tiga arah dibangun di kanvas dan dinilai juri selera (median 3 sampel). Pemenang dilanjutkan menjadi halaman penuh; arah lain tidak ikut dikritik.</p>
          <Directions items={ds.directions.items} winner={ds.directions.winner} />
          {ds.directions.items.map((d) => d.verdict && <div key={d.letter} className="de-meta"><b>{d.letter}</b>: {d.verdict}</div>)}
        </section>
      )}

      <Taste items={ds.taste || []} screenId={screenId} screens={screens} work={work} run={run} />

      <section className="de-section">
        <div className="de-title">
          <span className="de-step">4</span> Hasil kritik
        </div>
        <div className="row gap">
          <select className="grow" value={screenId} onChange={(e) => setTarget(e.target.value)} aria-label="Layar yang dikritik" data-testid="critique-target">
            {screens.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name || s.id}
              </option>
            ))}
          </select>
          <button className="ghost sm" disabled={!!work || !screenId} onClick={() => run('Mengkritik…', () => api('/api/design/critique', { body: { topId: screenId } }))} data-testid="critique-run">
            Kritik
          </button>
          <button className="ghost sm" disabled={!!work || !screenId} onClick={() => run('Juri visual menilai…', () => api('/api/design/critique', { body: { topId: screenId, judge: true } }))} data-testid="critique-judge" title="Kritik aturan + juri visual (Claude vision menilai selera dibanding referensi)">
            + Juri
          </button>
        </div>
        {report ? <Critique report={report} editor={editor} /> : <div className="de-empty">Belum ada hasil kritik untuk layar ini.</div>}
        {ds.runs?.length > 0 && (
          <div className="de-runs">
            <div className="de-sub">Run terakhir</div>
            {ds.runs
              .slice()
              .reverse()
              .slice(0, 4)
              .map((r, i) => (
                <div key={i} className="de-meta">
                  {new Date(r.at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} · {runSummary(r)}
                </div>
              ))}
          </div>
        )}
      </section>
    </div>
  );
}
