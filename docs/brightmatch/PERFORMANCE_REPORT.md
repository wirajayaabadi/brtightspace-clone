# Laporan Kinerja • BrightMatch M6.5

Status: pengukuran selesai pada lingkungan lokal • Bukti: RUN-20261223-09 • Terakhir diperbarui: 23 Desember 2026

Laporan ini menjawab M6.5 (Performance Optimization) dengan `NFR.csv` sebagai target. Setiap angka di bawah berasal dari pengukuran yang dijalankan, dan setiap perubahan kode dilakukan setelah pengukuran menunjukkan masalahnya. Target pada `NFR.csv` masih **usulan** Paket 4 (DEC-305) dan belum disahkan.

## 1. Ringkasan

| Target (`NFR.csv`) | Hasil terukur | Status |
|---|---|---|
| NFR-01: p95 pencarian dan filter ≤ 2 detik | p95 tertinggi 0,03 detik (halaman daftar lahan), 100 percobaan per jalur | Lulus pada lingkungan lokal |
| NFR-01: peta pertama dapat dipakai ≤ 5 detik | Peta jelajah p95 0,47 detik, peta analisis p95 0,54 detik, 100 percobaan di peramban | Lulus pada lingkungan lokal |
| NFR-02: matching satu format terhadap seluruh unit ≤ 60 detik pada p95 | 30 brief, 5.924 kandidat per brief: p50 0,44 detik, p95 0,55 detik, maksimum 0,85 detik | Lulus pada lingkungan lokal |
| NFR-02: status proses terlihat ≤ 2 detik | Matching berjalan di dalam permintaan, hasil tampil dalam 0,55 detik (p95). Tidak ada antrean, sehingga tidak ada status "sedang diproses" untuk diukur | Lulus dengan catatan (TD-51) |

Tiga masalah ditemukan oleh pengukuran dan diperbaiki:

1. Seluruh kamus dua bahasa ikut terkirim pada setiap halaman workspace (273 kB dari 357 kB halaman gerai). Sekarang hanya 836 dari 4.103 kunci yang dikirim ke peramban.
2. Dashboard dealer menjalankan satu pemindaian tabel tarif untuk setiap unit. Pada 500 kontrak: p50 421 ms menjadi 31 ms.
3. Daftar gerai, kontrak, isu dan pipeline dikirim utuh. Pada 500 kontrak halaman gerai 4,1 MB (p50 258 ms) menjadi 0,56 MB (p50 42 ms) dengan 50 baris per halaman.

Yang **tidak** dibuktikan laporan ini: kinerja pada database cloud (latensi sekitar 93 ms per kueri, TD-64), kinerja lewat jaringan nyata, dan beban di atas 20 pengguna serentak.

## 2. Lingkungan dan cara ukur

| Hal | Nilai |
|---|---|
| Mesin | Apple M1, 8 inti, 8 GB, memakai baterai |
| Jaringan | loopback: klien dan server pada mesin yang sama |
| Aplikasi | build produksi (`next build`, `next start`), Node 24.4.1, satu proses |
| Database | PostgreSQL 17 lokal, tanpa PostGIS (mesin spasial pengganti, TD-50) |
| Data jaringan (`brightspace_perf`) | salinan database pengembangan lokal: 6.630 SPBU, 33.995 unit, 1.251.432 tempat, 300.924 sel penduduk, 6.594 profil lokasi |
| Data transaksi (`brightspace_test` + volume) | 500 peluang, 500 kontrak, 333 gerai, 750 peristiwa ekonomi, 11.234 notifikasi, 14.765 baris audit, dibuat lewat use case yang sama dengan aplikasi |
| Cara ukur HTTP | 100 permintaan berurutan per jalur setelah login, waktu sampai seluruh jawaban diterima. p50, p95, maksimum dan percobaan pertama dicatat terpisah |
| Cara ukur peramban | Chrome headless 1366 × 768, cache dimatikan, 100 pemuatan per halaman, waktu sampai halaman dapat dipakai (peta dan penanda tampil, atau angka dashboard tampil). Ubin peta dari internet tidak ditunggu |

