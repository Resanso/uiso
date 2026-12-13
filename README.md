# Mini Pen

Alat desain AI sederhana yang berjalan lokal. Cara kerjanya meniru ide dasar "mesin" alat desain AI modern, tapi kodenya ditulis sendiri:

1. **Desain = pohon node JSON.** Frame (flexbox), teks (Google Fonts), ikon (Lucide), gambar, variabel/token `$nama` dengan tema light/dark, serta komponen + instance.
2. **Renderer.** JSON dirender ke HTML/CSS di kanvas yang bisa digeser dan di-zoom. Satu kanvas bisa berisi banyak layar.
3. **AI menulis JavaScript, bukan piksel.** Claude memanggil tool `execute(code)`. Kodenya berjalan di sandbox dengan API seperti `Insert`, `Update`, `Get`, `TakeScreenshot`, dan sebagainya. Setiap snippet bersifat atomik: kalau error, semua perubahan dari snippet itu dibatalkan.
4. **Loop verifikasi.** Setelah tiap snippet, server mengukur layout di Chromium headless (Playwright), lalu melaporkan teks yang meluap dan elemen yang *partially/fully clipped*. Claude juga bisa mengambil screenshot dan melihat hasilnya sendiri. Bagian yang salah diperbaiki di tempat, tanpa dibangun ulang.
5. **Lapisan selera desain** di system prompt (`server/prompt.js`). Sebelum membangun, model wajib menulis *art direction*: konsep, kualitas yang diambil dari referensi, tipografi, palet OKLCH, grid, dan satu detail khas. Setelah itu ia memakai aturan premium untuk tipografi, warna, layout, kepadatan, dan komponen. Setiap screenshot wajib dikritik dengan **checklist anti-slop** (15 butir, disaring dari skill kill-ai-slop milik ADA, unslop-ui, unslop, dan antislop-copywriting), dan sebelum selesai model menjalankan dua putaran kritik penuh.
6. **7 gaya bawaan** (`shared/presets.js`): **SaaS Premium (produk data)**, Editorial Hangat, Swiss Tegas, Produk Tenang, Gelap Teknis, Lembut Organik, Ceria Berani. SaaS Premium berisi kualitas halaman produk SaaS kelas atas: netral, aksen hemat, Geist dengan angka tabular, garis tipis sebagai pengganti kotak, dan tabel data sebagai pusat halaman.
7. **Mode redesign.** Unggah screenshot atau tempel URL. Untuk URL, halamannya di-screenshot dan teksnya diekstrak. Claude menganalisis halaman asli, mempertahankan kontennya, lalu membuat layar baru di samping gambar referensi.

## Persiapan (sekali saja)

Butuh **Node.js 20+**.

```bash
cd mini-pen
npm install
npx playwright install chromium     # browser headless untuk screenshot/pengukuran
```

### Pilih cara terhubung ke Claude

Mini Pen memilih penyedia AI secara otomatis, dengan urutan berikut:

1. **Claude API.** Dipakai kalau environment variable `ANTHROPIC_API_KEY` ada. Penggunaan ditagih per token ke akun API.
2. **Claude Code (langganan).** Dipakai kalau tidak ada API key, tapi CLI `claude` terpasang dan sudah login (`claude auth status` menampilkan `loggedIn: true`). Mini Pen menjalankan Claude lewat Claude Agent SDK dengan memakai login Claude Code yang sudah ada. **Tidak perlu API key.** Mini Pen tidak pernah membaca file kredensial; autentikasi sepenuhnya diurus CLI. Pemakaian dihitung ke kuota langganan Claude.
3. **Mode mock.** Dipakai kalau keduanya tidak ada (lihat di bawah).

Penyedia yang aktif tampil di badge kanan atas UI dan di log server saat start.

Untuk Claude Code: pasang Claude Code, lalu login sekali di terminal (`claude`, lalu ikuti proses login). Kalau CLI tidak ada di `~/.local/bin/claude` atau di PATH, set `MINI_PEN_CLAUDE_PATH=/path/ke/claude`.

Untuk Claude API: atur key sebagai environment variable. Key ini jangan ditulis ke file proyek.

