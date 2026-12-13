// Product-visual capabilities: vector paths, layer blur, outline shadows, and `illustration` frames
// (treated as one picture by the critique, like a screenshot on a real page).
import { describe, it, expect } from 'vitest';
import { standaloneHtml } from '../../shared/render.js';
import { validateNode } from '../../shared/doc.js';
import { critique } from '../../server/design/critique.js';

const D = (children) => ({ version: 1, name: 'T', variables: { 'color.ink': { type: 'color', value: { light: '#111111', dark: '#eeeeee' } } }, children });

describe('path node', () => {
  it('renders an inline SVG that fills its box, with color/variable fills and gradient defs', () => {
    const n = { id: 'v1', type: 'path', width: 120, height: 60, paths: [
      { d: 'M0 60 L40 10 L80 60 Z', fill: '$color.ink' },
      { d: 'M0 0 H120 V20 H0 Z', fill: { type: 'gradient', angle: 90, stops: [{ color: '#ff0000', position: 0 }, { color: '#0000ff', position: 1 }] }, opacity: 0.5 },
      { d: 'M10 50 C 30 20, 60 20, 110 50', stroke: { color: '#00aa00', thickness: 3 } },
    ] };
    const html = standaloneHtml(D([{ id: 'S', type: 'frame', width: 200, height: 100, layout: 'none', children: [n] }]), [{ id: 'S', type: 'frame', width: 200, height: 100, layout: 'none', children: [n] }]);
    expect(html).toContain('viewBox="0 0 120 60"');
    expect(html).toContain('<path d="M0 60 L40 10 L80 60 Z" fill="#111111"/>');
    expect(html).toMatch(/<linearGradient id="mpg-v1-1f" x1="0" y1="0.5" x2="1" y2="0.5">/);
    expect(html).toContain('fill="url(#mpg-v1-1f)" opacity="0.5"');
    expect(html).toContain('fill="none" stroke="#00aa00" stroke-width="3"');
    // a path's stroke is drawn in the SVG, never as a CSS border on its box
    expect(html).not.toMatch(/border:\s*3px/);
  });
  it('validates: needs d, rejects markup in path data and bad viewBox', () => {
    expect(() => validateNode({ type: 'path', width: 10, height: 10 })).toThrow(/butuh "d"/);
    expect(() => validateNode({ type: 'path', d: 'M0 0"/><script>alert(1)</script>' })).toThrow(/bukan data path/);
    expect(() => validateNode({ type: 'path', d: 'M0 0 L1 1', viewBox: '0 0 x' })).toThrow(/viewBox/);
    expect(validateNode({ type: 'path', d: 'M0 0 L1.5e1 -2 Z', viewBox: '0 0 24 24' }).type).toBe('path');
  });
  it('shadow on a path follows its outline (drop-shadow); layerBlur blurs any node; rotation stays', () => {
    const p = { id: 'v', type: 'path', d: 'M0 0 L10 0 L5 10 Z', width: 10, height: 10, shadow: [{ x: 0, y: 4, blur: 8, color: 'rgba(0,0,0,0.3)' }], rotation: -8 };
    const f = { id: 'g', type: 'frame', width: 50, height: 50, fill: '#ff0', layerBlur: 24, shadow: { x: 0, y: 2, blur: 4, color: '#0002' } };
    const top = { id: 'S', type: 'frame', width: 100, height: 100, layout: 'none', children: [p, f] };
    const html = standaloneHtml(D([top]), [top]);
    expect(html).toContain('filter:drop-shadow(0px 4px 8px rgba(0,0,0,0.3))');
    expect(html).toContain('transform:rotate(-8deg)');
    expect(html).toContain('filter:blur(24px)');
    expect(html).toContain('box-shadow:0px 2px 4px 0px #0002');
    const tw = standaloneHtml(D([top]), [top], { mode: 'tailwind' });
    expect(tw).toContain('[filter:blur(24px)]');
    expect(tw).toContain('<svg');
  });
});

describe('illustration frames in the critique', () => {
  it('the inside of a product visual is not linted against page tokens; the page around it still is', () => {
    const spec = { type: { sizes: [16, 44], body: 16, scale: [{ role: 'small', size: 14 }, { role: 'caption', size: 12 }] }, fonts: { heading: 'Inter', body: 'Inter' }, spacing: { base: 4, scale: [4, 8, 16] }, radius: { sm: 12, md: 24, lg: 32 }, components: { button: { height: 44 } }, layout: { contentWidth: 992 }, color: { tokens: {} } };
    const top = { id: 'S', type: 'frame', name: 'L', children: [
      { id: 'page-lit', type: 'frame', fill: '#123456', padding: 13, cornerRadius: 7 },
      { id: 'mock', type: 'frame', illustration: true, fill: '$color.ink', children: [
        { id: 'phone', type: 'frame', fill: '#0b0b0f', cornerRadius: 46, padding: 10, children: [{ id: 'hud', type: 'text', content: '24 ms', fontSize: 9, fill: '#7CFC00' }] },
        { id: 'art', type: 'path', d: 'M0 0 L1 1', fill: '#ff6a00' },
      ] },
    ] };
    const probe = { page: { w: 1440, h: 1000 }, texts: [], boxes: [], buttons: [], containers: [], sections: [], bgAreas: [], borders: [], gradients: 0, gradientText: 0, shadows: 0, accentArea: 0 };
    const r = critique({ doc: { variables: {}, children: [] }, top, probe, problems: {}, spec });
    const ids = (id) => r.checks.find((c) => c.id === id).nodes;
    expect(ids('color-tokens')).toEqual(['page-lit']);
    expect(ids('radius')).toEqual(['page-lit']);
    expect(ids('spacing-grid')).toEqual(['page-lit']);
    expect(ids('size-tokens')).toEqual([]);
  });
});