Skrip: `scripts/perf/prepare.mjs`, `build.mjs`, `m6.mjs` (bagian `http`, `m6`, `matching`, `load`), `m6-browser.mjs`, `volume.mjs`. Hasil mentah tersimpan di `var/perf/*.json` (tidak masuk repository). Semua skrip menolak berjalan pada database selain `brightspace_perf` dan `brightspace_test` di mesin ini.

Catatan pengukuran: laptop sempat tidur di tengah satu putaran, sehingga tiga permintaan tercatat sekitar 500 detik. Putaran itu diulang dengan mesin dijaga tetap bangun. Angka di bawah berasal dari putaran ulang.

## 3. NFR-01: pencarian, filter dan peta

Data jaringan penuh, 100 percobaan per jalur, setelah perbaikan. Kolom "sebelum" adalah p95 sebelum kamus dipangkas.

| Jalur | p50 (ms) | p95 (ms) | Maks (ms) | Pertama (ms) | p95 sebelum | Ukuran |
|---|---|---|---|---|---|---|
| API katalog unit: kota, status, luas, sewa | 4,1 | 7,8 | 588,5 | 588,5 | 5,0 | 4 kB |
| Halaman daftar lahan: kata kunci, luas, harga, status | 21,0 | 28,6 | 37,5 | 32,8 | 40,1 | 202 kB (421 kB) |
| Halaman daftar SPBU: kata kunci | 14,1 | 19,1 | 19,8 | 19,0 | 33,8 | 198 kB (417 kB) |
| Peta jelajah lahan: data satu pandangan | 5,0 | 11,2 | 18,7 | 18,7 | 11,0 | 101 kB |
| Peta jelajah lahan: halaman | 24,5 | 32,6 | 41,5 | 39,4 | 45,1 | 302 kB (521 kB) |
| API cari SPBU menurut nomor | 3,7 | 5,0 | 12,6 | 12,6 | 5,2 | 0,5 kB |
| API peta analisis: titik SPBU (Jakarta zoom 12, Jawa zoom 8, nasional zoom 5) | 4,7 | 6,4 | 171,5 | 171,5 | 7,1 | 125 kB |
| API peta analisis: lapisan peluang, penduduk, kepadatan tempat | 15,5 | 117,0 | 1.138,8 | 6,4 | 148,8 | 161 kB |
| Halaman peta analisis (kerangka) | 11,7 | 18,7 | 47,3 | 47,3 | 33,8 | 131 kB (350 kB) |

Di peramban (100 pemuatan, cache mati):

| Halaman | p50 (ms) | p95 (ms) | Maks (ms) | Tidak dapat dipakai dalam 10 detik |
|---|---|---|---|---|
| Peta jelajah lahan (`/map/lahan`), publik | 435 | 468 | 550 | 0 |
| Peta analisis (`/dashboard/geo`), setelah login | 193 | 540 | 908 | 0 |
| Dashboard NFR Manager lengkap dengan angka | 350 | 373 | 718 | 0 |

Tidak ada galat konsol selama 300 pemuatan.

Dua hal yang perlu dibaca bersama angka ini:

- **Permintaan pertama setelah server menyala** memuat katalog ke memori: 0,59 detik (1,35 detik sebelum perbaikan pada putaran pertama). Sesudah itu katalog dibaca dari memori sampai ada perubahan (TD-40, TD-58).
- **Lapisan kepadatan tempat** pada pandangan nasional pernah memakan 1,14 detik pada panggilan dingin. Itu masih di bawah target, tetapi merupakan jalur paling lambat pada peta dan bergantung pada tata letak tabel tempat (TD-65).

## 4. NFR-02: matching

Tiga puluh format baru dengan brief terkonfirmasi, satu evaluasi resmi per brief lewat HTTP, terhadap seluruh jaringan.

