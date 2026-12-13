// Incremental DOM renderer: document -> DOM, one element per node, keyed by id.
// The document is immutable with structural sharing, so an unchanged node is the same object as last
// time and its whole subtree is skipped. A drag that changes one node re-renders only that node's spine.
import { nodeSpec, makeCtx, styleText, fontLinks } from '@shared/render.js';
import { components } from '@shared/doc.js';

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

export class Renderer {
  constructor(world) {
    this.world = world;
    this.gen = 0; // bumps when variables/components change (every node must re-resolve)
    this.lastVars = null;
    this.lastComps = null;
    this.editingId = null;
    this.renders = 0;
  }

  render(doc, theme = 'light') {
    this.renders++;
    const comps = components(doc);
    const compsChanged = !this.lastComps || Object.keys(comps).length !== Object.keys(this.lastComps).length || Object.entries(comps).some(([k, v]) => this.lastComps[k] !== v);
    if (doc.variables !== this.lastVars || compsChanged) this.gen++;
    this.lastVars = doc.variables;
    this.lastComps = comps;
    const ctx = makeCtx(doc, { theme, comps, mode: 'canvas' });
    this.reconcileChildren(this.world, doc.children, ctx, null, true);
    ensureFonts(fontLinks(ctx.fonts));
  }

  reconcileChildren(parentEl, list, ctx, layout, isTop) {
    const old = new Map();
    for (const c of [...parentEl.children]) {
      if (!c.__mp) continue;
      if (old.has(c.__mp.id)) c.remove(); // never two elements for one id
      else old.set(c.__mp.id, c);
    }
    let prev = null;
    for (const child of list) {
      const was = old.get(child.id);
      const el = this.reconcile(child, was, ctx, layout, isTop);
      if (!el) continue; // hidden: its old element (if any) stays in `old` and is removed below
      old.delete(child.id);
      // the tag changed (text <-> frame under the same id, e.g. Replace): the new element takes its place
      if (was && was !== el) was.remove();
      const want = prev ? prev.nextSibling : parentEl.firstChild;
      if (el !== want) parentEl.insertBefore(el, want);
      prev = el;
    }
    for (const el of old.values()) el.remove();
  }

  reconcile(node, el, ctx, parentLayout, isTop) {
    const theme = ctx.theme;
    const m = el?.__mp;
    if (m && m.node === node && m.gen === this.gen && m.layout === parentLayout && m.isTop === isTop && m.theme === theme && node.id !== this.editingId && !m.editing) return el;
    const spec = nodeSpec(node, ctx, parentLayout, isTop);
    if (!spec) return null;
    if (!el || el.tagName !== spec.tag.toUpperCase()) {
      el = document.createElement(spec.tag);
    }
    // attributes
    for (const a of ['data-id', 'data-type', 'data-name', 'data-clip', 'data-illus']) {
      const v = spec.attrs[a];
      if (v === undefined) {
        if (el.hasAttribute(a)) el.removeAttribute(a);
      } else if (el.getAttribute(a) !== String(v)) el.setAttribute(a, v);
    }
    if (node.locked) el.setAttribute('data-locked', '1');
    else el.removeAttribute('data-locked');
    const css = styleText(spec.st);
    if (m?.css !== css) el.style.cssText = css;
    const editing = spec.node.id === this.editingId;
    if (spec.html != null) {
      if (m?.html !== spec.html) el.innerHTML = spec.html;
    } else if (spec.text != null) {
      if (!editing && (m?.text !== spec.text || m?.editing)) el.textContent = spec.text;
    } else if (spec.children) {
      this.reconcileChildren(el, spec.children, spec.ctx, spec.layout, false);
    }
    el.__mp = { id: node.id, node, gen: this.gen, layout: parentLayout, isTop, theme, css, html: spec.html, text: spec.text, editing };
    return el;
  }

  elementFor(id) {
    return this.world.querySelector(`[data-id="${CSS.escape(id)}"]`);
  }
}
