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

## 7. Juri selera yang stabil + imagery lebih kuat (uji di proyek uiso yang sama)

### Juri selera
- **Rubrik tetap.** Ada 8 kriteria dengan bobot: kesan pertama 18%, imagery 16%, warna 12%, variasi 12%, tunjukkan-bukan-jelaskan 12%, kelengkapan 10%, tipografi 10%, polish 10%. Tiap kriteria diberi skor 1–10, dan nilai 3, 5, 7, dan 9 masing-masing punya deskripsi tertulis.
- **Skala berjangkar.** Contoh dari pustaka selera ditampilkan bersama skor tetap per kriteria. uiso pen.dev (disukai) mendapat 9 / 9 / 8 / 8,5 / 9 / 9 / 8,5 / 8,5, dan uiso v1 (tidak disukai) 5 / 3 / 4 / 5 / 5 / 5 / 7 / 7. Angka-angka ini dikalibrasi dari rata-rata juri buta sebelumnya. Juri menempatkan desain relatif terhadap kedua titik ini, bukan menebak angka absolut.
- **3 sampel paralel, digabung lewat median per kriteria.** Kalau sampel berselisih lebih dari 6 poin dan skornya berada dalam ±4 dari gerbang, juri mengambil 2 sampel tambahan. Satu sampel yang menyimpang tidak bisa meluluskan atau menggagalkan desain.
- **Render sama setiap kali** (lebar 800 px, irisan 1500 px). Render yang identik memakai hasil dari cache. Suhu 0 dipakai bila provider mendukungnya: jalur API ya, jalur Claude Code (Agent SDK) tidak punya parameter suhu.
- **Gerbang** "selera ≥ 80" memakai skor median ini.

**Uji stabilitas** (`scripts/judge-stability.mjs`, gambar v2 yang sama dinilai berulang tanpa cache):

| Juri | Penilaian | Skor | Rentang | SD |
|---|---|---|---|---|
| Lama (1 sampel, tanpa rubrik/jangkar) | 8 | 71, 74, 74, 74, 78, 78, 78, 80 | 9 | 2,8 |
| Baru (median 3 sampel) | 6 | 68, 69, 66, 70, 72, 68 | 6 (±3) | 1,9 |
| Baru, pada v3 | 3 | 74, 74, 74 | 0 | 0 |

Juri lama sekali memberi 80, artinya desain yang sama bisa lolos gerbang secara kebetulan. Juri baru tetap berada dalam ±3.

### Imagery (tanpa generator)
- **`PickPhotos`** mencari kandidat di Openverse dan Wikimedia Commons, hanya yang berlisensi CC0, PD, CC BY, atau CC BY-SA dengan nama pembuat. Kandidat disusun menjadi lembar kontak bernomor. Claude vision lalu memilih satu set yang serasi (cahaya, palet, sudut pandang, tanpa teks atau logo) dan menentukan satu grade bersama. Semua foto di-grade dengan cara yang sama, dan versi olahan tetap mewarisi kredit foto aslinya.
- Query yang terlalu spesifik otomatis diulang dengan kata intinya.
- **`Treat`** mengolah satu foto dengan mode grade, duotone, atau mono, ditambah crop. Unsplash tidak dipakai karena API-nya butuh kunci.
- **Arahan imagery di prompt:** tiap section punya satu visual utama, adegan tersusun berlapis (jendela produk, kartu UI, anotasi, kedalaman), foto juga dipasang di dalam contoh desain, minimal satu puncak visual selebar konten, dan satu perlakuan yang sama untuk seluruh halaman.

### Run v3 (brief sama, proyek uiso v2 dimuat, riset dari cache)
Claude memperbaiki layar v2 di tempatnya. Hero kini berupa pita gelap dengan glow dan kanvas yang lebih lebar, oranye dipakai sebagai warna "riset", strip logo diberi warna, dan testimoni memakai foto nyata dengan kredit. Kritik per putaran: aturan 95, lalu selera 68 → 75 → 72. Satu panggilan PickPhotos gagal karena query terlalu spesifik; fallback di atas dibuat karena kasus ini. Treat belum dipakai Claude.

**Juri buta** (Claude Opus, tanpa label, urutan acak, 5 run, 8 kriteria):

| Pasangan | Keseluruhan | Kesan pertama | Imagery | Warna | Dipilih | Setara |
|---|---|---|---|---|---|---|
| v2 vs pen.dev | 8,1 vs 8,4 | 7,4 vs 9,0 | 7,2 vs 9,0 | 7,2 vs 7,6 | v2 1/5 | 5/5 |
| v3 vs pen.dev | 8,1 vs 8,2 | 8,0 vs 8,8 | 7,8 vs 8,8 | 7,0 vs 7,8 | **v3 4/5** | 5/5 |

![v1 vs v2 vs v3 vs pen.dev](screenshots/selera-stabil/perbandingan-v1-v2-v3-pendev.jpg)

**Jujur:**
- v3 belum lolos gerbang selera 80 (skor stabilnya 74).
- Imagery dan kesan pertama masih di bawah pen.dev, meski selisihnya mengecil (imagery dari 1,8 menjadi 1,0; kesan pertama dari 1,6 menjadi 0,8).
- Juri buta lebih sering memilih v3 karena kedalaman dan buktinya, sedangkan pen.dev tetap menang di hero editorial dan foto hasil generator.
- v3 adalah iterasi di atas v2, bukan desain baru dari nol.

## 8. v4: kanvas kosong, 3 arah, eskalasi (uji di proyek uiso yang sama)

v3 macet karena hanya memoles tata letak v2. v4 mengubah mesinnya, bukan satu halaman:

- **Tanpa jangkar.** Opsi *Mulai dari kanvas kosong* (tab Design engine) mereset sesi Claude dan meminta desain baru dari nol. Brief, riset, dan pustaka selera tetap dipakai; tata letak lama tidak.
- **Eksplorasi divergen.** Opsi *Eksplorasi 3 arah* membangun hero + section berikutnya dalam tiga arah yang sengaja berbeda: A dipimpin gambar, B UI produk berlapis, C tipografi + bidang warna. Ketiganya dinilai juri selera stabil (median 3 sampel, kriteria parsial) dan ditampilkan berdampingan di panel progres dan di tab Design engine. Pemenang dilanjutkan menjadi halaman penuh. Arah yang kalah tetap di kanvas tetapi tidak ikut dikritik.
- **Eskalasi.** Kalau skor selera macet (putaran terakhir menambah kurang dari 3 poin di atas putaran terbaik sebelumnya), kelemahan terbesar dipilih dari kesan pertama, imagery, warna, atau tipografi. Putaran berikutnya wajib membuat perubahan struktural di sana.
- **Eskalasi tipografi menaikkan skala spesifikasi** (display 96, h1 56 lewat `$size.*`), supaya aturan dan juri sepakat. Perbaikan ini dibuat setelah run v4: di run itu, eskalasi meminta judul 88–120 px, sementara aturan skala tipe masih mengunci display 44. Akibatnya skor aturan turun.
- **Juri melihat seluruh halaman.** Batas screenshot juri naik dari 9.000 menjadi 20.000 px, dan jumlah irisan dari 6 menjadi 9. Di run v4, juri beberapa kali mengira halaman berakhir di harga.

### Tiga arah (layar pertama, juri selera stabil)

| Arah | Strategi | Skor | Kesan pertama / imagery / warna / tipografi |
|---|---|---|---|
| A · Meja Studio Senja | dipimpin gambar | 74 | 8 / 7 / 7 / 7 |
| **B · Kanvas Berlapis Cahaya** | UI produk berlapis | **76 (menang)** | 8 / 8 / 7 / 7 |
| C · Biru Lawan Generik | tipografi + bidang warna | 63 | 6 / 5 / 6 / 8 |