| Ukuran | Nilai |
|---|---|
| Kandidat per brief | 5.924 unit |
| Waktu evaluasi | p50 437 ms, p95 546 ms, maksimum 853 ms (evaluasi pertama) |
| Halaman pertama hasil (20 baris) | p50 36 ms, p95 44 ms |
| Waktu antre | 0: evaluasi berjalan di dalam permintaan |
| Kandidat yang dilewati | tidak ada: setiap kandidat mendapat status dan alasannya |

Karena evaluasi selesai di bawah satu detik, worker dan antrean tidak dibangun. Bila parameter atau jumlah unit berubah banyak, pengukuran ini perlu diulang sebelum keputusan itu dipertahankan (TD-51).

## 5. Dashboard, laporan dan daftar M6

### 5.1 Data jaringan penuh, belum ada transaksi

| Jalur | p50 (ms) | p95 (ms) | Ukuran sesudah (sebelum) |
|---|---|---|---|
| Dashboard NFR Manager | 155,7 | 208,2 | 192 kB (411 kB) |
| Dashboard NFR Officer | 20,7 | 26,2 | 164 kB (383 kB) |
| Dashboard Dealer | 18,4 | 23,9 | 163 kB (382 kB) |
| Dashboard Tenant | 17,9 | 22,3 | 170 kB (389 kB) |
| Laporan portofolio (API), nasional | 127,6 | 145,0 | 0,3 kB |
| Laporan portofolio (API), satu kota | 16,0 | 24,8 | 0,2 kB |
| Halaman laporan nasional | 227,5 | 273,8 | 1.234 kB (1.453 kB) |
| Halaman laporan, satu kota | 171,0 | 206,7 | 333 kB (552 kB) |
| Halaman gerai, kontrak, pipeline | 11 sampai 12 | 16 sampai 17 | 129 sampai 137 kB (348 sampai 356 kB) |
| Halaman kualitas data | 50,8 | 64,2 | 228 kB (447 kB) |

Laporan pipeline pada database tanpa transaksi menjawab 422 `history_unavailable`. Itu perilaku yang diminta (AC-090): tidak ada angka nol yang dikarang.

### 5.2 Volume 500 kontrak

| Jalur | Sebelum: p50 / p95 (ms) | Sesudah: p50 / p95 (ms) | Ukuran sebelum → sesudah |
|---|---|---|---|
| Dashboard Dealer | 420,8 / 457,4 | 30,5 / 36,2 | 164 kB |
| Halaman gerai dan kontrak, Officer | 257,8 / 330,1 | 42,4 / 53,5 | 4.124 → 559 kB |
| Halaman gerai dan kontrak, Tenant | 260,9 / 338,1 | 42,1 / 53,0 | 4.122 → 557 kB |
| Halaman kontrak | 59,0 / 103,7 | 23,7 / 32,7 | 785 → 295 kB |
| Halaman pipeline | 110,3 / 131,6 | 75,8 / 83,6 | 1.939 → 1.341 kB |
| Dashboard NFR Manager | 175,9 / 253,6 | 162,9 / 183,4 | 193 kB |
| Dashboard NFR Officer | 24,7 / 31,5 | 23,6 / 27,4 | 165 kB |
| Dashboard Tenant | 25,2 / 30,8 | 24,0 / 32,3 | 170 kB |
| Laporan portofolio (API), nasional | 116,2 / 135,9 | 111,7 / 130,5 | 0,3 kB |
| Laporan pipeline (API), 90 hari | 13,0 / 14,8 | 12,3 / 13,0 | 0,1 kB |
| Halaman laporan nasional | 301,8 / 598,4 | 274,8 / 363,3 | 2.180 kB |
| Halaman satu kontrak dengan pemantauan dan ekonomi | 19,8 / 33,0 | 19,6 / 24,0 | 203 kB |
| Halaman satu gerai | 15,1 / 20,3 | 15,0 / 18,9 | 163 kB |

Halaman pipeline tetap 1,3 MB karena papan Kanban menampilkan 200 peluang yang dimuat. Halaman laporan nasional 2,2 MB mentah karena rincian 438 kota dan rincian per saluran dikirim utuh (lihat 7.4).

