# Design engine (reference-first)

Tujuannya, hasil desain mendekati kualitas SaaS premium (Linear, Vercel) karena diukur, bukan karena prompt yang semakin panjang.

```
URL referensi ─► [1] tangkap (robots.txt, tanpa login) ─► probe gaya terukur ─► metrik per referensi
                                                                              │
[2] spesifikasi: skala tipe, spasi, token warna (light/dark OKLCH), radius, ◄─┘
    pola layout, komponen  ─► variabel Mini Pen ($color.*, $size.*, $space.*, $radius.*, $font.*)
                                                                              │
[3] aturan ketat (rules.js) + gambar referensi ─► Claude membangun ──► Critique(screenId) di sandbox
                                                                              │
[4] kritik otomatis (critique.js): probe yang SAMA pada render desain + JSON dokumen
    ─► skor 0–100, LULUS = ≥ 85 dan 0 error ─► gagal? kirim balik ke Claude (maks N putaran)
```

## Yang diukur dari referensi (`server/design/probe.js`, `metrics.js`)
Probe dijalankan di halaman yang sudah dirender dan membaca computed style serta kotak elemen:
- **Tipe:** ukuran huruf dibobot jumlah karakter, ukuran body, ukuran display di layar pertama, tracking, line-height, keluarga font.
- **Warna:** latar halaman (per area), permukaan, garis, teks utama (kontras tertinggi), teks sekunder, aksen (tombol berwarna atau tautan), persentase area aksen, gradien, teks gradien.
- **Spasi:** gap flex/grid dan padding, persentase nilai di grid 4px/8px, padding section.
- **Komponen:** tinggi, radius, padding, dan gaya tombol (aksen/gelap/pill), radius kartu, kartu bersarang.
- **Layout:** lebar konten (rentang teks per section), jumlah kolom grid yang umum.

Probe yang sama dipakai untuk desain kita, jadi perbandingannya apel dengan apel, misalnya "body kamu 16, spesifikasi 14; tombol 45, spesifikasi 32".

## Spesifikasi (`spec.js`)
- Referensi pertama adalah referensi utama. Palet diambil dari referensi utama; palet dari situs yang berbeda tidak dirata-rata. Aksen brand bisa ditimpa di panel.
- Font proprietary atau varian *variable* dipetakan ke Google Font yang bisa dimuat (Söhne → Inter Tight, GeistSans → Geist, Helvetica → Inter Tight).
- Untuk dashboard/aplikasi, ukuran display dibatasi (≤ 32) karena ukuran marketing tidak cocok di layar produk.
- Tema terang/gelap: sisi yang sesuai referensi memakai warna terukur, sisi lainnya diturunkan dengan menjaga hue.

## Kritik otomatis (`critique.js`)
27 pemeriksaan dalam 5 kelompok, dan setiap temuan menunjuk id node yang bisa dipilih di kanvas:
- **Token & spesifikasi:** ukuran huruf di luar skala, font di luar spesifikasi, spasi di luar grid, warna literal (bukan token), radius di luar skala, tinggi tombol, lebar konten.
- **Anti-slop** (diambil dari 15 butir checklist Mini Pen dan temuan design-lab): teks gradien, gradien dekoratif, emoji, kata klise dan tanda seru, statistik karangan, lorem ipsum, kebiasaan em-dash, kicker kapital berlebihan, kartu bersarang, ubin ikon berwarna, template "3 kartu fitur ber-ikon", paragraf panjang rata tengah.
- **Hierarki & ritme:** 3–7 ukuran huruf, rasio judul terhadap body, variasi spasi (terlalu banyak nilai, atau satu nilai dipakai di mana-mana).
- **Perataan:** tepi kiri yang meleset 1–3px, teks meluap atau terpotong (hasil pengukuran layout).
- **Kontras & aksesibilitas:** WCAG 4.5:1 / 3:1, teks < 12px, panjang baris, area aksen.

Skor dimulai dari 100: error −12, warning −5. LULUS berarti skor ≥ 85 dan tidak ada error.

