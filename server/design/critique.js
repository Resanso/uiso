// Automatic critique: lint one rendered screen against the spec (tokens) and the anti-slop rules.
// Inputs are measured (the shared probe on the real render) plus the document JSON, so every finding
// points at node ids that the canvas can select.
import { designerPanelText } from './designers.js';
import { judgeText } from './judge.js';
import { resolveValue } from '../../shared/doc.js';
import { summarize, median } from './metrics.js';
import { contrast, chroma, toHex, deltaE } from './color.js';
import { structureCompare, structureText } from './structure.js';
import { visualChecks } from './variety.js';

const BUZZ = ['elevate', 'seamless', 'unleash', 'leverage', 'delve', 'crucial', 'pivotal', 'revolutioni', 'next-gen', 'cutting-edge', 'game-changer', 'game changer', 'supercharge', 'unlock', 'empower', 'effortless', 'world-class', 'state-of-the-art', 'tingkatkan produktivitas', 'revolusioner', 'tanpa batas', 'solusi terbaik', 'terdepan', 'canggih', 'mulus', 'transformasi digital', 'all-in-one', 'satu platform untuk semua'];
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}]/u;
const FAKE_STAT = /\b\d{1,3}(?:[.,]\d+)?\s?(?:k|rb|ribu|jt|juta|m)\+|\b99[.,]9+\s?%|\b24\/7\b|\b10x\b/i;
const LOREM = /lorem ipsum|dolor sit amet|placeholder text|teks placeholder/i;

const SEV_W = { error: 12, warn: 5, info: 0 };