![Tiga arah](screenshots/eksplorasi-v4/tiga-arah.jpg)
![Panel arah di UI](screenshots/eksplorasi-v4/panel-arah.png)

### Putaran (arah B menjadi halaman penuh, 5 putaran, ±38 menit)

| Putaran | Aturan | Selera | Perubahan |
|---|---|---|---|
| 1 | 70 | 76 | halaman penuh dari arah B |
| 2 | 80 | 77 | eskalasi tipografi: judul diperbesar |
| 3 | 68 | 79 | eskalasi tipografi: kanvas hero 1320 px dimiringkan 2°, fade dipendekkan, anotasi dan stiker kutipan dibuang |
| 4 | 63 | 77 | eskalasi tipografi: section pengembang-vs-pendiri dibuang |
| 5 | 68 | 81 | batas putaran |

Skor selera 81 di dalam run berasal dari satu pengukuran. **Pengukuran ulang dengan juri stabil** (3 × median 3 sampel, seluruh halaman) memberi 77 / 78 / 78. Jadi v4 **belum konsisten lolos 80**, walaupun naik dari v3 (74) dan v2 (~69). Aturan berakhir di 68 karena konflik skala tipe di atas, yang sekarang sudah diperbaiki.

### Juri buta v4 vs pen.dev (5 run, tanpa label, urutan acak)

| Kriteria | v4 | pen.dev |
|---|---|---|
| Kesan pertama | **8,8** | 8,0 |
| Daya tarik | 8,0 | 8,0 |
| Imagery | 8,0 | 8,0 |
| Warna | **7,8** | 7,0 |
| Variasi section | **9,0** | 7,2 |
| Struktur & kelengkapan | 9,0 | 9,0 |
| Copy spesifik | **9,0** | 8,0 |
| Polish | 8,0 | 8,0 |
| **Keseluruhan** | **8,6** | 8,0 |
| Dipilih | **5/5** | 0/5 |

Juri memilih v4 karena satu contoh (Panen Pagi) dibawa dari hero sampai harga, ada tabel jejak riset dan desain/kode berdampingan, dan ritme gelap/terang/mint. Kelemahan yang disebut juri: hero agak ramai, beberapa teks di mockup kecil, dan foto persona masih generik.

![Layar pertama v1–v4 vs pen.dev](screenshots/eksplorasi-v4/layar-pertama-v1-v4-pendev.jpg)
![Halaman penuh v1–v4 vs pen.dev](screenshots/eksplorasi-v4/side-v1-v4-pendev.jpg)

## 9. v4-final: v4 dipoles sampai lolos kedua gerbang (tanpa kehilangan keberanian)

**Perubahan mesin**
- **Opsi *Lanjutkan layar*** di tab Design engine memilih satu layar yang sudah ada untuk diiterasi di tempat. Prompt berisi kritik terakhir layar itu dan meminta Claude mempertahankan komposisi hero, ukuran display, warna, dan kedalaman. Layar lain tidak diubah dan tidak dikritik.
- **Skala tipe diadopsi, bukan dikecilkan.** Kalau judul layar memakai ukuran yang lebih besar dari spesifikasi (pilihan berani dari eskalasi), skala spesifikasi dinaikkan mengikuti layar: v4 memakai display 104 dan h1 56. Catatan "SKALA TIPE DINAIKKAN" ditambahkan ke spesifikasi. Perbandingan rasio judul/body dengan referensi tidak berlaku lagi setelah eskalasi tipografi.
- Penyebab aturan jatuh ke 68 di v4: eskalasi meminta judul besar, sedangkan spesifikasi masih mengunci display 44. Sekarang eskalasi maupun kelanjutan layar mengubah spesifikasinya sendiri, jadi aturan dan juri sepakat.

**Run** (proyek uiso yang sama, brief sama, Lanjutkan layar "Kanvas Berlapis Cahaya", maks 6 putaran, ±14 menit).

| Kritik | Aturan | Selera | Yang berubah |
|---|---|---|---|
| Claude 1 | 73 | 78 | token ukuran dipetakan ke skala resmi (display 104 / h1 56 tetap); hero: kanvas utuh, Slack keluar dari hero |
| Claude 2 | 68 | 80 | foto audiens dan petani lewat PickPhotos, satu grade untuk semua foto; perbandingan memakai penanda bernomor |
| Claude 3 | 73 | 81 | galeri: foto kebun dan crop invoice, potongan dirapikan; section audiens memakai foto |
| Claude 4 | 65 | 84 | bentuk dan urutan section diubah; FAQ jadi daftar bergaris; padding section 128 |
| Claude 5 | 80 | 81 | audiens jadi satu visual besar tersusun; FAQ dibagi dua kolom; kredit foto diringkas |
| Claude 6 | 95 | 84 | perataan dan urutan dirapikan |
| Claude 7 | 95 | 80 | pemisah, galeri utuh, audiens gelap; jarak dan kredit |
| **Server 1** | **95** | **80** | lulus kedua gerbang, loop berhenti |

**Pengukuran ulang dengan juri stabil** (3 × median 3 sampel, halaman penuh): **80 / 81 / 82**. Ketiganya ≥ 80. Rinciannya: kesan pertama 8, imagery 8 (v4: 7), warna 8, variasi 8, tunjukkan 8–9, kelengkapan 9, tipografi 8, polish 7–8.

**Juri buta v4-final vs pen.dev** (5 run, tanpa label): keseluruhan **8,9 vs 7,9**, v4-final dipilih **5/5** (v4: 8,6 vs 8,0, 5/5).

| Kriteria | v4-final | pen.dev |
|---|---|---|
| Kesan pertama | 8,8 | 8,4 |
| Daya tarik | 8,4 | 8,2 |
| Imagery | 8,2 | 7,8 |
| Warna | 8,0 | 7,2 |
| Variasi section | 9,2 | 7,2 |
| Struktur | 9,4 | 8,4 |
| Copy spesifik | 9,4 | 8,0 |
| Polish | 8,0 | 8,2 |

Polish masih satu-satunya kriteria di mana pen.dev sedikit unggul. Juri selera juga masih menyebut gambar produk di dalam kanvas kecil dan ritme di tengah halaman agak berulang.

![Layar pertama v4 / v4-final / pen.dev](screenshots/v4-final/layar-pertama-v4-v4final-pendev.jpg)
![Halaman penuh v4 / v4-final / pen.dev](screenshots/v4-final/halaman-penuh-v4-v4final-pendev.jpg)

## 10. Dashboard uiso di proyek yang sama (riset layar aplikasi, kanvas kosong, 3 arah)

Brief (persis): "Dashboard aplikasi uiso (layar utama setelah login, desktop 1440): daftar proyek desain pengguna dengan thumbnail, run riset dan generate yang sedang berjalan beserta tahap dan skornya, kuota generasi bulan ini, referensi yang sering dipakai, dan aktivitas terbaru tim. Pengguna: developer dan founder. Teks bahasa Indonesia."

**Perbaikan mesin yang ditemukan lewat uji ini (semua dengan tes):**
- **Token proyek dijaga** (`server/design/brand.js`). Spesifikasi baru untuk layar kedua sebelumnya akan menimpa token yang dipakai landing, misalnya `size.h1` 56 → 24 dan `color.text`, sehingga landing ikut berubah. Sekarang:
  - Warna dan font mengikuti brand proyek.
  - Skala yang bentrok (ukuran, spasi, radius) dipindah ke prefiks `$app.*`.
  - Token brand landing lain (dunia gelap, aksen) ditawarkan ke layar baru.
  - Landing v4-final terverifikasi identik piksel demi piksel setelah semua run dashboard.
