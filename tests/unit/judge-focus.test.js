// App screens with an owner direction for ONE main device are judged with focus bands, not density bands
// (Jurus: a dashboard that ignored the direction scored 70, the map that followed it 65).
import { describe, it, expect } from 'vitest';
import { judgePrompt, wantsFocus, criteriaFor } from '../../server/design/judge.js';

const notes = 'Hindari banyak komponen yang membingungkan. SATU peta perjalanan bergaya Duolingo lebih baik daripada dashboard berisi kartu, daftar, dan panel.';

describe('focus bands for app screens', () => {
  it('detects an owner direction for a focused screen', () => {
    expect(wantsFocus(notes)).toBe(true);
    expect(wantsFocus('Pakai tema gelap dan foto yang hangat.')).toBe(false);
    expect(wantsFocus('')).toBe(false);
  });
  it('swaps the density bands for equally strict focus bands, same keys and weights', () => {
    const dense = criteriaFor('app');
    const focus = criteriaFor('app', { focus: true });
    expect(focus.map((c) => [c.key, c.w])).toEqual(dense.map((c) => [c.key, c.w]));
    const sv = focus.find((c) => c.key === 'section_variety');
    expect(sv.bands[3]).toMatch(/many competing cards/);
    expect(sv.bands[9]).toMatch(/single device IS the screen/);
  });
  it('uses them in the judge prompt only for app screens with such a direction', () => {
    const app = judgePrompt({ brief: 'b', spec: { surface: 'app' }, direction: notes });
    expect(app).toMatch(/FOCUSED on one main device/);
    expect(app).toMatch(/single device IS the screen/);
    expect(app).not.toMatch(/a real, dense, usable product screen/);
    expect(judgePrompt({ brief: 'b', spec: { surface: 'app' }, direction: 'tema gelap' })).toMatch(/a real, dense, usable product screen/);
    expect(judgePrompt({ brief: 'b', spec: { surface: 'landing' }, direction: notes })).not.toMatch(/single device IS the screen/);
  });
});

describe('escalation on a focused app screen', async () => {
  const { escalationText } = await import('../../server/design/explore.js');
  it('works on the main device, matching the focus bands', () => {
    const t = escalationText('imagery', null, [65, 66, 65], 'app', notes);
    expect(t).toMatch(/GARAP PERANGKAT UTAMA/);
    expect(t).not.toMatch(/Showcase/);
    expect(escalationText('imagery', null, [65, 66], 'app', 'tema gelap')).toMatch(/Showcase/);
  });
});