## 6. Beban serentak dan memori

Dua puluh klien serentak pada data jaringan penuh, satu proses server.

| Jalur | Permintaan | p50 (ms) | p95 (ms) | Permintaan per detik | Memori proses |
|---|---|---|---|---|---|
| API katalog unit | 20 × 25 | 47,6 | 131,3 | 152 | 183 → 352 MB |
| Dashboard NFR Manager | 20 × 10 | 1.652 | 1.874 | 12 | 352 → 727 MB |
| Laporan portofolio nasional | 20 × 5 | 1.438 | 1.460 | 14 | 727 → 748 MB |

Memori: 164 MB saat mulai, 748 MB pada akhir beban, 177 MB setelah 30 detik tanpa permintaan. Tidak ada jawaban selain 200.

Cara membaca:

- Satu pengguna membuka dashboard Manager dalam 0,2 detik. Dua puluh pengguna yang membukanya pada saat yang sama masing-masing menunggu sekitar 1,7 detik, karena laporan nasional dihitung ulang untuk setiap permintaan dan perhitungannya memakai satu inti.
- Putaran ini dimulai dengan server yang baru menyala. Permintaan pertama pada API katalog (2,07 detik) adalah pemuatan katalog yang ditunggu 20 klien sekaligus. Pada putaran sebelumnya dengan server hangat p95 jalur yang sama 80 ms dan 313 permintaan per detik.
- Memori naik selama beban dan kembali turun. Tidak terlihat kebocoran pada pengujian sepanjang ini. Pengujian berjam-jam belum dilakukan.

## 7. Evaluasi per aspek M6.5

| Aspek | Temuan dari pengukuran | Tindakan |
|---|---|---|
| Database query performance | Laporan portofolio nasional: SQL 77 ms (92 ms termasuk pengiriman 34 ribu baris), klasifikasi 7,8 ms, pengelompokan 7,6 ms. Dashboard dealer: 365 ms untuk 503 unit karena subkueri tarif memindai tabel per unit. | Kueri tarif memakai kondisi yang cocok dengan indeks parsial `tariff_current_idx`. Pengelompokan laporan menambah di tempat (7,6 → 0,8 ms). |
| Spatial query performance | Titik peta p95 6,4 ms. Lapisan analisis p95 117 ms, maksimum 1,14 detik saat dingin. Mesin spasial pengganti (TD-50). | Tidak diubah: di bawah target. Dicatat sebagai jalur paling lambat. |
| Index utilization | Rencana kueri laporan memakai index scan pada `unit_cell` dan `occupancy`. Indeks parsial notifikasi belum-dibaca diuji dalam transaksi yang dibatalkan: 0,84 ms tanpa indeks, 0,91 ms dengan indeks pada 11 ribu baris. | Indeks notifikasi **tidak** ditambahkan. Tidak ada migrasi baru untuk kinerja. Ditinjau lagi bila notifikasi melewati ratusan ribu baris (TD-95). |
| Pagination | Pada 500 kontrak halaman gerai 4,1 MB, halaman kontrak 0,8 MB. Halaman pipeline memotong diam-diam pada 200 peluang. | 50 baris per halaman pada gerai, kontrak, isu, riwayat dan daftar pipeline. Pipeline memberi tahu bila ada peluang yang tidak dimuat. Pembagian halaman masih di memori (TD-93). |
| Map rendering | Peta jelajah dapat dipakai dalam 0,47 detik (p95), peta analisis 0,54 detik. Data peta diminta per pandangan dan dikelompokkan pada zoom rendah. | Tidak diubah. |
| Unnecessary data fetching | Kamus penuh (lebih dari 4.100 kunci, 255 kB) dikirim pada setiap halaman workspace: 77 sampai 93% dari isi halaman. | Hanya keluarga kunci yang dipakai komponen klien dikirim (836 kunci, 49 kB). Uji unit menjaga agar komponen klien tidak memakai kunci di luar daftar itu. |
| Background processing | Matching 0,55 detik (p95) di dalam permintaan. Pengingat kontrak dan penahanan yang berakhir dijalankan orang. | Tidak dibangun worker. Penjadwal tetap utang (TD-45, TD-51). |
| Cache invalidation | Katalog publik: versi diperiksa per permintaan, satu pemuatan untuk permintaan bersamaan, versi dinaikkan trigger pada perubahan tabel katalog. Laporan dan dashboard: tanpa cache. | Cache laporan **tidak** ditambahkan: versi katalog tidak berubah saat occupancy, sel unit atau kontrak berubah, sehingga cache akan menampilkan angka lama setelah pengguna menyimpan perubahan. Dicatat sebagai utang dengan syaratnya (TD-90). |
| Loading state | Dashboard memakai kerangka halaman (`loading.tsx`) dan `Suspense` untuk angka per peran. Pada pengukuran peramban angka tampil dalam 0,37 detik (p95). | Tidak diubah. |
| Memory usage | 164 MB diam, 748 MB pada puncak beban 20 klien, 177 MB setelah diam. Katalog di memori sekitar 34 ribu unit. | Tidak diubah. Batas memori pada lingkungan pilot perlu ≥ 1 GB bila laporan nasional dibuka bersamaan. |
| Large dataset handling | 1,25 juta tempat, 0,3 juta sel penduduk, 34 ribu unit, 500 kontrak, 11 ribu notifikasi. Tiga belas migrasi (0012 sampai 0024) berjalan bersih pada salinan data pengembangan. | Daftar panjang dibagi halaman. Rincian laporan sengaja utuh. |

