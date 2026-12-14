# Rancangan: riset per section/komponen, desain niche, dan reuse library komponen

Status:
- **Bagian 0 sudah dibangun.**
- Bagian 1 dan 2 masih rancangan; keduanya dicolokkan ke bagian 0.

Tempatnya di pipeline: riset → spesifikasi → generate → kritik.

Tiga kemampuan:

0. **Riset dua tahap (tulang punggung).** Pertama, pelajari 1–2 produk mirip untuk melihat cara mereka menyajikan UI. Lalu riset per section dan per komponen lintas produk dan domain, dan pilih varian yang cocok untuk produk ini. Halaman disusun dari pilihan itu, bukan direplika dari satu produk.
1. **Desain niche.** Pengetahuan yang sudah dimiliki uiso dan kartu niche memberi masukan untuk rencana section dan pilihan varian. Sumber tiap keputusan ditampilkan.
2. **Reuse library komponen.** Varian komponen yang terpilih dicocokkan dengan komponen dari library populer berlisensi, lalu disesuaikan dengan token dan kebutuhan produk.

---

## 0. Riset dua tahap: produk mirip → section dan komponen (sudah dibangun)

**Kenapa.** Mencari produk mirip lalu meniru halamannya menghasilkan UI generik atau replika. Tetapi 1–2 produk mirip tetap berguna untuk melihat cara mereka menyajikan UI: apa yang ditunjukkan dulu, bagaimana nilai dibuktikan, dan apa yang mereka lewatkan (koreksi pemilik).

**Alur** (`server/design/sections.js`, `DesignEngine.researchSections`):

1. **Riset produk (tetap ada).** Tiga sudut pencarian, gerbang mutu, dan ≥ 8 kandidat lolos. Produk terpilih dipakai sebagai konteks brand/suasana (look, palet), **bukan sumber layout**.
2. **Tahap 1.** 1–2 produk terpilih yang paling relevan (fit tertinggi) diringkas: urutan section, layar pertama, perangkat fokus, dan tampilan. Ringkasan ini masuk ke rencana dengan larangan menyalin urutan atau layoutnya. Model menulis `learned`: apa yang dipakai dan apa yang ditambahkan.
3. **Rencana.** Halaman dipecah menjadi 6–9 section untuk landing (4–6 untuk aplikasi). Tiap section punya tujuan, konten spesifik produk, dan komponen di dalamnya (card, stat-tile, cta-group, product-window, …).
4. **Tahap 2, riset per section.** Satu panggilan pencarian web per section, paralel (maksimal 4 sekaligus). Pencarian dilakukan **lintas domain**: galeri section/komponen dan situs bagus di industri lain yang menyelesaikan tujuan yang sama. Hasilnya contoh nyata per varian (produk, domain, URL, elemen, fokus, alasan), plus 2–4 varian per komponen dengan contohnya. Katalog awal (`SECTION_VARIANTS`, `COMPONENT_VARIANTS`) diperluas oleh varian baru yang ditemukan.
5. **Pilih.** Art director model memilih satu varian per section dan per komponen untuk niche, pengguna, dan konten produk ini (bukan yang paling populer, dan tidak boleh bentuk sama berturut-turut). Setiap pilihan disertai alasan, sumber (produk dari daftar), elemen, fokus, dan dua cadangan. Pilihan yang tidak valid jatuh ke varian yang terbukti di riset.
6. **Spesifikasi.** `spec.composition` dan blok markdown "KOMPOSISI PER SECTION" menjadi sumber layout. Untuk landing, kerangka, perangkat fokus, dan struktur produk referensi tidak dipakai lagi. "Ciri khas wajib" produk turun menjadi "suasana dari referensi produk". Layar aplikasi tetap memakai susunan navigasi/kolom produk mirip sebagai cek lunak, karena itu konvensi cara aplikasi sejenis menyajikan UI.
7. **Eksplorasi 3 arah.** Ketiga arah memakai varian hero terpilih ditambah dua cadangannya, satu varian per arah.
8. **Panel.** Tahap 1 (produk yang dipelajari dan apa yang dipakai), angka (section, komponen, varian per section, produk contoh, keputusan bersumber), lalu daftar section → varian → alasan → sumber (tautan), dan komponen → varian → sumber.

