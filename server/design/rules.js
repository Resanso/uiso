// Strict rules derived from the spec. The same rules are enforced by critique.js; this is the text the
// model gets up front so it builds within them instead of being corrected afterwards.

export const RULE_GROUPS = [
  { id: 'Token & spesifikasi', checks: ['type-scale', 'fonts', 'spacing-grid', 'color-tokens', 'radius', 'button-size', 'content-width'] },
  { id: 'Anti-slop', checks: ['gradient-text', 'gradients', 'emoji', 'copy-filler', 'fake-stats', 'lorem', 'em-dash', 'kickers', 'nested-cards', 'icon-tiles', 'feature-cards', 'centered-body'] },
  { id: 'Variasi & visual', checks: ['placeholders', 'section-variety', 'visual-peaks', 'hero-visual', 'show-dont-explain', 'imagery', 'selling-page', 'photo-credits', 'monochrome'] },
  { id: 'Hierarki & ritme', checks: ['size-count', 'hierarchy', 'spacing-rhythm'] },
  { id: 'Perataan', checks: ['alignment', 'overflow'] },
  { id: 'Kontras & aksesibilitas', checks: ['contrast', 'min-size', 'line-length', 'accent-share'] },
  { id: 'Polish', checks: ['heading-optics', 'caps-tracking', 'concentric-radius', 'single-glow', 'stroke-weights', 'illustration-text'] },
];

export function RULES_TEXT(spec) {
  const sizes = spec.type.scale.map((s) => `${s.role} ${s.size}`).join(', ');
  return [
    'ATURAN KETAT (diperiksa otomatis; pelanggaran = error/warning di kritik):',
    `1. Ukuran huruf HANYA: ${sizes} (pakai $size.<role>, bukan angka). Peran: teks isi/kalimat = body ${spec.type.body}px; label, sel tabel, metadata ≥ small${(spec.type.scale.find((x) => x.role === 'small') || {}).size ? ' ' + spec.type.scale.find((x) => x.role === 'small').size + 'px' : ''}; tidak ada yang di bawah caption. Maks 2 keluarga font: $font.heading dan $font.body${spec.fonts.mono ? ' (+ $font.mono khusus data/kode)' : ''}.`,
    `2. Semua gap/padding kelipatan ${spec.spacing.base}px dari skala ${spec.spacing.scale.join('/')}; jarak dalam-grup kecil, antar-grup besar; padding section ${spec.spacing.sectionPad}.`,
    `3. Semua warna lewat $color.* (tidak ada hex literal). Tiap warna punya SATU tugas${(spec.color.roles||[]).length ? ' (' + spec.color.roles.map((r) => r.token + ' = ' + r.job).join('; ') + ')' : ''}. Aksen ($color.accent) maksimal ${spec.color.accentShareMax}% area: aksi utama, state aktif, sorotan.${spec.allow?.colorful ? ' Referensi berwarna: momen warna (blok warna, latar berwarna, palet per-contoh) WAJIB muncul, jangan monokrom.' : ''}`,
    `4. Radius hanya ${spec.radius.sm}/${spec.radius.md}/${spec.radius.lg}${spec.radius.pill ? ' atau pill untuk tombol' : ''}. Tombol ${spec.components.button.height}px. Lebar konten ${spec.layout.contentWidth}px.`,
    '5. Kontras teks ≥ 4.5:1 (≥ 3:1 untuk ≥ 24px). Teks ≥ 12px. Paragraf ≤ ~80 karakter per baris, rata kiri bila > 2 baris.',
    `6. Anti-slop: tanpa teks gradien, gradien maks ${spec.allow?.gradients ?? 1} (hanya bila referensi memakainya; latar warna/mesh/haze boleh bila punya tugas), tanpa emoji, tanpa kartu di dalam kartu, tanpa ubin ikon berwarna berulang, bukan template "3 kartu fitur ber-ikon", label kapital kecil maks 1 per 3 section, tanpa kata klise (elevate, seamless, unlock, revolusioner…), tanpa tanda seru, tanpa statistik karangan, em-dash maks 2. Mockup berisi desain nyata (Showcase/fragmen asli), bukan kotak abu-abu berikon gambar; foto dikreditkan.`,
    '7. Hierarki: 3–7 ukuran huruf, judul utama jauh lebih besar dari body; satu hal terpenting jelas pertama. Tepi kiri sejajar persis (tanpa selisih 1–3px).',
    `8. Polish: judul memakai lineHeight dan letterSpacing perannya (makin besar makin rapat; ≥ 48px leading ≤ 1.1); label kapital kecil diberi tracking 0.04–0.08em; elemen membulat di dalam kontainer membulat memakai radius luar − padding (konsentris, tidak lebih bulat dari kontainernya); garis 1px (2px hanya aktif/fokus, tanpa 1.5px); paling banyak SATU objek bercahaya (glow) per halaman; teks di dalam mockup/visual produk ≥ 11px (perbesar mockup atau kurangi isinya, jangan mengecilkan teks).`,
  ].join('\n');
}
