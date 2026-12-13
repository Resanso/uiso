// Editor: ties the document client, renderer, geometry, overlay and input together and owns the UI state
// (selection, tool, camera, text editing). Panels read it through useEditor(); the canvas engine itself
// never goes through React.
import { getNode, parentIdOf, childrenOf, clone, diffDocs } from '@shared/ops.js';
import * as D from '@shared/doc.js';
import * as C from '@shared/commands.js';
import { layoutOf, isAbsolute, topMost, ownerId } from '@shared/selection.js';
import { union, aabb } from '@shared/geom.js';
import { Renderer } from './renderer.js';
import { Geometry } from './geometry.js';
import { Overlay } from './overlay.js';
import { Interaction } from './interaction.js';

const MIN_Z = 0.02;
const MAX_Z = 64;
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

export class Editor {
  constructor(client) {
    this.client = client;
    this.doc = client.doc;
    this.selection = [];
    this.hover = null;
    this.hoverFromLayers = false;
    this.tool = 'select';
    this.view = { x: 80, y: 80, z: 0.4 };
    this.editingTextId = null;
    this.guides = [];
    this.measure = [];
    this.marquee = null;
    this.dropTarget = null;
    this.insertion = null;
    this.ghost = null;
    this.drag = null;
    this.clip = null;
    this.followAi = true;
    this.listeners = new Set();
    this.ui = this.makeUi();
    this.renderQueued = false;
    this.panelTimer = null;
    this.toastFn = () => {};
    this.renameFn = () => {};
    this.mounted = false;
    this.stats = { frames: 0 };
    client.subscribe((doc, info) => this.onDoc(doc, info));
    client.onEvent((evt) => this.onEvent(evt));
  }

  // ---------- reactive UI snapshot ----------
  makeUi() {
    return {
      selection: this.selection,
      tool: this.tool,
      zoom: this.view.z,
      editingTextId: this.editingTextId,
      history: this.client.history,
      status: this.client.status,
      doc: this.doc,
      hover: this.hover,
    };
  }
  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  getUi = () => this.ui;
  emit() {
    this.ui = this.makeUi();
    for (const fn of this.listeners) fn();
  }

  // ---------- mounting ----------
  mount(canvasEl, worldEl, overlayEl) {
    this.canvasEl = canvasEl;
    this.worldEl = worldEl;
    this.renderer = new Renderer(worldEl);
    this.geometry = new Geometry(canvasEl, worldEl, this.renderer, () => this.view, () => this.doc);
    this.overlay = new Overlay(overlayEl, this);
    this.input = new Interaction(this, canvasEl);
    this.onWheel = this.onWheel.bind(this);
    this.onKeyDown = this.onKeyDown.bind(this);
    this.onKeyUp = this.onKeyUp.bind(this);
    this.onCopy = this.onCopy.bind(this);
    this.onCut = this.onCut.bind(this);
    this.onPaste = this.onPaste.bind(this);
    this.onBlur = () => {
      this.input.keys.space = false;
    };
    canvasEl.addEventListener('wheel', this.onWheel, { passive: false });
    // Safari pinch
    canvasEl.addEventListener('gesturestart', (e) => e.preventDefault());
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('copy', this.onCopy);
    window.addEventListener('cut', this.onCut);
    window.addEventListener('paste', this.onPaste);
    window.addEventListener('blur', this.onBlur);
    this.ro = new ResizeObserver(() => this.overlay.resize());
    this.ro.observe(canvasEl);
    this.overlay.resize();
    this.applyView();
    this.mounted = true;
    if (this.doc) this.renderNow();
  }
  unmount() {
    if (!this.mounted) return;
    this.mounted = false;
    this.canvasEl.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('copy', this.onCopy);
    window.removeEventListener('cut', this.onCut);
    window.removeEventListener('paste', this.onPaste);
    window.removeEventListener('blur', this.onBlur);
    this.ro.disconnect();
    this.input.destroy();
    this.overlay.destroy();
  }

