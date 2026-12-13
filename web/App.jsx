import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { makeCtx, renderTop, fontLinks, iconSvg } from '@shared/render.js';
import { findNode, walk, expandRef, components, topLevelOf } from '@shared/doc.js';

// ---------------- api ----------------
async function api(path, opts = {}) {
  const res = await fetch(path, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

const Icon = ({ name, size = 16 }) => <span className="ic" dangerouslySetInnerHTML={{ __html: iconSvg(name, size, 'currentColor', 1.75) }} />;

// ---------------- chat reducer ----------------
function chatReducer(items, evt) {
  if (evt.type === 'reset') return [];
  const last = items[items.length - 1];
  switch (evt.type) {
    case 'user':
      return [...items, { kind: 'user', text: evt.text }];
    case 'text_delta':
      if (last && last.kind === 'assistant') return [...items.slice(0, -1), { ...last, text: last.text + evt.text }];
      return [...items, { kind: 'assistant', text: evt.text.replace(/^\n+/, '') }];
    case 'thinking_start':
      return [...items, { kind: 'thinking', text: '' }];
    case 'thinking_delta':
      if (last && last.kind === 'thinking') return [...items.slice(0, -1), { ...last, text: last.text + evt.text }];
      return [...items, { kind: 'thinking', text: evt.text }];
    case 'tool_start':
      if (items.some((i) => i.toolId === evt.toolId)) return items;
      return [...items, { kind: 'tool', toolId: evt.toolId, title: evt.title, status: 'writing' }];
    case 'tool_run':
      return items.map((i) => (i.toolId === evt.toolId ? { ...i, title: evt.title, code: evt.code, status: 'running' } : i));
    case 'tool_result':
      return items.map((i) =>
        i.toolId === evt.toolId ? { ...i, status: evt.ok ? 'ok' : 'error', error: evt.error, problems: evt.problems, logs: evt.logs, result: evt.result, images: evt.images } : i,
      );
    case 'status':
      return [...items, { kind: 'status', text: evt.text }];
    case 'error':
      return [...items, { kind: 'error', text: evt.text }];
    case 'done':
      return [...items, { kind: 'done' }];
    default:
      return items;
  }
}

function md(text) {
  // tiny, safe markdown: escape, then **bold**, `code`, bullets
  const esc = text.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  return esc
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/^- (.*)$/gm, '<span class="li">• $1</span>');
}

// ---------------- font loading for the canvas ----------------
const loadedFonts = new Set();
function ensureFonts(urls) {
  for (const u of urls) {
    if (loadedFonts.has(u)) continue;
    loadedFonts.add(u);
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = u;
    document.head.appendChild(l);
  }
}


// ---------------- AI cursor (shows where Claude is working) ----------------
const reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function AiCursor({ canvasRef, targetId, title, active, view, doc, follow, setView, setGliding }) {
  const [box, setBox] = useState(null);
  const lastFollowed = useRef(null);
  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !targetId) return;
    const el = c.querySelector(`.world [data-id="${CSS.escape(targetId)}"]`);
    const world = c.querySelector('.world');
    if (!el || !world) return;
    // world coordinates are stable even while the camera transform is animating
    const wr = world.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const wx = (r.left - wr.left) / view.z;
    const wy = (r.top - wr.top) / view.z;
    const ww = r.width / view.z;
    const wh = r.height / view.z;
    const b = { x: view.x + wx * view.z, y: view.y + wy * view.z, w: ww * view.z, h: wh * view.z };
    setBox(b);
    if (follow && active && lastFollowed.current !== targetId) {
      lastFollowed.current = targetId;
      const cw = c.clientWidth;
      const ch = c.clientHeight;
      const pad = 60;
      const visible = b.x < cw - pad && b.x + Math.min(b.w, 240) > pad && b.y < ch - pad && b.y + Math.min(b.h, 160) > pad;
      if (!visible) {
        // put the target's top-left area in view, centred horizontally when it fits
        const nx = b.w < cw - 2 * pad ? (cw - b.w) / 2 - wx * view.z : pad - wx * view.z;
        const ny = b.h < ch - 2 * pad ? (ch - b.h) / 2 - wy * view.z : pad - wy * view.z;
        setGliding(true);
        setView((v) => ({ ...v, x: nx, y: ny }));
        setTimeout(() => setGliding(false), 650);
      }
    }
  }, [targetId, view, doc, follow, active]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!box || !active) return null;
  const cx = box.x + Math.min(box.w * 0.35, 48);
  const cy = box.y + Math.min(box.h * 0.5, 28);
  const tr = reducedMotion ? 'none' : undefined;
  return (
    <div className="ai-layer" aria-hidden="true">
      <div className="ai-highlight" style={{ transform: `translate(${box.x}px, ${box.y}px)`, width: box.w, height: box.h, transition: tr }} />
      <div className="ai-cursor" style={{ transform: `translate(${cx}px, ${cy}px)`, transition: tr }}>
        <svg width="20" height="20" viewBox="0 0 20 20"><path d="M2 2 L17 9 L10 11 L7 18 Z" fill="#d9734a" stroke="white" strokeWidth="1.5" strokeLinejoin="round" /></svg>
        <span className="ai-tag">Claude{title ? ` · ${title}` : ''}</span>
      </div>
    </div>
  );
}

