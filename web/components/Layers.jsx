import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getNode, ancestorsOf, parentIdOf, childrenOf } from '@shared/ops.js';
import { layoutOf, ownerId } from '@shared/selection.js';
import * as C from '@shared/commands.js';
import { Icon, useEditor } from './ui.jsx';

const TYPE_ICON = { frame: 'frame', text: 'type', icon: 'smile', image: 'image', ref: 'component', path: 'pen-tool' };

function label(n) {
  if (n.name) return n.name;
  if (n.type === 'text') return (n.content || 'Teks').slice(0, 40);
  if (n.type === 'icon') return n.name;
  if (n.type === 'ref') return 'Instance';
  return n.type;
}
function iconFor(n) {
  if (n.reusable) return 'component';
  if (n.role === 'reference') return 'image';
  if (n.group) return 'group';
  if (n.type === 'frame' && layoutOf(n) === 'horizontal') return 'columns-3';
  if (n.type === 'frame' && layoutOf(n) === 'vertical' && n.children?.length) return 'rows-3';
  if (n.type === 'frame' && !n.children?.length && (n.fill?.type === 'image')) return 'image';
  return TYPE_ICON[n.type] || 'square';
}
/** Display order: auto-layout children in flow order, absolute children front-most first. */
function displayChildren(parent, list) {
  if (!parent) return list.slice().reverse();
  return layoutOf(parent) === 'none' ? list.slice().reverse() : list;
}

