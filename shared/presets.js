// Six original style archetypes. Colors are OKLCH (rendered natively by Chromium).
// Every preset defines the same token names so designs can switch style by swapping variables.

const v = (light, dark) => ({ type: 'color', value: { light, dark } });

export const PRESETS = [
  {
    id: 'saas-premium',
    name: 'SaaS Premium (produk data)',
    description: 'Kualitas halaman produk SaaS kelas atas: netral dan tenang, satu aksen yang sangat hemat, tipografi display tajam dengan angka tabular, garis tipis sebagai pengganti kotak, tabel data sebagai pusat halaman listing, grid 4/8 yang presisi.',
    fonts: { heading: 'Geist', body: 'Geist', mono: 'Geist Mono' },
    radius: { sm: 6, md: 10, lg: 14 },
    spacing: 'Container 1200, grid 12 kolom, spasi 4/8 (8/12/16/24/32/48/64/96). Hero rapat (pt 64–96), data padat: baris tabel 48–56px, header kolom 12–13px tracked.',
    imagery: 'Tanpa foto stok. Visual utama adalah data dan UI nyata (tabel, chip status, filter). Satu glow/gradient radial halus maksimal, hanya untuk menandai area utama.',
    defaultTheme: 'light',
    variables: {
      'color.bg': v('oklch(0.99 0.002 260)', 'oklch(0.16 0.006 265)'),
      'color.surface': v('oklch(0.975 0.003 260)', 'oklch(0.2 0.007 265)'),
      'color.raised': v('oklch(1 0 0)', 'oklch(0.23 0.008 265)'),
      'color.text': v('oklch(0.2 0.01 265)', 'oklch(0.97 0.003 265)'),
      'color.muted': v('oklch(0.47 0.012 265)', 'oklch(0.72 0.01 265)'),
      'color.subtle': v('oklch(0.6 0.01 265)', 'oklch(0.6 0.01 265)'),
      'color.border': v('oklch(0.92 0.004 265)', 'oklch(0.28 0.008 265)'),
      'color.border-strong': v('oklch(0.86 0.006 265)', 'oklch(0.36 0.01 265)'),
      'color.accent': v('oklch(0.56 0.16 258)', 'oklch(0.7 0.14 258)'),
      'color.accent-text': v('oklch(0.99 0 0)', 'oklch(0.16 0.02 258)'),
      'color.accent-soft': v('oklch(0.96 0.025 258)', 'oklch(0.27 0.05 258)'),
      'color.success': v('oklch(0.55 0.12 155)', 'oklch(0.75 0.13 155)'),
      'color.warning': v('oklch(0.62 0.13 70)', 'oklch(0.8 0.13 75)'),
    },
  },
  {
    id: 'editorial-hangat',
    name: 'Editorial Hangat',
    description: 'Seperti majalah: serif besar, kertas hangat, aksen terakota. Cocok untuk brand gaya hidup, F&B, konten panjang.',
    fonts: { heading: 'Fraunces', body: 'Source Sans 3' },
    radius: { sm: 2, md: 4, lg: 8 },
    spacing: 'Lega: section 112–144px vertikal, kolom teks maks 640px.',
    imagery: 'Foto natural hangat, cahaya pagi, crop lebar; tanpa ilustrasi kartun.',
    variables: {
      'color.bg': v('oklch(0.975 0.012 80)', 'oklch(0.19 0.012 60)'),
      'color.surface': v('oklch(0.945 0.018 78)', 'oklch(0.235 0.014 60)'),
      'color.text': v('oklch(0.24 0.025 55)', 'oklch(0.94 0.012 80)'),
      'color.muted': v('oklch(0.47 0.025 60)', 'oklch(0.74 0.018 75)'),
      'color.border': v('oklch(0.88 0.02 75)', 'oklch(0.33 0.015 60)'),
      'color.accent': v('oklch(0.56 0.14 40)', 'oklch(0.7 0.13 45)'),
      'color.accent-text': v('oklch(0.98 0.01 80)', 'oklch(0.18 0.02 45)'),
      'color.accent-soft': v('oklch(0.93 0.04 50)', 'oklch(0.3 0.05 45)'),
    },
  },
  {
    id: 'swiss-tegas',
    name: 'Swiss Tegas',
    description: 'Grid ketat, sans-serif rapat, hitam-putih dengan satu merah. Cocok untuk agensi, portofolio, laporan.',
    fonts: { heading: 'Inter Tight', body: 'Inter' },
    radius: { sm: 0, md: 0, lg: 0 },
    spacing: 'Grid 12 kolom, margin 64–80px, ritme 8px. Judul sangat besar, tracking negatif.',
    imagery: 'Foto hitam-putih kontras tinggi atau tanpa foto; tipografi sebagai visual utama.',
    variables: {
      'color.bg': v('oklch(0.99 0 0)', 'oklch(0.16 0 0)'),
      'color.surface': v('oklch(0.955 0 0)', 'oklch(0.21 0 0)'),
      'color.text': v('oklch(0.17 0 0)', 'oklch(0.97 0 0)'),
      'color.muted': v('oklch(0.45 0 0)', 'oklch(0.72 0 0)'),
      'color.border': v('oklch(0.17 0 0)', 'oklch(0.97 0 0)'),
      'color.accent': v('oklch(0.58 0.22 28)', 'oklch(0.66 0.21 28)'),
      'color.accent-text': v('oklch(0.99 0 0)', 'oklch(0.99 0 0)'),
      'color.accent-soft': v('oklch(0.94 0.04 28)', 'oklch(0.3 0.08 28)'),
    },
  },
  {
    id: 'produk-tenang',
    name: 'Produk Tenang',
    description: 'SaaS yang rapi dan tenang: abu sejuk, aksen indigo, banyak ruang putih. Cocok untuk dashboard, aplikasi B2B.',
    fonts: { heading: 'Plus Jakarta Sans', body: 'Plus Jakarta Sans' },
    radius: { sm: 6, md: 10, lg: 16 },
    spacing: 'Section 96px, card padding 24px, gap 16–24px. Densitas sedang.',
    imagery: 'Screenshot/mockup produk sederhana, ikon garis; foto orang seperlunya.',
    variables: {
      'color.bg': v('oklch(0.985 0.003 260)', 'oklch(0.17 0.012 265)'),
      'color.surface': v('oklch(1 0 0)', 'oklch(0.215 0.014 265)'),
      'color.text': v('oklch(0.23 0.02 265)', 'oklch(0.95 0.006 265)'),
      'color.muted': v('oklch(0.5 0.02 265)', 'oklch(0.72 0.015 265)'),
      'color.border': v('oklch(0.91 0.008 265)', 'oklch(0.3 0.015 265)'),
      'color.accent': v('oklch(0.52 0.18 268)', 'oklch(0.68 0.15 268)'),
      'color.accent-text': v('oklch(0.99 0 0)', 'oklch(0.17 0.02 268)'),
      'color.accent-soft': v('oklch(0.95 0.03 268)', 'oklch(0.29 0.06 268)'),
    },
  },
  {
    id: 'gelap-teknis',
    name: 'Gelap Teknis',
    description: 'Mode gelap untuk produk developer/data: grotesk geometris, label mono, aksen lime. Tema default: dark.',
    fonts: { heading: 'Space Grotesk', body: 'IBM Plex Sans', mono: 'JetBrains Mono' },
    radius: { sm: 4, md: 6, lg: 10 },
    spacing: 'Padat tapi teratur: section 88px, garis tipis 1px sebagai pemisah, bukan bayangan.',
    imagery: 'Potongan kode, diagram, grafik garis; tanpa foto stok.',
    defaultTheme: 'dark',
    variables: {
      'color.bg': v('oklch(0.985 0.004 130)', 'oklch(0.15 0.008 250)'),
      'color.surface': v('oklch(0.96 0.006 130)', 'oklch(0.2 0.01 250)'),
      'color.text': v('oklch(0.2 0.01 250)', 'oklch(0.95 0.008 130)'),
      'color.muted': v('oklch(0.48 0.012 250)', 'oklch(0.7 0.012 250)'),
      'color.border': v('oklch(0.89 0.008 250)', 'oklch(0.29 0.012 250)'),
      'color.accent': v('oklch(0.55 0.15 135)', 'oklch(0.87 0.19 128)'),
      'color.accent-text': v('oklch(0.99 0 0)', 'oklch(0.18 0.03 130)'),
      'color.accent-soft': v('oklch(0.94 0.05 130)', 'oklch(0.28 0.06 130)'),
    },
  },
  {
    id: 'lembut-organik',
    name: 'Lembut Organik',
    description: 'Hijau sage dan krem, serif display dengan sans bersahabat, sudut membulat. Cocok untuk kesehatan, wellness, edukasi.',
    fonts: { heading: 'DM Serif Display', body: 'DM Sans' },
    radius: { sm: 8, md: 16, lg: 28 },
    spacing: 'Lega dan lembut: section 120px, gap 24–32px.',
    imagery: 'Foto alam/tanaman, tekstur kertas, warna kalem; bentuk organik sederhana.',
    variables: {
      'color.bg': v('oklch(0.975 0.014 110)', 'oklch(0.2 0.018 150)'),
      'color.surface': v('oklch(0.94 0.025 125)', 'oklch(0.25 0.022 150)'),
      'color.text': v('oklch(0.27 0.03 155)', 'oklch(0.94 0.015 110)'),
      'color.muted': v('oklch(0.48 0.03 150)', 'oklch(0.74 0.02 130)'),
      'color.border': v('oklch(0.88 0.025 125)', 'oklch(0.34 0.02 150)'),
      'color.accent': v('oklch(0.5 0.08 155)', 'oklch(0.76 0.09 150)'),
      'color.accent-text': v('oklch(0.98 0.01 110)', 'oklch(0.2 0.03 155)'),
      'color.accent-soft': v('oklch(0.92 0.04 140)', 'oklch(0.31 0.04 150)'),
    },
  },
  {
    id: 'ceria-berani',
    name: 'Ceria Berani',
    description: 'Tipografi besar dan penuh karakter, warna koral + kuning, energik. Cocok untuk konsumen muda, event, kampanye.',
    fonts: { heading: 'Bricolage Grotesque', body: 'Figtree' },
    radius: { sm: 8, md: 14, lg: 24 },
    spacing: 'Kontras skala tinggi: judul 72–96px, blok warna penuh, gap 24px.',
    imagery: 'Foto orang yang ekspresif, blok warna solid, stiker/badge sederhana (bukan logo gambar tangan).',
    variables: {
      'color.bg': v('oklch(0.98 0.015 95)', 'oklch(0.18 0.02 30)'),
      'color.surface': v('oklch(0.95 0.06 95)', 'oklch(0.24 0.03 30)'),
      'color.text': v('oklch(0.2 0.03 30)', 'oklch(0.97 0.015 95)'),
      'color.muted': v('oklch(0.45 0.04 35)', 'oklch(0.76 0.03 60)'),
      'color.border': v('oklch(0.86 0.04 80)', 'oklch(0.34 0.03 30)'),
      'color.accent': v('oklch(0.64 0.2 32)', 'oklch(0.72 0.18 35)'),
      'color.accent-text': v('oklch(0.99 0.01 95)', 'oklch(0.18 0.03 30)'),
      'color.accent-soft': v('oklch(0.9 0.12 95)', 'oklch(0.36 0.08 60)'),
    },
  },
];

