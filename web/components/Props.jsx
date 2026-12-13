import React, { useEffect, useState } from 'react';
import { getNode, parentIdOf } from '@shared/ops.js';
import { layoutOf, isAbsolute, ownerId } from '@shared/selection.js';
import { resolveValue } from '@shared/doc.js';
import * as C from '@shared/commands.js';
import { Icon, NumberField, TextField, Segmented, useEditor, api } from './ui.jsx';

const same = (vals) => (vals.every((v) => JSON.stringify(v) === JSON.stringify(vals[0])) ? vals[0] : 'mixed');
const num = (v) => (typeof v === 'number' ? v : undefined);

function Section({ title, children, right, testid }) {
  return (
    <section className="psec" data-testid={testid}>
      <div className="psec-head">
        <span>{title}</span>
        {right}
      </div>
      {children}
    </section>
  );
}

function ColorField({ value, doc, onCommit, testid }) {
  const resolved = typeof value === 'string' ? resolveValue(doc, value) : null;
  const isHex = typeof value === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(value);
  return (
    <div className="colorfield">
      <label className="swatch" style={{ background: typeof resolved === 'string' ? resolved : 'transparent' }} title="Pilih warna">
        <input type="color" value={isHex ? (value.length === 4 ? '#' + [...value.slice(1)].map((c) => c + c).join('') : value) : '#000000'} onChange={(e) => onCommit(e.target.value)} />
      </label>
      <TextField value={typeof value === 'string' ? value : value ? '(gradien/gambar)' : ''} placeholder="Tanpa isi" mono onCommit={(v) => onCommit(v.trim() ? v.trim() : null)} testid={testid} />
    </div>
  );
}

// justify/align <-> 3x3 grid cell
const AX = ['start', 'center', 'end'];