  // ---------- document ----------
  onDoc(doc, info = {}) {
    this.doc = doc;
    // drop selection entries that no longer exist
    const sel = this.selection.filter((id) => getNode(doc, ownerId(id)));
    if (sel.length !== this.selection.length) this.selection = sel;
    if (this.editingTextId && !getNode(doc, ownerId(this.editingTextId))) this.endTextEdit(false);
    if (this.hover && !getNode(doc, ownerId(this.hover))) this.hover = null;
    this.scheduleRender();
    if (info.origin === 'ai' && info.focus?.length) {
      const id = [...info.focus].reverse().find((f) => getNode(doc, ownerId(f)));
      if (id) {
        this.overlay?.setAi({ active: true, id });
        this.pendingFollow = id;
      }
    }
    if (info.origin === 'preview') {
      // panels: throttle while a gesture streams previews
      if (!this.panelTimer) this.panelTimer = setTimeout(() => ((this.panelTimer = null), this.emit()), 120);
    } else this.emit();
  }
  onEvent(evt) {
    if (evt.type === 'critique') {
      this.lastFailNodes = evt.pass ? [] : evt.failNodes || [];
      if (this.lastFailNodes.length) this.overlay?.setFlash(this.lastFailNodes);
    } else if (evt.type === 'phase' && evt.phase === 'revisi' && this.lastFailNodes?.length) this.overlay?.setFlash(this.lastFailNodes, { color: '#d9734a', ms: 4000 });
    if (evt.type === 'tool_run') this.overlay?.setAi({ active: true, title: evt.title });
    else if (evt.type === 'done' || evt.type === 'error') this.overlay?.setAi({ active: false });
    else if (evt.type === '__conflict') this.toast('Sebagian editmu bentrok dengan perubahan AI dan dibatalkan.');
    else if (evt.type === '__error') this.toast(evt.text);
    else if (evt.type === '__status' || evt.type === '__history') this.emit();
  }
  scheduleRender() {
    if (!this.mounted || this.renderQueued) return;
    this.renderQueued = true;
    requestAnimationFrame(() => {
      if (this.renderQueued) this.renderNow();
    });
  }
  /** Bring the DOM up to date now if a render is queued (hit tests must never see a stale frame). */
  flushRender() {
    if (this.renderQueued) this.renderNow();
  }
  renderNow() {
    this.renderQueued = false;
    if (!this.mounted || !this.doc) return;
    this.renderer.render(this.doc);
    this.geometry.invalidate();
    this.overlay.markDirty();
    this.stats.frames++;
    if (this.pendingFollow && this.followAi) {
      const id = this.pendingFollow;
      this.pendingFollow = null;
      this.revealIfOffscreen(id);
    }
  }

  // ---------- transactions ----------
  preview(ops) {
    this.client.setPreview(ops);
  }
  commitPreview(label) {
    const ops = this.client.preview;
    this.client.commit(ops || [], label);
  }
  commit(ops, label) {
    try {
      return this.client.commit(ops, label);
    } catch (e) {
      this.client.setPreview(null);
      this.toast(e.message);
      return null;
    }
  }
  run(res) {
    if (!res) return;
    if (res.error) return this.toast(res.error);
    if (!res.ops?.length) return;
    this.commit(res.ops, res.label);
    if (res.select) this.select(res.select);
  }
  /** Set props on layers; instance children ("inst/child") write the instance overrides. */
  updateProps(ids, props, label = 'Ubah properti') {
    const ops = [];
    const plain = ids.filter((id) => !String(id).includes('/'));
    for (const id of plain) ops.push({ op: 'set', id, props });
    const inst = ids.filter((id) => String(id).includes('/'));
    if (inst.length) {
      const tmp = clone(this.client.confirmedPlusPending());
      for (const id of inst) D.update(tmp, id, props);
      ops.push(...diffDocs(this.client.confirmedPlusPending(), tmp));
    }
    this.commit(ops, label);
  }
  expandedNode(id) {
    const s = String(id);
    if (!s.includes('/')) return getNode(this.doc, s);
    const inst = getNode(this.doc, ownerId(s));
    if (!inst || inst.type !== 'ref') return null;
    const ex = D.expandRef(this.doc, inst);
    let hit = null;
    D.walk([ex], (m) => {
      if (m.id === s) hit = m;
    });
    return hit;
  }