## Loop revisi
1. Saat run memakai design engine, token spesifikasi ditambahkan ke dokumen (satu transaksi, bisa di-undo). Claude menerima spesifikasi, aturan ketat, dan screenshot referensi.
2. Claude memanggil `await Critique(screenId)` di sandbox, memperbaiki di tempat, lalu mengulang.
3. Setelah Claude selesai, server menjalankan kritik yang sama pada setiap layar yang dibuat atau diubah. Kalau belum lulus, sisa masalahnya dikirim kembali sebagai pesan "kritik otomatis putaran N", sampai lulus atau batas putaran tercapai. Riwayat skor per putaran tampil di panel.
4. Di mode mock, revisi otomatis tidak dijalankan karena butuh Claude. Kritik tetap berjalan dan dilaporkan.

## UI (tab "Design engine")
1. **Referensi:** URL (atau pintasan linear.app / vercel.com / stripe.com), opsi mobile 390px, papan berisi thumbnail, swatch, dan metrik ringkas. Centang referensi yang dipakai.
2. **Spesifikasi:** jenis layar, tema, dan aksen brand. "Ekstrak spesifikasi" menampilkan skala tipe, tangga spasi, token warna, dan pratinjau tombol/kartu. "Terapkan token ke dokumen" menulis variabelnya.
3. **Generate + kritik otomatis:** brief, maksimal putaran, dan model.
4. **Hasil kritik:** skor, status lulus, riwayat putaran, tabel "desain vs spesifikasi", dan pemeriksaan per kelompok. "Pilih N node di kanvas" memilih elemen yang bermasalah.

Data disimpan di `projects/.design/` (`state.json` atomik, `refs/<id>/{full.png, view.jpg, probe.json, ref.json}`).

## API
`GET /api/design`, `POST /api/design/refs {url, mobile}`, `DELETE /api/design/refs/:id`, `POST /api/design/select {ids}`, `POST /api/design/settings`, `POST /api/design/spec`, `POST /api/design/apply-tokens`, `POST /api/design/critique {topId}`, `POST /api/chat {…, engine: {maxRounds}}`.

## Batasan
- Halaman marketing publik jarang menampilkan layar produk secara utuh (temuan design-lab). Spesifikasi dari beranda Linear/Vercel cocok untuk landing. Untuk dashboard, tambahkan referensi halaman produk/dokumentasi, atau screenshot layar produk sendiri.
- Situs bergaya gelap (Linear) yang dipakai dengan tema terang hanya mewarisi hue dan proporsinya; nilai terangnya diturunkan, tidak diukur.
- Kritik visual "rasa" (butir 13 dan 15 checklist: detail khas, "apakah ini terlihat seperti template") tetap menjadi tugas model lewat screenshot. Yang otomatis adalah yang terukur.

## Demo M3 (13 Des 2026)
- **Referensi:** linear.app + vercel.com, ditangkap langsung. Jenis layar landing, tema terang, aksen brand #e5533d.
- **Spesifikasi:** Inter; skala 54/32/24/18/14/13/12; grid 4px; padding section 88; konten 1280; tombol 32px.
- **Brief:** landing page "Rekap" (aplikasi absensi dan lembur untuk tim operasional). Claude Opus 5.5 lewat Claude Code (langganan): 32 giliran, sekitar 7,5 menit, estimasi API ≈ $1,92.
- **Loop kritik:** dari panggilan `Critique` Claude sendiri skornya naik 63 → 66 → 78 → 83 → 95 (kartu bersarang, kontras "0j 00m", tepi meleset 1–3px, klise "tanpa batas", dan em-dash diperbaiki). Kritik server putaran 1 memberi 95/100 LULUS, sehingga revisi tambahan dari server tidak diperlukan.
- **Hasil:** `docs/screenshots/m3/hasil-rekap-landing.png`. Panel ada di `m3-de-*.png`; rekaman videonya hanya disimpan lokal (tidak ikut repo), dan dokumennya di `projects/design-engine-demo-rekap-2026-12-13.json`.
- **Sisa kelemahan yang jujur:** satu warning ritme spasi (13 nilai spasi). Tabel hero memakai data contoh berlabel. Tanpa foto (Mini Pen tidak punya generator gambar).

