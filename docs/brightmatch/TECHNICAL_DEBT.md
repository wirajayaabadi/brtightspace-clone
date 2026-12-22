# Technical Debt • Brightspace / BrightMatch

Terakhir diperbarui: 22 Desember 2026 (setelah M1)

Daftar ini memuat utang teknis dan keterbatasan yang diketahui pada baseline `brightspace-v2`, sebelum pekerjaan BrightMatch dimulai. Semua butir ditemukan lewat inspeksi dan baseline 22 Desember 2026 (RUN-20261222-01 dan RUN-20261222-02). Butir baru ditambahkan di bawah dengan nomor berikutnya. Butir yang selesai tidak dihapus, statusnya diubah menjadi Selesai dengan tanggal dan bukti.

Dampak: Tinggi berarti menghalangi milestone atau menyangkut keamanan dan integritas data. Sedang berarti menambah biaya atau risiko regresi. Rendah berarti kerapian.

| ID | Utang atau keterbatasan | Dampak | Rencana penyelesaian | Target | Status |
|---|---|---|---|---|---|
| TD-01 | Folder proyek bukan repository git. Tidak ada riwayat, diff atau rollback. | Tinggi | Inisialisasi repository lokal setelah diizinkan (G18). **M1:** repository git lokal tanpa remote (DEC-343). | M1-0 | Selesai (M1) |
| TD-02 | Akun dan sesi disimpan di berkas JSON. Penulisan tidak atomik, tanpa transaksi dan rawan balapan saat dua proses menulis. | Tinggi | Pindah ke database transaksional (DEC-330). **M1:** akun dan sesi di PostgreSQL dengan transaksi (DEC-338, DEC-342). | M1-1 | Selesai (M1) |
| TD-03 | Rem percobaan login disimpan di memori proses. Hilang saat restart dan tidak berlaku lintas proses. | Sedang | Simpan di database bersama percobaan link sekali pakai. **M1:** rem login di tabel `login_throttle`. | M1-4 | Selesai (M1) |
| TD-04 | Seluruh data (sekitar 18 MB JSON) dimuat ke memori saat proses mulai. Pencarian dan filter berjalan linear di memori. | Sedang | Pindah ke database dengan indeks. Halaman lama membaca lewat adapter berbentuk sama. | M2-1 | Terbuka |
| TD-05 | Kode existing memakai penamaan Indonesia, kode baru English (DEC-327). Dua konvensi berdampingan. | Rendah | Sesuaikan nama saat sebuah modul dipindahkan. Tidak ada penggantian massal. | Bertahap | Terbuka |
| TD-06 | Teks UI tertanam di komponen dalam satu bahasa. | Sedang | Katalog terjemahan id dan en. Halaman existing dipindahkan saat disentuh. **M1:** katalog id dan en (508 kunci) untuk workspace, autentikasi, onboarding, navbar, email dan pesan error. Isi halaman marketplace existing belum diterjemahkan, lihat TD-28. | M1-7 | Sebagian (M1) |
| TD-07 | Formulir Kontak SPBU hanya memvalidasi. Tidak ada pesan yang tersimpan. | Sedang | Hubungkan ke thread inbox. Tampilkan berhasil hanya setelah pesan tersimpan. | M4-5 | Terbuka |
| TD-08 | Best Use memakai jenis usaha yang ditebak dari nama outlet dengan aturan regex. Angkanya hitungan replika, bukan angka Pertamina. | Sedang | Simpan sebagai benchmark legacy berlabel, terpisah dari indikator demand dan supply baru. | M3-3 | Terbuka |
| TD-09 | Suite browser berupa satu skrip berurutan yang berbagi state, menulis sesi ke data, dan tidak punya reset fixture. Tidak ada CI. | Sedang | Pecah per alur, tambah reset fixture dan sesi per aktor. **M1:** suite berjalan pada instans uji dengan database yang diisi ulang tiap eksekusi (DEC-349). Skenario masih satu skrip berurutan. CI belum ada. | M1-0 | Sebagian (M1) |
| TD-10 | Tidak ada integration test, contract test atau database uji. | Tinggi | Kerangka test per lapisan sesuai IMPLEMENTATION_PLAN.md bagian 6. **M1:** integration test (`npm run test:integration`), contract test (`npm run test:api`) dan database uji tersedia. | M1-0 | Selesai (M1) |
| TD-11 | Model role hanya tiga. Akun `spbu` terikat ke SPBU lewat `spbuId` tanpa bukti kewenangan. | Tinggi | Lima role dan mandat lewat claim (DEC-328). Ikatan lama tidak dimigrasikan menjadi mandat. **M1:** lima role, policy terpusat, mandat hanya lewat claim. | M1-2, M1-6 | Selesai (M1) |
| TD-12 | Mutasi tidak memakai token CSRF eksplisit, idempotency key atau pemeriksaan versi. Perlindungan bergantung pada pemeriksaan origin Server Actions. | Tinggi | Terapkan sesuai Paket 3 bagian 21 pada mutasi API dan aksi kritis. **M1:** CSRF, Idempotency-Key dan If-Match pada operasi API M1 (DEC-348). Server Actions tetap memakai pemeriksaan origin bawaan dan belum memeriksa versi, lihat TD-33. | M1-2, lalu per slice | Sebagian (M1) |
| TD-13 | Tidak ada berkas environment. Port, lama sesi dan batas lain tertulis di kode. | Rendah | Pindahkan konfigurasi ke environment variable dengan validasi saat start. **M1:** konfigurasi dibaca dari environment dan divalidasi saat pertama dipakai (`src/shared/config.ts`, `.env.example`). | M1-0 | Selesai (M1) |
| TD-14 | `Archive.zip` (18 MB) di akar proyek memuat akun, sesi dan berkas password replika, dan tidak dikecualikan oleh `.gitignore`. | Tinggi | Tambahkan pengecualian sebelum `git init`. Keputusan menghapus arsip ada pada pengguna (G15). **M1:** `*.zip` dikecualikan dari git. Arsip masih ada di disk, keputusan menghapusnya tetap pada pengguna (G15). | M1-0 | Sebagian (M1) |
| TD-15 | Proyek memakai Next.js 16.5.3 dengan Cache Components dan Partial Prefetching. Aturannya berbeda dari versi sebelumnya dan mudah dilanggar. | Sedang | Baca panduan terpasang sebelum tiap slice. Jalankan build produksi pada setiap regresi. | Berkelanjutan | Terbuka |
| TD-16 | Potret data memuat 4 baris kembar, 750 pasangan SPBU dan kode berulang, 11.664 baris tanpa harga, 6.221 tanpa daya listrik ditambah 4.534 bernilai 0, 912 baris berluas 0, 32 SPBU tanpa koordinat lengkap dan 3 berkoordinat salah. Rincian di DATA_ASSESSMENT.md. | Sedang | Impor sebagai source batch dengan karantina dan crosswalk. Nilai kosong tetap kosong. Perlakuan nilai 0 mengikuti keputusan G19. | M2-1 | Terbuka |
| TD-17 | `PetaJelajah.tsx` (499 baris) menyimpan state peta secara imperatif dalam satu komponen. | Sedang | Pisahkan logika peta dari tampilan sebelum menambah pilih-banyak dan layer. | M3-1 | Terbuka |
| TD-18 | Peta memakai tile publik OpenStreetMap. Ketersediaan dan kebijakan pemakaiannya di luar kendali proyek. | Sedang | Tetapkan penyedia tile untuk demo dan pilot. Ukur terhadap NFR-01. | M3-1, M6-5 | Terbuka |
| TD-19 | `@types/node` versi 20 sementara runtime Node 24. Unit test bergantung pada type stripping bawaan Node. | Rendah | Samakan versi tipe dan nyatakan versi Node minimum di `package.json`. | M1-0 | Terbuka |
| TD-20 | Harness browser memakai port tetap 9335 dan tidak mematikan Chrome bila gagal. Proses sisa membuat eksekusi berikutnya gagal dengan "Chrome tidak siap". | Sedang | Port dinamis dan pembersihan proses pada semua jalur keluar. **M1:** port debugging dinamis dan Chrome dihentikan pada semua jalur keluar. | M1-0 | Selesai (M1) |
| TD-21 | Detail SPBU atau lahan dengan `id` tidak dikenal menampilkan "tidak ditemukan" dengan HTTP 200. | Rendah | Tinjau cara mengembalikan 404 di bawah Partial Prerender menurut panduan Next.js terpasang. | M2-1 | Terbuka |
| TD-22 | HTML beranda 525 KB karena data kartu dan carousel ikut terkirim. | Rendah | Ukur terhadap NFR-01, kurangi muatan bila perlu. | M6-5 | Terbuka |
| TD-23 | Header `X-Powered-By: Next.js` masih dikirim. | Rendah | Matikan lewat konfigurasi saat hardening. | M6-5 | Terbuka |
| TD-24 | Foto (93.182 berkas, 7,4 GB) dan sumber pembangun data berada di folder induk di luar repository (`../out`). | Sedang | Tetapkan lokasi file lewat environment variable dan putuskan penyimpanan untuk pilot (G20). | M4, sebelum pilot | Terbuka |
| TD-25 | Filter dan urutan harga membandingkan tarif bulanan dan tahunan tanpa normalisasi. Luas bernilai 0 diperlakukan sebagai angka nyata. | Sedang | Normalisasi tarif per periode dan perlakuan nilai 0 sesuai G19 pada adapter database. | M2-2 | Terbuka |
| TD-26 | Tidak ada linter, formatter, kolom `engines` atau `.nvmrc`. | Rendah | Nyatakan versi Node minimum. Linter ditambahkan hanya bila disepakati. **M1:** `engines` menyatakan Node 24 ke atas. Linter belum ditambahkan. | M1-0 | Sebagian (M1) |
| TD-27 | SQL ditulis langsung di use case lapisan application modul platform. Belum ada lapisan repository. | Rendah | Pisahkan akses data saat modul kedua memakai tabel yang sama atau saat query mulai berulang. | M2-1 | Terbuka |
| TD-28 | Isi halaman marketplace existing (beranda, daftar, detail, mitra, about, peta) masih berbahasa Indonesia saja. Yang sudah mengikuti bahasa baru menu navbar, modal login dan harga sewa di detail lahan. | Sedang | Pindahkan teks per halaman saat halaman itu disentuh pada M2 dan M3. | M2, M3 | Terbuka |
| TD-29 | Seluruh kamus (508 kunci per bahasa) dikirim ke browser untuk komponen klien. | Rendah | Kirim hanya namespace yang dipakai halaman bila ukuran mulai terukur mengganggu NFR-01. | M6-5 | Terbuka |
| TD-30 | Berkas akun lama (`data/akun.json`, `data/sesi.json`, dua berkas password) masih ada di disk walau tidak dibaca aplikasi. | Sedang | Hapus setelah pengguna mengizinkan (bersama G15). | Menunggu izin | Terbuka |
| TD-31 | Pengiriman formulir sebelum hidrasi selesai (tanpa JavaScript) belum diverifikasi. Uji browser menunggu hidrasi sebelum mengirim formulir claim SPBU. | Rendah | Uji jalur progressive enhancement Server Actions dan perbaiki bila state formulir hilang. | M2 | Terbuka |
| TD-32 | Batas minimal panjang password (10) tertulis dua kali: di domain dan sebagai konstanta pada formulir klien (`AuthForms.tsx`). | Rendah | Kirim nilainya dari server ke formulir. | M2 | Terbuka |
| TD-33 | Server Actions workspace belum memakai pemeriksaan versi (optimistic lock). Dua reviewer yang memutuskan objek yang sama dilindungi pemeriksaan status di dalam transaksi, bukan nomor versi. | Sedang | Kirim versi sebagai field tersembunyi pada aksi keputusan mulai slice M2 yang menyentuh alokasi. | M2-2 | Terbuka |
| TD-34 | Operasi pendukung API belum ada: `GET /versions/{id}`, `POST /organizations`, claim keanggotaan lewat API, pencarian SPBU menurut posisi, cursor pagination, dan endpoint daftar untuk memperoleh versi objek sebelum `If-Match`. | Sedang | Bangun bersama slice yang membutuhkannya. `GET /stations` berposisi ikut M3 (PostGIS). | M2, M3 | Terbuka |
| TD-35 | Baris `idempotency_key`, `login_throttle`, sesi kedaluwarsa dan link sekali pakai lama tidak dibersihkan berkala. | Rendah | Job pembersihan saat worker tersedia. | M2 (worker) | Terbuka |
| TD-36 | Notifikasi dan email hanya tercatat di tabel `notification` dan outbox sandbox. Tidak ada pengiriman email nyata dan tidak ada worker yang memproses outbox. | Sedang | Tetapkan layanan email sebelum pilot (G14). Worker pada M2. | M2, sebelum pilot | Terbuka |
| TD-37 | Penutupan mandat saat transfer PIC adalah kode jaga yang belum bisa dicapai uji, karena transfer PIC hanya untuk tenant dan mandat SPBU hanya untuk dealer. | Rendah | Uji bila transfer PIC dibuka untuk dealer, atau hapus kodenya bila tidak. | Saat G01 disahkan | Terbuka |
| TD-38 | Ekstraksi schema OpenAPI untuk contract test memakai skrip Python dengan PyYAML (`tests/api/extract-contract.py`). Hasilnya (`tests/api/contract.json`) harus dibuat ulang tiap berkas OpenAPI berubah. | Rendah | Periksa kesegaran berkas itu di CI saat CI tersedia. | M6 | Terbuka |
| TD-39 | Halaman `/dev/mailbox` (kotak surat sandbox) hanya ada di luar mode produksi dan tidak tercakup uji browser, yang berjalan pada build produksi. Yang diuji hanya bahwa halaman itu menjawab 404 di mode produksi. | Rendah | Tambah satu pemeriksaan pada server dev bila halaman ini dipakai untuk demo. | M2 | Terbuka |

## Keterbatasan data yang tidak bisa diselesaikan lewat kode

Butir ini berasal dari Paket 1 bagian 03 dan tetap berlaku sampai ada sumber resmi.

- Hanya ada satu potret data. Tren tidak bisa disimpulkan.
- Ownership SPBU hanya bisa ditebak dari nomor SPBU. Tebakan ini tidak memberi kewenangan.
- Management fee aktual tidak tersedia.
- Status fisik unit, periode kontrak dan pihak kontrak belum terverifikasi.
- Data lingkungan (POI berkoordinat, populasi, mobilitas) belum tersedia di repository ini.

## Riwayat dokumen

| Tanggal | Perubahan |
|---|---|
| 2026-12-22 | Dibuat dengan TD-01 sampai TD-19. |
| 2026-12-22 | M0: TD-20 sampai TD-26 ditambahkan, TD-16 dikoreksi (nilai 0 dibedakan dari kosong), target M0-x dipindah ke M1-0. |
| 2026-12-22 | M1: TD-01, 02, 03, 10, 11, 13, 20 selesai. TD-06, 09, 12, 14, 26 sebagian. TD-27 sampai TD-39 ditambahkan. |