- **Layar aplikasi dinilai sebagai aplikasi.** Kunci dan bobot rubrik sama, tetapi deskripsi pita nilainya untuk layar yang padat dan bisa dipakai (modul fokus, konten visual, struktur & kepadatan, data nyata & status, kelengkapan layar). Anchor landing hanya dipakai sebagai acuan brand, tanpa skor tetap. Elemen pemasaran dihitung sebagai cacat.
- **3 arah untuk aplikasi:** pusat status, ruang kerja padat data, dan galeri visual. Ukuran arah 1440×1000, tanpa hero, harga, atau FAQ. Lanjutan dan eskalasi juga versi aplikasi. Nama pemenang menjadi "uiso — Dashboard (…)".
- **Eskalasi tipografi untuk aplikasi** sebelumnya menaikkan skala ke ukuran landing (display 96, h1 56); itu terjadi di run pertama. Sekarang targetnya 40/28 dan dibatasi maksimal 48/32. Spesifikasi yang terlanjur besar dipangkas kembali, dan token mengikutinya.
- **Lulus tipis harus dikonfirmasi.** Skor selera < 83 di gerbang server dinilai ulang tanpa cache, dan yang lebih rendah yang menentukan. Di run ketiga, skor 80 turun ke 79 setelah dikonfirmasi; putaran berikutnya 80/80 baru dianggap lulus.
- `scripts/blind-judge.mjs` sekarang punya mode `KIND=app` dengan kriteria aplikasi.

**Riset (jalur layar aplikasi):** kategori AI design tool · dashboard. Ada 3 kandidat, semuanya UI aplikasi nyata, tidak ada halaman pemasaran:

| Kandidat | Sumber | Peran |
|---|---|---|
| Recraft | galeri layar saasui.design | layout & ritme, detail komponen |
| Figma | pusat bantuan, tab Activity | tipografi |
| Roboflow | dokumentasi, kalkulator kredit | tidak dipilih |

**Tiga arah:**

| Arah | Strategi | Selera | Catatan juri |
|---|---|---|---|
| A · Pusat Komando Run | pusat status | 57 | template admin monokrom, thumbnail mungil |
| B · Meja Kerja Padat | ruang kerja padat data | 52 | tabel putih-abu datar, tanpa dunia warna brand |
| **C · Galeri Hasil Karya** | galeri visual | **76 (menang)** | proyek unggulan besar dengan thumbnail nyata |

![Tiga arah](screenshots/dashboard-uiso/tiga-arah.jpg)

**Putaran (gerbang server; Claude juga memanggil Critique sendiri di antaranya):**

| Run | Putaran | Aturan | Selera | Catatan |
|---|---|---|---|---|
| 1 (kanvas kosong + 3 arah) | 1 | 90 | 76 | |
| | 2 | 90 | 78 | eskalasi warna |
| | 3 | 85 | 78 | eskalasi imagery |
| | 4 | 85 | 79 | eskalasi tipografi, waktu itu ke 96/56 (bug, kini diperbaiki) |
| | 5 | 85 | 79 | |
| | 6 | 85 | 79 | batas putaran |
| 2 (lanjutkan layar, skala aplikasi 40/28) | 1 | 90 | 80 | lulus tunggal; ukur stabil 79/79/79 |
| 3 (lanjutkan layar + konfirmasi) | 1 | 95 | 79 | 80 → konfirmasi 79, tidak lulus |
| | 2 | 95 | 80 | konfirmasi 80/80, lulus |

**Skor stabil akhir** (3 × median 3 sampel): **80 / 80 / 79**. Dua dari tiga pengukuran mencapai 80, jadi hasilnya tepat di garis gerbang, belum aman. Tipografi dan polish masih 7. Ada celah kosong di bawah galeri proyek, dan run berjalan berada di bawah lipatan.

**Juri buta vs dashboard pen.dev** (5 run, tanpa label, kriteria aplikasi): Mini Pen **8,2 vs 7,8**, dipilih **5/5**.

| Kriteria | Mini Pen | pen.dev |
|---|---|---|
| Kesan pertama | 8,0 | 8,0 |
| Daya tarik | 7,8 | **8,0** |
| Konten visual | **9,0** | 7,2 |
| Warna | 7,2 | **8,0** |
| Layout & kepadatan | **9,0** | 7,4 |
| Data nyata | **9,0** | 8,0 |
| Kelengkapan & kegunaan | **9,0** | 7,6 |
| Polish | 8,0 | 8,0 |

Juri memilih Mini Pen karena cakupan brief: tabel run lengkap (tahap, progres, skor, pemilik, estimasi, aksi), status gagal dengan coba lagi, analitik kuota per anggota, dan thumbnail nyata. pen.dev lebih tenang dan hierarkinya lebih kuat, dengan warna lebih hangat dan momen "pilih arah A/B" yang bagus.

![Mini Pen run 1 / final / pen.dev](screenshots/dashboard-uiso/dashboard-r1-final-pendev.jpg)
![Layar atas](screenshots/dashboard-uiso/layar-atas-minipen-pendev.jpg)
![Brand landing vs dashboard](screenshots/dashboard-uiso/brand-landing-dashboard.jpg)

## 11. Dashboard uiso: dunia gelap + perbaikan (lewat "Lanjutkan layar")

Target pemilik:
- dunia gelap bercahaya di modul fokus;
- "Run berjalan" di atas lipatan;
- celah di bawah galeri ditutup;
- tipografi dan polish naik dari 7.

Gerbang: aturan ≥ 85 dengan 0 error, dan selera stabil ≥ 80 di **ketiga** pengukuran.

**Perbaikan mesin (semua dengan tes):**
- **Catatan pemilik** (kolom baru di tab Design engine): ikut di lanjutan dan di setiap pesan revisi. Untuk layar yang dilanjutkan, catatan juga disimpan per layar dan diteruskan ke juri sebagai *OWNER DIRECTION*. Juri tidak boleh menghukum pilihannya (misalnya panel gelap padahal referensi aplikasinya terang), hanya menilai eksekusinya. Juri buta tetap tanpa catatan, sebagai penjaga.
- **Aturan `empty-gap` untuk layar aplikasi:** mendeteksi celah mati per kolom, sehingga kolom kiri yang pendek di samping kolom kanan yang panjang tetap tertangkap. Ekor sidebar setinggi layar diabaikan. Di dashboard lama, aturan ini menemukan celah 113 px di bawah galeri.
- **Simpan yang terbaik:** run yang tidak lulus dan berakhir ≥ 2 poin selera lebih buruk (atau dengan error baru) dikembalikan ke putaran terbaiknya. Di run 3, putaran 6 bernilai 74 sehingga layar kembali ke putaran 2 (95/79).

**Run (gerbang server, aturan/selera):**

| Run | Catatan | Putaran 1–6 | Hasil |
|---|---|---|---|
| 1 | gelap, run di atas lipatan, tutup celah, tipografi/polish | 85/79 · 85/79 · 85/78 · 85/79 · 85/79 · 85/74 | stabil 78/78/74: panel gelap bersaing dengan proyek unggulan, teks 10–11 px |
| 2 | panel gelap satu-satunya fokus, teks ≥ 12 px, sidebar penuh | 90/72 · 90/78 · 90/78 · 90/76 · 90/79 · 90/78 | stabil 79/78/78; juri menghukum panel gelap karena referensi terang |
| 3 | + arahan pemilik ke juri, crop dan aksi kartu rapi | 95/77 · 95/79 · 95/77 · 95/76 · 95/79 · 95/74 | dikembalikan ke putaran 2; stabil 79/79/79 |
| 4 | fokus tipografi dan polish | 85/79 × 5, lalu 85/79 (konfirmasi 80/79) | stabil **80/79/79** |

