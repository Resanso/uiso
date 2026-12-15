// Section- and component-level research: plan, per-section research across domains, choice with sources,
// spec composition (layout source) with product references demoted to brand/mood context.
import { describe, it, expect } from 'vitest';
import { SECTION_VARIANTS, COMPONENT_VARIANTS, DEFAULT_PLAN, sectionPlanPrompt, normalizePlan, sectionResearchPrompt, normalizeSectionResearch, variantsFor, componentOptions, tableText, choosePrompt, resolveComposition, compositionStats, compositionText, servingText, ownerDirectionText, DIRECTION_MAX } from '../../server/design/sections.js';
import { buildSpec, withComposition } from '../../server/design/spec.js';
import { normalizeSignature } from '../../server/design/discover.js';

const cls = { productType: 'AI UI design tool', screenType: 'landing', audience: 'developer dan founder', tone: 'premium' };
const metrics = () => ({
  page: { w: 1440, h: 4000 },
  type: { sizes: [{ size: 64, share: 0.02, weight: 600, lineHeight: 66 }, { size: 32, share: 0.05, weight: 600, lineHeight: 38 }, { size: 16, share: 0.5, weight: 400, lineHeight: 26 }, { size: 14, share: 0.2, weight: 400, lineHeight: 20 }], body: 16, display: 64, displayWeight: 600, displayTracking: -0.03, displayLineHeight: 1.05, families: [{ family: 'Geist', share: 1 }], headingFamily: 'Geist', bodyFamily: 'Geist', distinctSizes: 5 },
  color: { theme: 'light', bg: '#ffffff', surface: '#f6f6f6', border: '#e6e6e6', text: '#111111', muted: '#666666', accent: '#2b59c3', textColors: [], accentShare: 3, gradients: 0, gradientText: 0 },
  spacing: { values: [{ value: 16, count: 20 }], grid4: 95, grid8: 85, sectionPad: 120 },
  radius: { values: [{ radius: 8, count: 5 }], card: 16 },
  button: { height: 40, radius: 8, pill: false, padX: 16, size: 14, weight: 500, style: 'dark' },
  layout: { contentWidth: 1120, sections: 6, gridColumns: [3], cards: 6, nestedCards: 0, nestedPairs: [], shadows: 0, kickers: 0, structure: { screen: 'marketing' } },
  a11y: { lowContrastTexts: 0, texts: 120 },
});
const research = {
  hero: normalizeSectionResearch(
    {
      examples: [
        { variant: 'input-led', label: 'input di tengah', product: 'v0', domain: 'dev tool', url: 'https://v0.dev', elements: ['input'], focal: 'prompt', why: 'nilai terlihat lewat input' },
        { variant: 'source-result', product: 'Mobbin', domain: 'design reference', url: 'https://mobbin.com', why: 'transformasi terlihat' },
        { variant: 'editorial-split-photo', label: 'foto editorial + judul', product: 'Aesop', domain: 'retail', url: 'https://aesop.com', why: 'suasana kuat' },
        { variant: 'x', product: 'Dribbble shot', url: 'https://dribbble.com/shots/1' },
      ],
      components: [{ kind: 'cta-group', variants: [{ variant: 'input-button', product: 'v0', url: 'https://v0.dev', note: 'input + tombol' }] }, { kind: 'not-in-section', variants: [{ variant: 'a' }] }],
    },
    { key: 'hero', kind: 'hero', components: ['cta-group', 'product-window'] },
  ),
};