export function Props({ editor }) {
  const ui = useEditor(editor);
  const doc = ui.doc;
  const ids = ui.selection;
  const [, force] = useState(0);
  // geometry changes after render; refresh once per selection/doc change so W/H of hug layers are current
  useEffect(() => {
    const t = requestAnimationFrame(() => force((x) => x + 1));
    return () => cancelAnimationFrame(t);
  }, [doc, ids]);
  if (!doc) return null;
  if (!ids.length) return <DocPanel editor={editor} doc={doc} />;

  const nodes = ids.map((id) => editor.expandedNode(id)).filter(Boolean);
  if (!nodes.length) return null;
  const geo = editor.geometry?.geo();
  const boxes = ids.map((id) => editor.geometry?.box(id)).filter(Boolean);
  const real = ids.filter((id) => !String(id).includes('/'));
  const set = (props, label) => editor.updateProps(ids, props, label);
  const preview = (props) => editor.preview(real.map((id) => ({ op: 'set', id, props })));
  const cancel = () => editor.preview(null);
  const single = nodes.length === 1 ? nodes[0] : null;
  const allAbs = real.length && real.every((id) => isAbsolute(doc, id));
  const parent = single && real.length === 1 ? getNode(doc, parentIdOf(doc, ids[0])) : null;
  const inFlow = parent && layoutOf(parent) !== 'none' && single.position !== 'absolute';
  const frames = nodes.filter((n) => n.type === 'frame');
  const texts = nodes.filter((n) => n.type === 'text');
  const top = single && parentIdOf(doc, ids[0]) == null && !String(ids[0]).includes('/');
  const instanceChild = ids.some((id) => String(id).includes('/'));

  const xs = ids.map((id) => getNode(doc, id)?.x ?? 0);
  const ys = ids.map((id) => getNode(doc, id)?.y ?? 0);
  const ws = boxes.map((b) => Math.round(b.w * 100) / 100);
  const hs = boxes.map((b) => Math.round(b.h * 100) / 100);

  return (
    <div className="props" data-testid="props">
      <div className="prop-head">
        <div className="prop-type">{single ? (single.__instanceOf ? 'Instance' : single.reusable ? 'Komponen' : single.group ? 'Grup' : { frame: 'Frame', text: 'Teks', icon: 'Ikon', image: 'Gambar', ref: 'Instance', path: 'Vektor' }[single.type] || single.type) : `${nodes.length} layer`}</div>
        {single && !instanceChild && <TextField value={single.name || ''} placeholder="Nama layer" onCommit={(v) => set({ name: v || null }, 'Ganti nama')} testid="prop-name" />}
        {single && parentIdOf(doc, ownerId(ids[0])) != null && (
          <button className="ghost sm" onClick={() => editor.select([parentIdOf(doc, ownerId(ids[0]))])} title="Pilih induk (⇧↵)">
            <Icon name="arrow-up-left" size={14} /> Induk
          </button>
        )}
      </div>

      {allAbs && !instanceChild && (
        <Section title="Posisi">
          <div className="grid2">
            <NumberField label="X" value={same(xs)} testid="prop-x" onPreview={(v) => preview({ x: Math.round(v) })} onCancel={cancel} onCommit={(v) => set({ x: Math.round(v) }, 'Ubah X')} />
            <NumberField label="Y" value={same(ys)} testid="prop-y" onPreview={(v) => preview({ y: Math.round(v) })} onCancel={cancel} onCommit={(v) => set({ y: Math.round(v) }, 'Ubah Y')} />
            {single && single.type !== 'icon' && (
              <NumberField icon="rotate-cw" title="Rotasi" value={single.rotation || 0} suffix="°" testid="prop-rotation" onPreview={(v) => preview({ rotation: v || null })} onCancel={cancel} onCommit={(v) => set({ rotation: v ? Math.round(v * 10) / 10 : null }, 'Putar')} />
            )}
          </div>
          <div className="row gap align-row">
            {[
              ['left', 'align-start-vertical', 'Rata kiri (⌥A)'],
              ['hcenter', 'align-center-vertical', 'Tengah horizontal (⌥H)'],
              ['right', 'align-end-vertical', 'Rata kanan (⌥D)'],
              ['top', 'align-start-horizontal', 'Rata atas (⌥W)'],
              ['vcenter', 'align-center-horizontal', 'Tengah vertikal (⌥V)'],
              ['bottom', 'align-end-horizontal', 'Rata bawah (⌥S)'],
            ].map(([how, icon, t]) => (
              <button key={how} className="iconbtn" title={t} aria-label={t} onClick={() => editor.run(C.alignNodes(doc, ids, how, geo))}>
                <Icon name={icon} size={14} />
              </button>
            ))}
            {real.length >= 3 && (
              <>
                <button className="iconbtn" title="Distribusi horizontal" aria-label="Distribusi horizontal" onClick={() => editor.run(C.distribute(doc, ids, 'x', geo))}>
                  <Icon name="align-horizontal-distribute-center" size={14} />
                </button>
                <button className="iconbtn" title="Distribusi vertikal" aria-label="Distribusi vertikal" onClick={() => editor.run(C.distribute(doc, ids, 'y', geo))}>
                  <Icon name="align-vertical-distribute-center" size={14} />
                </button>
              </>
            )}
          </div>
        </Section>
      )}

      {!instanceChild && (
        <Section title="Ukuran">
          <div className="grid2">
            <NumberField label="W" value={same(ws)} min={1} testid="prop-w" onPreview={(v) => preview(single?.type === 'icon' ? { size: Math.round(v) } : { width: Math.round(v) })} onCancel={cancel} onCommit={(v) => set(single?.type === 'icon' ? { size: Math.round(v) } : { width: Math.round(v), ...(texts.length ? { textGrowth: 'fixed-width' } : {}) }, 'Ubah lebar')} />
            <NumberField label="H" value={same(hs)} min={1} testid="prop-h" disabled={single?.type === 'icon'} onPreview={(v) => preview({ height: Math.round(v) })} onCancel={cancel} onCommit={(v) => set({ height: Math.round(v), ...(texts.length ? { textGrowth: 'fixed-width-height' } : {}) }, 'Ubah tinggi')} />
          </div>
          {single && single.type !== 'icon' && (
            <div className="grid2">
              {['x', 'y'].map((axis) => {
                const mode = C.sizingOf(single, axis);
                const canHug = single.type === 'text' || (single.type === 'frame' && layoutOf(single) !== 'none');
                return (
                  <select key={axis} value={mode} data-testid={`sizing-${axis}`} aria-label={axis === 'x' ? 'Mode lebar' : 'Mode tinggi'} onChange={(e) => editor.run(C.setSizing(doc, ids, axis, e.target.value, geo))}>
                    <option value="fixed">{axis === 'x' ? 'Lebar' : 'Tinggi'} tetap</option>
                    <option value="hug" disabled={!canHug}>Peluk isi</option>
                    <option value="fill" disabled={!inFlow}>Isi induk</option>
                  </select>
                );
              })}
            </div>
          )}
          {single && inFlow && (
            <label className="check">
              <input type="checkbox" checked={single.position === 'absolute'} onChange={(e) => set(e.target.checked ? { position: 'absolute', x: Math.round(boxes[0].x - editor.geometry.origin(parent.id)[0]), y: Math.round(boxes[0].y - editor.geometry.origin(parent.id)[1]) } : { position: null, x: null, y: null }, 'Posisi absolut')} /> Abaikan auto layout (absolut)
            </label>
          )}
        </Section>
      )}

      {single && single.type === 'frame' && !instanceChild && <AutoLayout editor={editor} doc={doc} node={single} id={ids[0]} geo={geo} set={set} preview={preview} cancel={cancel} />}

      {texts.length === nodes.length && <TextSection editor={editor} doc={doc} nodes={texts} set={set} preview={preview} cancel={cancel} />}

      <Section title="Tampilan">
        <div className="grid2">
          <NumberField icon="blend" title="Opasitas" value={same(nodes.map((n) => Math.round((n.opacity ?? 1) * 100)))} min={0} max={100} suffix="%" testid="prop-opacity" onPreview={(v) => preview({ opacity: v >= 100 ? null : v / 100 })} onCancel={cancel} onCommit={(v) => set({ opacity: v >= 100 ? null : Math.round(v) / 100 }, 'Opasitas')} />
          {frames.length === nodes.length && (
            <NumberField icon="square-round-corner" title="Radius sudut" value={same(nodes.map((n) => num(resolveValue(doc, n.cornerRadius)) ?? (Array.isArray(n.cornerRadius) ? 'mixed' : 0)))} min={0} testid="prop-radius" onPreview={(v) => preview({ cornerRadius: v || null })} onCancel={cancel} onCommit={(v) => set({ cornerRadius: v ? Math.round(v) : null }, 'Radius')} />
          )}
        </div>
        {single && single.type !== 'icon' && single.type !== 'text' && (
          <div className="pfield">
            <span className="plabel">Isi</span>
            <ColorField value={single.fill} doc={doc} testid="prop-fill" onCommit={(v) => set({ fill: v }, 'Ubah isi')} />
          </div>
        )}
        {single && single.type === 'icon' && (
          <div className="pfield">
            <span className="plabel">Warna</span>
            <ColorField value={single.color} doc={doc} onCommit={(v) => set({ color: v }, 'Warna ikon')} />
          </div>
        )}
        {single && single.type === 'frame' && (
          <div className="pfield">
            <span className="plabel">Garis</span>
            <ColorField value={single.stroke?.color} doc={doc} testid="prop-stroke" onCommit={(v) => set({ stroke: v ? { ...(single.stroke || {}), color: v, thickness: single.stroke?.thickness ?? 1 } : null }, 'Ubah garis')} />
            {single.stroke && typeof (single.stroke.thickness ?? 1) === 'number' && (
              <NumberField icon="minus" title="Tebal garis" value={single.stroke.thickness ?? 1} min={0} onCommit={(v) => set({ stroke: { ...single.stroke, thickness: v } }, 'Tebal garis')} />
            )}
          </div>
        )}
        {top && single.type === 'frame' && single.role !== 'reference' && (
          <div className="row gap">
            <button className="ghost sm" onClick={() => set({ theme: single.theme === 'dark' ? null : 'dark' }, 'Ganti tema')}>
              <Icon name={single.theme === 'dark' ? 'sun' : 'moon'} size={14} /> Tema {single.theme === 'dark' ? 'terang' : 'gelap'}
            </button>
          </div>
        )}
      </Section>

      {single && <JsonSection editor={editor} node={single} id={ids[0]} />}
    </div>
  );
}

