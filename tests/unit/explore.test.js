import { describe, it, expect } from 'vitest';
import { normalizeDirections, fallbackDirections, directionFrameName, directionText, continueText, pickWeakness, isStalled, escalationText, escalateTypeScale, adoptPageScale, frameTextSizes, continueFrameText, DIRECTION_CRITERIA, STRATEGIES } from '../../server/design/explore.js';
import { judgePrompt, normalizeJudge } from '../../server/design/judge.js';
import { progressReducer, emptyProgress } from '../../shared/progress.js';

describe('divergent exploration', () => {
  it('always yields three directions in strategy order (image, product, type)', () => {
    const d = normalizeDirections({ directions: [{ name: 'Kebun ke kanvas', hero: 'h' }, { name: 'Meja kerja' }] });
    expect(d.map((x) => x.key)).toEqual(STRATEGIES.map((s) => s.key));
    expect(d[0].name).toBe('Kebun ke kanvas');
    expect(d[2].name).toBe(fallbackDirections()[2].name);
    expect(directionFrameName(1, d[1])).toBe('Arah B — Meja kerja');
  });
  it('build instructions: blank canvas first, only hero + next section, no Critique; winner continues with the kept strengths', () => {
    const d = normalizeDirections({});
    const t = directionText(d[0], 0, { first: true });
    expect(t).toContain('kanvas kosong');
    expect(t).toContain('HANYA hero + section');
    expect(directionText(d[1], 1)).not.toContain('kanvas kosong');
    const c = continueText({ frameName: 'Arah B — x', pageName: 'uiso — Landing (x)', score: 81 });
    expect(c).toContain('tabel jejak riset');
    expect(c).toContain('uiso — Landing (x)');
  });
  it('a direction is judged on partial-page criteria only', () => {
    const p = judgePrompt({ keys: DIRECTION_CRITERIA });
    expect(p).toContain('PARTIAL DESIGN');
    expect(p).not.toContain('- completeness:');
    const j = normalizeJudge({ criteria: { first_impression: 8, imagery: 8, color: 8, typography: 8, polish: 8, show_dont_tell: 8 } });
    expect(j.score).toBe(80);
  });
});

describe('escalation', () => {
  it('stalls when the last round adds < 3 over the best earlier one', () => {
    expect(isStalled([72])).toBe(false);
    expect(isStalled([72, 74])).toBe(true);
    expect(isStalled([72, 75])).toBe(false);
    expect(isStalled([70, 76, 77])).toBe(true);
  });
  it('names the biggest structural weakness and asks for a structural change there', () => {
    expect(pickWeakness({ first_impression: 7, imagery: 6, color: 7, typography: 8, polish: 5 })).toBe('imagery');
    expect(pickWeakness({ first_impression: 7, imagery: 7, color: 7, typography: 7 })).toBe('first_impression');
    const t = escalationText('color', { criteria: { color: 6 } }, [72, 73]);
    expect(t).toContain('ESKALASI');
    expect(t).toContain('72 → 73');
    expect(t).toContain('SetVariables');
  });
});

describe('progress: directions', () => {
  it('directions event fills the overlay cards and the winner', () => {
    let s = progressReducer(emptyProgress(), { type: 'user', text: 'x', at: 1 });
    s = progressReducer(s, { type: 'directions', items: [{ letter: 'A', name: 'a', status: 'selesai', score: 74 }], winner: 'A', at: 2 });
    expect(s.directions[0].score).toBe(74);
    expect(s.directionWinner).toBe('A');
  });
});

describe('typography escalation agrees with the rules', () => {
  const spec = {
    type: { scale: [{ role: 'display', size: 44, letterSpacing: -0.4 }, { role: 'h1', size: 32 }, { role: 'body', size: 15 }] },
    variables: { 'size.display': { type: 'number', value: 44 }, 'size.h1': { type: 'number', value: 32 }, 'size.body': { type: 'number', value: 15 } },
  };
  it('raises display/h1 in the scale and in the $size variables, leaves body alone', () => {
    const n = escalateTypeScale(spec);
    expect(n.type.scale.find((x) => x.role === 'display').size).toBe(96);
    expect(n.type.scale.find((x) => x.role === 'h1').size).toBe(56);
    expect(n.type.scale.find((x) => x.role === 'body').size).toBe(15);
    expect(n.variables['size.display'].value).toBe(96);
    expect(n.variables['size.h1'].value).toBe(56);
    expect(n.type.scale.find((x) => x.role === 'display').letterSpacing).toBeLessThanOrEqual(-1.5);
    expect(spec.type.scale[0].size).toBe(44); // input untouched
  });
  it('is a no-op once the scale is already large', () => {
    expect(escalateTypeScale(escalateTypeScale(spec))).toBeNull();
  });
  it('the escalation text points to the tokens, not literal sizes', () => {
    const t = escalationText('typography', { criteria: { typography: 7 } }, [76, 77]);
    expect(t).toMatch(/\$size\.display/);
    expect(t).not.toMatch(/88–120/);
  });
});

describe('continue a bold screen in place', () => {
  const spec = {
    markdown: '# Spek',
    type: { sizes: [44, 32, 15], display: 44, scale: [{ role: 'display', size: 44, letterSpacing: -0.4 }, { role: 'h1', size: 32 }, { role: 'body', size: 15 }] },
    variables: { 'size.display': { type: 'number', value: 44 }, 'size.h1': { type: 'number', value: 32 } },
  };
  const doc = { variables: { 'size.hero': { type: 'number', value: 104 }, 'size.section': { type: 'number', value: 56 }, 'size.body': { type: 'number', value: 15 } } };
  const frame = { id: 'F', type: 'frame', name: 'Landing', children: [
    { id: 'h', type: 'text', fontSize: '$size.hero' }, { id: 's', type: 'text', fontSize: '$size.section' },
    { id: 'b', type: 'text', fontSize: '$size.body' }, { id: 'm', type: 'text', fontSize: 7.5 },
  ] };
  it('resolves $size tokens through the doc variables', () => {
    expect(frameTextSizes(doc, frame).sort((a, b) => a - b)).toEqual([7.5, 15, 56, 104]);
  });
  it('adopts the page headings into the spec instead of shrinking them', () => {
    const n = adoptPageScale(spec, doc, frame);
    expect(n.type.sizes).toEqual(expect.arrayContaining([104, 56, 15]));
    expect(n.type.sizes).not.toContain(44);
    expect(n.variables['size.display'].value).toBe(104);
    expect(n.markdown).toMatch(/SKALA TIPE DINAIKKAN.*104px.*56px/);
    expect(n.escalated.type).toBe(true);
  });
  it('nothing to adopt when the page stays inside the scale', () => {
    expect(adoptPageScale(spec, { variables: {} }, { type: 'frame', children: [{ type: 'text', fontSize: 32 }] })).toBeNull();
  });
  it('the continuation prompt keeps boldness and leaves other screens alone', () => {
    const t = continueFrameText(frame, [{ id: 'x', name: 'Arah A' }], 'KRITIK OTOMATIS');
    expect(t).toMatch(/DI TEMPAT/);
    expect(t).toMatch(/PERTAHANKAN KEBERANIANNYA/);
    expect(t).toMatch(/Arah A.*BUKAN target/);
    expect(t).toMatch(/KRITIK TERAKHIR/);
  });
});