Hasil riset section ikut di-cache bersama riset kategori untuk brief yang sama.

---

## 1. Desain niche

### 1.1 Model data: sumber pengetahuan

Satu antarmuka untuk semua sumber yang sudah ada, ditambah satu sumber baru, yaitu **kartu niche**:

```js
// server/design/knowledge.js
KnowledgeSource = {
  id: 'taste:t3f9…' | 'look:studio-dusk' | 'style:Terminal Native' | 'ref:linear-app-…' | 'brand:uiso' | 'niche:veterinary-clinic',
  kind: 'taste' | 'look' | 'style' | 'reference' | 'brand' | 'niche',
  title, summary,           // satu kalimat, untuk prompt dan UI
  facts: [{ key, value, weight }],  // fakta yang bisa dipakai keputusan (lihat 1.3)
  niches: ['veterinary-clinic', 'clinic', 'booking'],  // kategori tempat sumber ini relevan
  at, by,                   // kapan dan dari mana (riset, pemilik, pustaka)
}
```

Sumber yang dibungkus:

| Sumber | Fakta yang dibawa |
|---|---|
| Pustaka selera pemilik | Suka/tidak suka per catatan |
| Pustaka look | Pasangan huruf dan dunia warna |
| Arketipe gaya | 18 gaya |
| Referensi lama di `.design/refs` | Disimpan dengan kategori risetnya |
| Brand proyek | Token yang sudah dipakai |

**Kartu niche** (`.design/niches/<kunci>.json`) dibangun dan diperkaya oleh setiap riset di niche itu:

- **Konvensi domain.** Contoh: klinik hewan menampilkan antrean dan pasien (nama hewan + pemilik); keuangan memakai angka tabular dengan tanda +/−.
- **Kosakata dan data realistis.** Istilah, satuan, contoh nama, rentang angka.
- **Pola layar yang berulang.** Struktur yang terbaca dari referensi niche.
- **Ekspektasi pengguna dan hal yang dilarang.** Contoh: produk kesehatan tidak memakai warna alarm sebagai dekorasi.
- **Referensi terbaik per peran.** Dari riset sebelumnya.

### 1.2 Kueri riset niche

Riset sekarang punya 3 sudut: galeri, produk sekategori, dan kategori bersebelahan. Untuk niche, dua sudut ditambahkan:

- **niche-leaders.** Produk yang dipakai praktisi di domain itu, termasuk yang lokal/regional bila brief menyebut negara atau bahasa. Contoh kueri: `"<domain> software" <negara>`, `"practice management" <domain>`, `<domain> "case study" product`.
- **niche-conventions.** Halaman yang menjelaskan cara kerja domain: help center, glosarium, template laporan resmi. Halaman ini tidak ditangkap sebagai referensi visual. Isinya hanya dibaca untuk mengisi konvensi dan kosakata kartu niche.

Kartu niche juga dicolokkan ke bagian 0: konvensi dan kosakata niche masuk ke rencana section (tahap 1) dan ke prompt riset per section, sebagai kata kunci domain dan larangan.

Kueri dibangun dari tiga bahan:

1. Klasifikasi brief: productType, audiensi, negara/bahasa.
2. Istilah dari kartu niche yang sudah ada.
3. Domain yang sudah dicoba, yang dilewati.

Gerbang mutu yang sama tetap berlaku: produk rilis, relevan, satu per produk, target ≥ 8 lolos.

### 1.3 Keputusan dengan jejak sumber

Spesifikasi diberi blok baru:

```js
spec.decisions = [
  { what: 'dunia warna', choice: 'Sage tenang', sources: ['look:sage-calm', 'taste:t1 (tiap warna satu tugas)', 'niche:veterinary-clinic (hindari merah alarm)'] },
  { what: 'modul fokus', choice: 'antrean hari ini', sources: ['niche:… (konvensi)', 'ref:shepherd (struktur)'] },
  { what: 'data contoh', choice: 'nama hewan + pemilik + jenis', sources: ['niche:… (kosakata)'] },
  …
]
```

Aturan sumber:

- Pemilihan look sekarang sudah berbasis skor dan menyimpan alasannya. Itu diperluas ke tipografi, warna, struktur, modul fokus, data contoh, dan komponen (lihat bagian 2).
- Jejak ini ikut ke markdown spesifikasi ("KEPUTUSAN DAN SUMBERNYA") supaya Claude memakainya.
- Jejak juga tampil di panel Design engine sebagai daftar: keputusan → chip sumber yang bisa diklik.
- **Kritik baru (peringatan):** "data generik" bila teks memakai placeholder umum (Lorem, John Doe, Project 1, Acme) padahal kartu niche punya kosakata nyata.

---

## 2. Reuse library komponen

### 2.1 Library yang dipertimbangkan (diperiksa ulang saat membangun)

Kandidat awal:

| Library | Lisensi | Status |
|---|---|---|
| shadcn/ui dan registry komunitasnya (format `registry.json` resmi) | MIT | Dipakai |
| Magic UI | MIT | Dipakai |
| Origin UI | MIT | Dipakai |
| Aceternity UI, bagian gratis | Perlu diperiksa per komponen | Hanya bila lisensinya mengizinkan |
| Tailwind Plus (Tailwind UI) | Komersial | **Tidak dipakai**: hanya boleh dipakai pemegang lisensi |

Popularitas dan kebaruan tidak diambil dari ingatan model. Keduanya diukur saat sinkronisasi, dengan tiga data:

- bintang dan aktivitas commit di GitHub;
- unduhan npm mingguan;
- tanggal rilis terakhir.

Hasilnya disimpan di registry (lihat 2.2). Library tanpa rilis selama lebih dari 12 bulan turun peringkat.

### 2.2 Format registry komponen

Disimpan di `server/design/components/registry.json`, lalu di-cache per proyek di `.design/components/`:

```js
{
  id: 'shadcn/card',
  name: 'Card', kind: 'card' | 'button' | 'input' | 'table' | 'nav' | 'hero-block' | 'pricing' | 'stat' | 'chart' | …,
  source: { library: 'shadcn/ui', url: 'https://ui.shadcn.com/docs/components/card', repo, path, version, fetchedAt },
  license: { spdx: 'MIT', url, holder: 'shadcn', attribution: 'Copyright (c) 2023 shadcn' },
  popularity: { stars, weeklyDownloads, lastRelease },
  slots: ['title', 'description', 'content', 'footer'],   // bagian yang bisa diisi
  variants: { size: ['sm','md','lg'], tone: ['default','outline','ghost'] },
  tokens: ['color.surface', 'color.border', 'radius.md', 'space.4', 'size.body'],  // token yang dipakai
  node: { …format node Mini Pen dengan $token… },           // hasil konversi
  tags: ['dashboard', 'saas', 'form'],
}
```

### 2.3 Alur impor dan adaptasi

1. **Ambil.** Untuk shadcn dan registry yang kompatibel, unduh item registry (JSON berisi file TSX dan kelas Tailwind). Untuk library lain, ambil kode sumber komponen dari repo resminya.
2. **Render dan ukur.** Komponen dirender di Chromium (Mini Pen sudah punya renderer headless) dengan isi contoh. DOM yang terhitung dibaca dengan probe yang sama dengan pengukur referensi (posisi, warna, radius, font, padding).
3. **Konversi ke node.** DOM yang terukur diubah menjadi node Mini Pen:
   - flex menjadi `layout`;
   - padding dan gap disalin;
   - border menjadi `stroke`;
   - ikon Lucide menjadi `icon`.
   - Efek yang tidak bisa diterjemahkan (animasi canvas/WebGL, misalnya bagian Magic UI atau Aceternity) dilewati atau diganti versi statis, dan dicatat di `notes`.
4. **Tokenisasi.** Setiap nilai literal dipetakan ke token spesifikasi terdekat:
   - warna dicocokkan dengan peran (bg, surface, border, text, muted, accent, role-n) berdasarkan jarak OKLCH dan tugasnya di komponen;
   - radius dan spasi dicocokkan dengan skala spesifikasi;
   - ukuran huruf dicocokkan dengan `$size.*`.
   - Nilai yang tidak cocok jadi peringatan, bukan angka liar.