function AutoLayout({ editor, doc, node, id, geo, set, preview, cancel }) {
  const layout = layoutOf(node);
  const on = layout !== 'none';
  const pad = Array.isArray(node.padding) ? node.padding : [node.padding ?? 0];
  const p4 = pad.length === 1 ? [pad[0], pad[0], pad[0], pad[0]] : pad.length === 2 ? [pad[0], pad[1], pad[0], pad[1]] : pad;
  const r = (v) => resolveValue(doc, v);
  const ph = r(p4[1]);
  const pv = r(p4[0]);
  const horizontal = layout === 'horizontal';
  const j = node.justifyContent || 'start';
  const a = node.alignItems || 'start';
  const cellOn = (row, col) => {
    const main = horizontal ? col : row;
    const cross = horizontal ? row : col;
    return (j === AX[main] || (j === 'space_between' && main === 1)) && (a === AX[cross] || (a === 'stretch' && cross === 0));
  };
  return (
    <Section
      title="Auto layout"
      testid="autolayout"
      right={
        on ? (
          <button className="iconbtn" title="Hapus auto layout (⌥⇧A)" aria-label="Hapus auto layout" data-testid="al-remove" onClick={() => editor.run(C.removeAutoLayout(doc, id, geo))}>
            <Icon name="minus" size={14} />
          </button>
        ) : (
          <button className="iconbtn" title="Tambah auto layout (⇧A)" aria-label="Tambah auto layout" data-testid="al-add" onClick={() => editor.run(C.addAutoLayout(doc, [id], geo))}>
            <Icon name="plus" size={14} />
          </button>
        )
      }
    >
      {on && (
        <>
          <div className="row gap">
            <Segmented
              value={layout}
              testid="al-direction"
              onChange={(v) => set({ layout: v }, 'Arah auto layout')}
              options={[
                { value: 'vertical', icon: 'arrow-down', title: 'Vertikal' },
                { value: 'horizontal', icon: 'arrow-right', title: 'Horizontal' },
              ]}
            />
            <button className={`iconbtn ${node.wrap ? 'on' : ''}`} title="Bungkus (wrap)" aria-label="Bungkus" disabled={!horizontal} onClick={() => set({ wrap: node.wrap ? null : true }, 'Wrap')}>
              <Icon name="wrap-text" size={14} />
            </button>
            <button className={`iconbtn ${j === 'space_between' ? 'on' : ''}`} title="Jarak otomatis (space between)" aria-label="Jarak otomatis" onClick={() => set({ justifyContent: j === 'space_between' ? null : 'space_between' }, 'Jarak otomatis')}>
              <Icon name="move-horizontal" size={14} />
            </button>
          </div>
          <div className="al-grid-row">
            <div className="al-grid" role="grid" aria-label="Perataan" data-testid="al-align">
              {[0, 1, 2].map((row) =>
                [0, 1, 2].map((col) => (
                  <button
                    key={`${row}${col}`}
                    className={cellOn(row, col) ? 'on' : ''}
                    aria-label={`Ratakan ${['atas', 'tengah', 'bawah'][row]} ${['kiri', 'tengah', 'kanan'][col]}`}
                    onClick={() => {
                      const main = horizontal ? col : row;
                      const cross = horizontal ? row : col;
                      set({ justifyContent: j === 'space_between' ? 'space_between' : main === 0 ? null : AX[main], alignItems: cross === 0 ? null : AX[cross] }, 'Perataan');
                    }}
                  >
                    <i />
                  </button>
                )),
              )}
            </div>
            <div className="al-fields">
              <NumberField icon={horizontal ? 'between-vertical-start' : 'between-horizontal-start'} title="Jarak antar item" value={j === 'space_between' ? 'mixed' : num(r(node.gap)) ?? 0} min={0} testid="al-gap" onPreview={(v) => preview({ gap: v })} onCancel={cancel} onCommit={(v) => set({ gap: Math.round(v) }, 'Jarak')} />
              <NumberField icon="move-horizontal" title="Padding horizontal" value={num(ph) ?? 'mixed'} min={0} testid="al-pad-h" onCommit={(v) => set({ padding: [num(pv) ?? 0, Math.round(v)] }, 'Padding')} />
              <NumberField icon="move-vertical" title="Padding vertikal" value={num(pv) ?? 'mixed'} min={0} testid="al-pad-v" onCommit={(v) => set({ padding: [Math.round(v), num(ph) ?? 0] }, 'Padding')} />
            </div>
          </div>
          <label className="check">
            <input type="checkbox" checked={node.alignItems === 'stretch'} onChange={(e) => set({ alignItems: e.target.checked ? 'stretch' : null }, 'Regangkan anak')} /> Regangkan anak (stretch)
          </label>
        </>
      )}
      <label className="check">
        <input type="checkbox" checked={!!(node.clip ?? parentIdOf(doc, id) == null)} onChange={(e) => set({ clip: e.target.checked }, 'Potong isi')} /> Potong isi yang meluap
      </label>
    </Section>
  );
}

