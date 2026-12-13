# Mekanisme pen.dev, dan bagaimana Mini Pen menyamainya

Dokumen ini menjelaskan cara pen.dev menghasilkan desain dari ujung ke ujung. Sumbernya ada tiga: skill bawaan pen.dev yang dibaca lewat MCP `pencil` di Mac ini (`read_skill`: SKILL.md, execute, generate, new-design, guide/landing-page, goodies, schema), `get_style`, dan catatan run nyata di `pen-dev-compare/uiso-landing/NOTES.md`. Semua panduan di bawah ditulis ulang dengan kata-kata sendiri, bukan disalin. Tabel di akhir membandingkan setiap bagian dengan Mini Pen.

## 1. Tahapan pipeline pen.dev

| # | Tahap | Yang terjadi | Bukti di run uiso |
|---|---|---|---|
| 1 | Muat panduan | Agen membaca SKILL.md, lalu guide yang relevan (new-design, landing-page, generate, goodies, schema). | 9 kali `read_skill`, 2 di antaranya timeout lalu diulang. |
| 2 | Pilih arah dan gaya | Agen membayangkan beberapa komposisi untuk subjek ini, lalu memilih satu archetype dari `get_style` (sekitar 60, masing-masing dengan parameter palet, roundness, elevation, dan font) dan mengadaptasinya. | 4 kali `get_style`. Hasilnya "Annotated Lookbook" (sumber → intervensi → hasil), palet Electric Cobalt sebagai titik awal, Bricolage/Instrument Sans/Geist Mono. |
| 3 | Inspeksi kanvas | Agen membaca keadaan board dan mencari ruang kosong (`FindEmptySpace`). | 1 execute inspeksi. |
| 4 | Token | `SetVariables` untuk palet dan font, dengan prefix supaya tidak menimpa token lain. | 10 variabel `uiso-*`. |
| 5 | Bangun bagian khas lebih dulu | Layar pertama dibangun lebih dulu: produk sedang dipakai, besar, dalam keadaan tertentu. Generate gambar dijalankan begitu frame-nya ada. | Execute ke-2 sampai ke-4: nav, hero, jendela app, isi kanvas, panel Claude. |
| 6 | Gambar paralel | `Generate` (ai/stock/svg/remove-bg) berjalan di latar belakang sementara layout terus dibangun. Node diberi flag `placeholder` sampai gambarnya jadi. | 4 Generate `ai`, semuanya selesai sebelum panggilan berikutnya. |
| 7 | Satu bagian per execute | Setiap panggilan membangun satu bagian dengan konten lengkap. | 8 execute untuk membangun. |
| 8 | Verifikasi tiga langkah | (a) Overview: screenshot kecil untuk komposisi. (b) Detail: screenshot terbaca per bagian. (c) Repair: perbaiki di tempat. `ctx.problems` melaporkan elemen terpotong atau meluap setelah setiap execute. | 3 execute perbaikan (problems, tinggi kartu harga, CTA terpotong). |
| 9 | Ekspor | PNG, PDF, atau HTML/Tailwind. | 2 ekspor. |

Total run: sekitar 10 menit, 14 execute, 4 gambar.

## 2. Panduan yang menentukan kualitas (ringkasan dengan kata sendiri)

- **Putuskan arah dulu.** Pilih satu ide yang khas untuk subjek ini, lalu satu archetype gaya, dan pertahankan keduanya sampai selesai. Jangan pilih karena "biasanya begitu".
- **Satu kesatuan.** Apa yang diperkenalkan di layar pertama kembali lagi dengan tugas kedua: sebagai bukti, sebagai perbandingan, atau sebagai kontrol. Satu contoh yang sama (brand, data, angka) muncul di beberapa bagian.
- **Layar pertama.** Isinya subjek atau produk yang sedang dipakai, ditampilkan besar dan dalam keadaan tertentu, dengan judul pendek dan spesifik.
- **Konten lengkap, tanpa pengisi.** Tulis apa yang benar-benar dimuat halaman yang sudah rilis: harga beserta periodenya, jumlah beserta satuannya, nama, langkah, dan jawaban FAQ. Teks harus memberi informasi, bukan hanya terdengar bagus.
- **Peran warna.** Setiap warna punya satu tugas, misalnya dasar, ramp teks, aksi, seleksi, atau suara produk. Contoh produk boleh membawa paletnya sendiri.
- **Refleks yang dilarang**, kecuali brief atau brand memintanya: gradien ungu-biru, cyan neon, tepi yang berpendar, kaca buram di mana-mana, latar krem atau kertas, dan kombinasi near-black + serif/judul tipis + label mono kapital + satu aksen terang.
- **Gambar sebagai satu set.** Subjek, cahaya, sudut, dan palet diarahkan bersama. Gambar dibuat lebih awal dan paralel. Mockup berisi karya yang sudah jadi.
- **Bentuk mengikuti isi.** Bentuk section berganti-ganti, lebar penuh dipakai, dan halaman punya 2–3 puncak visual. Diagram dipakai untuk menjelaskan, bukan sebagai hiasan.
- **Efek.** Kedalaman (bayangan berlapis, haze di belakang objek fokus) dipakai untuk menjelaskan lapisan, dan tekstur hanya dipakai pada permukaan yang memang bertekstur. Goodies menyediakan shader dan skrip: color-field, fine-grid, grain, glass, duotone.
- **Landing page.** Bukti diletakkan berdampingan pada skala yang sama. Body text 15–17 px. Halaman jualan lengkap: harga, FAQ, pain point per audiens, dan CTA penutup.