```bash
export ANTHROPIC_API_KEY=sk-ant-...      # macOS/Linux
# Windows PowerShell:  $env:ANTHROPIC_API_KEY="sk-ant-..."
```

Opsional:

| Variabel | Default | Arti |
|---|---|---|
| `MINI_PEN_MODEL` | `claude-opus-5-5` | Model default. Bisa diganti di UI ke `claude-sonnet-5-5` (lebih murah dan cepat) |
| `PORT` | `5178` | Port server |
| `MINI_PEN_PROVIDER` | otomatis | Paksa penyedia tertentu: `api`, `claude-code`, atau `mock` |
| `MINI_PEN_CLAUDE_PATH` | otomatis | Lokasi CLI `claude` untuk mode Claude Code |
| `MINI_PEN_SKILL` | kosong | Toggle skill: `premium-ui` menambahkan teks `~/.claude/skills/premium-ui` (SKILL.md + checklist + playbook) ke system prompt. Bisa juga per permintaan lewat body `/api/chat`: `skill`, `surface` (landing/dashboard/tables/forms/mobile/empty-states), `designDoc` (isi DESIGN.md). Folder skill bisa diganti dengan `MINI_PEN_SKILLS_DIR` |
| `MINI_PEN_FALLBACK` | `1` | Kalau model menolak permintaan, server otomatis mencoba model cadangan (fitur beta *server-side fallback*). Set `0` untuk mematikan |

## Menjalankan

```bash
npm run dev
```

Lalu buka **http://localhost:5178**. UI dibangun otomatis saat pertama jalan (dan saat kode `web/` berubah). Untuk mengembangkan UI dengan hot reload: `MINI_PEN_HMR=1 npm run dev`.

Tanpa API key dan tanpa login Claude Code, aplikasi tetap jalan dalam **mode mock**. Yang menjalankan perintah adalah skrip contoh (landing page roastery kopi), bukan Claude. Semua bagian lain tetap asli: sandbox, rollback, pengukuran layout, screenshot, kanvas live, dan export. Di mode mock, chip "Ganti warna aksen" dan "Buat lebih padat" juga berfungsi.

## Cara pakai

**Desain baru**
1. Tulis brief di panel kiri. Pilih gaya, atau biarkan "otomatis" supaya Claude memilih sendiri.
2. Klik **Kirim** (atau tekan ⌘/Ctrl + Enter). Progres langsung tampil: teks, kartu kode tiap langkah, masalah layout, dan screenshot verifikasi. Setiap perubahan Claude langsung muncul di kanvas, tanpa menunggu satu langkah selesai.
3. Untuk revisi, ketik saja instruksinya, misalnya "buat lebih padat", "ganti warna aksen jadi hijau", atau "hero terlalu ramai".

**Redesign**
1. Buka "Referensi untuk redesign", lalu unggah screenshot dan/atau isi URL. Klik **Tambah referensi**. Gambar referensi muncul di kanvas.
   - Kamu boleh menambahkan **referensi gaya**: centang "Referensi gaya", lalu masukkan URL situs yang kualitas visualnya ingin ditiru, misalnya `https://linear.app` atau `https://vercel.com`. Model hanya mengambil kualitasnya (tipografi, palet, densitas, garis tipis). Logo, copy, dan layout persisnya tidak disalin.
2. Tulis brief: tujuan, target pengguna, apa yang wajib dipertahankan, dan apa yang boleh diubah. Klik **Kirim**.
3. Claude menganalisis referensi, lalu membangun layar baru di sebelah kanannya.

Ada halaman lama untuk latihan di `http://localhost:5178/demo/halaman-lama.html`. Tempel URL itu sebagai referensi.

**Menonton AI bekerja**
- Dokumen, riwayat undo, dan riwayat chat disimpan di server (autosave atomik ke `projects/.autosave/`). Setiap tab browser yang terbuka ikut menerima perubahan secara live, termasuk run yang dimulai dari tab lain atau dari skrip.
- Kursor oranye berlabel **Claude** bergerak ke elemen yang sedang dibuat atau diubah. Kalau opsi **Ikuti AI** aktif, kamera ikut bergeser ke area kerja AI, kecuali saat kamu sedang menyeret sesuatu.
- Kamu tetap bisa mengedit selama Claude bekerja. Editmu masuk di antara langkah-langkah Claude dan tidak tertimpa. Kalau langkah Claude gagal, hanya perubahan Claude yang dibatalkan.
- Satu riwayat undo dipakai bersama: ⌘Z membatalkan langkah terakhir, baik milikmu maupun "AI: …".
- Kalau koneksi putus atau server restart, tab menyusul sendiri tanpa reload. Status koneksi tampil di kiri atas.