// ---------------- canvas ----------------
const TopNode = React.memo(
  function TopNode({ doc, node }) {
    const html = useMemo(() => {
      const ctx = makeCtx(doc, {});
      const h = renderTop(doc, node, ctx);
      ensureFonts(fontLinks(ctx.fonts));
      return h;
    }, [doc, node]);
    return <div className="top-host" dangerouslySetInnerHTML={{ __html: html }} />;
  },
  (a, b) => a.sig === b.sig,
);

function Canvas({ doc, selected, onSelect, view, setView, onMoveTop, ai, follow }) {
  const [gliding, setGliding] = useState(false);
  const ref = useRef(null);
  const drag = useRef(null);
  const compsKey = useMemo(() => JSON.stringify(Object.values(components(doc))) + JSON.stringify(doc.variables), [doc]);

  const onWheel = useCallback(
    (e) => {
      e.preventDefault();
      const rect = ref.current.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) {
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        setView((v) => {
          const z = Math.min(4, Math.max(0.05, v.z * Math.exp(-e.deltaY * 0.01)));
          return { z, x: mx - ((mx - v.x) * z) / v.z, y: my - ((my - v.y) * z) / v.z };
        });
      } else setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
    },
    [setView],
  );
  useEffect(() => {
    const el = ref.current;
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [onWheel]);

  const onPointerDown = (e) => {
    const label = e.target.closest('[data-top-label]');
    if (label) {
      const id = label.dataset.topLabel;
      const n = doc.children.find((c) => c.id === id);
      drag.current = { kind: 'move', id, sx: e.clientX, sy: e.clientY, ox: n.x || 0, oy: n.y || 0, moved: false };
      onSelect(id);
    } else {
      const hit = e.target.closest('[data-id]');
      drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, moved: false, hit: hit?.dataset.id || null, alt: e.altKey };
    }
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
    if (d.kind === 'pan' && d.moved) setView((v) => ({ ...v, x: d.vx + dx, y: d.vy + dy }));
    if (d.kind === 'move' && d.moved) {
      const el = ref.current.querySelector(`[data-id="${CSS.escape(d.id)}"]`);
      const lab = ref.current.querySelector(`[data-top-label="${CSS.escape(d.id)}"]`);
      const nx = d.ox + dx / view.z;
      const ny = d.oy + dy / view.z;
      if (el) Object.assign(el.style, { left: `${nx}px`, top: `${ny}px` });
      if (lab) Object.assign(lab.style, { left: `${nx}px`, top: `${ny}px` });
      d.nx = nx;
      d.ny = ny;
    }
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === 'pan' && !d.moved) onSelect(d.hit);
    if (d.kind === 'move' && d.moved) onMoveTop(d.id, d.nx, d.ny);
  };

  const sel = selected ? CSS.escape(selected) : null;
  return (
    <div className="canvas" ref={ref} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}>
      <style>{`
        .world [data-id]:hover{outline:${1 / view.z}px solid rgba(47,107,255,.55);outline-offset:-${1 / view.z}px}
        ${sel ? `.world [data-id="${sel}"]{outline:${2 / view.z}px solid #2f6bff !important;outline-offset:-${1 / view.z}px}` : ''}
      `}</style>
      <div className={`world ${gliding && !reducedMotion ? 'gliding' : ''}`} style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})` }}>
        {doc.children.map((n) => (
          <React.Fragment key={n.id}>
            <div
              className={`top-label ${selected === n.id ? 'on' : ''}`}
              data-top-label={n.id}
              style={{ left: n.x || 0, top: n.y || 0, transform: `translateY(-100%) scale(${1 / view.z})` }}
            >
              {n.role === 'reference' ? '📎 ' : ''}
              {n.name || n.id}
            </div>
            <TopNode doc={doc} node={n} sig={JSON.stringify(n) + compsKey} />
          </React.Fragment>
        ))}
      </div>
      <AiCursor canvasRef={ref} targetId={ai.target} title={ai.title} active={ai.active} view={view} doc={doc} follow={follow} setView={setView} setGliding={setGliding} />
      {!doc.children.length && (
        <div className="empty">
          <h2>Kanvas masih kosong</h2>
          <p>Tulis brief di panel kiri, atau tambahkan referensi (screenshot / URL) untuk mode redesign.</p>
        </div>
      )}
    </div>
  );
}