**Hasil akhir:** aturan 85 (0 error). Selera stabil **80 / 79 / 79** dengan arahan pemilik, dan 75 tanpa arahan. **Gerbang "≥ 80 di ketiga pengukuran" belum tercapai.** Tipografi dan polish tetap 7 di hampir semua penilaian, padahal ukuran, bobot, dan perataan sudah dirapikan. Juri menilai panel gelap mengurangi ketenangan dibanding referensi terang.

**Juri buta vs pen.dev** (KIND=app, 5 run, tanpa catatan):

| Kriteria | Sebelum (terang) | Sesudah (gelap) | pen.dev (di run sesudah) |
|---|---|---|---|
| Keseluruhan | 8,2 vs 7,8 | **8,2** | 7,7 |
| Kesan pertama | 8,0 | 8,0 | 8,0 |
| Daya tarik | 7,8 | 7,6 | **8,0** |
| Konten visual | 9,0 | 9,0 | 7,2 |
| Warna | 7,2 | 7,2 | **8,0** |
| Layout & kepadatan | 9,0 | 9,0 | 7,0 |
| Data nyata | 9,0 | 9,0 | 8,0 |
| Kelengkapan | 9,0 | 9,0 | 7,6 |
| Polish | 8,0 | 8,0 | 8,0 |
| Dipilih | 5/5 | **5/5** | |

**Warna dan daya tarik belum menyusul pen.dev** (7,2 dan 7,6 vs 8,0). Versi gelap pertengahan (setelah run 3) malah turun ke 8,0 vs 8,0 dengan dipilih 4/5. Polish sudah setara.

![Sebelum / sesudah / pen.dev](screenshots/dashboard-gelap/sebelum-sesudah-pendev.jpg)
![Layar atas sebelum/sesudah](screenshots/dashboard-gelap/layar-atas-sebelum-sesudah.jpg)
![Brand landing vs dashboard](screenshots/dashboard-gelap/brand-landing-dashboard.jpg)

## 12. Mesin riset dan mesin selera (uji di landing uiso, proyek yang sama)

### Mesin riset

**Pencarian.** Satu panggilan pencarian web besar diganti tiga sudut yang berjalan paralel:
- landing: galeri situs nyata, produk sekategori, kategori bersebelahan;
- aplikasi: pusat bantuan & docs, changelog & tur, galeri layar aplikasi.

**Penggabungan dan filter sebelum ditangkap.** Hasil ketiga sudut digabung per produk (domain terdaftar, misalnya help.figma.com = figma.com, plus nama produk). Produk yang ditemukan lebih dari satu sudut dicatat. Yang ditolak sebelum ditangkap:
- template dan situs builder (*.framer.website, *.webflow.io, ThemeForest, …);
- artikel dan listicle.

**Gerbang mutu setelah ditangkap.** Kandidat harus lolos semua syarat ini:
- tertangkap;
- produk rilis (penilai sekarang mengisi `shipped`);
- relevan (fit ≥ 4);
- skor ≥ 45;
- untuk brief aplikasi: menampilkan layar aplikasi.

Bila yang lolos kurang dari 8, riset mengisi ulang sampai 2 kali dan melewati produk yang sudah dicoba. Penilaian berjalan per 8 kandidat.

**Ekstraksi eksplisit dari referensi terpilih** (pembacaan visual): palet dengan luas pemakaiannya, pasangan tipe (karakter judul/isi, kontras, kapital), kerangka halaman (urutan bagian), dan satu perangkat fokus. Keempatnya masuk ke `spec.extract` dan ke markdown spesifikasi sebagai baris bernama: PALET REFERENSI, PASANGAN TIPE REFERENSI, KERANGKA HALAMAN, PERANGKAT FOKUS. Rencana 3 arah juga menerimanya.

**Ukuran font terukur.** Font terukur yang memang Google Font di pustaka tidak lagi dipetakan ke Inter.

**Hasil di brief landing uiso:**

| | Sebelum | Sesudah |
|---|---|---|
| Kandidat unik | 8 (batas lama) | **14** (6 per sudut, digabung) |
| Tertangkap | 8 | 13 (Google Stitch: konten JS) |
| Lolos mutu | tidak ada gerbang | **13** |
| Ditemukan ≥ 2 sudut | – | Magic Patterns, Superdesign, Banani |
| Biaya | ≈ $0,2–0,3 | ≈ $0,40 (8 panggilan, 8 pencarian, 3,5 menit) |

### Mesin selera (`server/design/looks.js`)

**Pustaka:**
- **17 pasangan huruf** Google Fonts. Masing-masing punya kelas, berat judul, tracking, dan **rasio judul/isi** (≈ 4,2–6,2× isi).
- **14 dunia warna** (latar, tinta, aksi, 1–3 peran warna dengan satu tugas). Asal tiap dunia dicatat. Contoh: "Porselen + biru aksi + oranye riset" diturunkan dari selera pemilik.
- Satu pasangan dan satu dunia tambahan diturunkan dari referensi terpilih (font terukur, palet terbaca).

**Pemilihan per brief:**
1. Skor dihitung dari nada brief, kelas huruf dan warna referensi, serta selera pemilik. Monokrom dihukum. "Tiap warna satu tugas" dan warna yang disukai pemilik diberi nilai tambah. Untuk landing, pasangan satu keluarga dihukum; untuk layar aplikasi, huruf khusus display dihukum.
2. Art director model memilih dari 6 teratas tiap daftar dan menulis alasan.
3. Pemilik bisa mengganti lewat `POST /api/design/look`.

**Penerapan (`applyLook`):**
- font, berat dan tracking judul;
- **skala judul landing** (display ≈ rasio × isi; sebelumnya 44 px dari Linear, sekarang 80 px);
- token warna terang/gelap dan peran warna;
- aturan disiplin: latar section hanya bg/surface/raised, ditambah satu pita warna penuh.

Ukuran lain, spasi, radius dan struktur tetap dari referensi. Brand tetap menang.

**Layar baru dengan look sendiri di proyek yang sama.** Mode "Mulai dari kanvas kosong" pada landing tidak lagi mewarisi warna/font brand. Token barunya diberi namespace `$look.*` (`$look2.*` untuk layar berikutnya). Layar lama dan variabelnya **identik byte per byte** (diperiksa: 7 frame lama, 0 variabel lama berubah).

**Renderer** hanya meminta berat font yang ada (misalnya Instrument Serif 400, Space Grotesk ≤ 700). Sebelumnya Google Fonts menolak seluruh keluarga bila satu berat tidak ada.

**Arketipe gaya bertambah dari 12 menjadi 18:** Editorial Serif Manifesto, Terminal Native, Gallery Wall, Cinematic Chapters, Playful Toybox, Data Observatory. Masing-masing ditautkan ke look di pustaka.

**Juri tidak diubah.** Juri buta tetap menjadi cek luar.

### Hasil di landing uiso (brief sama, frame baru, kanvas kosong, 3 arah)

| | v4-final (sebelum) | Look 1 | **Sesudah** |
|---|---|---|---|
| Look | – | Geist + Geist Mono, Studio senja (display 44) | **Space Grotesk + IBM Plex, Studio senja (display 80)** |
| Arah (skor) | – | 74 / 73 / 72 | 74 / 68 / 66 |
| Aturan | 95 | 90 | **85** (0 error) |
| Selera stabil (median 3 sampel, 3×) | 80 / 81 / 82 | 80 / 80 / 80 | **83 / 83 / 83** |
| Kriteria selera | tipografi 8, warna 8, polish 7–8 | tipografi 8, warna 8, polish 7 | **kesan pertama 9**, tipografi 8, warna 8, polish 7 |