5. **Simpan sebagai komponen proyek.** Hasilnya menjadi frame `reusable: true` di halaman "Komponen" dokumen. Claude memakainya lewat `ref` + `overrides`, mekanisme yang sudah ada.
6. **Modifikasi untuk produk.** Claude memilih varian dan slot sesuai brief. Kebutuhan baru (misalnya kartu proyek dengan thumbnail dan skor) dibuat dengan menurunkan komponen dasar (Copy + ubah). Hasil turunan dicatat sebagai `derivedFrom: 'shadcn/card'`.

### 2.4 Pemilihan per brief (dari varian komponen yang terpilih)

Varian komponen yang dipilih di bagian 0 (mis. `card = testimonial`, `cta-group = input-button`) menjadi kunci pencarian di registry. Komponen library yang `kind`/`tags`-nya cocok dipakai dan disesuaikan dengan token, sehingga keputusan riset langsung menjadi komponen nyata.


API snippet baru untuk Claude:

- `Library(kind?, tags?)`
- `UseComponent(id, {variant, slots})`

Pada tahap spesifikasi, mesin memilih satu set komponen dari registry yang cocok dengan:

- jenis layar (aplikasi butuh tabel, input, navigasi; landing butuh blok hero, pricing, FAQ);
- niche (kartu niche, misalnya tabel antrean);
- look (komponen dengan radius atau bayangan yang bertentangan dengan look diberi skor lebih rendah).

Set ini masuk ke `spec.components.library`, dan jejaknya masuk ke `spec.decisions`.

### 2.5 Lisensi

- Hanya lisensi dalam daftar izin yang diimpor: MIT, Apache-2.0, BSD, ISC, CC0. Selain itu, komponen dilewati dan alasannya dicatat.
- Setiap komponen menyimpan `license` dan `source` lengkap. Ekspor HTML/Tailwind menambahkan berkas `THIRD_PARTY_NOTICES.md` berisi atribusi semua komponen yang dipakai di layar itu.
- Unduhan mentah tidak di-commit ke repo publik. Registry hanya menyimpan node hasil konversi dan metadata. Kode sumber diambil ulang saat sinkronisasi.
- **Kritik baru (error):** "komponen tanpa lisensi tercatat", bila node punya `derivedFrom` tanpa entri lisensi.

---

## 3. Cara mengukur hasil (aturan uji tetap: landing uiso)

Diuji di proyek yang sama, `projects/uiso-v2-json.json`, sebagai frame baru. Layar lama tetap utuh.

Perbandingan sebelum/sesudah:

- **Riset:**
  - jumlah kandidat niche yang lolos;
  - jumlah fakta kartu niche yang dipakai;
  - persentase keputusan spesifikasi yang punya sumber.
- **Komponen:**
  - jumlah node yang berasal dari komponen library (lewat `ref`/`derivedFrom`) dibanding yang digambar dari nol;
  - pelanggaran token (`color-tokens`, `spacing-grid`);
  - jumlah putaran kritik sampai lulus;
  - waktu generate.
- **Kualitas:**
  - aturan ≥ 85 dengan 0 error;
  - selera stabil (median 3×), terutama kriteria polish dan tipografi;
  - juri buta vs v4-final dan vs pen.dev (`uiso-landing-pendev-1440.png`).
- **Niche (cek tambahan yang murah):** dashboard uiso, dan satu brief di niche lain (misalnya klinik hewan, yang cache risetnya sudah ada). Tujuannya menunjukkan bahwa hasil tidak lagi "SaaS generik": juri buta diberi pertanyaan "apakah layar ini jelas untuk domain X".

## 4. Urutan pembangunan yang diusulkan

1. `knowledge.js` + kartu niche + `spec.decisions`, lalu UI jejak sumber (kecil, langsung terasa).
2. Sudut riset niche-leaders/niche-conventions, lalu pengisian kartu niche.
3. Registry dan sinkronisasi shadcn/ui (MIT, format registry resmi) sebagai library pertama: konversi DOM → node, tokenisasi.
4. API `Library`/`UseComponent`, pemilihan per brief, `THIRD_PARTY_NOTICES` di ekspor, kritik lisensi.
5. Magic UI dan Origin UI, lalu library lain setelah lisensinya diperiksa.
6. Uji landing uiso + laporan.