export function presetById(id) {
  return PRESETS.find((p) => p.id === id) || null;
}

// Variables to seed a document with for a preset (colors + fonts + radii).
export function presetVariables(p) {
  return {
    ...p.variables,
    'font.heading': { type: 'string', value: p.fonts.heading },
    'font.body': { type: 'string', value: p.fonts.body },
    ...(p.fonts.mono ? { 'font.mono': { type: 'string', value: p.fonts.mono } } : {}),
    'radius.sm': { type: 'number', value: p.radius.sm },
    'radius.md': { type: 'number', value: p.radius.md },
    'radius.lg': { type: 'number', value: p.radius.lg },
  };
}

export function presetPrompt(p) {
  return `Gaya terpilih: "${p.name}" — ${p.description}
- Font: heading "${p.fonts.heading}", body "${p.fonts.body}"${p.fonts.mono ? `, mono "${p.fonts.mono}"` : ''} (pakai variabel $font.heading / $font.body).
- Radius: sm ${p.radius.sm}, md ${p.radius.md}, lg ${p.radius.lg} ($radius.sm/md/lg).
- Spasi: ${p.spacing}
- Citra: ${p.imagery}
- Tema default: ${p.defaultTheme || 'light'} (set "theme" di frame layar).
- Token warna yang ada: ${Object.keys(p.variables).map((k) => '$' + k).join(', ')} (light+dark).`;
}