describe('section research: plan', () => {
  it('catalogs cover landing and app sections and component kinds', () => {
    expect(SECTION_VARIANTS.hero.length).toBeGreaterThanOrEqual(6);
    expect(COMPONENT_VARIANTS.card).toContain('testimonial');
    expect(DEFAULT_PLAN.landing.map((s) => s.kind)).toContain('pricing');
    expect(DEFAULT_PLAN.app.map((s) => s.kind)).toContain('primary');
  });
  it('the plan prompt carries stage 1 (how similar products serve their UI) as input, not as a layout to copy', () => {
    const studied = [{ name: 'Framer', url: 'https://framer.com', skeleton: [{ kind: 'hero', note: 'judul + kanvas' }, { kind: 'logos' }], hero: 'kanvas besar', focal: 'kanvas', look: 'gelap' }];
    expect(servingText(studied)).toMatch(/Framer.*hero \[judul \+ kanvas\] → logos/);
    const p = sectionPlanPrompt({ brief: 'landing uiso', cls, studied });
    expect(p).toMatch(/TAHAP 1/);
    expect(p).toMatch(/JANGAN salin/);
    expect(sectionPlanPrompt({ brief: 'x', cls })).not.toMatch(/TAHAP 1/);
  });
  it('normalizePlan keeps known kinds/components, unique keys, and falls back to the default plan', () => {
    const plan = normalizePlan({ sections: [{ key: 'Hero', kind: 'hero', goal: 'g', components: ['cta-group', 'bogus'] }, { key: 'hero', kind: 'proof', components: ['logo-row'] }, { kind: 'nonsense' }, { key: 'harga', kind: 'pricing', components: ['pricing-card'] }] }, cls);
    expect(plan.map((s) => s.key)).toEqual(['hero', 'hero-2', 'harga']);
    expect(plan[0].components).toEqual(['cta-group']);
    expect(normalizePlan({ sections: [] }, cls).length).toBe(DEFAULT_PLAN.landing.length);
    expect(normalizePlan(null, { screenType: 'dashboard' }).map((s) => s.kind)).toEqual(['nav', 'header', 'primary', 'rail']);
  });
});

describe('section research: across domains, variants, choice with sources', () => {
  it('the research prompt is about ONE section across domains, never copying a product', () => {
    const p = sectionResearchPrompt({ section: { key: 'hero', kind: 'hero', goal: 'g', components: ['cta-group'] }, cls, brief: 'b' });
    expect(p).toMatch(/ONE SECTION/);
    expect(p).toMatch(/ACROSS domains/);
    expect(p).toMatch(/cta-group: primary-secondary/);
  });
  it('normalizes research: drops concept shots, keeps only this section’s components', () => {
    expect(research.hero.examples.map((e) => e.product)).toEqual(['v0', 'Mobbin', 'Aesop', 'Dribbble shot']);
    expect(research.hero.examples[3].url).toBe('');
    expect(research.hero.components.map((c) => c.kind)).toEqual(['cta-group']);
  });
  it('variants on the table = catalog + researched (new variants included), each with its examples', () => {
    const vs = variantsFor({ kind: 'hero' }, research.hero);
    expect(vs.find((v) => v.id === 'input-led')).toMatchObject({ from: 'katalog + riset', examples: [{ product: 'v0' }] });
    expect(vs.find((v) => v.id === 'editorial-split-photo')).toMatchObject({ from: 'riset' });
    expect(vs.length).toBeGreaterThan(SECTION_VARIANTS.hero.length);
    const co = componentOptions({ components: ['cta-group'] }, research.hero);
    expect(co[0].options.find((o) => o.id === 'input-button').examples[0].product).toBe('v0');
    const plan = [{ key: 'hero', kind: 'hero', goal: 'g', content: '', components: ['cta-group'] }];
    expect(tableText(plan, research)).toMatch(/varian input-led: .*contoh: v0 \(dev tool\)/);
    expect(choosePrompt({ brief: 'b', cls, plan, table: 'T' })).toMatch(/bukan yang paling populer/);
  });
  it('resolveComposition uses the model pick with its sources; invalid picks fall back to researched variants', () => {
    const plan = [
      { key: 'hero', kind: 'hero', goal: 'nilai terlihat', content: '', components: ['cta-group'] },
      { key: 'harga', kind: 'pricing', goal: 'harga', content: '', components: ['pricing-card'] },
    ];
    const comp = resolveComposition(plan, research, { sections: [{ key: 'hero', variant: 'source-result', alternatives: ['input-led', 'nope'], why: 'uiso adalah transformasi riset → desain', sources: ['Mobbin', 'Aesop'], focal: 'sumber → hasil', components: [{ kind: 'cta-group', variant: 'input-button', why: 'brief langsung', sources: ['v0'] }] }, { key: 'harga', variant: 'nope' }] });
    const [h, p] = comp.sections;
    expect(h).toMatchObject({ variant: 'source-result', by: 'model', alternatives: ['input-led'], focal: 'sumber → hasil' });
    expect(h.sources.map((s) => s.product)).toEqual(['Mobbin', 'Aesop']);
    expect(h.components[0]).toMatchObject({ kind: 'cta-group', variant: 'input-button', sources: [{ product: 'v0' }] });
    expect(p).toMatchObject({ variant: 'tier-cards', by: 'skor' });
    const st = compositionStats(comp, research);
    expect(st).toMatchObject({ sections: 2, components: 2, decisions: 4, products: 4 });
    expect(st.withSources).toBe(2); // hero + its cta (pricing had no research)
  });
});

