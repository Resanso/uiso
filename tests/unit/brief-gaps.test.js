// Gaps found by the Jurus gamification test: owner notes cut silently at 2,000 characters, products named in
// the brief ignored by research, a brand font named in the brief not binding.
import { describe, it, expect } from 'vitest';
import { clampNotes, ownerNotesText, NOTES_MAX } from '../../server/design/explore.js';
import { namedProducts, mergeNames, namedStrategy, markNamed, strategyPrompt, classifyPrompt, referenceNames } from '../../server/design/discover.js';
import { brandFromBrief, effectiveBrand } from '../../server/design/brand.js';
import { scoreLooks } from '../../server/design/looks.js';
import { servingText } from '../../server/design/sections.js';

const JURUS =
  'Produk: Ada Career CPNS, halaman jalur "Jurus SKD" (/cpns/jurus), aplikasi belajar bergamifikasi untuk pelamar CPNS Indonesia.\n' +
  'Isi halaman: 22 jurus dalam 5 unit; tiap jurus 5 langkah (Kenali soal, Lihat cara, Ringkas jurus, Coba dengan bantuan, Tantangan); tingkat penguasaan Kenal/Paham; XP; hari beruntun (streak).\n' +
  'Riset: cari layar APLIKASI nyata (bukan landing) dari SaaS/app belajar bergamifikasi yang sudah rilis: Duolingo (path, leagues, quests, energy), Khan Academy (mastery, unit missions), Brilliant (learning path, streak, leagues), Busuu (study plan), Boot.dev (quests, chests), UWorld/Magoosh (study planner, performance), aplikasi CPNS/UTBK lokal (Ruangguru, Zenius, Pahamify, MisiPNS).\n' +
  'Batasan brand: font Geist, Geist Mono untuk label/angka; biru #0071E3 hanya untuk aksi utama; tombol pil; grid 4/8.';
const UISO = 'Landing page untuk uiso, alat desain UI berbasis AI. Kanvas ala Figma, desain langsung dibuat Claude di kanvas, ekspor HTML/Tailwind. Target: developer dan founder yang butuh UI premium tanpa desainer.';

describe('owner notes: no silent cut', () => {
  it('keeps notes far beyond 2,000 characters and flags a cut only past the visible limit', () => {
    const long = 'aset: logo asli, Diamond Ada, badge. '.repeat(80); // ≈ 3,000 chars
    expect(long.length).toBeGreaterThan(2000);
    const c = clampNotes(long);
    expect(c.cut).toBe(false);
    expect(ownerNotesText(long)).toContain(long.trim());
    expect(NOTES_MAX).toBeGreaterThanOrEqual(12000);
    const huge = 'x'.repeat(NOTES_MAX + 50);
    expect(clampNotes(huge)).toMatchObject({ cut: true, length: NOTES_MAX + 50 });
    expect(clampNotes(huge).text).toHaveLength(NOTES_MAX);
  });
});

describe('products named in the brief', () => {
  it('finds the named list (parentheses and slashes too), not steps, acronyms or the product itself', () => {
    const n = namedProducts(JURUS);
    expect(n).toEqual(['Duolingo', 'Khan Academy', 'Brilliant', 'Busuu', 'Boot.dev', 'UWorld', 'Magoosh', 'Ruangguru', 'Zenius', 'Pahamify', 'MisiPNS']);
    expect(n).not.toContain('Tantangan');
    expect(n).not.toContain('Ada Career CPNS');
    expect(namedProducts(UISO)).toEqual([]);
    expect(namedProducts('Landing untuk toko kopi, mirip Blue Bottle dan Onyx Coffee Lab, nuansa hangat.')).toEqual(['Blue Bottle', 'Onyx Coffee Lab']);
  });
  it('partners the product works with are not design references (AccessBanx: acquirers in parentheses)', () => {
    const ABX = 'Landing page untuk AccessBanx, payment gateway QRIS untuk merchant di Indonesia. Satu API; AccessBanx menormalisasi beberapa acquirer (Yokke/Mandiri, BRI, Pivot) sehingga status dan webhook sama apa pun acquirer-nya. Target: developer dan CTO.';
    expect(namedProducts(ABX)).toEqual([]);
    // the model's list is filtered the same way: names only seen in partner sentences drop, reference names stay
    expect(referenceNames(ABX, ['Yokke', 'Mandiri', 'BRI', 'Pivot'])).toEqual([]);
    const withRef = ABX + ' Referensi rasa visual: Stripe dan Linear.';
    expect(namedProducts(withRef)).toEqual(['Stripe', 'Linear']);
    expect(referenceNames(withRef, ['Yokke', 'Stripe', 'Linear', 'Vercel'])).toEqual(['Stripe', 'Linear', 'Vercel']);
    expect(classifyPrompt(ABX)).toMatch(/JANGAN mitra\/integrasi/);
  });
  it('merges the model list with the heuristic one, de-duplicated', () => {
    expect(mergeNames(['Duolingo', 'khan academy'], ['Khan Academy', 'Busuu'])).toEqual(['Duolingo', 'khan academy', 'Busuu']);
    expect(classifyPrompt(JURUS)).toMatch(/"namedProducts"/);
  });
  it('a dedicated search angle returns exactly the named products', () => {
    const st = namedStrategy(['Duolingo', 'Khan Academy']);
    const p = strategyPrompt({ productType: 'learning app', screenType: 'app', audience: 'adults', tone: 'calm', searchTerms: [] }, st, { max: 2 });
    expect(st.key).toBe('named');
    expect(p).toMatch(/The brief NAMES these products: Duolingo, Khan Academy/);
    expect(p).toMatch(/Return exactly these products/);
  });
  it('marks pool candidates by name or host; stage 1 shows them as named in the brief', () => {
    const pool = markNamed([{ name: 'Duolingo', host: 'duolingo.com' }, { name: 'Khan Academy Help', host: 'support.khanacademy.org' }, { name: 'Speak', host: 'speak.com' }], ['Duolingo', 'Khan Academy']);
    expect(pool.map((c) => !!c.named)).toEqual([true, true, false]);
    expect(servingText([{ name: 'Duolingo', named: true, url: 'https://duolingo.com', skeleton: [], hero: 'path', focal: '', look: '' }])).toMatch(/Duolingo \[disebut di brief\]/);
  });
});

describe('brand font from the brief binds', () => {
  it('reads font, mono and the action colour; the owner settings still win', () => {
    expect(brandFromBrief(JURUS)).toEqual({ heading: 'Geist', body: 'Geist', mono: 'Geist Mono', accent: '#0071E3' });
    expect(brandFromBrief(UISO)).toEqual({});
    expect(effectiveBrand(brandFromBrief(JURUS), { accent: '#112233', heading: '' })).toMatchObject({ heading: 'Geist', accent: '#112233' });
  });
  it('the look scorer puts the pairing built on the brand font first', () => {
    const top = scoreLooks({ cls: { productType: 'learning app', tone: 'calm' }, brief: JURUS, surface: 'app', brandFont: 'Geist' }).pairs[0];
    expect([top.display, top.text]).toContain('Geist');
    expect(top.why).toMatch(/memakai font brand Geist/);
  });
});