// ---------------- layers + properties ----------------
function nodeLabel(n) {
  if (n.type === 'text') return n.name || n.content.slice(0, 28);
  if (n.type === 'icon') return n.name;
  if (n.type === 'ref') return n.name || `↳ instance`;
  return n.name || n.type;
}
const TYPE_ICON = { frame: 'square-dashed', text: 'type', icon: 'smile', image: 'image', ref: 'component' };

function Layers({ doc, selected, onSelect }) {
  const top = selected ? topLevelOf(doc, selected.split('/')[0]) : null;
  const roots = top ? [top] : doc.children;
  const rows = [];
  walk(roots, (n, p, d) => {
    if (d > 6) return;
    rows.push(
      <div
        key={n.id}
        className={`layer ${selected === n.id ? 'on' : ''}`}
        style={{ paddingLeft: 8 + d * 12 }}
        onClick={() => onSelect(n.id)}
        title={n.id}
      >
        <Icon name={n.reusable ? 'component' : TYPE_ICON[n.type] || 'square'} size={13} />
        <span>{nodeLabel(n)}</span>
      </div>,
    );
  });
  return <div className="layers">{rows.length ? rows : <div className="muted pad">Belum ada layer.</div>}</div>;
}

function resolveSelected(doc, id) {
  if (!id) return null;
  const n = findNode(doc, id);
  if (n) return { node: n, editable: true };
  const [instId] = id.split('/');
  const inst = findNode(doc, instId);
  if (inst?.type === 'ref') {
    const ex = expandRef(doc, inst);
    let hit = null;
    walk([ex], (m) => {
      if (m.id === id) hit = m;
    });
    if (hit) return { node: hit, editable: true, instance: true };
  }
  return null;
}

