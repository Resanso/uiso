import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { iconSvg } from '@shared/render.js';

export const Icon = ({ name, size = 16, stroke = 1.75 }) => <span className="ic" aria-hidden="true" dangerouslySetInnerHTML={{ __html: iconSvg(name, size, 'currentColor', stroke) }} />;

export function useEditor(editor) {
  return useSyncExternalStore(editor.subscribe.bind(editor), editor.getUi);
}

export async function api(path, opts = {}) {
  const res = await fetch(path, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

const fmt = (v) => (typeof v === 'number' ? String(Math.round(v * 100) / 100) : v ?? '');

/**
 * Number input with Figma behaviour: drag the label to scrub, arrows step (Shift = 10), Enter/blur commits,
 * Escape reverts. value can be 'mixed'. onPreview(v) is called while scrubbing, onCommit(v) once at the end.
 */
export function NumberField({ label, icon, value, onCommit, onPreview, onCancel, min = -Infinity, max = Infinity, step = 1, suffix, title, disabled, testid }) {
  const [text, setText] = useState(fmt(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(value === 'mixed' ? '' : fmt(value));
  }, [value]);
  const clamp = (v) => Math.min(max, Math.max(min, v));
  const commitText = () => {
    if (text === '' || text === fmt(value)) return;
    // allow simple math: 120+8, 64*2
    let v = Number(text);
    if (Number.isNaN(v) && /^[\d\s+\-*/.()]+$/.test(text)) {
      try {
        v = Function(`"use strict";return (${text})`)();
      } catch {}
    }
    if (typeof v === 'number' && Number.isFinite(v)) onCommit(clamp(v));
    else setText(fmt(value));
  };
  const scrub = (e) => {
    if (disabled || value === 'mixed' || typeof value !== 'number') return;
    e.preventDefault();
    const sx = e.clientX;
    const start = value;
    let last = start;
    const move = (ev) => {
      const d = Math.round((ev.clientX - sx) / 2) * step * (ev.shiftKey ? 10 : 1);
      last = clamp(start + d);
      setText(fmt(last));
      onPreview ? onPreview(last) : null;
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (last !== start) onCommit(last);
      else onCancel?.();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <label className={`numfield ${disabled ? 'disabled' : ''}`} title={title}>
      <span className="nf-label" onPointerDown={scrub}>
        {icon ? <Icon name={icon} size={12} /> : label}
      </span>
      <input
        data-testid={testid}
        value={text}
        placeholder={value === 'mixed' ? 'Campuran' : ''}
        disabled={disabled}
        onFocus={(e) => {
          focused.current = true;
          e.target.select();
        }}
        onBlur={() => {
          focused.current = false;
          commitText();
        }}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            commitText();
            e.target.blur();
          } else if (e.key === 'Escape') {
            setText(fmt(value));
            e.target.blur();
          } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && typeof value === 'number') {
            e.preventDefault();
            const v = clamp((Number(text) || 0) + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1));
            setText(fmt(v));
            onCommit(v);
          }
        }}
      />
      {suffix && <span className="nf-suffix">{suffix}</span>}
    </label>
  );
}

export function TextField({ value, onCommit, placeholder, mono, testid, title }) {
  const [text, setText] = useState(value ?? '');
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(value ?? '');
  }, [value]);
  return (
    <input
      className={`textfield ${mono ? 'mono' : ''}`}
      data-testid={testid}
      title={title}
      value={text}
      placeholder={placeholder}
      onFocus={() => (focused.current = true)}
      onBlur={() => {
        focused.current = false;
        if (text !== (value ?? '')) onCommit(text);
      }}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.target.blur();
        if (e.key === 'Escape') {
          setText(value ?? '');
          setTimeout(() => e.target.blur());
        }
      }}
    />
  );
}

export function Segmented({ value, options, onChange, testid }) {
  return (
    <div className="segmented" role="radiogroup" data-testid={testid}>
      {options.map((o) => (
        <button key={o.value} role="radio" aria-checked={value === o.value} className={value === o.value ? 'on' : ''} title={o.title || o.label} onClick={() => onChange(o.value)} disabled={o.disabled}>
          {o.icon ? <Icon name={o.icon} size={14} /> : o.label}
        </button>
      ))}
    </div>
  );
}