export function Layers({ editor }) {
  const ui = useEditor(editor);
  const doc = ui.doc;
  const [expanded, setExpanded] = useState(() => new Set());
  const [renaming, setRenaming] = useState(null);
  const [drop, setDrop] = useState(null); // {id, where:'before'|'after'|'inside'}
  const dragIds = useRef(null);
  const listRef = useRef(null);

  // reveal the selection
  useEffect(() => {
    if (!doc || !ui.selection.length) return;
    const need = new Set(expanded);
    let changed = false;
    for (const id of ui.selection) for (const a of ancestorsOf(doc, ownerId(id))) if (!need.has(a)) need.add(a), (changed = true);
    if (changed) setExpanded(need);
    requestAnimationFrame(() => listRef.current?.querySelector('.layer.on')?.scrollIntoView({ block: 'nearest' }));
  }, [ui.selection]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    editor.renameFn = (id) => setRenaming(ownerId(id));
  }, [editor]);

  const rows = useMemo(() => {
    if (!doc) return [];
    const out = [];
    const visit = (parent, list, depth, hiddenParent) => {
      for (const n of displayChildren(parent, list)) {
        const kids = n.children || [];
        out.push({ n, depth, hasKids: kids.length > 0, dim: hiddenParent || n.visible === false });
        if (kids.length && expanded.has(n.id)) visit(n, kids, depth + 1, hiddenParent || n.visible === false);
      }
    };
    visit(null, doc.children, 0, false);
    return out;
  }, [doc, expanded]);

  if (!doc) return null;
  const sel = new Set(ui.selection);
  const toggle = (id) => {
    const s = new Set(expanded);
    s.has(id) ? s.delete(id) : s.add(id);
    setExpanded(s);
  };
  const onClick = (e, id) => {
    if (e.shiftKey || e.metaKey || e.ctrlKey) editor.toggleSelect(id);
    else editor.select([id]);
  };
  const setProp = (id, props, lbl) => editor.updateProps([id], props, lbl);

  const onDragStart = (e, id) => {
    const ids = sel.has(id) ? ui.selection.filter((s) => !String(s).includes('/')) : [id];
    dragIds.current = ids;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/x-mini-pen-layer', ids.join(','));
  };
  const onDragOver = (e, row) => {
    if (!dragIds.current) return;
    const ids = dragIds.current;
    if (ids.includes(row.n.id) || ids.some((d) => ancestorsOf(doc, row.n.id).includes(d))) return setDrop(null);
    e.preventDefault();
    const r = e.currentTarget.getBoundingClientRect();
    const y = (e.clientY - r.top) / r.height;
    const canInside = row.n.type === 'frame' && row.n.role !== 'reference';
    const where = canInside && y > 0.28 && y < 0.72 ? 'inside' : y < 0.5 ? 'before' : 'after';
    setDrop({ id: row.n.id, where });
  };
  const onDrop = (e) => {
    e.preventDefault();
    const ids = dragIds.current;
    dragIds.current = null;
    const d = drop;
    setDrop(null);
    if (!ids || !d) return;
    let parent;
    let index;
    if (d.where === 'inside') {
      parent = d.id;
      const p = getNode(doc, parent);
      // top of the list = front-most (absolute) or first (auto layout)
      index = layoutOf(p) === 'none' ? null : 0;
    } else {
      parent = parentIdOf(doc, d.id) ?? null;
      const pNode = parent == null ? null : getNode(doc, parent);
      const reversed = !pNode || layoutOf(pNode) === 'none';
      const sibs = childrenOf(doc, parent).filter((n) => !ids.includes(n.id));
      const i = sibs.findIndex((n) => n.id === d.id);
      // "before" in the list means visually above it
      const after = d.where === 'after';
      index = reversed ? (after ? i : i + 1) : after ? i + 1 : i;
    }
    const res = C.reparent(doc, ids, parent, index, editor.geometry.geo());
    editor.commit(res.ops, 'Ubah urutan layer');
    editor.select(ids);
    if (d.where === 'inside') setExpanded(new Set([...expanded, d.id]));
  };

  return (
    <div className="layers" ref={listRef} data-testid="layers" onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setDrop(null)} onMouseLeave={() => editor.setHover(null)}>
      {!rows.length && <div className="muted pad">Belum ada layer.</div>}
      {rows.map((row) => {
        const n = row.n;
        const on = sel.has(n.id);
        const dz = drop?.id === n.id ? `drop-${drop.where}` : '';
        return (
          <div
            key={n.id}
            className={`layer ${on ? 'on' : ''} ${row.dim ? 'dim' : ''} ${dz} ${row.depth === 0 ? 'top' : ''}`}
            style={{ paddingLeft: 6 + row.depth * 14 }}
            data-testid={`layer-${n.id}`}
            draggable={renaming !== n.id}
            onDragStart={(e) => onDragStart(e, n.id)}
            onDragOver={(e) => onDragOver(e, row)}
            onDrop={onDrop}
            onDragEnd={() => ((dragIds.current = null), setDrop(null))}
            onClick={(e) => onClick(e, n.id)}
            onDoubleClick={() => setRenaming(n.id)}
            onMouseEnter={() => editor.setHover(n.id, true)}
          >
            <button className={`twisty ${row.hasKids ? '' : 'none'}`} onClick={(e) => (e.stopPropagation(), toggle(n.id))} aria-label={expanded.has(n.id) ? 'Tutup' : 'Buka'} tabIndex={-1}>
              {row.hasKids && <Icon name={expanded.has(n.id) ? 'chevron-down' : 'chevron-right'} size={12} />}
            </button>
            <Icon name={iconFor(n)} size={13} />
            {renaming === n.id ? (
              <input
                className="rename"
                autoFocus
                defaultValue={label(n)}
                data-testid="rename-input"
                onClick={(e) => e.stopPropagation()}
                onFocus={(e) => e.target.select()}
                onBlur={(e) => {
                  const v = e.target.value.trim();
                  if (v && v !== label(n)) setProp(n.id, { name: v }, 'Ganti nama');
                  setRenaming(null);
                }}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') e.target.blur();
                  if (e.key === 'Escape') setRenaming(null);
                }}
              />
            ) : (
              <span className="lname">{label(n)}</span>
            )}
            <span className="lactions">
              <button className={`la ${n.locked ? 'active' : ''}`} title={n.locked ? 'Buka kunci' : 'Kunci'} aria-label={n.locked ? 'Buka kunci' : 'Kunci'} data-testid={`lock-${n.id}`} onClick={(e) => (e.stopPropagation(), setProp(n.id, { locked: n.locked ? null : true }, n.locked ? 'Buka kunci' : 'Kunci'))}>
                <Icon name={n.locked ? 'lock' : 'lock-open'} size={12} />
              </button>
              <button className={`la ${n.visible === false ? 'active' : ''}`} title={n.visible === false ? 'Tampilkan' : 'Sembunyikan'} aria-label={n.visible === false ? 'Tampilkan' : 'Sembunyikan'} data-testid={`eye-${n.id}`} onClick={(e) => (e.stopPropagation(), setProp(n.id, { visible: n.visible === false ? null : false }, n.visible === false ? 'Tampilkan' : 'Sembunyikan'))}>
                <Icon name={n.visible === false ? 'eye-off' : 'eye'} size={12} />
              </button>
            </span>
          </div>
        );
      })}
    </div>
  );
}