  // ---------- selection / tools ----------
  select(ids, { silent = false } = {}) {
    const next = [...new Set(ids)].filter(Boolean);
    if (next.length === this.selection.length && next.every((id, i) => id === this.selection[i])) return;
    this.selection = next;
    this.overlay?.markDirty();
    this.emit();
  }
  toggleSelect(id) {
    if (this.selection.includes(id)) this.select(this.selection.filter((s) => s !== id));
    else this.select([...this.selection, id]);
  }
  setHover(id, fromLayers = false) {
    if (this.hover === id && this.hoverFromLayers === fromLayers) return;
    this.hover = id;
    this.hoverFromLayers = fromLayers;
    this.overlay?.markDirty();
  }
  setTool(t) {
    if (this.tool === t) return;
    this.tool = t;
    this.overlay?.markDirty();
    this.emit();
  }
  toast(m) {
    this.toastFn(m);
  }
  renameRequest(id) {
    this.renameFn(id);
  }

  // ---------- camera ----------
  applyView() {
    if (!this.worldEl) return;
    const v = this.view;
    this.worldEl.style.transform = `translate(${v.x}px, ${v.y}px) scale(${v.z})`;
    this.overlay?.markDirty();
  }
  setView(v) {
    const z = Math.min(MAX_Z, Math.max(MIN_Z, v.z));
    this.view = { x: v.x, y: v.y, z };
    this.applyView();
    this.geometry?.origins.clear();
    if (!this.zoomEmitQueued) {
      this.zoomEmitQueued = true;
      requestAnimationFrame(() => {
        this.zoomEmitQueued = false;
        if (this.ui.zoom !== this.view.z) this.emit();
      });
    }
  }
  screenToWorld(clientX, clientY) {
    const r = this.canvasEl.getBoundingClientRect();
    return [(clientX - r.left - this.view.x) / this.view.z, (clientY - r.top - this.view.y) / this.view.z];
  }
  zoomAt(factor, cx, cy) {
    const v = this.view;
    const z = Math.min(MAX_Z, Math.max(MIN_Z, v.z * factor));
    this.setView({ z, x: cx - ((cx - v.x) * z) / v.z, y: cy - ((cy - v.y) * z) / v.z });
  }
  zoomCenter(factor) {
    const r = this.canvasEl.getBoundingClientRect();
    this.zoomAt(factor, r.width / 2, r.height / 2);
  }
  zoomTo(z) {
    const r = this.canvasEl.getBoundingClientRect();
    this.zoomAt(z / this.view.z, r.width / 2, r.height / 2);
  }
  fitBoxes(boxes, { pad = 64, maxZ = 1 } = {}) {
    if (!boxes.length) return;
    const bb = union(boxes);
    const r = this.canvasEl.getBoundingClientRect();
    const z = Math.min(maxZ, (r.width - pad * 2) / Math.max(bb.w, 1), (r.height - pad * 2) / Math.max(bb.h, 1));
    this.setView({ z, x: (r.width - bb.w * z) / 2 - bb.x * z, y: (r.height - bb.h * z) / 2 - bb.y * z });
  }
  zoomToFit() {
    const boxes = this.doc.children.filter((n) => n.visible !== false).map((n) => this.geometry.box(n.id)).filter(Boolean);
    this.fitBoxes(boxes.map(aabb), { maxZ: 1 });
  }
  zoomToSelection() {
    const boxes = this.selection.map((id) => this.geometry.box(id)).filter(Boolean);
    if (boxes.length) this.fitBoxes(boxes.map(aabb), { maxZ: 8 });
  }
  revealIfOffscreen(id) {
    const b = this.geometry.box(id);
    if (!b) return;
    const r = this.canvasEl.getBoundingClientRect();
    const v = this.view;
    const sx = b.x * v.z + v.x;
    const sy = b.y * v.z + v.y;
    const pad = 60;
    const visible = sx < r.width - pad && sx + Math.min(b.w * v.z, 240) > pad && sy < r.height - pad && sy + Math.min(b.h * v.z, 160) > pad;
    if (visible || this.input?.g) return; // never move the camera under the user's hands
    const target = { z: v.z, x: b.w * v.z < r.width - 2 * pad ? (r.width - b.w * v.z) / 2 - b.x * v.z : pad - b.x * v.z, y: b.h * v.z < r.height - 2 * pad ? (r.height - b.h * v.z) / 2 - b.y * v.z : pad - b.y * v.z };
    this.glide(target);
  }
  glide(target) {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return this.setView(target);
    const from = { ...this.view };
    const t0 = performance.now();
    const step = (t) => {
      if (this.input?.g) return; // user took over
      const k = Math.min(1, (t - t0) / 450);
      const e = 1 - Math.pow(1 - k, 3);
      this.setView({ z: from.z + (target.z - from.z) * e, x: from.x + (target.x - from.x) * e, y: from.y + (target.y - from.y) * e });
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  onWheel(e) {
    e.preventDefault();
    const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    const dx = e.deltaX * scale;
    const dy = e.deltaY * scale;
    const r = this.canvasEl.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) {
      // pinch (trackpad sends ctrl+wheel) or ctrl/cmd + scroll
      const factor = Math.exp(-dy * (e.ctrlKey && Math.abs(dy) < 50 ? 0.01 : 0.002));
      this.zoomAt(factor, e.clientX - r.left, e.clientY - r.top);
    } else if (e.shiftKey && !dx) {
      this.setView({ ...this.view, x: this.view.x - dy });
    } else {
      this.setView({ ...this.view, x: this.view.x - dx, y: this.view.y - dy });
    }
    this.input.hover(e);
  }

  // ---------- text editing ----------
  startTextEdit(id, { created = false } = {}) {
    if (this.editingTextId) this.endTextEdit(true);
    const node = this.expandedNode(id);
    if (!node || node.type !== 'text') return;
    this.renderNow();
    const el = this.renderer.elementFor(id);
    if (!el) return;
    this.renderer.editingId = id;
    this.editingTextId = id;
    this.editCreated = created;
    this.editOriginal = node.content;
    try {
      el.contentEditable = 'plaintext-only';
    } catch {
      el.contentEditable = 'true';
    }
    if (el.contentEditable !== 'plaintext-only') el.contentEditable = 'true';
    el.spellcheck = false;
    el.style.outline = 'none';
    el.style.cursor = 'text';
    if (!node.content) el.style.minWidth = '2px';
    el.focus();
    const range = document.createRange();
    range.selectNodeContents(el);
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(range);
    this.editKey = (e) => {
      if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
        e.preventDefault();
        e.stopPropagation();
        this.endTextEdit(true);
      }
      e.stopPropagation();
    };
    this.editBlur = () => this.endTextEdit(true);
    this.editInput = () => {
      this.geometry.invalidate();
      this.overlay.markDirty();
    };
    el.addEventListener('keydown', this.editKey);
    el.addEventListener('blur', this.editBlur);
    el.addEventListener('input', this.editInput);
    this.editEl = el;
    this.overlay.markDirty();
    this.emit();
  }
  endTextEdit(commit) {
    const id = this.editingTextId;
    if (!id) return;
    const el = this.editEl;
    this.editingTextId = null;
    this.renderer.editingId = null;
    if (el) {
      el.removeEventListener('keydown', this.editKey);
      el.removeEventListener('blur', this.editBlur);
      el.removeEventListener('input', this.editInput);
      el.contentEditable = 'false';
      el.removeAttribute('contenteditable');
      el.style.minWidth = '';
      el.style.cursor = '';
    }
    const text = el ? el.innerText.replace(/\n$/, '') : this.editOriginal;
    this.editEl = null;
    window.getSelection()?.removeAllRanges();
    if (commit && getNode(this.doc, ownerId(id))) {
      if (this.editCreated && !text.trim()) {
        this.commit([{ op: 'delete', id }], 'Hapus teks kosong');
        this.select([]);
      } else if (text !== this.editOriginal) {
        this.updateProps([id], { content: text }, 'Edit teks');
      } else this.scheduleRender();
    } else this.scheduleRender();
    // force the element to re-render from the document
    if (el?.__mp) el.__mp.editing = true;
    this.scheduleRender();
    this.canvasEl.focus({ preventScroll: true });
    this.emit();
  }