function Props({ doc, selected, onSelect, toast, busy }) {
  const info = resolveSelected(doc, selected);
  const [json, setJson] = useState('');
  const node = info?.node;
  useEffect(() => {
    if (!node) return;
    const { children, ...rest } = node;
    setJson(JSON.stringify(rest, null, 2));
  }, [node]);
  if (!node) return <div className="muted pad">Klik elemen di kanvas untuk melihat propertinya.</div>;
  const patch = async (props) => {
    try {
      await api(`/api/node/${encodeURIComponent(selected)}`, { method: 'PATCH', body: props });
    } catch (e) {
      toast(e.message);
    }
  };
  const applyJson = async () => {
    try {
      const obj = JSON.parse(json);
      delete obj.id;
      delete obj.type;
      delete obj.__instanceOf;
      const removed = Object.keys(node).filter((k) => !(k in obj) && !['id', 'type', 'children', '__instanceOf'].includes(k));
      for (const k of removed) obj[k] = null;
      await patch(obj);
      toast('Properti diterapkan');
    } catch (e) {
      toast(e.message);
    }
  };
  const parentId = selected.includes('/') ? selected.split('/')[0] : findParentId(doc, selected);
  const isTop = doc.children.some((c) => c.id === selected);
  return (
    <div className="props">
      <div className="prop-head">
        <div>
          <div className="prop-type">{node.__instanceOf ? 'instance' : node.reusable ? 'komponen' : node.type}</div>
          <div className="prop-name">{nodeLabel(node)}</div>
          <code className="muted">{selected}</code>
        </div>
        {parentId && (
          <button className="ghost sm" onClick={() => onSelect(parentId)} title="Pilih induk">
            <Icon name="arrow-up-left" /> Induk
          </button>
        )}
      </div>
      {node.type === 'text' && (
        <label className="field">
          Teks
          <textarea defaultValue={node.content} key={selected + node.content} rows={3} onBlur={(e) => e.target.value !== node.content && patch({ content: e.target.value })} />
        </label>
      )}
      {isTop && node.type === 'frame' && node.role !== 'reference' && (
        <div className="row gap">
          <button className="ghost sm" disabled={busy} onClick={() => patch({ theme: node.theme === 'dark' ? 'light' : 'dark' })}>
            <Icon name={node.theme === 'dark' ? 'sun' : 'moon'} /> Tema {node.theme === 'dark' ? 'terang' : 'gelap'}
          </button>
        </div>
      )}
      <label className="field">
        JSON node (tanpa children)
        <textarea className="mono" value={json} onChange={(e) => setJson(e.target.value)} rows={14} spellCheck={false} />
      </label>
      <div className="row gap">
        <button className="primary sm" disabled={busy} onClick={applyJson}>Terapkan</button>
        <button
          className="ghost sm danger"
          disabled={busy || node.__instanceOf || selected.includes('/')}
          onClick={async () => {
            try {
              await api(`/api/node/${encodeURIComponent(selected)}`, { method: 'DELETE' });
              onSelect(null);
            } catch (e) {
              toast(e.message);
            }
          }}
        >
          Hapus
        </button>
      </div>
    </div>
  );
}

function findParentId(doc, id) {
  let pid = null;
  walk(doc.children, (n, p) => {
    if (n.id === id) {
      pid = p ? p.id : null;
      return false;
    }
  });
  return pid;
}