## Coba design: dashboard admin padmob (13 Des 2026)
Diuji end-to-end lewat UI di server pemilik (:5178) dengan Playwright headed + rekaman video, provider Claude Code (langganan).
- **Alur:** tangkap linear.app → vercel.com (≈ 7 dtk dan 7 dtk), jenis layar Dashboard, tema "Ikut ref" (hasilnya gelap), ekstrak spesifikasi, terapkan 36 token, brief padmob, maksimal 3 putaran.
- **Run:** 34 giliran, 463 dtk (≈ 7,7 menit), estimasi harga API ≈ $1,77. Hasilnya satu layar 1440×1672 "padmob — Ringkasan" ditambah papan komponen (NavItem, baris tabel).
- **Skor (panggilan `Critique` Claude):** 51 → 76 → 88 → 88 → 100. Putaran server: 100/100 LULUS. Panggilan 5–20 berasal dari snippet debug Claude yang mencari "7 kartu bersarang" karena pemeriksaan itu tidak menyebut node-nya. Itu sudah diperbaiki.
- **Edit manual saat run:** geser layar, ⌘Z, ⌘⇧Z, zoom/pan. **Setelah run:** edit teks judul, resize panel grafik, geser kartu KPI keluar dari auto layout, undo/redo masing-masing, dan ekspor PNG. Hasilnya klien = server = autosave, tanpa reload dan tanpa error halaman.
- **Bug yang diperbaiki:**
  - **Elemen hantu di kanvas.** Saat `Replace` mengganti teks dengan frame ber-id sama (tag `p` menjadi `div`), elemen lama tidak dihapus. Setiap render berikutnya lalu menggandakannya ("Kanal penjualan" ×8 di sidebar). Tes: `tests/e2e/ghost.spec.js`.
  - **Kritik kartu bersarang tanpa id node.** Kini menyebut node dalam beserta kartu luarnya, dan tiap kartu dihitung sekali.
  - **Ringkasan "Run terakhir" hanya memuat putaran server.** Kini menampilkan seluruh progres (`Claude 51 → 76 → 88 → 100 · server 100`), dan riwayat menyimpan sumber serta 40 entri.
  - **Spesifikasi Dashboard mewarisi padding section landing (88).** Kini memakai padding konten 24–40.
- Screenshot ada di `docs/screenshots/coba-padmob/`.

## Rough edge pasca-padmob (diperbaiki)
1. **Undo saat AI bekerja.** Selama run (`beginRun`/`endRun` di DocStore), langkah AI dikumpulkan menjadi satu grup. ⌘Z/⌘⇧Z hanya menjangkau perubahan user selama run itu; kalau tidak ada, muncul pesan "AI sedang bekerja…" dan langkah AI tidak disentuh. Setelah run, seluruh run AI menjadi satu langkah undo ("AI: <brief> (N langkah)"). Undo grup bersifat toleran: op yang tidak lagi berlaku karena edit user dilewati, sehingga klien, server, dan autosave tetap sama.
2. **Ukuran per peran.** Cek `type-roles` (error) membandingkan body terukur dengan spek body, kalimat/deskripsi (≥ 40 karakter) dengan spek small, dan semua teks dengan spek caption, lalu menyebut node-nya. Cek `size-tokens` (warning) menandai fontSize angka yang tidak memakai `$size.*`.
3. **Tab panel tidak berpindah sendiri.** Generate tidak lagi melompat ke Chat; tab Design engine menampilkan aktivitas AI dan tautan "Lihat di Chat". Pilihan tab diingat (localStorage).
4. **Edit teks bersarang.** Klik ganda pada teks langsung mengedit, sedalam apa pun letaknya. Klik ganda pada frame tetap masuk satu tingkat. Enter pada teks terpilih juga mulai mengedit.
5. **Log chat penuh.** Delta streaming digabung (`server/chatlog.js`), dan log disimpan utuh sebagai segmen yang tidak diubah lagi (`.autosave/chat-log/seg-*.json`) ditambah ekor kecil di `chat.json`. Tidak ada lagi pemotongan 4000/20000 entri. `chat.json` lama tetap terbaca.