describe('composition in the spec: layout source, products as mood', () => {
  const sig = normalizeSignature({ moves: ['Hero kanvas besar seperti Framer'], palette: [{ hex: '#0d1020', job: 'latar' }], skeleton: [{ kind: 'hero' }, { kind: 'logos' }, { kind: 'bento' }], focal: 'kanvas Framer' });
  const base = buildSpec([{ id: 'a', name: 'Framer', metrics: metrics(), signature: sig, structure: { nav: 'topbar', columns: 2, rows: [{ kinds: ['media'] }] }, structureSource: 'dom' }], { roles: { layout: 'a', type: 'a', details: 'a' } });
  const plan = [{ key: 'hero', kind: 'hero', goal: 'g', content: 'brief → layar', components: ['cta-group'] }];
  const comp = { ...resolveComposition(plan, research, null), studied: [{ name: 'Framer', url: 'https://framer.com' }], learned: 'kanvas di layar pertama' };
  it('without composition the product skeleton/focal lead (old behaviour)', () => {
    expect(base.markdown).toMatch(/KERANGKA HALAMAN/);
    expect(base.markdown).toMatch(/CIRI KHAS WAJIB/);
  });
  it('with composition: per-section block with sources, both stages named, product skeleton/focal/structure dropped, moves become mood', () => {
    const s = withComposition(base, comp);
    expect(s.composition.sections[0].variant).toBe('input-led');
    expect(s.markdown).toMatch(/TAHAP 1, produk mirip yang dipelajari .*Framer.*kanvas di layar pertama/);
    expect(s.markdown).toMatch(/KOMPOSISI PER SECTION/);
    expect(s.markdown).toMatch(/hero "hero" → varian input-led .*\[sumber: v0\]/);
    expect(s.markdown).not.toMatch(/KERANGKA HALAMAN/);
    expect(s.markdown).not.toMatch(/PERANGKAT FOKUS/);
    expect(s.markdown).toMatch(/SUASANA DARI REFERENSI PRODUK \(konteks brand\/mood saja/);
    expect(s.fidelity?.structure).toBeUndefined();
    expect(compositionText(null)).toBe('');
  });
});

describe('owner direction reaches the structural prompts', () => {
  const notes = 'Satu peta perjalanan bergaya Duolingo; hindari kartu, daftar, dan panel.';
  const plan = normalizePlan(null, { ...cls, screenType: 'dashboard' });
  it('section plan, section research and choice carry the notes as binding direction', () => {
    expect(sectionPlanPrompt({ brief: 'b', cls, notes })).toContain('ARAHAN PEMILIK');
    expect(sectionPlanPrompt({ brief: 'b', cls, notes })).toContain('peta perjalanan bergaya Duolingo');
    expect(sectionResearchPrompt({ section: plan[0], cls, brief: 'b', notes })).toContain('Owner direction');
    expect(choosePrompt({ brief: 'b', cls, plan, table: '', notes })).toContain('peta perjalanan bergaya Duolingo');
  });
  it('without notes the prompts are unchanged', () => {
    expect(sectionPlanPrompt({ brief: 'b', cls })).not.toContain('ARAHAN PEMILIK');
    expect(choosePrompt({ brief: 'b', cls, plan, table: '' })).not.toContain('ARAHAN PEMILIK');
    expect(ownerDirectionText('')).toBe('');
  });
  it('long notes are cut to the direction limit', () => {
    expect(ownerDirectionText('x'.repeat(DIRECTION_MAX + 500)).length).toBeLessThan(DIRECTION_MAX + 400);
  });
});

describe('owner direction at the end of long notes', () => {
  it('is not cut off (the binding block often comes last)', () => {
    const notes = 'DATA '.repeat(1500) + 'ARAHAN DESAIN TERBARU: satu peta perjalanan';
    expect(notes.length).toBeGreaterThan(7000);
    const plan = normalizePlan(null, cls);
    expect(sectionPlanPrompt({ brief: 'b', cls, notes })).toContain('ARAHAN DESAIN TERBARU: satu peta perjalanan');
    expect(sectionResearchPrompt({ section: plan[0], cls, brief: 'b', notes })).toContain('ARAHAN DESAIN TERBARU');
    expect(choosePrompt({ brief: 'b', cls, plan, table: '', notes })).toContain('ARAHAN DESAIN TERBARU');
  });
});