// ---------------- chat panel ----------------
function ToolCard({ item }) {
  const [open, setOpen] = useState(false);
  const icon = { writing: 'pen-line', running: 'loader', ok: 'check', error: 'circle-alert' }[item.status];
  return (
    <div className={`tool ${item.status}`}>
      <button className="tool-head" onClick={() => setOpen(!open)}>
        <Icon name={icon} size={14} />
        <span className="tool-title">{item.title}</span>
        {item.problems?.length > 0 && <span className="badge warn">{item.problems.length} masalah</span>}
        {item.images?.length > 0 && <span className="badge">{item.images.length} screenshot</span>}
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={14} />
      </button>
      {item.error && <pre className="err">{item.error}</pre>}
      {open && (
        <div className="tool-body">
          {item.code && <pre className="code">{item.code}</pre>}
          {item.problems?.length > 0 && (
            <ul className="problems">
              {item.problems.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          )}
          {item.logs?.length > 0 && <pre className="code">{item.logs.join('\n')}</pre>}
          {item.result && <pre className="code">{item.result.slice(0, 1500)}</pre>}
        </div>
      )}
      {item.images?.length > 0 && (
        <div className="shots">
          {item.images.map((src, i) => (
            <a key={i} href={src} target="_blank" rel="noreferrer">
              <img src={src} alt="Screenshot hasil verifikasi" />
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

function Chat({ state, items, busy, toast }) {
  const [text, setText] = useState('');
  const [preset, setPreset] = useState('auto');
  const [model, setModel] = useState(state.defaultModel);
  const [effort, setEffort] = useState('high');
  const [url, setUrl] = useState('');
  const [refBusy, setRefBusy] = useState(false);
  const [styleRef, setStyleRef] = useState(false);
  const [pendingRef, setPendingRef] = useState(state.pendingReference);
  const fileRef = useRef(null);
  const listRef = useRef(null);
  useEffect(() => {
    const el = listRef.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 240) el.scrollTop = el.scrollHeight;
  }, [items]);
  useEffect(() => setPendingRef(state.pendingReference), [state.pendingReference]);

  const send = async (t = text) => {
    if (!t.trim() && !pendingRef) return;
    try {
      await api('/api/chat', { body: { text: t, preset, model, effort } });
      setText('');
      setPendingRef(null);
    } catch (e) {
      toast(e.message);
    }
  };
  const addReference = async () => {
    const file = fileRef.current?.files?.[0];
    if (!file && !url.trim()) return toast('Pilih screenshot atau isi URL.');
    setRefBusy(true);
    try {
      let image;
      if (file) image = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(file); });
      const res = await api('/api/reference', { body: { url: url.trim() || undefined, image, name: file?.name, kind: styleRef ? 'style' : 'target' } });
      setPendingRef((cur) => ({ nodeId: res.nodeId, title: (cur?.title ? cur.title + ' + ' : '') + (styleRef ? 'gaya: ' : '') + (res.info?.title || file?.name || url) }));
      if (fileRef.current) fileRef.current.value = '';
      setUrl('');
      toast('Referensi ditambahkan ke kanvas. Tulis brief lalu kirim.');
    } catch (e) {
      toast(e.message);
    } finally {
      setRefBusy(false);
    }
  };

  return (
    <aside className="chat">
      <details className="refbox" open={!items.length}>
        <summary>
          <Icon name="image-plus" /> Referensi untuk redesign
        </summary>
        <div className="refbody">
          <label className="field">
            Screenshot (PNG/JPG)
            <input type="file" accept="image/png,image/jpeg,image/webp" ref={fileRef} />
          </label>
          <label className="field">
            atau URL halaman
            <input type="url" placeholder="https://contoh.com" value={url} onChange={(e) => setUrl(e.target.value)} />
          </label>
          <label className="check">
            <input type="checkbox" checked={styleRef} onChange={(e) => setStyleRef(e.target.checked)} /> Referensi gaya (contoh kualitas visual, bukan halaman yang diredesign)
          </label>
          <button className="ghost sm" onClick={addReference} disabled={refBusy || busy}>
            {refBusy ? 'Mengambil…' : 'Tambah referensi'}
          </button>
        </div>
      </details>
      {pendingRef && (
        <div className="pending">
          <Icon name="paperclip" /> Referensi siap dikirim: <strong>{pendingRef.title || pendingRef.nodeId}</strong>
        </div>
      )}
      <div className="messages" ref={listRef}>
        {!items.length && (
          <div className="hint">
            <p><strong>Contoh brief</strong></p>
            <p>“Landing page untuk aplikasi absensi karyawan, target HRD perusahaan menengah. Bagian: hero, fitur, harga, FAQ.”</p>
            <p>Untuk redesign: tambahkan referensi di atas, lalu tulis tujuan & batasannya.</p>
          </div>
        )}
        {items.map((it, i) => {
          if (it.kind === 'user') return <div key={i} className="msg user">{it.text || '(redesign referensi)'}</div>;
          if (it.kind === 'assistant') return <div key={i} className="msg ai" dangerouslySetInnerHTML={{ __html: md(it.text) }} />;
          if (it.kind === 'thinking')
            return it.text ? (
              <details key={i} className="thinking">
                <summary>Ringkasan pemikiran</summary>
                <div>{it.text}</div>
              </details>
            ) : null;
          if (it.kind === 'tool') return <ToolCard key={it.toolId} item={it} />;
          if (it.kind === 'status') return <div key={i} className="status">{it.text}</div>;
          if (it.kind === 'error') return <div key={i} className="status err">Error: {it.text}</div>;
          if (it.kind === 'done') return <div key={i} className="donebar">Selesai</div>;
          return null;
        })}
        {busy && <div className="status live"><span className="dot" /> AI sedang bekerja…</div>}
      </div>
      <div className="composer">
        <div className="chips">
          {['Buat lebih padat', 'Ganti warna aksen', 'Perbaiki kontras & hierarki'].map((c) => (
            <button key={c} className="chip" disabled={busy} onClick={() => send(c)}>
              {c}
            </button>
          ))}
        </div>
        <textarea
          placeholder={pendingRef ? 'Brief redesign: tujuan, target pengguna, yang wajib dipertahankan…' : 'Tulis brief atau instruksi revisi…'}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send();
          }}
          rows={4}
        />
        <div className="row gap wrap">
          <select value={preset} onChange={(e) => setPreset(e.target.value)} title="Gaya">
            <option value="auto">Gaya: otomatis</option>
            {state.presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select value={model} onChange={(e) => setModel(e.target.value)} title="Model">
            {state.models.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
          <select value={effort} onChange={(e) => setEffort(e.target.value)} title="Effort">
            {['low', 'medium', 'high', 'xhigh'].map((m) => (
              <option key={m} value={m}>
                effort: {m}
              </option>
            ))}
          </select>
          <span className="grow" />
          {busy ? (
            <button className="ghost" onClick={() => api('/api/stop', { body: {} })}>
              Stop
            </button>
          ) : (
            <button className="primary" onClick={() => send()}>
              Kirim <kbd>⌘↵</kbd>
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}

// ---------------- app ----------------
export default function App() {
  const [state, setState] = useState(null);
  const [doc, setDoc] = useState(null);
  const [items, dispatch] = useReducer(chatReducer, []);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState(null);
  const [view, setView] = useState({ x: 80, y: 80, z: 0.4 });
  const [msg, setMsg] = useState(null);
  const [projects, setProjects] = useState(null);
  const [ai, setAi] = useState({ active: false, target: null, title: '' });
  const [follow, setFollow] = useState(true);
  const pendingFocus = useRef(null);
  const focusTimer = useRef(null);
  const playFocus = useCallback((ids) => {
    clearInterval(focusTimer.current);
    const seq = [...new Set(ids)].slice(-14);
    if (!seq.length) return;
    if (reducedMotion) return setAi((a) => ({ ...a, active: true, target: seq[seq.length - 1] }));
    let i = 0;
    setAi((a) => ({ ...a, active: true, target: seq[0] }));
    focusTimer.current = setInterval(() => {
      i++;
      if (i >= seq.length) return clearInterval(focusTimer.current);
      setAi((a) => ({ ...a, target: seq[i] }));
    }, 420);
  }, []);
  const toast = useCallback((m) => {
    setMsg(m);
    setTimeout(() => setMsg((cur) => (cur === m ? null : cur)), 3500);
  }, []);

  useEffect(() => {
    api('/api/state').then((s) => {
      setState(s);
      setDoc(s.doc);
      setBusy(s.busy);
      dispatch({ type: 'reset' });
      for (const e of s.log) dispatch(e);
    });
    const es = new EventSource('/api/events');
    es.onmessage = (m) => {
      const evt = JSON.parse(m.data);
      if (evt.type === 'doc') {
        setDoc(evt.doc);
        if (pendingFocus.current) {
          const f = pendingFocus.current;
          pendingFocus.current = null;
          setTimeout(() => playFocus(f), 60);
        }
      } else {
        if (evt.type === 'tool_run') setAi((a) => ({ ...a, active: true, title: evt.title }));
        if (evt.type === 'tool_result' && evt.ok && evt.focus?.length) pendingFocus.current = evt.focus;
        if (evt.type === 'done' || evt.type === 'error') setTimeout(() => setAi((a) => ({ ...a, active: false })), 2500);
        if (evt.type === 'reset') setSelected(null);
        if (evt.type === 'user') setBusy(true);
        if (evt.type === 'done' || evt.type === 'error') setBusy(false);
        dispatch(evt);
      }
    };
    return () => es.close();
  }, []);

  const fit = useCallback(() => {
    if (!doc?.children.length) return;
    const el = document.querySelector('.canvas');
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of doc.children) {
      const dom = document.querySelector(`.world [data-id="${CSS.escape(n.id)}"]`);
      const w = dom?.offsetWidth || 1440;
      const h = dom?.offsetHeight || 900;
      minX = Math.min(minX, n.x || 0);
      minY = Math.min(minY, (n.y || 0) - 40);
      maxX = Math.max(maxX, (n.x || 0) + w);
      maxY = Math.max(maxY, (n.y || 0) + h);
    }
    const W = el.clientWidth - 80, H = el.clientHeight - 80;
    const z = Math.min(1, W / (maxX - minX), H / (maxY - minY));
    setView({ z, x: 40 - minX * z + (W - (maxX - minX) * z) / 2, y: 40 - minY * z });
  }, [doc]);

  const firstFit = useRef(false);
  useEffect(() => {
    if (doc?.children.length && !firstFit.current) {
      firstFit.current = true;
      setTimeout(fit, 300);
    }
  }, [doc, fit]);

  if (!state || !doc) return <div className="loading">Memuat Mini Pen…</div>;

  const selTop = selected ? topLevelOf(doc, selected.split('/')[0]) : null;
  const doExport = async (format) => {
    if (!selTop) return toast('Pilih layar (atau elemen di dalamnya) dulu.');
    try {
      toast('Mengekspor…');
      const r = await api('/api/export', { body: { id: selTop.id, format } });
      toast(`Tersimpan: ${r.file}`);
      window.open(r.url, '_blank');
    } catch (e) {
      toast(e.message);
    }
  };

  return (
    <div className="app">
      <header className="bar">
        <div className="brand">
          <span className="logo">mini pen</span>
          <span className="docname">{state.projectFile || doc.name}</span>
        </div>
        <div className="row gap">
          <button className="ghost sm" disabled={busy} onClick={async () => { if (confirmNew()) { await api('/api/new', { body: {} }); dispatch({ type: 'reset' }); setSelected(null); } }}>
            <Icon name="file-plus" /> Baru
          </button>
          <button className="ghost sm" onClick={async () => { const name = window.prompt('Nama proyek', doc.name); if (name) { const r = await api('/api/projects/save', { body: { name } }); setState((s) => ({ ...s, projectFile: r.file.replace('projects/', '') })); toast(`Tersimpan di ${r.file}`); } }}>
            <Icon name="save" /> Simpan
          </button>
          <div className="dropdown">
            <button className="ghost sm" disabled={busy} onClick={async () => setProjects(projects ? null : await api('/api/projects'))}>
              <Icon name="folder-open" /> Buka
            </button>
            {projects && (
              <div className="menu">
                {projects.length ? projects.map((p) => (
                  <button key={p.file} onClick={async () => { await api('/api/projects/load', { body: { file: p.file } }); dispatch({ type: 'reset' }); setProjects(null); setSelected(null); setState((s) => ({ ...s, projectFile: p.file })); firstFit.current = false; }}>
                    {p.file}
                  </button>
                )) : <div className="muted pad">Belum ada proyek di projects/</div>}
              </div>
            )}
          </div>
          <span className="sep" />
          <button className="ghost sm" onClick={() => doExport('html-tailwind')} disabled={!selTop}>
            <Icon name="code" /> HTML+Tailwind
          </button>
          <button className="ghost sm" onClick={() => doExport('png')} disabled={!selTop}>
            <Icon name="image-down" /> PNG
          </button>
        </div>
        <div className="row gap">
          <button className="ghost sm" onClick={() => setView((v) => ({ ...v, z: Math.max(0.05, v.z / 1.25) }))} aria-label="Perkecil"><Icon name="minus" /></button>
          <span className="zoom">{Math.round(view.z * 100)}%</span>
          <button className="ghost sm" onClick={() => setView((v) => ({ ...v, z: Math.min(4, v.z * 1.25) }))} aria-label="Perbesar"><Icon name="plus" /></button>
          <button className="ghost sm" onClick={fit}><Icon name="scan" /> Paskan</button>
          <label className="follow"><input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> Ikuti AI</label>
          <span className={`mode ${state.mock ? 'mock' : 'live'}`} title={state.provider?.detail || ''}>{state.provider?.label || (state.mock ? 'Mode mock' : 'Claude aktif')}</span>
        </div>
      </header>
      <main className="main">
        <Chat state={state} items={items} busy={busy} toast={toast} />
        <Canvas ai={ai} follow={follow} doc={doc} selected={selected} onSelect={setSelected} view={view} setView={setView} onMoveTop={(id, x, y) => api(`/api/move-top/${encodeURIComponent(id)}`, { body: { x, y } })} />
        <aside className="side">
          <div className="side-title">Layer {selTop ? `· ${selTop.name || selTop.id}` : ''}</div>
          <Layers doc={doc} selected={selected} onSelect={setSelected} />
          <div className="side-title">Properti</div>
          <Props doc={doc} selected={selected} onSelect={setSelected} toast={toast} busy={busy} />
        </aside>
      </main>
      {msg && <div className="toast">{msg}</div>}
    </div>
  );
}

function confirmNew() {
  return window.confirm('Mulai dokumen baru? Dokumen yang belum disimpan akan hilang.');
}