const WEIGHTS = [300, 400, 500, 600, 700, 800];
function TextSection({ editor, doc, nodes, set, preview, cancel }) {
  const v = (k, d) => same(nodes.map((n) => n[k] ?? d));
  const fam = v('fontFamily', 'Inter');
  return (
    <Section title="Teks" testid="text-section">
      {nodes.length === 1 && (
        <textarea
          className="text-content"
          defaultValue={nodes[0].content}
          key={nodes[0].id + nodes[0].content}
          rows={2}
          data-testid="prop-content"
          onBlur={(e) => e.target.value !== nodes[0].content && set({ content: e.target.value }, 'Edit teks')}
        />
      )}
      <TextField value={fam === 'mixed' ? '' : fam} placeholder="Font (Google Fonts)" onCommit={(x) => set({ fontFamily: x || null }, 'Font')} testid="prop-font" />
      <div className="grid2">
        <NumberField icon="type" title="Ukuran" value={num(resolveValue(doc, v('fontSize', 16))) ?? 'mixed'} min={1} testid="prop-fontsize" onPreview={(x) => preview({ fontSize: x })} onCancel={cancel} onCommit={(x) => set({ fontSize: x }, 'Ukuran teks')} />
        <select value={String(resolveValue(doc, v('fontWeight', 400)))} aria-label="Ketebalan" onChange={(e) => set({ fontWeight: Number(e.target.value) }, 'Ketebalan')}>
          {v('fontWeight', 400) === 'mixed' && <option value="mixed">Campuran</option>}
          {WEIGHTS.map((w) => (
            <option key={w} value={w}>
              {w}
            </option>
          ))}
        </select>
        <NumberField icon="baseline" title="Tinggi baris" value={v('lineHeight', 1.4)} step={0.05} min={0.5} onCommit={(x) => set({ lineHeight: Math.round(x * 100) / 100 }, 'Tinggi baris')} />
        <NumberField icon="letter-text" title="Spasi huruf" value={v('letterSpacing', 0)} step={0.1} onCommit={(x) => set({ letterSpacing: x || null }, 'Spasi huruf')} />
      </div>
      <div className="row gap">
        <Segmented
          value={v('textAlign', 'left')}
          onChange={(x) => set({ textAlign: x === 'left' ? null : x }, 'Rata teks')}
          options={[
            { value: 'left', icon: 'align-left', title: 'Kiri' },
            { value: 'center', icon: 'align-center', title: 'Tengah' },
            { value: 'right', icon: 'align-right', title: 'Kanan' },
          ]}
        />
      </div>
      <div className="pfield">
        <span className="plabel">Warna</span>
        <ColorField value={v('fill', '#111')} doc={doc} testid="prop-textcolor" onCommit={(x) => set({ fill: x }, 'Warna teks')} />
      </div>
    </Section>
  );
}

