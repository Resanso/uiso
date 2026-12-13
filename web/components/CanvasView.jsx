import React, { useEffect, useRef } from 'react';
import { Icon, useEditor } from './ui.jsx';

const TOOLS = [
  { id: 'select', icon: 'mouse-pointer-2', label: 'Pilih', key: 'V' },
  { id: 'frame', icon: 'frame', label: 'Frame', key: 'F' },
  { id: 'rect', icon: 'square', label: 'Persegi', key: 'R' },
  { id: 'text', icon: 'type', label: 'Teks', key: 'T' },
  { id: 'hand', icon: 'hand', label: 'Geser kanvas', key: 'H' },
];

export function CanvasView({ editor, busy, children }) {
  const canvasRef = useRef(null);
  const worldRef = useRef(null);
  const overlayRef = useRef(null);
  const ui = useEditor(editor);
  useEffect(() => {
    editor.mount(canvasRef.current, worldRef.current, overlayRef.current);
    return () => editor.unmount();
  }, [editor]);
  return (
    <div className="canvas-wrap">
      <div className="canvas" ref={canvasRef} tabIndex={0} data-testid="canvas" aria-label="Kanvas desain">
        <div className="world" ref={worldRef} data-testid="world" />
        <canvas className="overlay" ref={overlayRef} />
        {!ui.doc?.children.length &&
          (busy ? (
            // a run is going and nothing is on the canvas yet: a skeleton screen, never an empty canvas
            <div className="empty building" data-testid="canvas-skeleton">
              <div className="sk-frame">
                <i className="sk-nav" />
                <i className="sk-h1" />
                <i className="sk-p" />
                <div className="sk-row">
                  <i />
                  <i />
                  <i />
                </div>
              </div>
              <p>Claude sedang menyiapkan layar…</p>
            </div>
          ) : (
            <div className="empty">
              <h2>Kanvas masih kosong</h2>
              <p>Tulis brief di panel kiri, gambar frame dengan F, atau tempel gambar (⌘V).</p>
            </div>
          ))}
      </div>
      {children}
      <div className="toolbar" role="toolbar" aria-label="Alat">
        {TOOLS.map((t) => (
          <button key={t.id} className={ui.tool === t.id ? 'on' : ''} title={`${t.label} (${t.key})`} aria-label={t.label} aria-pressed={ui.tool === t.id} data-testid={`tool-${t.id}`} onClick={() => editor.setTool(t.id)}>
            <Icon name={t.icon} size={16} />
          </button>
        ))}
        <span className="tb-sep" />
        <button title="Urungkan (⌘Z)" aria-label="Urungkan" disabled={!ui.history?.canUndo} onClick={() => editor.client.undo()} data-testid="undo">
          <Icon name="undo-2" size={16} />
        </button>
        <button title="Ulangi (⇧⌘Z)" aria-label="Ulangi" disabled={!ui.history?.canRedo} onClick={() => editor.client.redo()} data-testid="redo">
          <Icon name="redo-2" size={16} />
        </button>
      </div>
    </div>
  );
}