// product visuals (`illustration: true`) are pictures, like a screenshot on a real page: their insides
// (mockup UI, game art) are not held to the page's tokens or anti-slop rules
function walk(node, fn, parent = null, depth = 0) {
  fn(node, parent, depth);
  if (node.type !== 'ref' && !(node.illustration && parent)) for (const c of node.children || []) walk(c, fn, node, depth + 1);
}
const isLiteralColor = (v) => typeof v === 'string' && !v.startsWith('$') && /^(#|rgb|hsl|oklch)/i.test(v);

/**
 * @param doc design document
 * @param top top-level frame node
 * @param probe raw probe of the rendered frame (server/design/probe.js)
 * @param problems measure() problems { id: [text] }
 * @param spec design spec or null (then only generic rules apply)
 */
/** A phone-width frame (< 768px) checked against a desktop spec: desktop column and display/body ratio do not apply. */
export function phoneFrame(probe, spec) {
  const w = probe?.page?.w || 0;
  return !spec?.mobile && w > 0 && w < 768;
}

export function critique({ doc, top, probe, problems = {}, spec = null, round = 1, bounds = null, credits = [] }) {
  const theme = top.theme || 'light';
  const R = (v) => resolveValue(doc, v, theme);
  const m = summarize(probe);
  const checks = [];
  const add = (c) => checks.push({ severity: 'warn', nodes: [], detail: '', ...c, pass: c.pass ?? !c.nodes?.length });
  const texts = probe.texts.filter((t) => t.id);
  const uniq = (a) => [...new Set(a.filter(Boolean))].slice(0, 40);
  const pageArea = Math.max(1, probe.page.w * probe.page.h);

  // ---------- doc facts ----------
  const nodes = [];
  walk(top, (n, parent, depth) => nodes.push({ n, parent, depth }));
  const textNodes = nodes.filter((x) => x.n.type === 'text');
  const allCopy = textNodes.map((x) => String(x.n.content || '')).join('\n');

  // ---------- spec / tokens ----------
  if (spec) {
    const allowed = spec.type.sizes;
    const off = texts.filter((t) => !allowed.some((s) => Math.abs(s - t.size) <= 0.5));
    add({ id: 'type-scale', group: 'Token & spesifikasi', label: 'Ukuran huruf hanya dari skala tipe', severity: 'error', nodes: uniq(off.map((t) => t.id)), detail: off.length ? `Ukuran di luar skala: ${[...new Set(off.map((t) => t.size))].sort((a, b) => b - a).join(', ')} (skala: ${allowed.join('/')})` : `Semua ukuran ada di skala ${allowed.join('/')}`, fix: 'Ganti fontSize ke $size.<role> terdekat.' });
    // roles: running copy must be set at the spec's body size, secondary copy at least at `small`, nothing below `caption`
    const role = (r) => spec.type.scale.find((x) => x.role === r)?.size;
    const sBody = spec.type.body;
    const sSmall = role('small') || sBody - 1;
    const sCaption = role('caption') || Math.min(sSmall, 12);
    const roleBad = [];
    const why = [];
    const bodyNow = m.type.body;
    if (bodyNow && bodyNow < sBody - 0.5) {
      const at = texts.filter((t) => t.len >= 40 && Math.abs(t.size - bodyNow) <= 0.5);
      roleBad.push(...at.map((t) => t.id));
      why.push(`body ${bodyNow}px < spek body ${sBody}px (${at.length} teks)`);
    }
    const longSmall = texts.filter((t) => t.len >= 40 && t.size < sSmall - 0.5);
    if (longSmall.length) {
      roleBad.push(...longSmall.map((t) => t.id));
      why.push(`${longSmall.length} kalimat/deskripsi di bawah spek small ${sSmall}px (${[...new Set(longSmall.map((t) => t.size))].join(', ')}px)`);
    }
    const tiny = texts.filter((t) => t.size < sCaption - 0.5);
    if (tiny.length) {
      roleBad.push(...tiny.map((t) => t.id));
      why.push(`${tiny.length} teks di bawah spek caption ${sCaption}px`);
    }
    add({
      id: 'type-roles',
      group: 'Token & spesifikasi',
      label: `Ukuran per peran sesuai spek (body ${sBody} · small ${sSmall} · caption ${sCaption})`,
      severity: 'error',
      nodes: uniq(roleBad),
      detail: why.length ? why.join('; ') : `Body ${bodyNow ?? '—'}px, teks panjang ≥ ${sSmall}px, tidak ada yang < ${sCaption}px`,
      fix: `Teks isi/kalimat pakai $size.body (${sBody}px); label dan sel tabel minimal $size.small (${sSmall}px); jangan di bawah $size.caption (${sCaption}px).`,
    });
    const literalSize = textNodes.filter(({ n }) => typeof n.fontSize === 'number').map(({ n }) => n.id);
    add({ id: 'size-tokens', group: 'Token & spesifikasi', label: 'Ukuran huruf lewat token $size.*', nodes: uniq(literalSize), detail: literalSize.length ? `${literalSize.length} teks memakai ukuran literal, bukan token` : 'Semua ukuran memakai token', fix: 'Ganti fontSize angka dengan $size.<role>.' });
    const fams = [...new Set(texts.filter((t) => !t.mono).map((t) => t.family))];
    const want = [spec.fonts.heading, spec.fonts.body].map((f) => f.toLowerCase());
    const badFam = fams.filter((f) => !want.includes(f.toLowerCase()));
    add({ id: 'fonts', group: 'Token & spesifikasi', label: 'Font sesuai spesifikasi (maks 2 keluarga)', severity: 'error', pass: !badFam.length && fams.length <= 2, nodes: uniq(texts.filter((t) => badFam.includes(t.family)).map((t) => t.id)), detail: badFam.length ? `Font di luar spesifikasi: ${badFam.join(', ')}` : `Font: ${fams.join(', ')}`, fix: 'Pakai $font.heading / $font.body.' });
    const base = spec.spacing.base;
    const offGrid = [];
    for (const { n } of nodes) {
      const vals = [];
      if (n.gap !== undefined) vals.push(...[].concat(R(n.gap)));
      if (n.padding !== undefined) vals.push(...[].concat(Array.isArray(n.padding) ? n.padding.map(R) : R(n.padding)));
      if (vals.some((v) => typeof v === 'number' && v > 0 && v % base !== 0 && v !== 1 && v !== 2)) offGrid.push(n.id);
    }
    add({ id: 'spacing-grid', group: 'Token & spesifikasi', label: `Spasi di grid ${base}px`, nodes: uniq(offGrid), detail: offGrid.length ? `${offGrid.length} node memakai gap/padding di luar kelipatan ${base}` : `Semua gap/padding kelipatan ${base}`, fix: `Bulatkan ke skala ${spec.spacing.scale.join('/')} ($space.*).` });
    const literal = [];
    for (const { n } of nodes) {
      const vals = [n.fill, n.stroke?.color, n.color].concat(Array.isArray(n.fill) ? n.fill : []);
      for (const v of vals) if (isLiteralColor(v)) literal.push(n.id);
    }
    add({ id: 'color-tokens', group: 'Token & spesifikasi', label: 'Warna lewat token $color.*', nodes: uniq(literal), detail: literal.length ? `${uniq(literal).length} node memakai warna literal, bukan token` : 'Semua warna memakai token', fix: 'Ganti nilai warna dengan $color.* yang sesuai.' });
    const radii = [0, spec.radius.sm, spec.radius.md, spec.radius.lg, 999];
    const badR = nodes.filter(({ n }) => typeof R(n.cornerRadius) === 'number' && R(n.cornerRadius) > 0 && !radii.includes(R(n.cornerRadius)) && R(n.cornerRadius) < 500).map(({ n }) => n.id);
    add({ id: 'radius', group: 'Token & spesifikasi', label: 'Radius dari skala', nodes: uniq(badR), detail: badR.length ? `Radius di luar ${radii.slice(1, 4).join('/')}: ${[...new Set(nodes.filter(({ n }) => badR.includes(n.id)).map(({ n }) => R(n.cornerRadius)))].join(', ')}` : 'Radius konsisten', fix: 'Pakai $radius.sm/md/lg (atau radius dalam = luar − padding).' });
    const bh = spec.components.button.height;
    const badBtn = probe.buttons.filter((b) => b.h < bh - 4 || b.h > bh + 8);
    add({ id: 'button-size', group: 'Token & spesifikasi', label: `Tinggi tombol ≈ ${bh}px`, nodes: uniq(badBtn.map((b) => b.id)), detail: badBtn.length ? `Tinggi tombol: ${[...new Set(badBtn.map((b) => b.h))].join(', ')}px` : `${probe.buttons.length} tombol sesuai`, fix: `Set tinggi/padding tombol supaya ${bh}px.` });
    // a centred content column is a page idea; app screens fill the width between their navigation
    // a phone-width frame drawn from a desktop spec (second screen of the same brief) has no centred desktop column
    if (!spec.mobile && !phoneFrame(probe, spec) && m.layout.contentWidth && spec.surface === 'landing') {
      const cw = m.layout.contentWidth;
      const want2 = spec.layout.contentWidth;
      add({ id: 'content-width', group: 'Token & spesifikasi', label: `Lebar konten ≈ ${want2}px`, pass: Math.abs(cw - want2) / want2 <= 0.15, detail: `Lebar konten terukur ${Math.round(cw)}px, spesifikasi ${want2}px`, fix: `Batasi kontainer konten ke ${want2}px dan pusatkan.` });
    }
  }

  // ---------- fidelity to the researched references (per role) ----------
  const F = spec?.fidelity;
  if (F) {
    const near = (a, b, tol) => a == null || b == null || Math.abs(a - b) <= Math.max(tol.abs || 0, Math.abs(b) * (tol.rel || 0));
    const G = 'Kesetiaan referensi';
    if (spec.surface === 'landing' && !F.layout.fromScreenshot && !phoneFrame(probe, spec)) {
      const off = [];
      if (!near(m.spacing.sectionPad, F.layout.sectionPad, { rel: 0.35, abs: 16 })) off.push(`padding section ${m.spacing.sectionPad} vs ${F.layout.sectionPad}`);
      // the spec may widen a narrow reference column (landing floor); fidelity follows the spec's column then
      const fcw = Math.max(F.layout.contentWidth || 0, spec.layout?.contentWidth || 0) || F.layout.contentWidth;
      if (!near(m.layout.contentWidth, fcw, { rel: 0.2 })) off.push(`lebar konten ${Math.round(m.layout.contentWidth)} vs ${Math.round(fcw)}`);
      add({ id: 'fidelity-layout', group: G, label: `Ritme layout setia ke ${F.layout.name}`, pass: !off.length, detail: off.length ? off.join('; ') : `Padding section dan lebar konten dekat dengan ${F.layout.name}`, fix: `Samakan padding section ($space.section) dan lebar konten dengan ${F.layout.name}.` });
    }
    // numbers measured on a help/changelog page say nothing about the app screenshot inside it:
    // a role taken from a screenshot reference is held to the reference by structure, not by these numbers
    const shotOnly = (role) => !!F[role]?.fromScreenshot;
    if (!shotOnly('type')) {
      const offT = [];
      const ratio = m.type.display && m.type.body ? m.type.display / m.type.body : null;
      if (spec.surface === 'landing' && !spec.escalated?.type && !phoneFrame(probe, spec) && !near(ratio, F.type.ratio, { rel: 0.3 })) offT.push(`rasio judul/body ${ratio?.toFixed(2)} vs ${F.type.ratio}`);
      if (!near(m.type.displayWeight, F.type.displayWeight, { abs: 100 })) offT.push(`bobot judul ${m.type.displayWeight} vs ${F.type.displayWeight}`);
      if (F.type.tracking != null && F.type.tracking < -0.01 && !(m.type.displayTracking < 0)) offT.push(`tracking judul ${m.type.displayTracking} (referensi rapat ${F.type.tracking})`);
      add({ id: 'fidelity-type', group: G, label: `Tipografi setia ke ${F.type.name}`, pass: !offT.length, detail: offT.length ? offT.join('; ') : `Rasio, bobot, dan tracking judul dekat dengan ${F.type.name}`, fix: `Pakai skala/bobot/tracking dari spesifikasi ($size.display, letterSpacing) seperti ${F.type.name}.` });
    }
    if (!shotOnly('details')) {
      const offD = [];
      if (!near(m.radius.card, F.details.cardRadius, { rel: 0.35, abs: 4 })) offD.push(`radius kartu ${m.radius.card} vs ${F.details.cardRadius}`);
      if (m.button && F.details.buttonHeight && !near(m.button.height, F.details.buttonHeight, { abs: 6 })) offD.push(`tinggi tombol ${m.button.height} vs ${F.details.buttonHeight}`);
      if (m.button && !!m.button.pill !== F.details.pill) offD.push(`tombol ${m.button.pill ? 'pill' : 'bersudut'}, referensi ${F.details.pill ? 'pill' : 'bersudut'}`);
      add({ id: 'fidelity-details', group: G, label: `Detail komponen setia ke ${F.details.name}`, pass: !offD.length, detail: offD.length ? offD.join('; ') : `Radius kartu dan bentuk tombol seperti ${F.details.name}`, fix: `Samakan radius ($radius.*) dan bentuk/tinggi tombol dengan ${F.details.name}.` });
    }
    if (F.structure && probe.structure && !probe.structure.error) {
      const cmp = structureCompare(F.structure, probe.structure);
      if (cmp) {
        const pct = Math.round(cmp.score * 100);
        add({
          id: 'fidelity-structure',
          group: G,
          label: `Susunan layout setia ke ${F.structure.name} (≥ 70%)`,
          // with a section composition the layout comes from stage 2: the similar product's arrangement is a soft check
          severity: cmp.score < 0.5 && !spec?.composition ? 'error' : 'warn',
          pass: cmp.score >= 0.7,
          detail: `Kemiripan struktur ${pct}% (navigasi ${Math.round(cmp.parts.nav * 100)}, kolom ${Math.round(cmp.parts.columns * 100)}, jenis panel ${Math.round(cmp.parts.regions * 100)}, urutan ${Math.round(cmp.parts.order * 100)}, kepadatan ${Math.round(cmp.parts.density * 100)}, pola ${Math.round(cmp.parts.patterns * 100)}).${cmp.mismatches.length ? ' ' + cmp.mismatches.join('; ') + '.' : ''} Hasil: ${structureText(probe.structure)}. Referensi: ${structureText(F.structure)}.`,
          fix: cmp.fixes.length ? cmp.fixes.join(' ') : `Pertahankan susunan seperti ${F.structure.name}.`,
          score: cmp.score,
          parts: cmp.parts,
        });
      }
    }
  }

  // ---------- anti-slop ----------
  add({ id: 'gradient-text', group: 'Anti-slop', label: 'Tanpa teks gradien', severity: 'error', pass: probe.gradientText === 0, detail: probe.gradientText ? `${probe.gradientText} teks bergradien` : 'Tidak ada' });
  // gradients follow the references: allowed (with purpose) when they use them, otherwise at most one
  const gradMax = spec?.allow?.gradients ?? 1;
  add({ id: 'gradients', group: 'Anti-slop', label: `Gradien hanya yang disengaja (≤ ${gradMax}${gradMax > 1 ? ', referensi memakainya' : ''})`, pass: probe.gradients <= gradMax, detail: `${probe.gradients} gradien`, fix: gradMax > 1 ? 'Kurangi gradien ke yang punya tugas (latar hero, bidang warna).' : 'Hapus gradien yang tidak membawa informasi; referensi tidak memakainya.' });
  const emo = textNodes.filter(({ n }) => EMOJI.test(String(n.content || '')));
  add({ id: 'emoji', group: 'Anti-slop', label: 'Tanpa emoji sebagai ikon/hiasan', severity: 'error', nodes: emo.map(({ n }) => n.id), detail: emo.length ? `Emoji di: ${emo.slice(0, 3).map(({ n }) => `"${String(n.content).slice(0, 30)}"`).join(', ')}` : 'Tidak ada', fix: 'Pakai ikon Lucide atau hapus.' });
  const buzzHits = [];
  for (const { n } of textNodes) {
    const t = String(n.content || '').toLowerCase();
    const w = BUZZ.filter((b) => t.includes(b));
    if (w.length || /!\s*$|!\s/.test(t)) buzzHits.push({ id: n.id, w: w.length ? w : ['tanda seru'] });
  }
  add({ id: 'copy-filler', group: 'Anti-slop', label: 'Copy spesifik, tanpa kata klise / tanda seru', nodes: buzzHits.map((b) => b.id), detail: buzzHits.length ? `Klise: ${[...new Set(buzzHits.flatMap((b) => b.w))].join(', ')}` : 'Tidak ada', fix: 'Tulis ulang dengan kata benda dan angka spesifik produk.' });
  const fake = textNodes.filter(({ n }) => FAKE_STAT.test(String(n.content || '')));
  add({ id: 'fake-stats', group: 'Anti-slop', label: 'Tanpa statistik karangan (10k+, 99.9%, 24/7)', nodes: fake.map(({ n }) => n.id), detail: fake.length ? fake.slice(0, 3).map(({ n }) => `"${String(n.content).slice(0, 40)}"`).join(', ') : 'Tidak ada', fix: 'Pakai angka nyata atau beri label "data contoh".' });
  const lorem = textNodes.filter(({ n }) => LOREM.test(String(n.content || '')));
  add({ id: 'lorem', group: 'Anti-slop', label: 'Tanpa lorem ipsum', severity: 'error', nodes: lorem.map(({ n }) => n.id), detail: lorem.length ? `${lorem.length} teks placeholder` : 'Tidak ada' });
  const dashes = (allCopy.match(/—/g) || []).length;
  add({ id: 'em-dash', group: 'Anti-slop', label: 'Tidak kebiasaan em-dash (≤ 2)', pass: dashes <= 2, detail: `${dashes} em-dash`, fix: 'Pecah kalimat atau pakai titik/koma.' });
  const kick = probe.texts.filter((t) => t.transform === 'uppercase' && t.len < 40 && t.size <= 14);
  const maxKick = Math.max(1, Math.floor((m.layout.sections || 3) / 3));
  add({ id: 'kickers', group: 'Anti-slop', label: `Label kapital kecil dibatasi (≤ ${maxKick})`, pass: kick.length <= maxKick, nodes: uniq(kick.map((t) => t.id)), detail: `${kick.length} label kapital`, fix: 'Hapus kicker yang tidak menambah dimensi baru.' });
  const pairs = (m.layout.nestedPairs || []).filter((p) => p.inner);
  add({
    id: 'nested-cards',
    group: 'Anti-slop',
    label: 'Tanpa kartu di dalam kartu',
    severity: 'error',
    pass: m.layout.nestedCards === 0,
    nodes: uniq(pairs.map((p) => p.inner)),
    detail: `${m.layout.nestedCards} kartu bersarang${pairs.length ? ': ' + pairs.slice(0, 8).map((p) => `${p.inner} di dalam ${p.outer || '?'}`).join(', ') : ''}`,
    fix: 'Hapus stroke/bayangan kartu dalam (atau luar); pisahkan dengan spasi atau garis pemisah.',
  });
  // icon tiles: icon inside a small tinted rounded frame
  const tiles = nodes.filter(({ n, parent }) => n.type === 'icon' && parent && parent.type === 'frame' && typeof R(parent.width) === 'number' && R(parent.width) <= 64 && parent.fill && R(parent.cornerRadius) > 0 && (parent.children || []).length === 1);
  add({ id: 'icon-tiles', group: 'Anti-slop', label: 'Tanpa ubin ikon berwarna berulang', pass: tiles.length < 3, nodes: tiles.map(({ parent }) => parent.id), detail: `${tiles.length} ubin ikon`, fix: 'Ikon polos 16–20px warna muted, atau hapus.' });
  // generic "3 equal feature cards with an icon"
  const triple = [];
  for (const { n } of nodes) {
    const kids = (n.children || []).filter((k) => k.type === 'frame');
    if (kids.length < 3 || kids.length > 4) continue;
    const ws = kids.map((k) => JSON.stringify(k.width));
    const withIcon = kids.filter((k) => JSON.stringify(k).includes('"type":"icon"'));
    if (new Set(ws).size === 1 && withIcon.length === kids.length && kids.every((k) => k.fill || k.stroke)) triple.push(n.id);
  }
  add({ id: 'feature-cards', group: 'Anti-slop', label: 'Bukan template "3 kartu fitur ber-ikon"', pass: !triple.length, nodes: triple, detail: triple.length ? `${triple.length} baris kartu identik dengan ikon` : 'Tidak ada', fix: 'Ubah bentuk section: daftar bergaris, split dengan visual produk, atau tabel.' });
  const centered = texts.filter((t) => t.align === 'center' && t.lines >= 3 && t.size <= 20);
  add({ id: 'centered-body', group: 'Anti-slop', label: 'Paragraf panjang tidak rata tengah', nodes: uniq(centered.map((t) => t.id)), detail: centered.length ? `${centered.length} paragraf ≥3 baris rata tengah` : 'Tidak ada', fix: 'Rata kiri untuk teks lebih dari 2 baris.' });

  // ---------- section variety, visual peaks, imagery, complete page ----------
  if (bounds) for (const c of visualChecks({ doc, top, bounds, probe, spec, credits, allCopy })) checks.push(c);

  // ---------- hierarchy & rhythm ----------
  const sizes = [...new Set(texts.map((t) => Math.round(t.size)))];
  add({ id: 'size-count', group: 'Hierarki & ritme', label: 'Jumlah ukuran huruf 3–7', pass: sizes.length >= 3 && sizes.length <= 7, detail: `${sizes.length} ukuran: ${sizes.sort((a, b) => b - a).join(', ')}`, fix: sizes.length > 7 ? 'Gabungkan ukuran yang berdekatan.' : 'Tambahkan kontras ukuran untuk hierarki.' });
  const body = m.type.body || 16;
  const maxSize = Math.max(...texts.map((t) => t.size), 0);
  const ratioWant = spec?.surface === 'landing' || (!spec && maxSize >= 40) ? 2.2 : 1.5;
  add({ id: 'hierarchy', group: 'Hierarki & ritme', label: `Judul utama ≥ ${ratioWant}× body`, pass: maxSize / body >= ratioWant, detail: `Terbesar ${maxSize}px, body ${body}px (rasio ${(maxSize / body).toFixed(2)})`, fix: 'Perbesar judul utama atau kecilkan elemen pesaing.' });
  const spaceVals = [];
  for (const { n } of nodes) {
    if (typeof R(n.gap) === 'number' && R(n.gap) > 0) spaceVals.push(R(n.gap));
    const pads = n.padding === undefined ? [] : [].concat(Array.isArray(n.padding) ? n.padding.map(R) : R(n.padding));
    for (const v of pads) if (typeof v === 'number' && v > 0) spaceVals.push(v);
  }
  const distinct = new Set(spaceVals).size;
  const top1 = spaceVals.length ? Math.max(...[...new Set(spaceVals)].map((v) => spaceVals.filter((x) => x === v).length)) / spaceVals.length : 0;
  add({ id: 'spacing-rhythm', group: 'Hierarki & ritme', label: 'Ritme spasi: sedikit nilai, berbeda menurut hubungan', pass: distinct <= 10 && (spaceVals.length < 6 || top1 < 0.7), detail: `${distinct} nilai spasi berbeda; nilai terbanyak dipakai ${Math.round(top1 * 100)}%`, fix: distinct > 10 ? 'Kurangi variasi spasi ke skala.' : 'Bedakan jarak dalam-grup (kecil) dan antar-grup (besar).' });

  // ---------- app screens: no dead vertical gaps between modules ----------
  if (spec && spec.surface && spec.surface !== 'landing') {
    const gaps = emptyGaps(probe);
    add({ id: 'empty-gap', group: 'Hierarki & ritme', label: 'Tanpa celah kosong antar modul (layar aplikasi)', nodes: [], pass: !gaps.length, detail: gaps.length ? gaps.map((g) => `celah ${g.h}px di y ${g.y} (x ${g.x}, lebar ${g.w})`).join(' · ') : 'Modul rapat tanpa celah mati', fix: 'Tutup celah: geser modul berikutnya naik, perpanjang modul di atasnya, atau isi kolom pendek supaya sejajar dengan kolom tetangga.' });
  }

  // ---------- alignment ----------
  const near = [];
  const lefts = texts.filter((t) => t.w > 40).map((t) => ({ id: t.id, x: Math.round(t.x), y: t.y }));
  for (let i = 0; i < lefts.length; i++) {
    for (let j = i + 1; j < lefts.length; j++) {
      const d = Math.abs(lefts[i].x - lefts[j].x);
      if (d >= 1 && d <= 3 && Math.abs(lefts[i].y - lefts[j].y) < 400 && lefts[i].id !== lefts[j].id) near.push(lefts[i].id, lefts[j].id);
    }
  }
  add({ id: 'alignment', group: 'Perataan', label: 'Tepi kiri sejajar (tanpa selisih 1–3px)', nodes: uniq(near), detail: near.length ? `${uniq(near).length} teks hampir sejajar tapi meleset 1–3px` : 'Tepi rapi', fix: 'Samakan x/padding supaya teks berbagi satu tepi.' });
  const prob = Object.entries(problems).filter(([, p]) => p.length);
  add({ id: 'overflow', group: 'Perataan', label: 'Tidak ada teks meluap / terpotong', severity: 'error', nodes: prob.map(([id]) => id).slice(0, 40), detail: prob.length ? prob.slice(0, 3).map(([id, p]) => `${id}: ${p[0]}`).join(' · ') : 'Tidak ada', fix: 'Atur lebar/tinggi atau perpendek teks.' });

  // ---------- contrast & a11y ----------
  const low = texts.filter((t) => !t.bgUnknown && contrast(t.color, t.bg) < (t.size >= 24 || (t.size >= 18.5 && t.weight >= 700) ? 3 : 4.5));
  add({ id: 'contrast', group: 'Kontras & aksesibilitas', label: 'Kontras teks (4.5:1, besar 3:1)', severity: 'error', nodes: uniq(low.map((t) => t.id)), detail: low.length ? low.slice(0, 3).map((t) => `"${t.text.slice(0, 24)}" ${contrast(t.color, t.bg).toFixed(2)}:1`).join(' · ') : 'Semua lulus', fix: 'Gelapkan teks ($color.text / $color.muted) atau ganti latar.' });
  const tiny = texts.filter((t) => t.size < 12);
  add({ id: 'min-size', group: 'Kontras & aksesibilitas', label: 'Teks minimal 12px', nodes: uniq(tiny.map((t) => t.id)), detail: tiny.length ? `${tiny.length} teks < 12px` : 'Semua ≥ 12px' });
  const longLines = texts.filter((t) => t.lines >= 2 && t.size <= 20 && t.w / (t.size * 0.5) > 85);
  add({ id: 'line-length', group: 'Kontras & aksesibilitas', label: 'Panjang baris ≤ ~80 karakter', nodes: uniq(longLines.map((t) => t.id)), detail: longLines.length ? `${longLines.length} paragraf terlalu lebar` : 'Rapi', fix: 'Batasi lebar paragraf (mis. 560–680px).' });
  let accentArea = 0;
  for (const b of [...probe.boxes, ...probe.buttons]) if (b.bg && chroma(b.bg) > 0.06) accentArea += b.w * b.h;
  const accentShare = Math.round((accentArea / pageArea) * 1000) / 10;
  const maxShare = spec?.color.accentShareMax || 5;
  add({ id: 'accent-share', group: 'Kontras & aksesibilitas', label: `Area aksen ≤ ${maxShare}%`, pass: accentShare <= maxShare, detail: `Aksen ${accentShare}% layar`, fix: 'Kurangi blok berwarna; aksen hanya untuk aksi utama dan status.' });

  // ---------- polish (details the vision judge calls "polish") ----------
  for (const c of polishChecks(probe)) checks.push({ severity: 'warn', nodes: [], detail: '', ...c, group: 'Polish' });

  // ---------- score ----------
  let score = 100;
  for (const c of checks) if (!c.pass) score -= SEV_W[c.severity] ?? 5;
  score = Math.max(0, score);
  const errors = checks.filter((c) => !c.pass && c.severity === 'error').length;
  const compare = spec
    ? [
        { metric: 'Body', ours: m.type.body, ref: spec.type.body, unit: 'px' },
        { metric: 'Judul terbesar', ours: maxSize, ref: spec.type.display, unit: 'px' },
        { metric: 'Jumlah ukuran huruf', ours: sizes.length, ref: spec.type.sizes.length },
        { metric: 'Lebar konten', ours: m.layout.contentWidth ? Math.round(m.layout.contentWidth) : null, ref: spec.layout.contentWidth, unit: 'px' },
        { metric: 'Padding section', ours: m.spacing.sectionPad, ref: spec.spacing.sectionPad, unit: 'px' },
        { metric: 'Tinggi tombol', ours: m.button?.height ?? null, ref: spec.components.button.height, unit: 'px' },
        { metric: 'Radius kartu', ours: m.radius.card, ref: spec.radius.md, unit: 'px' },
        { metric: 'Area aksen (maks)', ours: accentShare, ref: spec.color.accentShareMax, unit: '%', max: true },
      ]
    : [];
  return {
    topId: top.id,
    name: top.name,
    round,
    at: new Date().toISOString(),
    score,
    pass: score >= 85 && errors === 0,
    errors,
    warnings: checks.filter((c) => !c.pass && c.severity !== 'error').length,
    checks,
    compare,
  };
}

/** Compact text for the model (only what failed, with node ids and fixes). */
export function critiqueText(r) {
  const failed = r.checks.filter((c) => !c.pass);
  const lines = [`KRITIK OTOMATIS "${r.name}" (putaran ${r.round}): skor ${r.score}/100 — ${r.pass ? 'LULUS' : `BELUM LULUS (butuh skor aturan ≥ 85 dan 0 error${r.taste ? ', plus skor selera juri ≥ 80' : ''})`}`];
  for (const c of failed) lines.push(`- [${c.severity === 'error' ? 'ERROR' : 'warn'}] ${c.label}: ${c.detail}${c.nodes.length ? ` · node: ${c.nodes.slice(0, 12).join(', ')}` : ''}${c.fix ? ` · perbaikan: ${c.fix}` : ''}`);
  if (r.taste) lines.push(judgeText(r.taste));
  if (r.designerPanel) lines.push(designerPanelText(r.designerPanel));
  if (r.compare?.length) lines.push('Dibanding spesifikasi: ' + r.compare.filter((c) => c.ours != null).map((c) => `${c.metric} ${c.ours}${c.unit || ''} (spek ${c.ref}${c.unit || ''})`).join(' · '));
  return lines.join('\n');
}

/**
 * Dead vertical gaps: per vertical strip (column-aware, so a short left column next to a long right column is caught),
 * bands with no content (texts, buttons, boxes) between content above and below, taller than `min` px and at least
 * `minW` px wide. Full-height elements (sidebar, page frame) are ignored so they do not hide the gaps beside them.
 */
export function emptyGaps(probe, { min = 96, minW = 160, strip = 40 } = {}) {
  const W = probe.page?.w || 0;
  const H = probe.page?.h || 0;
  const els = [...(probe.texts || []), ...(probe.buttons || []), ...(probe.boxes || [])].filter((e) => e && e.h > 0 && e.w > 0 && e.h < H * 0.5 && e.w < W * 0.98);
  const found = []; // { x0, x1, y0, y1 }
  for (let x = 0; x < W; x += strip) {
    const spans = els.filter((e) => e.x < x + strip && e.x + e.w > x).map((e) => [e.y, e.y + e.h]).sort((a, b) => a[0] - b[0]);
    let end = null;
    for (const [a, b] of spans) {
      if (end != null && a - end > min) {
        const g = found.find((f) => f.x1 === x && Math.abs(f.y0 - end) < 24 && Math.abs(f.y1 - a) < 24);
        if (g) g.x1 = x + strip;
        else found.push({ x0: x, x1: x + strip, y0: end, y1: a });
      }
      end = end == null ? b : Math.max(end, b);
    }
  }
  // the empty tail of a full-height column (sidebar) is not a gap between modules
  const columns = [...(probe.boxes || [])].filter((e) => e && e.h >= H * 0.5 && e.w < W * 0.5);
  const inColumn = (g) => columns.some((c) => g.x0 >= c.x - 1 && g.x1 <= c.x + c.w + strip);
  return found.filter((g) => g.x1 - g.x0 >= minW && !inColumn(g)).map((g) => ({ x: Math.round(g.x0), w: Math.round(g.x1 - g.x0), y: Math.round(g.y0), h: Math.round(g.y1 - g.y0) }));
}

/**
 * Polish: the measurable details behind a judge's "tiny text, cramped, two glowing objects, loose headings".
 * Works on the probe of the rendered screen only, so it applies to any screen with or without a spec.
 */
/**
 * Landing-page rhythm, measured on the render (pen.dev comparison, uiso v10):
 * - content-column: sections use a wide column (pen.dev ≈ 1310 of 1440); a 960 column shrinks every mockup and tile;
 * - mosaic-density: one section shows at most 4 media tiles, none narrower than 300px (v10: 5 tiles, 256–600px);
 * - repeated-rows: at most one full-width row list/table section besides FAQ/footer (v10: comparison rows + trace table).
 */
export function pageRhythmChecks(probe) {
  const out = [];
  const st = probe.structure || {};
  const W = probe.page?.w || 0;
  if (st.screen !== 'page' || W < 1200) return out;
  const secs = (probe.sections || []).slice();
  const body = secs.slice(1, -1).filter((x) => x.contentW);
  const cws = body.map((x) => x.contentW).sort((a, b) => a - b);
  const med = cws.length ? cws[Math.floor(cws.length / 2)] : null;
  if (med) {
    const want = Math.round(W * 0.78);
    out.push({ id: 'content-column', label: `Kolom konten lebar (≥ ${want}px di ${W})`, pass: med >= want, nodes: [], detail: `Lebar kolom konten (median section) ${med}px dari ${W}px`, fix: `Pakai lebar konten dari spesifikasi (≥ ${want}px) untuk section; kolom sempit membuat mockup, tile, dan teksnya kecil di skala halaman.` });
  }
  const panels = st.panels || [];
  const secOf = (p) => secs.findIndex((x) => p.y >= x.y - 1 && p.y < x.y + x.h);
  const bySec = {};
  for (const p of panels) {
    const i = secOf(p);
    if (i < 0) continue;
    (bySec[i] ||= []).push(p);
  }
  const dense = [];
  for (const [i, ps] of Object.entries(bySec)) {
    const media = ps.filter((p) => p.kind === 'media');
    const narrow = media.filter((p) => p.w < 300);
    if (media.length > 4 || (media.length >= 3 && narrow.length)) dense.push({ sec: secs[i].id, n: media.length, min: Math.min(...media.map((p) => p.w)) });
  }
  out.push({ id: 'mosaic-density', label: 'Mosaik lega (≤ 4 tile per section, tiap tile ≥ 300px)', pass: !dense.length, nodes: dense.map((d) => d.sec), detail: dense.length ? dense.map((d) => `section ${d.sec}: ${d.n} tile, tersempit ${Math.round(d.min)}px`).join('; ') : 'Mosaik lega', fix: 'Tampilkan 2–3 contoh besar (tiap ≥ 360px) dengan satu fokus; sisanya jadi tautan "lihat semua".' });
  const cw = med || W * 0.8;
  const rowSecs = [...new Set(panels.filter((p) => (p.kind === 'table' || p.kind === 'list') && p.w >= cw * 0.6).map(secOf).filter((i) => i > 0 && i < secs.length - 1))];
  out.push({ id: 'repeated-rows', label: 'Paling banyak satu section tabel/daftar baris selebar konten', pass: rowSecs.length <= 1, nodes: rowSecs.map((i) => secs[i].id), detail: rowSecs.length ? `${rowSecs.length} section berupa tabel/daftar baris selebar konten` : 'Tidak ada tabel berulang', fix: 'Pertahankan satu tabel/daftar baris; ubah yang lain menjadi visual, kartu besar, atau gabungkan isinya.' });
  return out;
}

export function polishChecks(probe) {
  const out = [];
  const push = out.push.bind(out);
  out.push = (c) => push({ ...c, pass: c.pass ?? !c.nodes?.length });
  const uniq = (a) => [...new Set(a.filter(Boolean))].slice(0, 40);
  const texts = (probe.texts || []).filter((t) => t.id);
  // 1. headings set optically: big type needs tight leading and negative tracking (they are set, not typed)
  const heads = texts.filter((t) => t.size >= 28 && !t.mono);
  const loose = heads.filter((t) => {
    const lh = t.lineHeight / t.size;
    const ls = (t.letterSpacing || 0) / t.size;
    // pen.dev-like section titles: ≈ 1.0 leading and ≈ −0.04em at 48–60px (measured); our old −0.023em read loose
    return lh > (t.size >= 48 ? 1.06 : 1.2) + 0.001 || ls > (t.size >= 40 ? -0.03 : -0.004) + 0.0005;
  });
  out.push({
    id: 'heading-optics',
    label: 'Judul besar rapat (leading ≤ 1.1–1.2, tracking negatif)',
    nodes: uniq(loose.map((t) => t.id)),
    detail: loose.length ? `${loose.length} judul longgar: ${[...new Set(loose.map((t) => `${Math.round(t.size)}px lh ${(t.lineHeight / t.size).toFixed(2)} ls ${((t.letterSpacing || 0) / t.size).toFixed(3)}em`))].slice(0, 4).join(', ')}` : `${heads.length} judul ≥ 28px rapat`,
    fix: 'Pakai lineHeight dan letterSpacing dari $size/peran judul di spesifikasi: makin besar makin rapat (≥ 48px: leading ≈ 1.0, tracking ≤ −0.03em, idealnya ≈ −0.04em).',
  });
  // 2. small capitals need air: uppercase labels are tracked out
  const caps = texts.filter((t) => t.transform === 'uppercase' && t.size <= 14 && ((t.letterSpacing || 0) / t.size) < 0.02);
  out.push({ id: 'caps-tracking', label: 'Label kapital kecil diberi tracking (≥ 0.02em)', nodes: uniq(caps.map((t) => t.id)), detail: caps.length ? `${caps.length} label kapital tanpa tracking` : 'Rapi', fix: 'letterSpacing ≈ 0.04–0.08em untuk label kapital ≤ 14px.' });
  // 3. concentric corners: a rounded thing inset in a rounded container uses outer radius − inset
  const rounded = [...(probe.boxes || []), ...(probe.buttons || [])].filter((b) => b.radius > 0 && b.radius < Math.min(b.w, b.h) / 2 - 0.5 && b.w >= 32 && b.h >= 24);
  const bad = [];
  for (const inner of rounded) {
    let parent = null;
    for (const o of probe.boxes || []) {
      if (o === inner || !(o.radius > 0) || o.w <= inner.w || o.h <= inner.h) continue;
      const l = inner.x - o.x;
      const t = inner.y - o.y;
      const r = o.x + o.w - (inner.x + inner.w);
      const b = o.y + o.h - (inner.y + inner.h);
      if (Math.min(l, t, r, b) < 0) continue;
      // only things that sit in a corner of the container (both edges near it) are seen as nested corners
      const corner = Math.min(Math.max(l, t), Math.max(t, r), Math.max(r, b), Math.max(b, l));
      // a corner only reads as nested when the inset is inside the container's curve
      if (corner > Math.min(24, o.radius + 4)) continue;
      if (!parent || o.w * o.h < parent.o.w * parent.o.h) parent = { o, inset: corner };
    }
    if (!parent) continue;
    const want = Math.max(0, parent.o.radius - parent.inset);
    // when the inset nearly uses up the outer curve, any small radius (≤ half the outer) reads as concentric
    const ok = want < 4 ? inner.radius <= Math.max(8, parent.o.radius / 2) : Math.abs(inner.radius - want) <= Math.max(4, parent.o.radius * 0.35);
    if (inner.radius > parent.o.radius + 0.5 || (parent.inset > 0 && !ok)) bad.push({ id: inner.id, r: inner.radius, outer: parent.o.radius, inset: parent.inset, want });
  }
  out.push({
    id: 'concentric-radius',
    label: 'Sudut konsentris (radius dalam = luar − jarak)',
    nodes: uniq(bad.map((b) => b.id)),
    detail: bad.length ? `${bad.length} sudut tidak konsentris: ${bad.slice(0, 4).map((b) => `${b.r}px di dalam ${b.outer}px (jarak ${b.inset}, idealnya ${Math.round(b.want)})`).join('; ')}` : 'Sudut bersarang konsisten',
    fix: 'Radius elemen di dalam kontainer membulat = radius kontainer − padding (min 4px); jangan lebih bulat dari kontainernya.',
  });
  // 4. one lit object: coloured glows compete with each other
  const glows = probe.glows || [];
  out.push({ id: 'single-glow', label: 'Paling banyak satu objek bercahaya', pass: glows.length <= 1, nodes: uniq(glows), detail: `${glows.length} objek dengan bayangan berwarna (glow)`, fix: 'Sisakan glow pada satu fokus (mis. visual produk hero); yang lain pakai garis tipis atau bayangan netral.' });
  // 5. hairlines: few border weights
  const widths = {};
  for (const b of probe.boxes || []) for (const w of b.border || []) if (w > 0) widths[Math.round(w * 2) / 2] = (widths[Math.round(w * 2) / 2] || 0) + 1;
  const ws = Object.keys(widths).map(Number).sort((a, b) => a - b);
  const odd = (probe.boxes || []).filter((b) => (b.border || []).some((w) => w > 0 && w !== 1 && w !== 2)).map((b) => b.id);
  out.push({ id: 'stroke-weights', label: 'Ketebalan garis konsisten (1px, 2px hanya untuk aktif/fokus)', pass: !odd.length && ws.length <= 2, nodes: uniq(odd), detail: ws.length ? `Ketebalan garis: ${ws.map((w) => `${w}px ×${widths[w]}`).join(', ')}` : 'Tidak ada garis', fix: 'Garis tipis 1px untuk batas; 2px hanya untuk status aktif/fokus. Hindari 1.5px dan 3px.' });
  // 6. text inside product pictures stays legible: tiny UI text reads as cramped, not as detail
  const it = probe.illusTexts || [];
  if (it.length >= 8) {
    // judged at page scale (1440 → 800 px), 11px UI text reads as ≈ 6px: most of it must be ≥ 12px
    const tiny = it.filter((t) => t.size < 11 - 0.01);
    const small = it.filter((t) => t.size < 12 - 0.01);
    const micro = it.filter((t) => t.size < 10 - 0.01);
    out.push({
      id: 'illustration-text',
      label: 'Teks di visual produk terbaca di skala halaman (≥ 12px untuk ≥ 80%; < 11px paling banyak 10%)',
      pass: !micro.length && tiny.length / it.length <= 0.1 && small.length / it.length <= 0.2,
      nodes: uniq(small.map((t) => t.id)),
      detail: `${small.length} dari ${it.length} teks di visual produk < 12px (${tiny.length} < 11px${micro.length ? `, ${micro.length} < 10px` : ''})`,
      fix: 'Perbesar mockup (lebih sedikit isi, skala lebih besar) atau naikkan teksnya ke 12–14px; hapus teks yang tidak perlu dibaca.',
    });
  }
  for (const c of pageRhythmChecks(probe)) out.push(c);
  return out;
}