- **Look 1** lulus di putaran server ke-2.
- **Sesudah:** run awal berakhir dengan aturan 65 dan selera 80. Satu kali "Lanjutkan layar" menaikkannya ke aturan 85 dan selera 83.

**Juri buta (5 run, opus):**

| | Look 1 vs pen.dev | **Sesudah vs pen.dev** | Look 1 vs v4-final | **Sesudah vs v4-final** |
|---|---|---|---|---|
| Keseluruhan | 7,9 vs 7,8 | **8,5 vs 7,7** | 7,7 vs 8,3 | **8,0 vs 8,0** |
| Kesan pertama | 7,4 vs 8,4 | **9,0 vs 8,0** | 7,2 vs 8,6 | **8,8 vs 8,0** |
| Warna | 6,6 vs 7,6 | **8,0 vs 7,0** | 6,8 vs 8,0 | **8,0 vs 7,0** |
| Polish | 7,0 vs 8,6 | 7,2 vs 8,2 | 7,2 vs 8,6 | 7,4 vs 8,4 |
| Dipilih | 2/5 | **5/5** | 0/5 | 2/5 |

**Pelajaran dari look 1.** Memilih font dan palet saja tidak cukup. Kegagalannya datang dari tiga hal yang sekarang ditangani mesin:
- judul tetap kecil karena skala dari referensi;
- pasangan satu keluarga;
- peran warna dipakai sebagai pita latar section bergantian ("arbitrary orange/blue/cream bands" menurut juri).

**Masih terbuka:**
- **Polish** tetap 7 di juri stabil (7,2–7,4 di juri buta) dan kalah dari v4-final/pen.dev.
- Pemenang vs v4-final hanya 2/5 (setara 8,0).
- Rapikan dashboard tidak diuji ulang (mahal; dashboard memakai brand proyek).

![Sebelum / look 1 / sesudah / pen.dev](screenshots/selera-riset/sebelum-sesudah-pendev.jpg)
![Layar atas](screenshots/selera-riset/layar-atas.jpg)
![Panel riset](screenshots/selera-riset/panel-riset.png)
![Look terpilih](screenshots/selera-riset/panel-look.png)

## 13. Riset dua tahap: produk mirip, lalu per section dan komponen (uji di landing uiso, proyek yang sama)

**Masalah.** Riset yang hanya mencari produk mirip cenderung menghasilkan UI generik atau replika dari referensinya.

**Perubahan.** Riset sekarang berjalan dalam dua tahap (`server/design/sections.js`, `DesignEngine.researchSections`). Rancangan lengkapnya ada di `docs/rancangan-niche-dan-komponen.md` bagian 0.

1. **Tahap 1: 1–2 produk mirip** (koreksi pemilik). Produk mirip dipakai untuk melihat cara mereka menyajikan UI: urutan section, layar pertama, cara membuktikan nilai, dan tampilannya. Ringkasannya masuk ke rencana section dengan larangan menyalin. Model menulis apa yang diambil dan apa yang ditambahkan.
2. **Rencana section.** Halaman dipecah menjadi section; tiap section punya tujuan, konten, dan daftar komponen.
3. **Tahap 2: riset per section.** Satu panggilan pencarian web per section (4 paralel), lintas domain. Tiap section mengumpulkan varian nyata beserta contoh produk dan URL, plus varian per komponen di dalamnya. Katalog awal diperluas oleh varian yang ditemukan.
4. **Pilih.** Satu varian dipilih per section dan per komponen untuk niche, pengguna, dan konten produk ini, dengan alasan, sumber, dan dua cadangan.
5. **Spesifikasi.** `spec.composition` dan blok "KOMPOSISI PER SECTION" menjadi sumber layout landing. Kerangka dan perangkat fokus referensi tidak dipakai lagi; ciri khas referensi turun menjadi "suasana". Layar aplikasi tetap memakai struktur produk mirip sebagai cek lunak.
6. **Eksplorasi.** Ketiga arah memakai varian hero terpilih dan dua cadangannya, satu varian per arah.
7. **Panel.** Tahap 1 → angka → section → varian → alasan → sumber (tautan) → komponen.

Produk referensi tetap dipakai sebagai konteks brand dan suasana (look, palet).

**Riset di brief landing uiso:**

| | Sebelum (riset produk mirip) | **Sesudah (dua tahap)** |
|---|---|---|
| Sumber layout | kerangka 1 produk referensi (Framer/Linear) | **komposisi per section** |
| Produk yang dipelajari (tahap 1) | 13 referensi, ciri khas wajib | **Framer, Linear** (cara menyajikan UI, tidak disalin) |
| Section diriset | 0 | **10** |
| Komponen diriset | 0 | **27** |
| Varian dipertimbangkan per section | – | **7** (katalog + riset; 54 varian dari riset) |
| Produk contoh lintas domain | – | **73** |
| Keputusan bersumber | – | **37/37** |

**Pilihan per section (varian, contoh sumber):**

| # | Section | Varian | Sumber |
|---|---|---|---|
| 1 | hero | pernyataan tengah + jendela lebar | Framer, Campsite, Linear |
| 2 | proof | marquee logo + strip statistik | Supabase, Framer |
| 3 | features | satu layar dengan anotasi berlabel | Supernotes, FlowMapp |
| 4 | process | langkah bernomor | Glide, Albato |
| 5 | showcase | jendela kanvas penuh | Subframe, Framer |
| 6 | features | bento | Plain, Vercel |
| 7 | testimoni | dinding kutipan masonry | Span, Crescent |
| 8 | pricing | kartu tier developer | Mistral Le Chat, Vercel |
| 9 | faq | akordeon dengan judul terpisah | Linear Pricing, Apollo |
| 10 | cta | gema hero | Lovable, Netlify |

### Hasil di landing uiso (brief sama, frame baru, kanvas kosong, 3 arah)

Look: Bricolage Grotesque + Instrument Sans, Studio senja.

Arah dan alur run:
- A Senja Riset Atlas 74, B Kanvas Berlapis Bukti 72, **C Blok Warna Riset 75 (menang)**.
- Run awal berakhir di aturan 80 dan selera 79.
- Satu kali "Lanjutkan layar" menaikkannya ke **aturan 85 (0 error) dan selera 81**.
- 14 frame lama dan 420 variabel lama **identik**.

| | v4-final | v5b (terbaik sebelumnya) | **v6 (riset section)** |
|---|---|---|---|
| Aturan | 95 | 85 | **85** (0 error) |
| Selera stabil (3×) | 80 / 81 / 82 | 83 / 83 / 83 | **83 / 81 / 81** |
| Polish (selera) | 7–8 | 7 | **7** |

**Juri buta (5 run, opus), v6 sebagai A:**

| Lawan | Skor v6 vs lawan | v6 dipilih | Pembanding v5b |
|---|---|---|---|
| pen.dev | **8,1 vs 7,8** | **5/5** | v5b 8,5 vs 7,7, 5/5 |
| v4-final | **8,2 vs 8,2** | **3/5** | v5b 8,0 vs 8,0, 2/5 |
| v5b | 8,0 vs 8,1 | 1/5 | – |

Polish menurut juri buta: v6 7,0–7,4; pen.dev 8,6–8,8.

**Cek replika** (`scripts/replica-check.mjs`, 3 run, opus): kemiripan 0–10 terhadap tiap referensi, dengan putusan "replika" bila satu referensi jelas ditiru.

| | Framer | Linear | Raycast | Replika |
|---|---|---|---|---|
| v5b | 4 | 4 | 3 | 0/3 |
| **v6** | **3** | **3,3** | **1,3** | **0/3** |

