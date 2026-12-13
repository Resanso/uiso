// Reads layout from the rendered DOM and converts it to world coordinates.
// The browser does the flexbox layout; this module only measures. Results are cached until the next
// render (world coordinates do not change when the camera pans or zooms).
import { getNode, ancestorsOf } from '@shared/ops.js';
import { ownerId } from '@shared/selection.js';

const R = (v) => Math.round(v * 100) / 100;

export class Geometry {
  constructor(canvasEl, worldEl, renderer, getView, getDoc) {
    this.canvas = canvasEl;
    this.world = worldEl;
    this.renderer = renderer;
    this.getView = getView;
    this.getDoc = getDoc;
    this.cache = new Map();
    this.origins = new Map();
  }
  invalidate() {
    this.cache.clear();
    this.origins.clear();
  }
  screenOrigin() {
    const r = this.canvas.getBoundingClientRect();
    const v = this.getView();
    return { left: r.left + v.x, top: r.top + v.y, z: v.z, rect: r };
  }
  /** World box {x,y,w,h,rot} of a rendered node, or null. */
  box(id) {
    if (this.cache.has(id)) return this.cache.get(id);
    const el = this.renderer.elementFor(id);
    let b = null;
    if (el) {
      const o = this.screenOrigin();
      const r = el.getBoundingClientRect();
      const rot = this.rotationOf(id);
      if (rot) {
        const cx = (r.left + r.width / 2 - o.left) / o.z;
        const cy = (r.top + r.height / 2 - o.top) / o.z;
        const w = el.offsetWidth;
        const h = el.offsetHeight;
        b = { x: R(cx - w / 2), y: R(cy - h / 2), w, h, rot };
      } else {
        b = { x: R((r.left - o.left) / o.z), y: R((r.top - o.top) / o.z), w: R(r.width / o.z), h: R(r.height / o.z), rot: 0 };
      }
    }
    this.cache.set(id, b);
    return b;
  }
  rotationOf(id) {
    const doc = this.getDoc();
    const own = ownerId(id);
    let rot = 0;
    const n = getNode(doc, own);
    if (n?.rotation && own === id) rot += n.rotation;
    for (const a of ancestorsOf(doc, own)) rot += getNode(doc, a)?.rotation || 0;
    return rot;
  }
  /** World position of a parent's content origin (where a child with x=0,y=0 sits). */
  origin(id) {
    if (id == null) return [0, 0];
    if (this.origins.has(id)) return this.origins.get(id);
    const b = this.box(id);
    const el = this.renderer.elementFor(id);
    const o = b ? [R(b.x + (el?.clientLeft || 0)), R(b.y + (el?.clientTop || 0))] : [0, 0];
    this.origins.set(id, o);
    return o;
  }
  /** Node ids under a screen point, from the top-level node to the deepest one. */
  chainAt(clientX, clientY, exclude = null) {
    const els = document.elementsFromPoint(clientX, clientY);
    for (const el of els) {
      if (!this.world.contains(el)) continue;
      const hit = el.closest('[data-id]');
      if (!hit || !this.world.contains(hit)) continue;
      if (exclude && exclude.some((x) => hit === x || x.contains(hit))) continue;
      const chain = [];
      let cur = hit;
      while (cur && cur !== this.world) {
        if (cur.dataset?.id) chain.unshift(cur.dataset.id);
        cur = cur.parentElement;
      }
      return chain;
    }
    return [];
  }
  geo() {
    return { box: (id) => this.box(id) || { x: 0, y: 0, w: 0, h: 0, rot: 0 }, origin: (id) => this.origin(id) };
  }
}