## 3. Operasi

pen.dev `execute` (JS):
- Insert, Copy, Update, Replace, Move, Delete
- Generate
- SetVariables
- Get, dengan `ctx.problems` setelah setiap panggilan
- TakeScreenshot (overview ≤ 400 px, detail ≤ 1440 px)
- Export
- Read/Write/EditAsset
- FindEmptySpace
- Flag `placeholder`
- Param `edits` untuk mengulang execute yang gagal

Mini Pen `execute` (JS, sandbox vm):
- Insert, Copy, Update, Replace, Move, Delete
- SetVariables
- Get, Outline, `problems`
- TakeScreenshot (`"overview"` = skala 0,35; `"detail"` = ukuran terbaca)
- Export
- FindEmptySpace
- Critique
- Komponen dan instance
- Font Google
- Baru dalam pekerjaan ini:
  - Gambar dan showcase: `Photos`, `Showcase`, `BrowserFrame`, `PhoneFrame`, `Credits`
  - Latar dan tekstur: `Mesh`, `Noise`, `Goodie`
  - Archetype gaya: `Styles`, `Style`

## 4. Tabel gap: pen.dev vs Mini Pen

| Bagian | pen.dev | Mini Pen sebelum | Mini Pen sekarang | Status |
|---|---|---|---|---|
| Alur kerja terpandu | SKILL.md + guide per jenis layar | Prompt dengan WORKFLOW pendek. Arahan "placeholder jujur untuk foto" dan "satu aksen ≤ 5%" justru mendorong hasil seperti wireframe. | WORKFLOW baru di `server/prompt.js`: arah (3 komposisi, pilih 1) → `Styles()`/`Style()` → outline berupa apa yang dilihat atau dilakukan pembaca → layar pertama lebih dulu → gambar sejak awal → satu bagian per execute → verifikasi overview/detail/repair → Critique + juri | Setara |
| Panduan selera | Prinsip + refleks + peran warna | TASTE: "satu aksen", "kurangi dulu", maks 1 gradien | TASTE ditulis ulang: tunjukkan alih-alih jelaskan, satu kesatuan, konten lengkap, peran warna, daftar refleks, variasi bentuk, 2–3 puncak visual, halaman jualan lengkap | Setara (kata sendiri) |
| Archetype gaya | `get_style`, sekitar 60 | Tidak ada | `server/design/styles.js`: 12 archetype tulisan sendiri (Product In Use, Source → Result Lookbook, Modular Bento, Dark Workspace Platform, Color Block Stack, Editorial Photo Story, Blueprint Technical, Aurora Prompt, Device Cascade, Swiss Precision, Warm Precision, Split Showcase) | Lebih sedikit, tetapi Mini Pen juga punya riset referensi nyata |
| Goodies/shader | Shader GPU + skrip | Tidak ada | `Goodie()`: color-field, haze, dot-grid, line-grid, grain, halftone. Semuanya fill CSS/SVG, tidak ada shader. `Mesh()`, `Noise()` | Berbeda: tanpa shader, cukup untuk latar dan tekstur |
| Gambar | `Generate` ai/stock/svg/remove-bg di cloud | Placeholder dan picsum | `Photos()` mengambil foto Openverse berlisensi CC (komersial + modifikasi) yang diunduh lokal, dengan kredit wajib (dicek oleh `photo-credits`). `Showcase()` mengambil desain Mini Pen dari dokumen ini atau proyek lain, atau screenshot riset, untuk mengisi mockup. `BrowserFrame`/`PhoneFrame` menyediakan bingkai perangkat. Ikon dari Lucide. | **Masih berbeda:** tidak ada generator gambar (keputusan pemilik: tanpa model lokal). Foto tidak bisa dipesan persis sesuai adegan ("petani di Gayo memegang ceri kopi"). Yang bisa dilakukan hanya mencari foto yang cocok. Tidak ada remove-bg. |
| Placeholder saat gambar diproses | Flag `placeholder` | Overlay progres + kursor AI | Sama | Setara secara fungsi |
| Verifikasi | Overview / detail / repair + `ctx.problems` | Critique aturan (terukur) | Critique aturan + kelompok baru "Variasi & visual" (placeholder, variasi section, puncak visual, visual di hero, show-don't-explain, imagery, halaman jualan, kredit foto, monokrom) + **juri visual** (Claude vision menilai hasil di samping irisan referensi dan jangkar selera pemilik). Lulus = aturan ≥ 85, 0 error, **dan** selera ≥ 80. | Lebih ketat dari pen.dev, yang tidak punya skor otomatis |
| Riset referensi | Tidak ada (hanya archetype) | Riset → klasifikasi → temukan → tangkap → ranking → pilih → spek | Ditambah **ciri khas referensi**: hero, momen warna, jenis imagery, kedalaman, kepadatan showcase, ritme, gerak, dan palet berperan. Semuanya masuk spek sebagai "CIRI KHAS WAJIB" dan dicek oleh juri. | Mini Pen unggul |
| Selera pemilik | Tidak ada | Tidak ada | Pustaka selera (`server/design/taste.js`): suka atau tidak suka, dengan catatan dan gambar. Dipakai di ranking, spek, dan juri. Ada UI di panel Design engine. | Mini Pen unggul |
| Ulang execute gagal | Param `edits` | Rollback + kirim ulang | Sama | Berbeda kecil |
| Ekspor | PNG/PDF/HTML-Tailwind, dengan bug box-sizing | PNG/HTML | Sama | Setara |

## 5. Yang masih berbeda (jujur)

1. **Tidak ada generator gambar.** pen.dev membuat foto dokumenter sesuai adegan yang diminta. Mini Pen hanya bisa mencari foto CC di Openverse. Hasilnya bergantung pada apa yang tersedia: konteks Indonesia yang spesifik sering tidak ada, dan cahaya atau palet antarfoto tidak selalu seragam. Untuk mockup produk, Mini Pen memakai desain nyatanya sendiri (`Showcase`), yang justru lebih jujur daripada gambar hasil generator.
2. **Tanpa shader GPU.** Latar dan tekstur dibuat dari gradien CSS dan SVG.
3. **Archetype lebih sedikit** (12 vs sekitar 60). Kekurangan ini diimbangi oleh riset referensi nyata dan ciri khasnya.

## 6. Uji paritas: brief uiso yang sama, lewat UI Mini Pen

Brief uiso persis sama, riset otomatis menyala, proyek baru, dijalankan lewat UI (`f-run.mjs`). Riset memilih MagicPath (layout & ritme), Linear (tipografi), dan Framer (detail komponen). Ciri khas dan peran warnanya masuk ke spek. Durasi run 27 menit: riset 137 detik, desain 957 detik, lalu 3 putaran kritik. Claude membuat contoh Tagih.id, Kopikita, Halo Klinik, dan Sewa Lab sebagai layar nyata, lalu menampilkannya di mockup lewat `Showcase` dan `PhoneFrame`. Ada satu foto Openverse yang dikreditkan di footer.

![Mini Pen v1 vs v2 vs pen.dev](screenshots/paritas-uiso/perbandingan-v1-v2-pendev.jpg)
![Referensi vs v2 vs pen.dev](screenshots/paritas-uiso/referensi-vs-v2-vs-pendev.jpg)

**Skor di dalam Mini Pen (v2):** aturan 95/100 dengan 0 error. Skor selera juri visual akhir 74. Puncaknya 84 di salah satu Critique Claude, tetapi turun lagi. Batas 80 belum tercapai, jadi v2 belum lulus gerbang selera. Catatan juri: palet hijau memikul terlalu banyak peran, belum ada foto di mockup Kopikita/Klinik, dan sebagian section (tiga referensi + tabel spek, kanvas = kode) masih kecil dan padat teks.

**Juri buta** (`scripts/blind-judge.mjs`, Claude Opus vision, urutan acak, tanpa label, gambar diiris dari atas ke bawah):

| Pasangan | Run | Rata-rata keseluruhan | Pilihan | "Setara" (selisih ≤ ~1) |
|---|---|---|---|---|
| Mini Pen v1 vs pen.dev | 3 | 6,3 vs 8,8 | pen.dev 3/3 | 0/3 |
| Mini Pen v2 vs pen.dev | 5 | 8,0 vs 8,3 | pen.dev 5/5 | 5/5 |

Per kriteria (v2 vs pen.dev): daya tarik 7,1 vs 8,7 · imagery 7,1 vs 8,9 · warna 7,0 vs 7,8 · variasi section 9,0 vs 7,7 · kelengkapan struktur 9,0 vs 8,1 · copy spesifik 9,0 vs 8,0 · polish 8,0 vs 8,5. Data lengkapnya ada di `screenshots/paritas-uiso/juri-buta-*.json`.

**Kesimpulan jujur.** Kualitas dan struktur v2 dinilai setara dengan pen.dev di kelima run. v2 unggul di variasi section, kelengkapan, dan copy. Meski begitu, pen.dev tetap dipilih di kelima run karena kesan pertamanya: judul editorial besar, anotasi di kanvas, dan foto dokumenter hasil generator. Selisih terbesar ada di imagery (7,1 vs 8,9), yaitu persis bagian yang tidak bisa ditiru tanpa generator gambar. Catatan metodologi: juri di dalam loop Mini Pen melihat pen.dev sebagai jangkar "disukai" di pustaka selera, sedangkan juri buta adalah panggilan terpisah tanpa label.