Juri menilai v6 hanya meminjam konvensi umum alat developer (mock editor di hero, judul dua warna). Strukturnya sendiri: pita oranye/navy bergantian, anotasi riset, jejak sumber.

**Kesimpulan:**
- v6 lebih jauh dari referensi mana pun dibanding v5b, menang telak atas pen.dev, dan unggul tipis atas v4-final.
- v6 masih kalah tipis dari v5b (1/5).
- **Celah polish tetap di 7.** Ini butuh pekerjaan terpisah, bukan riset.

![v5b / v6 / pen.dev](screenshots/riset-section/v5b-v6-pendev.jpg)
![Layar atas v6](screenshots/riset-section/layar-atas.jpg)
![Panel: tahap 1](screenshots/riset-section/panel-tahap1.png)
![Panel: komposisi per section](screenshots/riset-section/panel-komposisi.png)

## 14. Profil desainer: pilih per brief, masuk ke spesifikasi, jadi panel juri (uji di landing uiso)

**Data.** `server/design/designers/` berisi `roster.json` dan 18 profil terverifikasi, disalin dari `designer-taste-skills` tanpa folder `evidence`. Joey Banks, Jordan Singer, dan Ryo Lu (`verified: false`) tidak dipakai. Setiap profil adalah prinsip yang ditarik dari karya publik desainernya, bukan suara orangnya (lihat `SUMBER.md`). Kode: `server/design/designers.js`.

**Cara kerja:**
1. **Pilih.** Skor roster dihitung dengan rumus 0,5 × kecocokan layar + 0,3 × tipe produk + 0,2 × gaya; profil ringan dikali 0,6. Art director model lalu memilih 3 profil penuh dari daftar pendek, dengan satu alasan per orang. Aturan panel ditambahkan: wajib ada juri UX untuk alur/formulir dan juri motion bila brief menyebut animasi. Bila riset dipakai ulang, desainer tetap dipilih untuk brief itu.
2. **Spesifikasi.** Blok "PRINSIP DESAINER TERPILIH" berisi 5 aturan terberat tiap profil, lengkap dengan id aturan dan sumbernya, plus daftar lakukan/hindari. Aturan warna dibuang bila look sudah dipilih. Selera pemilik, brief, brand, look, dan komposisi section menang bila bertentangan. Saran font/warna dari profil hanya mendorong skor look (+6 / +5).
3. **Panel juri.** Setiap putaran kritik bervisi, tiap profil terpilih menilai render yang sama dengan rubrik UI dan UX miliknya, berjalan paralel dengan juri selera. Kriteria yang tidak terlihat di gambar statis (kecepatan, keyboard) diberi `null`, lalu bobotnya dinormalkan ulang. Hasilnya **saran, bukan gerbang**: ditampilkan di panel dan perbaikan terlemahnya ikut dikirim ke putaran revisi. Juri buta melawan pen.dev tetap menjadi cek luar dan tidak diubah.
4. **Panel UI.** "Desainer terpilih" menampilkan nama, alasan, dan tag yang cocok, plus daftar pendek. "Panel juri desainer" menampilkan UI/UX per profil, kesimpulan, dan perbaikan.

**Pilihan untuk brief uiso** (model, dari daftar pendek: Paco 0,95, Karri 0,88, Rauno 0,85, Jakub 0,8, …):

| Desainer | Alasan |
|---|---|
| Steve Schoger | hierarki dan skala sistematis agar section bervariasi; pricing, FAQ, dan CTA jelas untuk developer/founder |
| Karri Saarinen | kanvas sebagai hero (product-as-hero); satu tugas per warna |
| Jakub Krehel | kedalaman, bayangan, dan detail halus, karena pemilik menolak tampilan datar seperti wireframe |

Paco Coursey (skor tertinggi) tidak dipilih. Prinsipnya yang monokrom bertentangan dengan selera pemilik.

### Hasil (brief sama, proyek sama, frame baru "uiso — Landing (Senja Studio Foto)")

**Alur run.** Arah A 79, B 73, C 72; A menang. Run awal berakhir di aturan 75 / selera 79. Satu kali "Lanjutkan layar" menaikkannya ke **aturan 85 (0 error) / selera 83**. 18 frame lama dan 486 variabel lama identik.

| | v6 (riset section) | **v7 (profil desainer)** |
|---|---|---|
| Aturan | 85 | **85** |
| Selera saat gerbang | 81 | **83** |
| Selera stabil (3×) | 83 / 81 / 81 | **79 / 79 / 79** |
| Panel desainer UI / UX | 6,8 / 7,1 | **6,6 / 7,1** |

**Juri buta (5 run, opus), v7 sebagai A:**

| Lawan | Skor v7 vs lawan | v7 dipilih |
|---|---|---|
| pen.dev | 8,1 vs 7,7 | **5/5** |
| v4-final | 8,0 vs 8,1 | 0/5 |
| v6 | 8,2 vs 8,5 | 2/5 |

**Panel desainer pada semua versi** (profil sama: Steve, Karri, Jakub):

| | UI | UX |
|---|---|---|
| v7 | 6,6 | 7,1 |
| v6 | 6,8 | 7,1 |
| v5b | 7,0 | 7,2 |
| v4-final | 6,9 | 7,2 |
| pen.dev | 6,9 | 7,3 |

**Kesimpulan jujur:**
- Profil desainer **belum membuat hasil lebih baik**. v7 tetap menang 5/5 atas pen.dev, tetapi kalah dari v6 dan v4-final, dan selera stabilnya (79) di bawah v6.
- Panel desainer hampir tidak membedakan kelima versi (rentang UI 6,6–7,0). Panel juga menilai pen.dev setara atau sedikit di atas versi kita, berlawanan dengan juri selera dan juri buta.
- Penyebabnya, prinsip yang dipilih (satu aksen, kepadatan tenang, aksesibilitas teks kecil) berbeda dari selera pemilik (beberapa peran warna, momen visual besar). Karena itu panel tetap berstatus saran, bukan gerbang.
- Yang berguna dari panel adalah perbaikan konkretnya: teks kecil kontras rendah, ukuran target sentuh, dan state kosong/loading. Ini sejalan dengan celah polish yang masih 7.

![v6 / v7 / pen.dev](screenshots/profil-desainer/v6-v7-pendev.jpg)
![Layar atas v7](screenshots/profil-desainer/layar-atas.jpg)
![Desainer terpilih](screenshots/profil-desainer/panel-desainer.png)
![Panel juri desainer](screenshots/profil-desainer/panel-juri-desainer.png)

## 15. Tiga celah dari uji Jurus gamifikasi

1. **Catatan pemilik tidak lagi terpotong diam-diam di 2.000 karakter.**
   - Batasnya sekarang 12.000 karakter (`NOTES_MAX`), dan panel menampilkan penghitung karakter.
   - Bila batas terlewati, panel memberi peringatan, dan run mengirim status yang menyebut berapa karakter yang tidak ikut.
   - Juri menerima catatan sampai 6.000 karakter (sebelumnya 1.500).
2. **Produk yang disebut di brief ikut diriset.**
   - Klasifikasi mengembalikan `namedProducts`, digabung dengan heuristik daftar nama (termasuk nama di dalam kurung dan yang dipisah garis miring).
   - Riset menambah sudut pencarian "produk yang disebut di brief" yang mengembalikan halaman produk-produk itu.
   - Kandidat yang cocok diberi tanda `named` dan dorongan +12 untuk peran layout. Tahap 1 mendahulukan produk ini dan menandainya "[disebut di brief]".
   - Cache kategori yang tidak memuat satu pun produk yang disebut tidak dipakai.
