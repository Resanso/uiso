import React, { useEffect, useReducer, useRef, useState } from 'react';
import { Icon, api } from './ui.jsx';


// ---------------- chat reducer ----------------
export function chatReducer(items, evt) {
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

export function Chat({ state, items, busy, toast, engineSlot }) {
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