function JsonSection({ editor, node, id }) {
  const [open, setOpen] = useState(false);
  const [json, setJson] = useState('');
  useEffect(() => {
    if (!open) return;
    const { children, ...rest } = node;
    setJson(JSON.stringify(rest, null, 2));
  }, [node, open]);
  return (
    <Section title="JSON" right={<button className="iconbtn" onClick={() => setOpen(!open)} aria-label="Buka JSON"><Icon name={open ? 'chevron-up' : 'chevron-down'} size={14} /></button>}>
      {open && (
        <>
          <textarea className="mono" value={json} onChange={(e) => setJson(e.target.value)} rows={12} spellCheck={false} />
          <button
            className="primary sm"
            onClick={() => {
              try {
                const obj = JSON.parse(json);
                for (const k of ['id', 'type', '__instanceOf', 'children']) delete obj[k];
                for (const k of Object.keys(node)) if (!(k in obj) && !['id', 'type', 'children', '__instanceOf'].includes(k)) obj[k] = null;
                editor.updateProps([id], obj, 'Edit JSON');
              } catch (e) {
                editor.toast(e.message);
              }
            }}
          >
            Terapkan
          </button>
        </>
      )}
    </Section>
  );
}

function DocPanel({ editor, doc }) {
  const vars = Object.entries(doc.variables || {});
  return (
    <div className="props">
      <div className="muted pad">Klik layer di kanvas atau di daftar layer. Seret area kosong untuk memilih beberapa.</div>
      {vars.length > 0 && (
        <Section title={`Token (${vars.length})`}>
          <div className="tokens">
            {vars.slice(0, 40).map(([k, def]) => {
              const val = resolveValue(doc, '$' + k);
              const isColor = def.type === 'color';
              return (
                <div key={k} className="token" title={JSON.stringify(def.value)}>
                  {isColor && <span className="tswatch" style={{ background: val }} />}
                  <code>{k}</code>
                  {!isColor && <span className="muted">{String(val)}</span>}
                </div>
              );
            })}
          </div>
        </Section>
      )}
      <Section title="Pintasan">
        <div className="shortcuts">
          {[
            ['Spasi + seret', 'Geser kanvas'],
            ['⌘ + scroll / cubit', 'Zoom'],
            ['⇧1 / ⇧2 / ⇧0', 'Paskan semua / pilihan / 100%'],
            ['V F R T H', 'Pilih, frame, persegi, teks, tangan'],
            ['⌘ klik', 'Pilih layer terdalam'],
            ['Klik ganda', 'Masuk ke frame / edit teks'],
            ['⇧ seret', 'Kunci sumbu / rasio'],
            ['⌥ seret', 'Duplikat / ubah ukuran dari tengah'],
            ['⌥ arahkan', 'Ukur jarak'],
            ['⇧A', 'Auto layout'],
            ['⌘G / ⇧⌘G', 'Grup / pisah'],
            ['⌘] ⌘[', 'Urutan maju / mundur'],
            ['⌘D', 'Duplikat'],
            ['⇧⌘H / ⇧⌘L', 'Sembunyikan / kunci'],
            ['↵ / ⇧↵', 'Pilih anak / induk'],
          ].map(([k, d]) => (
            <div key={k} className="sc">
              <kbd>{k}</kbd>
              <span>{d}</span>
            </div>
          ))}
        </div>
      </Section>
    </div>
  );
}

export { api };