3. **Font brand dari brief mengikat.**
   - `brandFromBrief` membaca "font Geist, Geist Mono …" dan aksen di dekat kata "aksi/aksen/utama" (mis. #0071E3).
   - Nilainya diperlakukan seperti pengaturan brand pemilik; pengaturan pemilik yang eksplisit tetap menang.
   - Look memilih pasangan huruf yang memakai font itu (+30). Spesifikasi menulis "FONT BRAND, mengikat", dan mono brand ikut terikat.
   - Panel sekarang punya kolom "Font brand" dan "mono", di samping aksen.

Tes: `tests/unit/brief-gaps.test.js`, `tests/unit/designers.test.js`, dan tambahan di `looks.test.js` serta `research.spec.js`.

## 16. Juri tidak lagi menuntut tiruan referensi (temuan dari uji Jurus)

Saat generate ulang halaman Jurus, juri selera menghukum desain karena tidak meniru jalur zigzag Duolingo. Padahal brief melarang zigzag. Ada tiga penyebab, dan semuanya diperbaiki di mesin:

1. **Catatan pemilik untuk run baru sampai ke juri.**
   - Sebelumnya catatan hanya ikut bila frame dilanjutkan.
   - Sekarang `setRunNotes` menyimpan catatan run baru, terikat ke brief riset, dan `ownerNotes(frameId)` memakainya bila frame belum punya catatan sendiri.
2. **Fidelity struktur tidak lagi error bila ada komposisi.**
   - Bila spesifikasi punya `composition` dari riset tahap 2, struktur yang berbeda dari referensi tahap 1 paling berat bernilai warn, bukan error.
   - Alasannya, komposisi sengaja memilih varian section dari banyak produk.
3. **Langkah khas referensi menjadi konteks, bukan kewajiban.**
   - Dengan komposisi, prompt juri menulisnya sebagai "REFERENCE MOOD (context only, NOT required)".

Tes untuk ketiganya ada di `tests/unit/designers.test.js` dan `tests/unit/structure.test.js`.

## 17. Mengejar celah polish (uji di landing uiso, proyek yang sama)

Nilai polish dari juri selera tertahan di 7, sedangkan pen.dev di 8,6–8,8. Penyebabnya dicari dengan membandingkan detail v6/v7 dengan pen.dev, lalu diukur di dokumen dan di render.

| Penyebab | v6/v7 (terukur) | pen.dev |
|---|---|---|
| Skala judul berlubang | display 80 → h1 40 → h2 18 (tidak ada langkah 24–32) | 96 → 56 → 20–22 |
| Judul section longgar | 40px, leading 1.15–1.4, tracking −0.02em | ±52–56px, leading ±1.0, tracking ±−0.045em |
| Teks mockup terlalu kecil | v7: 66 dari 289 teks di visual produk < 11px (11 di bawah 10px); v6: 31 di bawah 10px | teks mockup 11–13px |
| Glow bersaing | v7: 5 objek bercahaya | tanpa glow; garis tipis |
| Sudut tidak konsentris | radius dalam = radius luar pada jarak 5px | radius dalam = luar − jarak |
| Dinding kredit foto | `Credits()` dan pemeriksaan kredit memakai seluruh dokumen, sehingga layar baru wajib mengkredit semua foto proyek (±4.100 karakter) | — |

Perbaikan di mesin:

1. **Optik judul di spesifikasi** (`headingOptics`, `fillTypeGaps` di `spec.js`):
   - Leading dan tracking judul mengikuti ukuran: ≥ 64px leading 1.0, 40–63px 1.05, 28–39px 1.12; tracking naik menuju tracking display.
   - Di landing, judul section ≈ 0,55 × display (80 → 48).
   - Bila dua langkah judul berjarak > 1,75×, ditambahkan satu langkah di tengah (48 → 28 → 18), selama skala tetap ≤ 7 ukuran.
2. **Versi spesifikasi** (`SPEC_VERSION`):
   - Spesifikasi yang tersimpan dari turunan lama dibangun ulang dari referensi yang sama saat riset dipakai ulang.
   - Tanpa ini, v8 masih memakai skala lama 40/1.15 walau kode sudah berubah.
3. **Grup aturan Polish** (`polishChecks` di `critique.js`, diukur di render; `probe.js` kini juga mengukur teks di dalam visual produk dan glow):
   - `heading-optics`: judul ≥ 28px punya leading ≤ 1.1–1.2 dan tracking negatif.
   - `caps-tracking`: label kapital kecil diberi tracking ≥ 0.02em.
   - `concentric-radius`: radius dalam = luar − jarak, dan tidak lebih bulat dari kontainernya.
   - `single-glow`: paling banyak satu objek bercahaya.
   - `stroke-weights`: garis 1px, 2px hanya untuk aktif/fokus.
   - `illustration-text`: teks di visual produk ≥ 11px, dan tidak ada yang di bawah 10px.
4. **Kredit foto per layar**:
   - `Credits(screenId)` dan pemeriksaan `photo-credits` hanya memakai foto di layar itu.
   - Kredit ditulis satu paragraf ringkas.
   - Boilerplate nama pembuat ("This work was made by …", "(source)") dibuang.

Alat: `scripts/polish-check.mjs` menjalankan grup Polish pada frame proyek tersimpan. Tes: `tests/unit/polish.test.js`.

**Hasil di uiso** (brief sama, proyek sama, frame baru; 21 frame lama dan semua variabel identik):

| Frame | Kode | Aturan | Selera stabil 3× | Polish (juri) | Blind vs pen.dev | vs v4-final | vs v6 |
|---|---|---|---|---|---|---|---|
| v7 (sebelum) | — | 85 | 79/79/79 | 7 | 5:0 | 0:5 | 2:3 |
| v8 `0ka75` | aturan Polish (spesifikasi masih lama) | 90 | 81/81/80 | 7 | 5:0 | 5:0 | 2:3 |
| v9 `jxxg9k` | + optik judul dan versi spesifikasi | 85 | 80/79/80 | 7 | 4:1 | 0:5 | 0:5 |
| v10 `qmqba` | + kredit per layar | 95 | 82/80/80 | 7 | 5:0 | 4:1 | 1:4 |

**Kesimpulan jujur**
- Semua pemeriksaan Polish lulus di v8–v10; v7 gagal di tiga dan v6 di tiga.
- Selera stabil naik sekitar +1–2 dari v7.
- Nilai polish juri tetap 7 di setiap putaran. Di blind judge, polish v10 sekitar 7,4–8 vs pen.dev 8.
- Variasi antar-run besar: v9 kalah dari v4-final, v10 menang 4:1.
- Keluhan juri yang tersisa:
  - teks kanvas hero terbaca kecil di skala halaman;
  - mosaik yang padat;
  - section tabel yang berulang.
- Judul section pen.dev masih lebih rapat (±−0.045em) dan lebih berat daripada kurva kita (−0.023em di 48px).

Dampak ke Jurus (tanpa run baru):
- Desktop lulus semua pemeriksaan Polish.
- Mobile hanya kena `stroke-weights` (cincin progres 4–6px).
- Skala aplikasi tidak memakai `fillTypeGaps`; hanya optik judulnya yang ikut.

![detail mockup](screenshots/polish/detail-mockup.jpg)
![detail judul](screenshots/polish/detail-judul.jpg)
![detail kredit](screenshots/polish/detail-kredit.jpg)

## 18. Arahan pemilik sampai ke riset dan arah (temuan dari Jurus v-engine-polish)

Saat generate ulang Jurus dengan arahan "satu peta perjalanan, sedikit komponen", run pertama tetap menghasilkan dashboard kartu. Penyebabnya ada di mesin:

| Commit | Penyebab | Perbaikan |
|---|---|---|
| 58d4930 | Catatan pemilik hanya sampai ke model pembangun dan juri. Rencana section, pilihan varian, dan tiga arah dibuat tanpa arahan pemilik. | `setDirection` disimpan sebelum riset. Arahan ikut ke `sectionPlanPrompt`, `sectionResearchPrompt`, `choosePrompt`, dan `planPrompt`. Komposisi yang direncanakan dengan arahan lain direncanakan ulang. |
| 172194d | Arah layar aplikasi selalu memakai strategi tetap (pusat status, tabel padat, galeri). Arahan juga terpotong di 6.000 karakter, padahal blok arahan ada di akhir catatan. | Dengan catatan, tiga arah bervariasi DI DALAM arahan (`OWNER_STRATEGIES`). Batasnya sama dengan catatan (12.000). |
| 344e0f6 | Eskalasi "imagery macet" menambah thumbnail dan mockup HP. | Dengan catatan, eskalasi mengubah perangkat utama dan lebih memilih menghapus atau melebur elemen. |
| a424026 | Render memuat halaman kosong dari server; bila 5178 mati, Chromium memuat halaman error dan konteks berikutnya rusak (juri buta crash, tes imagery gagal acak). | Server dicek dulu dengan `fetch`. Bila tidak ada, dipakai halaman kosong inline (tes `layout-offline`). |

## 19. Sisa celah polish v10, variasi antar-run, dan juri layar fokus (uji di landing uiso)

### Penyebab yang diukur (v10 `qmqba` vs pen.dev)

| Celah | v10 (terukur) | pen.dev |
|---|---|---|
| Kolom konten | 960 dari 1440 px (spesifikasi mengambil median referensi, batas bawah 960) | ±1310 px |
| Teks mockup | 44 dari 156 teks di visual produk < 12px; di skala juri (1440 → 800) 11px terbaca ±6px | mockup lebar, teks 11–13px |
| Mosaik | satu section berisi 5 tile, tersempit 256px | 2 tile besar |
| Section berulang | 2 section berupa daftar/tabel baris selebar konten (perbandingan + tabel jejak) | 1 |
| Judul section | 48px, leading 1.05, tracking −0.023em | ±52–56px, leading ±1.0, tracking ±−0.045em |

### Perbaikan di mesin

1. **Spesifikasi (commit ae518b6, `SPEC_VERSION` 3):**
   - Kolom landing minimal 1152 px (maksimal 1312).
   - Batas bawah tracking optik judul: −0.04em pada 40–63px, −0.045em pada ≥ 64px. Leading 1.02 (40–63px) dan 0.98 (≥ 64px).
   - Judul section memakai bobot ≥ 600.
2. **Aturan Polish baru (diukur di render):**
   - `content-column`: median kolom section ≥ 78% lebar halaman.
   - `mosaic-density`: ≤ 4 tile per section, tiap tile ≥ 300px.
   - `repeated-rows`: paling banyak satu section daftar/tabel baris selebar konten.
   - `illustration-text` diperketat: ≥ 80% teks mockup ≥ 12px, < 11px paling banyak 10%.
   - `heading-optics` diperketat: ≤ −0.03em pada ≥ 40px.
   - Pada v10, kelima aturan ini gagal; pada v12 tiga di antaranya lulus.
3. **Variasi antar-run (commit f7b8f36):**
   - Sumbernya: tiap run merencanakan tiga arah baru, lalu memilih skor tertinggi dari satu penilaian, walau selisihnya 1–3 poin. v8 dan v10 menang dengan arah "Senja", v9 kalah dengan "Kanvas Berlapis".
   - Provider Claude Code tidak menerima temperature, jadi variasi tidak bisa diredam lewat suhu.
   - **Memori arah:** pemenang tiap run disimpan beserta selera halaman jadinya. Bila ≥ 78, arah itu ikut ke run berikutnya untuk brief yang sama, menggantikan arah baru dengan strategi yang sama. Dua arah lain tetap baru, jadi eksplorasi tidak hilang.
   - **Penilaian ulang:** dua arah teratas yang selisihnya ≤ 3 poin dinilai ulang dengan 5 sampel sebelum memilih.
   - State lama diisi dari pemenang terakhir (`seedDirectionMemory`).
4. **Juri layar aplikasi berfokus (commit f7b8f36; pesan commit-nya hanya menyebut variasi):**
   - Rubrik aplikasi mendefinisikan skor tinggi sebagai layar padat banyak modul. Di Jurus, dashboard yang mengabaikan arahan dinilai 70, sedangkan peta yang mengikutinya 65.
   - Bila arahan pemilik meminta satu perangkat utama atau sedikit komponen (`wantsFocus`), juri memakai rubrik FOKUS. Rubrik ini sama ketat, tetapi mengukur layar berfokus: kartu, daftar, dan panel yang bersaing justru bernilai rendah.
   - Eskalasi layar berfokus (`ESCALATE_FOCUS`) bekerja pada perangkat utama, bukan menambah thumbnail.
   - Hasil ukur (`scripts/judge-app-direction.mjs`, 3 sampel):

| Gambar Jurus | Rubrik lama | Rubrik fokus |
|---|---|---|
| Peta final (ikut arahan) | 65 | 64 |
| Dashboard run 1 (mengabaikan arahan) | 70 | 63 (struktur 7 → 4) |
| Versi dengan mockup HP | — | 65 (struktur 5) |

   - Urutannya sekarang benar. Angka peta tetap ±64–65: di rubrik fokus juri menilai visual perangkat, tipografi, dan polish peta itu 6. Batas itu ada di desainnya, bukan di rubrik.

### Hasil di uiso (brief sama, proyek sama, frame baru; 31 frame lama dan semua variabel identik)

| Frame | Aturan | Selera stabil 3× | Polish juri (3×) | Blind vs pen.dev | vs v10 | vs v6 | Panel desainer |
|---|---|---|---|---|---|---|---|
| v10 `qmqba` | 95 | 82/80/80 | 7 | 5:0 | — | 1:4 | 6,6 / 7,4 |
| v12 `gqq51` | 85 (lulus di putaran 1, selera 84) | 80/82/84 | 7, 8, 8 | 5:0 (8,7 vs 7,6) | 5:0 (8,8 vs 8,0) | 2:3 (8,3 vs 8,0) | 7,1 / 7,3 |

- Run v12 membawa arah "Senja di Meja" dari memori. Arah A (77) dan C (76) dinilai ulang, dan A menang.
- Polish-check v12 gagal dua aturan:
  - `concentric-radius`: satu sudut;
  - `mosaic-density`: 7 tile terhitung, karena mockup HP di dalam tile ikut terhitung sebagai tile. Ini kelemahan aturan yang belum diperbaiki.

### Yang belum membaik (jujur)

- v6 masih sedikit lebih disukai juri buta (2:3), karena blok warna oranye dan potongan diagonalnya lebih berani.
- Halaman masih ±11.500 px, sedangkan pen.dev ±7.000 px.
- Di mockup hero, harga kartu tertutup label seleksi "Grid kelas".
- Nilai polish juri naik dari 7 menjadi 7–8, belum stabil di 8.
- Selera layar aplikasi berfokus (Jurus) tetap ±65; yang diperbaiki adalah urutan penilaiannya, bukan angkanya.

![v12 utuh](screenshots/polish-2/v12-utuh.jpg)
![detail mockup v12](screenshots/polish-2/detail-mockup-v12.jpg)
![v12 | pen.dev | v10 | v6](screenshots/polish-2/sbs-v12-pendev-v10-v6.jpg)
