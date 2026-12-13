import React, { useCallback, useEffect, useReducer, useState } from 'react';
import { DocClient } from './engine/docClient.js';
import { Editor } from './engine/editor.js';
import { CanvasView } from './components/CanvasView.jsx';
import { Layers } from './components/Layers.jsx';
import { Props } from './components/Props.jsx';
import { Chat, chatReducer } from './components/Chat.jsx';
import { DesignEngine } from './components/DesignEngine.jsx';
import { RunProgress, useDesignState } from './components/RunProgress.jsx';
import { progressReducer, emptyProgress } from '@shared/progress.js';
import { Icon, useEditor, api } from './components/ui.jsx';
import { getNode, parentIdOf } from '@shared/ops.js';
import { ownerId } from '@shared/selection.js';

const client = new DocClient();
const editor = new Editor(client);
if (typeof window !== 'undefined') window.__minipen = { client, editor }; // e2e tests + debugging

function topOf(doc, id) {
  let cur = ownerId(id);
  while (cur && parentIdOf(doc, cur) != null) cur = parentIdOf(doc, cur);
  return cur ? getNode(doc, cur) : null;
}

export default function App() {
  const [state, setState] = useState(null);
  const [items, dispatch] = useReducer(chatReducer, []);
  const [progress, pdispatch] = useReducer(progressReducer, null, emptyProgress);
  const ds = useDesignState(client);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [projects, setProjects] = useState(null);
  // the panel tab is the user's choice: remembered, never switched by a run
  const [tab, setTabState] = useState(() => {
    try {
      return localStorage.getItem('minipen.tab') === 'design' ? 'design' : 'chat';
    } catch {
      return 'chat';
    }
  });
  const setTab = (t) => {
    setTabState(t);
    try {
      localStorage.setItem('minipen.tab', t);
    } catch {}
  };
  const ui = useEditor(editor);

  const toast = useCallback((m) => {
    setMsg(m);
    setTimeout(() => setMsg((cur) => (cur === m ? null : cur)), 3500);
  }, []);
  editor.toastFn = toast;

  useEffect(() => {
    const off = client.onEvent((evt) => {
      if (evt.type === '__state') {
        const s = evt.state;
        setState(s);
        setBusy(s.busy);
        dispatch({ type: 'reset' });
        pdispatch({ type: 'reset' });
        for (const e of s.log) dispatch(e);
        // rebuild the progress of a run that is still going (finished runs stay closed after a reload)
        if (s.busy) {
          const from = s.log.map((e) => e.type === 'user' && !e.auto).lastIndexOf(true);
          for (const e of s.log.slice(Math.max(0, from))) pdispatch(e);
        }
        if (evt.initial) setTimeout(() => editor.zoomToFit(), 250);
        return;
      }
      if (evt.type === '__resynced') return;
      if (evt.type === '__docReplaced') {
        editor.select([]);
        setTimeout(() => editor.zoomToFit(), 200);
        return;
      }
      if (evt.type.startsWith('__')) return;
      if (evt.type === 'user') setBusy(true);
      if (evt.type === 'done' || evt.type === 'error') setBusy(false);
      if (evt.type === 'busy') return setBusy(evt.busy);
      if (evt.type === 'design' || evt.type === 'design-status') return; // handled by the design engine panel
      pdispatch(evt);
      dispatch(evt);
    });
    client.start();
    return off;
  }, []);

  if (!state || !ui.doc) return <div className="loading">Memuat Mini Pen…</div>;
  const doc = ui.doc;
  const selTop = ui.selection.length ? topOf(doc, ui.selection[0]) : null;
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
  const statusLabel = { live: 'Tersambung', connecting: 'Menyambung…', reconnecting: 'Menyambung ulang…' }[ui.status] || ui.status;

  return (
    <div className="app">
      <header className="bar">
        <div className="brand">
          <span className="logo">mini pen</span>
          <span className="docname">{doc.name || state.projectFile}</span>
          <span className={`conn ${ui.status}`} title="Status sinkronisasi dengan server" data-testid="conn">
            <i /> {statusLabel}
          </span>
        </div>
        <div className="row gap">
          <button
            className="ghost sm"
            disabled={busy}
            onClick={async () => {
              if (window.confirm('Mulai dokumen baru? Dokumen sekarang disimpan otomatis di arsip (projects/.autosave/archive).')) {
                try {
                  await api('/api/new', { body: {} });
                } catch (e) {
                  toast(e.message);
                }
              }
            }}
          >
            <Icon name="file-plus" /> Baru
          </button>
          <button
            className="ghost sm"
            onClick={async () => {
              const name = window.prompt('Nama proyek', doc.name);
              if (name) {
                try {
                  await client.flushed();
                  const r = await api('/api/projects/save', { body: { name } });
                  toast(`Tersimpan di ${r.file}`);
                } catch (e) {
                  toast(e.message);
                }
              }
            }}
          >
            <Icon name="save" /> Simpan
          </button>
          <div className="dropdown">
            <button className="ghost sm" disabled={busy} onClick={async () => setProjects(projects ? null : await api('/api/projects'))}>
              <Icon name="folder-open" /> Buka
            </button>
            {projects && (
              <div className="menu">
                {projects.length ? (
                  projects.map((p) => (
                    <button
                      key={p.file}
                      onClick={async () => {
                        setProjects(null);
                        try {
                          await api('/api/projects/load', { body: { file: p.file } });
                        } catch (e) {
                          toast(e.message);
                        }
                      }}
                    >
                      {p.file}
                    </button>
                  ))
                ) : (
                  <div className="muted pad">Belum ada proyek di projects/</div>
                )}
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
          <button className="ghost sm" onClick={() => editor.zoomCenter(1 / 1.5)} aria-label="Perkecil">
            <Icon name="minus" />
          </button>
          <button className="zoom" onClick={() => editor.zoomTo(1)} title="Zoom 100% (⇧0)" data-testid="zoom">
            {Math.round(ui.zoom * 100)}%
          </button>
          <button className="ghost sm" onClick={() => editor.zoomCenter(1.5)} aria-label="Perbesar">
            <Icon name="plus" />
          </button>
          <button className="ghost sm" onClick={() => editor.zoomToFit()} title="Paskan semua (⇧1)">
            <Icon name="scan" /> Paskan
          </button>
          <label className="follow">
            <input type="checkbox" defaultChecked onChange={(e) => (editor.followAi = e.target.checked)} /> Ikuti AI
          </label>
          <span className={`mode ${state.mock ? 'mock' : 'live'}`} title={state.provider?.detail || ''}>
            {state.provider?.label || (state.mock ? 'Mode mock' : 'Claude aktif')}
          </span>
        </div>
      </header>
      <main className="main">
        <div className="left">
          <div className="tabs" role="tablist">
            <button role="tab" aria-selected={tab === 'chat'} className={tab === 'chat' ? 'on' : ''} onClick={() => setTab('chat')}>
              <Icon name="message-square" size={14} /> Chat
            </button>
            <button role="tab" aria-selected={tab === 'design'} className={tab === 'design' ? 'on' : ''} onClick={() => setTab('design')} data-testid="tab-design">
              <Icon name="swatch-book" size={14} /> Design engine
            </button>
          </div>
          <div className={`tabpanel ${tab === 'chat' ? '' : 'hidden'}`}>
            <Chat state={state} items={items} busy={busy} toast={toast} />
          </div>
          <div className={`tabpanel ${tab === 'design' ? '' : 'hidden'}`}>
            <DesignEngine state={state} busy={busy} toast={toast} editor={editor} client={client} activity={busy ? activityOf(items) : null} onOpenChat={() => setTab('chat')} />
          </div>
        </div>
        <CanvasView editor={editor} busy={busy}>
          <RunProgress progress={progress} ds={ds} activity={busy ? activityOf(items) : null} />
        </CanvasView>
        <aside className="side">
          <div className="side-title">Layer</div>
          <Layers editor={editor} />
          <div className="side-title">Properti</div>
          <div className="props-scroll">
            <Props editor={editor} />
          </div>
        </aside>
      </main>
      {msg && (
        <div className="toast" role="status">
          {msg}
        </div>
      )}
    </div>
  );
}

/** One line for what the AI is doing now (shown in the design engine tab while a run is active). */
export function activityOf(items) {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.kind === 'tool') return `${it.status === 'running' ? 'Menjalankan' : it.status === 'writing' ? 'Menulis' : 'Selesai'}: ${it.title}`;
    if (it.kind === 'status') return it.text;
    if (it.kind === 'thinking') return 'Berpikir…';
    if (it.kind === 'assistant') return 'Menulis jawaban…';
  }
  return 'Mengirim…';
}