## Tiru layout: landing mobbin.com → padmob (13 Des 2026)
Dijalankan lewat UI di server pemilik (:5178) dengan provider Claude Code, di proyek baru `projects/padmob-landing-tiru-mobbin-2026-12-13.json`.
- **Referensi:** mobbin.com, desktop, satu halaman penuh 1440×8524. robots.txt mengizinkan `/`, tanpa login, ditangkap dalam ≈ 8 dtk. Yang tidak tertangkap: kartu video/animasi yang lazy (Sites, Animations, kartu MCP) kosong, isi footer tidak terbaca probe, dan font Saans yang proprietary diganti Inter.
- **Mode baru "Tiru layout"** (`settings.mode = 'clone'`): briefing mengirim outline section yang terukur (y, tinggi, latar, padding, teks terbesar, kartu, tombol; tanpa salinan teks) ditambah irisan halaman penuh. Aturannya tiru struktur dan ritme, jangan salin nama, logo, screenshot, atau kalimat.
- **Run:** 21 giliran, 448 dtk, estimasi API ≈ $1,76. Skor `Critique` Claude 68 → 85 → 95; server 95/100 LULUS (0 error).
- **Hasil:** 9 section yang berpasangan dengan Mobbin (tinggi total 7362 vs 8524). Perbandingan ada di `docs/screenshots/tiru-mobbin/banding-*.png`. Ekspor ke `projects/exports/padmob_Landing-*.png|.tailwind.html`.
- **Bug yang diperbaiki:** probe membuang alpha latar `rgba()` (kartu 6% terbaca #404040); tangkapan terpotong di 7000px (sekarang `MAX_H` 12000); briefing hanya mengirim 2400px teratas; spek small memakai ukuran rekaan (median 14/12 menjadi 13); token border diambil dari outline gelap tombol.

## Visual produk padmob diperkaya (13 Des 2026)
Revisi di tempat pada `padmob — Landing` lewat UI (:5178, Claude Code, mode tiru layout Mobbin). Salinan versi sebelumnya: `projects/padmob-landing-v1-sebelum-visual-2026-12-13.json`.
- **Kemampuan baru Mini Pen:** node `path` (vektor SVG; beberapa lapis, fill warna/variabel/gradien, stroke, evenodd, data path disaring), `layerBlur` (CSS filter blur), shadow pada path mengikuti bentuk (drop-shadow). Rotasi dan backdrop `blur` sudah ada tapi belum dijelaskan ke AI; sekarang tercantum di prompt. Frame `illustration:true` diperlakukan sebagai satu gambar: isinya (UI mockup, seni game) tidak dinilai dengan token halaman maupun aturan anti-slop, dan crop/bleed/rotasi yang disengaja tidak dilaporkan sebagai masalah layout.
- **Bug yang diperbaiki:** kritik gagal disimpan (ENOENT) di proyek yang belum pernah menangkap referensi, karena folder `.design` belum ada.
- **Run:** 16 giliran, 470 dtk, estimasi API ≈ $3,76. Skor `Critique` Claude 90, server 90/100 LULUS (0 error, 2 warning: lebar konten terukur 787 vs 992, ritme spasi). Masalah layout per langkah 0 (sebelumnya 11–14 positif palsu per langkah).
- **Perbandingan:** `docs/screenshots/visual-produk/banding3-*.png` (Mobbin | sebelum | sesudah) dan `detail-*.png`.

## Riset otomatis (reference-first tanpa referensi dari pengguna)
Sebelum generate, engine mencari sendiri UI nyata yang sudah rilis untuk brief (`server/design/discover.js`, `llm.js`, `engine.research`).
1. **Klasifikasi** (model cepat): jenis produk, jenis layar (landing/dashboard/app), pengguna, nada, frasa pencarian.
2. **Penemuan** (model + WebSearch lewat provider yang aktif): galeri situs nyata (land-book, lapa.ninja, saaslandingpage, godly, onepagelove, siteinspire; minimal 2 pencarian `site:`) dan situs produk sekategori. Disaring: satu per domain, bukan galeri/Dribbble/Behance/toko aplikasi/artikel/halaman login, maks 8 kandidat.
3. **Tangkap + ukur**: `captureReference` (robots.txt dihormati, 3 paralel, pop-up/modal disembunyikan). Halaman login atau isi < 12 teks dilewati.
4. **Nilai**: skor terukur (hierarki, skala, ritme grid, menahan diri, kontras, font khas) 35% + penilaian model atas screenshot 65% (fit, kualitas, kekhasan, kebalikan "generik", plus nilai per bagian: layout/tipografi/detail) dengan alasan berbahasa Indonesia.
5. **Pilih 1–3 referensi per peran**: layout & ritme, tipografi, detail komponen. Bagian diberikan ke produk lain kalau nilainya hampir sama (≤ 14 poin), sehingga engine belajar dari beberapa produk. Referensi yang disematkan selalu ikut dan selalu mendapat peran.
6. **Spesifikasi per peran** (`buildSpec(…, { roles })`), lalu generate. **Kritik** menambah grup "Kesetiaan referensi": padding section dan lebar konten vs referensi layout (khusus landing), rasio judul/body, bobot dan tracking vs referensi tipografi, radius kartu dan tinggi/bentuk tombol vs referensi detail.
- **Cache per kategori** (`.design/research-cache/<layar>-<produk>.json`, 14 hari): brief sekategori langsung memakai kandidat terukur.
- **UI:** langkah 0 "Brief + riset otomatis" (Otomatis/Lewati, Riset dari brief, riset ulang), langkah riset live, kandidat dengan thumbnail, skor, alasan, label peran, tombol tukar peran dan sematkan. Generate menjalankan riset dulu bila brief belum diriset. Mode Lewati memakai referensi yang dicentang di langkah 1.
- **API:** `POST /api/design/research {brief, force}`, `POST /api/design/research/choose {role, id}`, `POST /api/design/pin {id, on}`, `settings.research = 'auto'|'off'`.

### Bukti end-to-end (13 Des 2026, server pemilik, Claude Code)
| | Landing "Catatkas" (keuangan UMKM) | Dashboard "Rawat" (klinik hewan) |
|---|---|---|
| Riset | 109 dtk, 3 panggilan model, 6 pencarian web, ≈ $0,19 | 109 dtk, 3 panggilan, 5 pencarian, ≈ $0,16 |
| Kandidat | 8 ditemukan, 8 terukur | 8 ditemukan, 8 terukur |
| Terpilih | layout Ambrook (75), tipografi YNAB (77), detail Lunch Money (66) | layout Shepherd (74), tipografi Provet Cloud (67), detail IDEXX Neo (58) |
| Generate | 19 giliran, 372 dtk, ≈ $1,69 | 29 giliran, 400 dtk, ≈ $1,85 |
| Skor | Claude 63 → 90 → 100, server 100; 3 cek kesetiaan lulus | Claude 39 → 90 → 90, server 90 (2 warning: tinggi tombol, detail tombol vs IDEXX) |
Gambar: `docs/screenshots/riset-otomatis/`.

## Riset layar aplikasi + kesetiaan susunan (13 Des 2026)

Masalah sebelumnya: untuk brief dashboard Rawat, riset hanya menemukan situs pemasaran vendor, dan kritik kesetiaan hanya membandingkan angka (padding, skala, radius), bukan susunan.

**Sumber layar aplikasi** (`discover.js`: `discoverAppPrompt`, `uiClass`, `appAdjust`; `research.js`)
- Brief `dashboard`/`app` mencari halaman yang memperlihatkan layar aplikasi nyata: pusat bantuan/knowledge base, docs, changelog/release notes, demo publik tanpa login, galeri layar aplikasi publik (saasinterface, saasframe, nicelydone; hanya halaman publik), tur produk, dan screenshot produk di halaman pemasaran. Setiap kandidat punya `kind`. Halaman login, PDF, dan unduhan dilewati, dan robots.txt dihormati.
- Model memeriksa tiap halaman non-pemasaran dengan WebFetch dan mengembalikan URL screenshot utamanya. Bila setelah penilaian UI aplikasi nyata kurang dari 2, **riset tahap 2** berjalan otomatis tanpa domain yang sudah dicoba.
- Tangkapan memotong screenshot produk terbesar (`ui.jpg`) menurut ukuran file aslinya. Bila file lebih tajam daripada tampilannya di kolom artikel, gambar ditangkap dari file sumber (Digitail: 640×282 di artikel → 2400×1057). Halaman yang dirender JS diberi waktu sampai networkidle.
- Penilaian visual mengklasifikasi tiap kandidat sebagai **UI aplikasi** (halaman langsung atau screenshot), **pemasaran**, atau **tanpa layar aplikasi** (artikel bantuan tanpa gambar). Untuk brief aplikasi: UI aplikasi +10/+14, selain itu −18. Peran layout diambil dari UI aplikasi. Peran tipografi/detail lebih memilih layar yang benar-benar terukur.

**Struktur** (`probe.js` → `structure`, `structure.js`)
- Dari DOM (halaman langsung dan render Mini Pen):
  - posisi navigasi (sidebar / bilah atas / keduanya);
  - panel per baris dan jumlah kolom isi;
  - jenis panel (baris KPI, KPI, tabel, daftar, jadwal/kalender, grafik, panel detail, form, kartu, visual) dan urutannya;
  - kepadatan (teks per 100k px²);
  - pola: chip/chip status, pencarian, filter, tab, paginasi, keadaan kosong/memuat, avatar.
- Tata letak datar juga terbaca: section ditemukan dari judulnya, dan strip bergaris dianggap baris tabel, bukan panel.
- Dari screenshot (referensi bantuan/changelog/galeri): model membaca skema yang sama dari crop UI (`structureSource: 'vision'`).
- `structureCompare(ref, hasil)` → skor 0..1 dengan bobot navigasi 22%, kolom isi 14%, jenis panel 24% (yang dimiliki referensi lebih berat daripada panel tambahan dari brief), urutan 18% (LCS terhadap urutan referensi), kepadatan 10%, pola 12%. Hasilnya juga memuat daftar ketidakcocokan dan cara memperbaikinya.
- Pemeriksaan kritik `fidelity-structure` (grup Kesetiaan referensi): warn di bawah 70%, error di bawah 50%. Pemeriksaan ini masuk ke loop kritik-revisi seperti pemeriksaan lain. Spesifikasi dan briefing menyebut struktur acuan secara eksplisit, dan briefing mengirim screenshot UI-nya, bukan halaman pembungkusnya.
- Referensi yang hanya dikenal dari screenshot dinilai lewat struktur, bukan lewat angka halaman bantuan di sekitarnya. Pemeriksaan lebar konten terpusat hanya berlaku untuk landing.

**Panel riset**: badge "UI aplikasi · screenshot / halaman langsung", "pemasaran", atau "tanpa layar aplikasi"; jenis sumber; bonus/penalti; thumbnail crop UI; dan "Struktur acuan" milik referensi layout.

### Bukti: brief dashboard Rawat (server pemilik, Claude Code)

| | Run 1 (pipeline awal) | Run 2 (dengan verifikasi screenshot) |
|---|---|---|
| Riset | 105 dtk, 3 panggilan model, 7 pencarian, ≈ $0,21 | 131 dtk, 3 panggilan model, 7 pencarian, ≈ $0,27 |
| Kandidat | 8: docs ezyVet (rusak, dilewati), bantuan Provet (artikel teks tanpa gambar), changelog VetLogix/IDEXX (tanpa layar), demo DaySmart (dilewati), panduan PDF Covetrus (gagal), Shepherd, Digitail. Hanya 1 UI aplikasi. | 5: **Digitail "My Dashboard"** (bantuan, UI aplikasi 83), **Provet Cloud** (bantuan, UI aplikasi 78), **Shepherd** (changelog, UI aplikasi 63), IDEXX Neo dan Provet fitur (pemasaran 40/39) |
| Dipilih | semua peran dari Shepherd (potongan UI di halaman pemasaran) | layout + detail dari Digitail, tipografi dari Provet Cloud |
| Struktur acuan | sidebar kiri; 1 kolom; panel detail; longgar | bilah atas; 2 kolom; jadwal \| daftar → daftar; padat; tabel, chip status, filter, tab |
| Generate | 1468 dtk, ≈ $4,36 (2 segmen) | 389 dtk, ≈ $1,62; kritik AI 51 → 80 → 85, server 85 ✓ |
| Kesetiaan susunan | 85% terhadap referensi yang lemah (hasilnya ikut lemah: detail di atas, 1 kolom) | **97%** (navigasi, kolom, urutan, kepadatan, pola 100%), skor kritik ulang **95 ✓** |

Saat run 2 berjalan, ekstraktor belum mengenali panel datar, sehingga skor struktur di loop tercatat 70%. Setelah perbaikan (section berjudul, strip baris, badge status persegi), kritik ulang pada layar yang sama memberi 97%. Bukti ada di `docs/screenshots/riset-layar-aplikasi/`: `banding-v2-digitail-vs-hasil.png`, `banding-v1-shepherd-vs-hasil.png`, `panel-riset-v2.png`, `crop-digitail-*.jpg`, `riset-v1.json`, `riset-v2.json`, dan `kritik-v2.json`.

## Progres run realtime (13 Des 2026)

Selama run, kanvas tidak pernah kosong. Overlay di kanan atas kanvas (`web/components/RunProgress.jsx`, tidak menangkap pointer, jadi pan/zoom/pilih tetap jalan) menampilkan stepper **Riset → Spec → Desain → Kritik**, waktu berjalan, dan perkiraan sisa. Perkiraan dihitung per fase dan belajar dari run sebelumnya.

- **Riset**: kueri pencarian live (dari `tool_use` WebSearch/WebFetch), lalu kartu kandidat dengan thumbnail yang dimulai sebagai skeleton dan memudar masuk. Saat kandidat sedang diukur ada garis scan. Skor menghitung naik, urutan bergeser halus (FLIP), dan referensi terpilih disorot dengan peran serta alasannya.
- **Spec**: token muncul satu per satu (swatch warna, skala tipe, spasi, radius).
- **Desain**: daftar langkah Claude dengan durasi. Di kanvas, kotak AI bergeser halus ke node yang sedang dibangun dengan label langkahnya. Kritik yang dijalankan Claude sendiri tampil live dengan skor animasi.
- **Kritik**: skor besar beranimasi antar putaran beserta riwayatnya, dan daftar cek lulus/gagal. Node yang gagal berdenyut singkat di kanvas, dan node yang sedang diperbaiki disorot.
- Saat kanvas masih kosong, tampil skeleton layar. Setelah run selesai, ringkasan tetap tampil sekitar 7 detik.

Server mengirim event `phase` (`riset|spec|desain|kritik|revisi|selesai`, dengan `at` dan `estimate`) serta `critique` (skor, cek, node gagal). Semua event log diberi `at`, sehingga reload di tengah run memulihkan progres. Reducer-nya murni (`shared/progress.js`). Semua animasi hanya memakai transform/opacity, dan `prefers-reduced-motion` mematikannya.

Bukti run nyata (Claude Code, brief "Sewakan", riset 81 dtk, total 502 dtk, skor 63 → 83 → 100) ada di `docs/screenshots/progres-run/`. Rekaman videonya tidak dimasukkan ke git.