**Kanvas** (pintasan ala Figma, daftar lengkap ada di panel kanan saat tidak ada yang dipilih)
- Geser: spasi + seret, scroll/trackpad, atau tombol tengah mouse. Zoom: cubit, ⌘/Ctrl + scroll, ⇧1 paskan semua, ⇧2 paskan pilihan, ⇧0 100%.
- Klik memilih (⇧ klik menambah, ⌘ klik langsung ke layer terdalam), seret area kosong untuk memilih beberapa, klik ganda untuk masuk ke frame atau mengedit teks. Enter/⇧Enter pindah ke anak/induk.
- Seret untuk memindah (dengan smart guide, snapping tepi/tengah/jarak sama, label jarak), ⌥ seret menduplikat. 8 handle untuk mengubah ukuran (⇧ kunci rasio, ⌥ dari tengah), putar dari luar sudut. Panah menggeser 1px, ⇧ panah 10px. Tahan ⌥ sambil hover untuk mengukur jarak.
- ⌘C/⌘V/⌘D, Delete, ⌘G/⇧⌘G, ⌘]/⌘[, ⇧A auto layout, ⇧⌘H sembunyikan, ⇧⌘L kunci. Alat: V, F (frame), R (persegi), T (teks), H (tangan).
- Panel Layer: ganti nama (klik ganda), seret untuk mengubah urutan atau induk, mata dan gembok. Panel Properti: posisi, ukuran (tetap/peluk isi/isi induk), auto layout (arah, gap, padding, perataan, wrap), teks, tampilan.
- Untuk memindahkan layar, drag label namanya.

**Design engine (reference-first)**
Tab **Design engine** di panel kiri: tangkap 2–3 referensi (misalnya linear.app dan vercel.com), klik **Ekstrak spesifikasi** (skala tipe, spasi, token warna, radius, komponen yang diukur dari style yang dirender), lalu tulis brief dan klik **Generate dengan design engine**. Claude membangun dengan token dan aturan ketat. Setelah itu kritik otomatis (anti-slop, kontras, perataan, ritme spasi, kepatuhan spesifikasi) mengirim masalah yang tersisa kembali kepada Claude sampai lulus. Hasil kritik bisa diklik untuk memilih node yang bermasalah. Detail: `docs/design-engine.md`.

**Simpan dan export**
- **Simpan** menyimpan dokumen ke `projects/<nama>.json`. **Buka** memuat ulang dokumen itu.
- **HTML+Tailwind** dan **PNG** mengekspor layar yang sedang dipilih ke `projects/exports/`. Klik elemen mana saja di dalam layar itu dulu.

## Struktur

```
shared/doc.js       model dokumen + operasi (Insert/Update/Replace/Copy/Move/Delete, variabel, komponen)
shared/render.js    JSON → HTML/CSS flexbox, export HTML-CSS dan HTML-Tailwind
shared/presets.js   7 gaya bawaan (OKLCH)
server/executor.js  sandbox JS atomik (node:vm) + API untuk Claude
server/layout.js    Playwright: ukur bounds/clipping, screenshot node, tangkap URL, potong gambar referensi
server/prompt.js    system prompt: API, workflow, aturan selera desain
server/agent.js     loop Claude API (streaming, tool execute, adaptive thinking, prompt caching)
server/agent-claude-code.js  penyedia Claude Code: Claude Agent SDK + tool execute sebagai MCP in-process
server/mock.js      "model" skrip untuk mode tanpa API key
server/docstore.js  sumber kebenaran dokumen: transaksi, riwayat undo bersama user+AI, stream op berurutan, autosave atomik
server/index.js     Express + SSE berurutan (replay/resync) + UI hasil build dalam satu proses
server/design/      design engine: riset referensi, spesifikasi, aturan, kritik
shared/ops.js       op berbasis id yang bisa dibalik (set/insert/delete/move) + diff + History
shared/geom.js, snap.js, selection.js, commands.js   geometri, snapping, aturan seleksi Figma, perintah editor
web/engine/         canvas engine: docClient (sinkron), renderer DOM inkremental, overlay Canvas2D, interaksi, editor
web/components/     UI React (chat, design engine, kanvas, layer, properti)
projects/           dokumen .json, assets/ (referensi), exports/
```

## Tes

```bash
npm test                # unit test (vitest): ops, docstore, geometri, snapping, perintah editor, inferensi auto layout
npm run test:e2e        # Playwright: kanvas, panel, auto layout, sinkronisasi AI (putus koneksi, restart server), performa
npm run test:engine     # tes end-to-end tanpa API: mock agent, rollback, clipping, instance, export
npm run screenshot:app  # menjalankan UI asli di Chromium headless dan menyimpan screenshot ke docs/screenshots/
```

## Biaya dan kuota (mode Claude Code)

- Pemakaian dihitung ke kuota langganan Claude (paket Team/Pro/Max), bukan ditagih per token. Server tetap menampilkan **estimasi harga API** di chat setelah setiap run, supaya kamu tahu seberapa berat run itu.
- Hasil pengukuran nyata di Mac ini:
  - Section harga kecil (Sonnet 5.5, effort medium): 24 detik, sekitar $0,06.
  - Redesign halaman formasi CPNS desktop + mobile (Opus 5.5, effort high): 4,4 menit, 11 giliran, sekitar 31 ribu token output, sekitar $1,09.
  - Run dengan 3 referensi dan 2 putaran kritik (effort xhigh) lebih berat lagi. Lihat angkanya di chat.
- Untuk menghemat kuota: pakai `claude-sonnet-5-5` dan effort `medium` saat eksplorasi, lalu `claude-opus-5-5` dengan effort `high`/`xhigh` untuk versi final.
- Kalau kuota langganan habis, Claude Code akan berhenti dengan pesan batas pemakaian. Pesannya muncul di chat.

## Batasan yang diketahui

- Mode Claude Code tidak memakai tool bawaan apa pun: tidak ada Bash, file, atau web. Hanya tool `execute` milik Mini Pen yang diizinkan, dan pengaturan, hook, serta plugin Claude Code milik pengguna tidak dimuat. Riwayat percakapan diteruskan antar pesan lewat sesi SDK.
- Variabel/token berlaku untuk satu dokumen. Untuk membandingkan beberapa gaya di satu kanvas, minta model memakai prefix token berbeda (misalnya `bold.*`).
- Satu sesi lokal (satu dokumen aktif). Dokumen dan chat bertahan saat server restart; langkah AI yang terpotong restart tidak dilanjutkan otomatis.
- Sandbox memakai `node:vm`. Ini cukup untuk alat lokal, tapi **bukan** pengaman terhadap kode jahat. Loop tak berujung *setelah* `await` tidak bisa dihentikan, jadi restart server kalau macet.
- Riwayat percakapan tidak dipangkas. Sesi revisi yang sangat panjang dan berisi banyak screenshot akan makin mahal. Klik **Baru** untuk memulai sesi baru.
- Komponen versi sederhana: override hanya pada properti anak berdasarkan id/nama. Belum ada slot atau varian.
- Konversi Tailwind memakai nilai arbitrer (`w-[320px]`, `bg-[color:oklch(...)]`). Hasilnya rapi dan valid, tapi bukan kelas Tailwind "idiomatis".
- Tidak ada API gambar. Foto dibuat sebagai placeholder yang jujur (ikon + keterangan), atau memakai URL gambar dari halaman referensi. `picsum.photos` (gratis, tanpa key) hanya memberi foto acak yang tidak sesuai topik, jadi hanya dipakai untuk suasana. Font Google Fonts dan gambar eksternal butuh internet.
- Screenshot halaman yang sangat panjang dipotong (referensi maksimal sekitar 7000px, lalu dikirim ke Claude dalam 6 potongan).
