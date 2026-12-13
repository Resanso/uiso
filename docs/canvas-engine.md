# Canvas engine dan sinkronisasi AI

## Arsitektur

```
           ┌──────────── server ────────────┐            ┌──────────────── browser ────────────────┐
 Claude ──▶│ executor (sandbox)             │            │ DocClient   confirmed + pending + preview│
           │   └─ yield di tiap await ──┐   │  SSE ops   │   ├─ outbox berurutan + retry            │
 user  ───▶│ DocStore (satu sumber)     ▼   │──seq/ver──▶│   ├─ deteksi gap → resync /api/state     │
  /api/tx  │   transaksi, History, queue    │            │   └─ rebase edit lokal di atas op AI     │
           │   autosave atomik + arsip      │            │ Editor ─ Renderer (DOM per id, memo)     │
           └────────────────────────────────┘            │        ─ Overlay (Canvas2D: seleksi,     │
                                                         │          guides, marquee, kursor AI)     │
                                                         │        ─ Interaction (state machine)     │
                                                         └──────────────────────────────────────────┘
```

- **Satu dokumen, satu riwayat.** Semua perubahan, dari user, panel, atau Claude, menjadi op berbasis id yang bisa dibalik (`shared/ops.js`). DocStore menerapkannya secara atomik, menaikkan `docVersion`, dan menyimpan riwayat undo/redo bersama. Satu langkah Claude menjadi satu entri "AI: judul".
- **Streaming.** Snippet Claude memegang dokumen secara eksklusif, tapi di setiap pemanggilan yang ditunggu (`Get`, pengukuran, `TakeScreenshot`, `Export`) perubahannya langsung dikirim sebagai op sementara, lalu edit user yang mengantre dimasukkan. Jadi kanvas berubah selama langkah berjalan, dan user tidak pernah diblokir.
- **Stream berurutan.** Setiap event SSE punya id `serverId:seq` dan disimpan di ring buffer. Saat tersambung ulang, klien mengirim `Last-Event-ID`; server memutar ulang event yang terlewat, atau meminta resync kalau ada gap atau server sudah berganti. Klien juga memeriksa `docVersion` di setiap op. Resync berarti mengambil `/api/state`, bukan me-reload halaman.
- **Tidak ada desain yang hilang.** Autosave memakai file sementara + fsync + rename, dengan arsip 30 versi terakhir. Dokumen kosong tidak pernah menimpa autosave yang berisi; versi lama diarsipkan dulu. Server memulihkan dokumen, riwayat undo, txId yang sudah diterapkan, dan chat saat start. Autosave yang rusak dipindahkan, bukan dihapus.
- **Rendering.** Renderer DOM inkremental per id: node yang tidak berubah adalah objek yang sama (structural sharing), jadi subtree-nya dilewati. Seleksi, handle, guides, marquee, grid piksel, dan kursor AI digambar di satu canvas overlay. Input tidak menyentuh DOM desain; ia hanya membaca geometri dan mengirim op preview/commit.

## Bug yang direproduksi sebelum perubahan, dan penyebabnya

Diuji dengan skrip Playwright terhadap salinan kode lama (`scratchpad/repro`), memakai dokumen proyek v4.

| # | Gejala | Penyebab |
|---|--------|----------|
| 1 | Perubahan Claude tidak realtime: server sudah 11 node, kanvas masih 1 node, sampai satu langkah (termasuk pengukuran dan screenshot) selesai. | Executor bekerja pada salinan dokumen dan baru mengirim **seluruh dokumen** di akhir langkah (`emit({type:'doc'})`). Tidak ada titik flush di tengah langkah. |
| 2 | Server restart → desain hilang (22 → 0 node). Tab yang masih terbuka ikut kosong, dan aksi berikutnya menimpa dokumen dengan versi kosong. | Dokumen hanya ada di memori server, tanpa autosave. Setelah restart server mengirim dokumen kosong, klien menerimanya mentah-mentah, lalu edit berikutnya mengirim dokumen penuh (kosong) kembali. |
| 3 | Edit user saat Claude bekerja hilang kalau langkah Claude gagal. | Rollback memakai snapshot seluruh dokumen (`state.doc = backup`), jadi semua yang terjadi sejak awal langkah ikut dibatalkan, termasuk edit user. Endpoint edit tidak diblokir saat AI sibuk. |
| 4 | Langkah paralel tidak aman (dalam urutan yang diuji, frame A kebetulan selamat). | Dua langkah bisa berjalan bersamaan pada dokumen yang sama, masing-masing dengan snapshot rollback sendiri. |
| 5 | Instance Mini Pen kedua membuat halaman reload terus-menerus. | Vite HMR selalu memakai port websocket 24678. Kalau port itu dipakai proses lain, klien Vite gagal tersambung dan me-reload halaman berulang. Hal yang sama membuat tab reload setiap server restart. |
| 6 | Event terlewat tidak pernah disusul; setiap langkah mengirim dokumen penuh (252 KB untuk v4). | SSE tanpa nomor urut, tanpa replay, tanpa resync. Klien tidak bisa tahu ada event yang hilang saat koneksi putus. |
| 7 | (ditemukan saat e2e) Klik tepat setelah hapus/undo bisa memilih elemen yang sudah tidak ada. | Render dijadwalkan di frame berikutnya, sedangkan hit-test memakai DOM, jadi DOM yang dibaca masih versi lama. Sekarang render di-flush sebelum hit-test. |
| 8 | (ditemukan saat e2e) Chat tidak tersimpan selama Claude streaming, jadi setelah crash tidak ada catatan run terputus. | Penyimpanan chat memakai debounce 1 detik yang terus di-reset oleh setiap event. Sekarang di-throttle, dan pesan user disimpan seketika. |

Performa pan/zoom pada dokumen v4 di kode lama sudah cukup baik (median 17/22 ms per frame), jadi tidak termasuk bug.

## Tes

- `npm test` menjalankan 68 unit test: ops/diff/History, DocStore (antrian, snippet gagal, autosave, pemulihan), geometri dan resize berputar, snapping, aturan seleksi, dan perintah editor.
- `npm run test:e2e` menjalankan 23 tes Playwright. Setiap file menyalakan server sendiri dengan folder proyek sementara dan mode mock.
  - `canvas.spec.js`: klik/shift/marquee, seret + snapping + undo/redo, resize (⇧, ⌥), pan/zoom, edit teks, nudge/duplikat/hapus/grup/urutan, salin-tempel.
  - `panels.spec.js`: layer (ganti nama, sembunyi, kunci, seret urutan), properti, auto layout (⇧A, arah, gap, padding, peluk/isi, perataan, hapus), seret urut di auto layout, alat R/F/T, rotasi.
  - `sync.spec.js`: sesi AI berskrip. Op tampil sebelum langkah selesai dan kursor AI terlihat; burst 300 op; koneksi diputus 5× saat run; server di-kill di tengah run; restart normal; user menyeret dan mengganti nama saat AI bekerja; langkah AI gagal hanya membatalkan edit AI; dua tab. Setiap tes diakhiri `expectInSync()`: DOM kanvas = dokumen klien = dokumen server = autosave di disk, dan halaman tidak pernah reload.
  - `perf.spec.js`: 744 node; pan, zoom, dan seret dengan snapping diukur per frame (median 16,7 ms, 0% frame > 25 ms).
- Hook uji hanya aktif dengan `MINI_PEN_TEST_HOOKS=1`: perintah `/skrip [...]` di mode mock dan `Pause(ms)` di sandbox.