  // ---------- clipboard ----------
  inEditable(target) {
    const t = target || document.activeElement;
    if (!t) return false;
    if (t.isContentEditable) return true;
    const tag = t.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  }
  onCopy(e) {
    if (this.inEditable(e.target) || !this.selection.length) return;
    this.clip = C.copyNodes(this.doc, this.selection, this.geometry.geo());
    if (!this.clip.nodes.length) return;
    e.clipboardData.setData('text/plain', JSON.stringify(this.clip));
    e.preventDefault();
    this.toast(`${this.clip.nodes.length} layer disalin`);
  }
  onCut(e) {
    if (this.inEditable(e.target) || !this.selection.length) return;
    this.onCopy(e);
    this.run(C.deleteNodes(this.doc, this.selection));
  }
  async onPaste(e) {
    if (this.inEditable(e.target)) return;
    const dt = e.clipboardData;
    const text = dt?.getData('text/plain');
    let clip = null;
    if (text) {
      try {
        const j = JSON.parse(text);
        if (j?.kind === 'mini-pen/nodes') clip = j;
      } catch {}
    }
    const file = [...(dt?.files || [])].find((f) => f.type.startsWith('image/'));
    if (!clip && file) {
      e.preventDefault();
      return this.pasteImage(file);
    }
    if (!clip && text && text.trim() && !text.trim().startsWith('{')) {
      // plain text -> a text layer
      e.preventDefault();
      const [cx, cy] = this.viewCenter();
      const { parentId } = this.pasteTarget();
      const res = C.createNode(this.doc, 'text', parentId, { x: cx, y: cy, w: 0, h: 0 }, this.geometry.geo(), { content: text.slice(0, 5000) });
      return this.run(res);
    }
    clip = clip || this.clip;
    if (!clip) return;
    e.preventDefault();
    this.pasteClip(clip);
  }
  pasteTarget() {
    const sel = topMost(this.doc, this.selection.filter((id) => !String(id).includes('/')));
    if (sel.length === 1) {
      const n = getNode(this.doc, sel[0]);
      if (n?.type === 'frame' && n.role !== 'reference' && !n.group) return { parentId: n.id, index: null };
      const p = parentIdOf(this.doc, sel[0]);
      return { parentId: p ?? null, index: childrenOf(this.doc, p ?? null).findIndex((c) => c.id === sel[0]) + 1 };
    }
    return { parentId: null, index: null };
  }
  pasteClip(clip) {
    const t = this.pasteTarget();
    // pasting a frame into itself (copied then pasted with it selected) goes next to it instead
    if (t.parentId && clip.nodes.some((n) => n.id === t.parentId)) {
      const p = parentIdOf(this.doc, t.parentId);
      t.parentId = p ?? null;
      t.index = null;
    }
    this.run(C.paste(this.doc, clip, t, this.geometry.geo()));
  }
  async pasteImage(file) {
    const data = await new Promise((r) => {
      const fr = new FileReader();
      fr.onload = () => r(fr.result);
      fr.readAsDataURL(file);
    });
    try {
      const res = await fetch('/api/asset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image: data }) }).then((r) => r.json());
      if (!res.url) throw new Error(res.error || 'upload gagal');
      const scale = Math.min(1, 800 / res.width);
      const [cx, cy] = this.viewCenter();
      const { parentId } = this.pasteTarget();
      const w = Math.round(res.width * scale);
      const h = Math.round(res.height * scale);
      const out = C.createNode(this.doc, 'rect', parentId, { x: cx - w / 2, y: cy - h / 2, w, h }, this.geometry.geo(), { name: 'Gambar', fill: { type: 'image', url: res.url, mode: 'fill' } });
      this.run(out);
    } catch (err) {
      this.toast(err.message);
    }
  }
  viewCenter() {
    const r = this.canvasEl.getBoundingClientRect();
    return this.screenToWorld(r.left + r.width / 2, r.top + r.height / 2);
  }

  // ---------- keyboard ----------
  onKeyUp(e) {
    if (e.code === 'Space') {
      this.input.keys.space = false;
      if (!this.input.g) this.input.setCursor('');
    }
    if (e.key === 'Alt') {
      this.measure = [];
      this.overlay.markDirty();
    }
    this.input.modifiers(e);
  }
  onKeyDown(e) {
    if (this.inEditable(e.target)) return;
    const mod = isMac ? e.metaKey : e.ctrlKey;
    const k = e.key.toLowerCase();
    const sel = this.selection;
    const geo = this.geometry.geo();
    this.input.modifiers(e);
    const done = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (e.code === 'Space') {
      if (!e.repeat) {
        this.input.keys.space = true;
        if (!this.input.g) this.input.setCursor('grab');
      }
      return done();
    }
    if (e.key === 'Alt' && this.input.lastMove) {
      this.input.hover(Object.assign(this.input.lastMove, {}));
    }
    // undo / redo
    if (mod && k === 'z') {
      done();
      return e.shiftKey ? this.client.redo() : this.client.undo();
    }
    if (mod && k === 'y') {
      done();
      return this.client.redo();
    }
    // zoom
    if ((mod && (e.key === '=' || e.key === '+')) || (!mod && e.key === '+')) return done(), this.zoomCenter(1.5);
    if ((mod && e.key === '-') || (!mod && e.key === '-' && !e.shiftKey)) return done(), this.zoomCenter(1 / 1.5);
    if ((e.shiftKey && e.code === 'Digit0') || (mod && e.code === 'Digit0')) return done(), this.zoomTo(1);
    if (e.shiftKey && e.code === 'Digit1') return done(), this.zoomToFit();
    if (e.shiftKey && e.code === 'Digit2') return done(), this.zoomToSelection();
    // tools
    if (!mod && !e.altKey && !e.shiftKey) {
      const tools = { v: 'select', h: 'hand', f: 'frame', a: 'frame', r: 'rect', t: 'text' };
      if (tools[k]) return done(), this.setTool(tools[k]);
    }
    if (e.key === 'Escape') {
      done();
      if (this.tool !== 'select') return this.setTool('select');
      return this.select([]);
    }
    if (mod && k === 'a') {
      done();
      const p = sel.length ? parentIdOf(this.doc, ownerId(sel[0])) ?? null : null;
      return this.select(childrenOf(this.doc, p).filter((n) => !n.locked && n.visible !== false).map((n) => n.id));
    }
    if (!sel.length) return;
    // structure
    if (e.key === 'Delete' || e.key === 'Backspace') return done(), this.run(C.deleteNodes(this.doc, sel));
    if (mod && k === 'd') return done(), this.run(C.duplicate(this.doc, sel, geo));
    if (mod && k === 'g') return done(), this.run(e.shiftKey ? C.ungroup(this.doc, sel, geo) : C.group(this.doc, sel, geo));
    if (mod && e.code === 'BracketRight') return done(), this.run(C.zorder(this.doc, sel, e.altKey ? 'front' : 'forward'));
    if (mod && e.code === 'BracketLeft') return done(), this.run(C.zorder(this.doc, sel, e.altKey ? 'back' : 'backward'));
    if (e.shiftKey && !mod && e.code === 'KeyA') {
      done();
      if (e.altKey) {
        const ids = topMost(this.doc, sel);
        const ops = ids.flatMap((id) => C.removeAutoLayout(this.doc, id, geo).ops);
        return this.commit(ops, 'Hapus auto layout');
      }
      return this.run(C.addAutoLayout(this.doc, sel, geo));
    }
    if (mod && e.shiftKey && k === 'h') {
      done();
      const hide = sel.some((id) => getNode(this.doc, id)?.visible !== false);
      return this.updateProps(sel.filter((id) => !String(id).includes('/')), { visible: hide ? false : null }, hide ? 'Sembunyikan' : 'Tampilkan');
    }
    if (mod && e.shiftKey && k === 'l') {
      done();
      const lock = sel.some((id) => !getNode(this.doc, id)?.locked);
      return this.updateProps(sel.filter((id) => !String(id).includes('/')), { locked: lock ? true : null }, lock ? 'Kunci' : 'Buka kunci');
    }
    if (mod && k === 'r') return done(), this.renameRequest(sel[0]);
    // align (Alt + key, as in Figma)
    if (e.altKey && !mod) {
      const map = { KeyA: 'left', KeyD: 'right', KeyW: 'top', KeyS: 'bottom', KeyH: 'hcenter', KeyV: 'vcenter' };
      if (map[e.code]) return done(), this.run(C.alignNodes(this.doc, sel, map[e.code], geo));
    }
    // hierarchy navigation
    if (e.key === 'Enter') {
      done();
      if (e.shiftKey) {
        const p = parentIdOf(this.doc, ownerId(sel[0]));
        if (p != null) this.select([p]);
        return;
      }
      const n = this.expandedNode(sel[0]);
      if (n?.type === 'text') return this.startTextEdit(sel[0]);
      const kids = (getNode(this.doc, sel[0])?.children || []).filter((c) => c.visible !== false).map((c) => c.id);
      if (kids.length) this.select(kids);
      return;
    }
    if (e.key === 'Tab') {
      done();
      const id = ownerId(sel[sel.length - 1]);
      const p = parentIdOf(this.doc, id) ?? null;
      const sibs = childrenOf(this.doc, p);
      const i = sibs.findIndex((n) => n.id === id);
      const next = sibs[(i + (e.shiftKey ? -1 : 1) + sibs.length) % sibs.length];
      if (next) this.select([next.id]);
      return;
    }
    // nudge / reorder in auto layout
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (arrows[e.key]) {
      done();
      const step = e.shiftKey ? 10 : 1;
      const [ax, ay] = arrows[e.key];
      const ids = topMost(this.doc, sel.filter((id) => !String(id).includes('/')));
      const abs = ids.filter((id) => isAbsolute(this.doc, id));
      if (abs.length) return this.commit(C.nudge(this.doc, abs, ax * step, ay * step).ops, 'Geser');
      // auto-layout children: arrows along the flow move the item earlier/later
      const id = ids[0];
      const p = parentIdOf(this.doc, id);
      const dir = layoutOf(getNode(this.doc, p));
      const delta = dir === 'horizontal' ? ax : ay;
      if (!delta) return;
      const sibs = childrenOf(this.doc, p);
      const i = sibs.findIndex((n) => n.id === id);
      const j = Math.max(0, Math.min(sibs.length - 1, i + delta));
      if (j !== i) this.commit([{ op: 'move', id, parent: p, index: j }], 'Ubah urutan');
    }
  }
}