### 7.4 Yang sengaja tidak dioptimalkan

- **Rincian laporan per kota** (438 baris, sekitar 1,1 MB mentah, sekitar 80 kB setelah kompresi) tidak dibagi halaman. Definisi G07 meminta setiap tingkat dapat dijumlahkan ke angka di atasnya; membagi halaman akan menyembunyikan sebagian penjumlah.
- **Cache laporan nasional** tidak dibuat (lihat tabel). Tanpa sinyal perubahan yang benar, cache menukar kecepatan dengan angka yang salah.
- **Header `X-Powered-By`** dan ukuran beranda publik (TD-22, TD-23) tidak disentuh pada milestone ini.

## 8. Keterbatasan pengukuran

- Semua angka diukur pada satu laptop dengan klien dan server di mesin yang sama. Jaringan nyata dan TLS tidak termasuk.
- Database lokal. Pada database cloud setiap kueri menambah sekitar 93 ms (RUN-20261222-06), sehingga halaman dengan beberapa kueri berurutan dapat beberapa kali lebih lambat. Pengukuran pada database cloud **belum dilakukan** karena database itu dipakai bersama untuk uji coba mentor (TD-64, TD-75).
- Data transaksi 500 kontrak adalah data sintetis. Bentuk data nyata (banyak kontrak per SPBU, riwayat panjang) bisa berbeda.
- Dua puluh klien bukan uji kapasitas. Tidak ada uji ketahanan berjam-jam.
- Target mutu masih usulan dan belum disahkan.

## 9. Mengulang pengukuran

```
createdb -h "$PWD/var/pg/run" -p 55432 -U postgres -T brightspace_dev brightspace_perf
node --env-file=.env.local scripts/perf/prepare.mjs
node --env-file=.env.local scripts/perf/build.mjs
node --env-file=.env.local scripts/perf/m6.mjs http m6 matching load
node --env-file=.env.local scripts/perf/m6-browser.mjs 100
node --env-file=.env.local scripts/perf/volume.mjs 500
PERF_DB=test node --env-file=.env.local scripts/perf/m6.mjs m6
```

Jaga agar mesin tidak tidur selama pengukuran. `brightspace_perf` adalah salinan sekali pakai dan boleh dihapus dengan `dropdb`.

## Riwayat dokumen

| Tanggal | Perubahan |
|---|---|
| 2026-12-23 | Dibuat pada M6.5 (RUN-20261223-09). |
