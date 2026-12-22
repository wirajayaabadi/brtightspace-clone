# Development Status • Brightspace / BrightMatch

Terakhir diperbarui: 22 Desember 2026 • Fase: M0 selesai, M1 menunggu instruksi dan keputusan • Belum ada perubahan source atau database

Rekomendasi M0: **CONDITIONALLY READY FOR M1**. Laporan lengkap di [milestones/M0.md](milestones/M0.md).

Dokumen ini adalah potret kondisi proyek. Rencana kerja ada di [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md), assessment di [EXISTING_SYSTEM_ASSESSMENT.md](EXISTING_SYSTEM_ASSESSMENT.md), [FEATURE_INVENTORY.md](FEATURE_INVENTORY.md) dan [DATA_ASSESSMENT.md](DATA_ASSESSMENT.md), keputusan di [DECISIONS.md](DECISIONS.md), bukti uji di [EVIDENCE.md](EVIDENCE.md), dan laporan per milestone di [milestones/](milestones/).

## 1. Ringkasan

- Dokumentasi Paket 1 sampai 4 (versi 0.9, draft untuk review) sudah dibaca seluruhnya dan dibandingkan dengan repository.
- BrightMatch belum diimplementasikan sama sekali. Tidak ada satu pun dari 96 operasi `/api/v1` yang tersedia (`GET /api/v1/stations` menjawab 404).
- Baseline `brightspace-v2` sehat: type check bersih, 10 dari 10 unit test lulus, build produksi berhasil tanpa peringatan, 75 dari 75 pemeriksaan browser lulus. Rinciannya di RUN-20261222-02 pada EVIDENCE.md.
- M0 (assessment dan persiapan) selesai 22 Desember 2026 tanpa perubahan source, data atau database.
- 94 baris RTM berstatus Draft dan Belum diuji. Belum ada story yang memenuhi Definition of Ready.
- Delapan gap desain (G01 sampai G08) masih Terbuka. Pemeriksaan repository menambah tiga belas gap baru (G09 sampai G21).
- Lima hal perlu keputusan atau izin pemilik produk. Dua di antaranya menahan slice pertama M1. Lihat bagian 7.

## 2. Status milestone

Jumlah baris berasal dari `Brightspace_Paket_4_RTM.csv`. K berarti arah produk sudah dipilih, U berarti usulan. Estimasi minggu berasal dari Paket 4 dan masih usulan.

| Milestone | Lingkup | Baris RTM | Must / Should | K / U | Estimasi | Status |
|---|---|---|---|---|---|---|
| M0 | Existing system assessment dan development preparation | di luar RTM | — | — | 1 minggu | Selesai 22 Desember 2026. CONDITIONALLY READY FOR M1 |
| M1 | Akses, bilingual, akun, organisasi, kewenangan | 12 | 12 / 0 | 10 / 2 | 2–3 minggu | Belum dimulai. Menunggu instruksi, DEC-330 dan izin `git init` |
| M2 | Katalog, alokasi, rekonsiliasi, brief | 21 | 19 / 2 | 14 / 7 | 2–4 minggu | Belum dimulai |
| M3 | GIS, matching, partner assessment, expansion plan | 26 | 22 / 4 | 16 / 10 | 3–5 minggu | Belum dimulai |
| M4 | Pipeline, simulasi, proposal, inbox | 17 | 14 / 3 | 8 / 9 | 2–3 minggu | Belum dimulai |
| M5 | Negosiasi, bidding, hold, kontrak, renewal | 12 | 11 / 1 | 6 / 6 | 3–5 minggu | Belum dimulai |
| M6 | Opening, BI, atribusi, hardening, UAT | 6 | 5 / 1 | 1 / 5 | 2–3 minggu | Belum dimulai |
| Jumlah | | 94 | 83 / 11 | 55 / 39 | 15–24 minggu | |

Register lain: 10 NFR, 96 contract check (CT), 15 langkah UAT. Semuanya Belum diuji.

## 3. Kondisi repository saat ini (Existing Behavior)

Diperiksa 22 Desember 2026 pada salinan lokal. Source di `Archive.zip` identik dengan checkout (204 berkas dibandingkan lewat CRC, yang berbeda hanya artefak hasil uji), sehingga assessment statis di Paket 3 bagian 02 berlaku untuk checkout ini. Uraian lengkap ada di EXISTING_SYSTEM_ASSESSMENT.md.

| Aspek | Kondisi aktual |
|---|---|
| Stack | Next.js 16.5.3 (App Router, Turbopack, Cache Components, Partial Prefetching), React 19.3.1, TypeScript 5.9.3, Tailwind CSS 4.3.3, Leaflet 1.9.4. Node 24.4.1. |
| Ukuran | 68 berkas di `src`, `tests` dan `scripts`, sekitar 4.900 baris. |
| Halaman | `/`, `/explore`, `/list/lahan`, `/list/spbu`, `/map/lahan`, `/detail/spbu`, `/detail/lahan`, `/mitra`, `/about`, `/dashboard`, `/dashboard/admin`. Route handler: `/map/lahan/items`, `/foto/[sha]`. |
| Penyimpanan | Tidak ada database. Data dibaca dari berkas JSON di `data/` dan dimuat ke memori saat proses mulai. Akun dan sesi juga berkas JSON. |
| Role | Tiga: `admin`, `tenant`, `spbu`. Satu akun satu role. Akun `spbu` terikat ke satu SPBU lewat `spbuId`. |
| Akun | Hanya dibuat admin atau skrip `npm run akun-uji`. Password selalu dibuat sistem (hash scrypt). Tidak ada registrasi, verifikasi email, invitation, reset mandiri, organisasi, PIC atau mandat. 22 akun: 2 admin, 10 tenant, 10 spbu. |
| Sesi | Cookie HttpOnly, SameSite=Lax, 12 jam. Yang disimpan hanya digest SHA-256 token. Sesi dicabut saat akun dinonaktifkan atau password diganti. Rem percobaan login di memori proses. |
| Otorisasi | Diperiksa di server pada layout, halaman dan setiap Server Action (`wajibMasuk`, `wajibPeran`, `wajibAdmin`). `proxy.ts` mengalihkan `/dashboard` tanpa cookie. |
| Marketplace | Cari per kota, kode SPBU, lokasi pengguna dan area sekitar. Filter lahan: kota, periode, posisi, status, luas, harga. Urutan dan paginasi. Hasil kosong menawarkan "Hapus saringan". |
| Detail | Foto, fasilitas, area sekitar, peta lokasi (Leaflet), dimensi, lantai, posisi, harga, daftar lahan. Harga kosong tampil sebagai "Rp. " tanpa label. |
| Peta jelajah | Daftar dan peta tersinkron, satu marker per SPBU, cluster grid di bawah zoom 15, radius muat mengikuti zoom, maksimum 150 SPBU per muatan. |
| Best Use | Red dan Blue Ocean dengan Actual, Expected dan Gap. Hitungan replika: jenis usaha ditebak dari nama outlet, pembanding nasional, target 300 ruang dan radius maksimum 50 km. Bukan angka Pertamina. |
| Kontak SPBU | Formulir aktif setelah login dan memvalidasi isian. Tidak ada yang disimpan atau dikirim. |
| Bahasa | Indonesia saja, teks tertanam di komponen. Penamaan kode juga berbahasa Indonesia. |
| Pengujian | `node --test` (10 test), type check, dan harness browser buatan sendiri di atas Chrome DevTools Protocol (`npm run uji-peramban`, 75 pemeriksaan). Tidak ada integration test, contract test atau CI. |
| Version control | Tidak ada. Folder ini bukan repository git. |
| Konfigurasi | Tidak ada berkas `.env`. Port, lama sesi dan batas lain tertulis di kode. Belum ada secret. |

### Data di `data/`

Salinan halaman publik Brightspace tertanggal 14 November 2026. Ini bukan data sintetis dan bukan master resmi.

| Ukuran | Nilai di repository | Pembanding di Paket 1 dan 3 |
|---|---|---|
| SPBU | 6.627 ID unik, 6.595 berkoordinat | 6.627 clone, 6.533 ekspor (selisih 94) |
| Baris lahan | 33.990 baris, 33.986 ID unik | 33.990 baris, 33.986 unik, 33.979 di CSV |
| Status | 28.073 Tersewa, 5.917 Tersedia | 28.063 dan 5.916 pada baseline 33.979 |
| Tanpa harga | 11.664 baris, 1.964 di antaranya Tersedia | 11.886 tanpa tarif tahunan, 2.015 Tersedia |
| Daya listrik | kosong 6.221 baris, bernilai 0 pada 4.534 baris | tidak disebut |
| Luas | tidak ada yang kosong, bernilai 0 pada 912 baris | tidak disebut |
| Nomor SPBU | 6.622 nomor unik, 5 nomor dipakai dua SPBU | tidak disebut |
| Pasangan SPBU dan kode berulang | 750 | 745 atau 746 kode berulang |
| Area sekitar | 1.197 SPBU, 2.725 butir, tanpa koordinat | 6.495 baris `spbu_lingkungan`, 32.500 `poi_sekitar` |

Angka repository cocok dengan hitungan clone di Paket 3 bagian 19. Selisih terhadap Paket 1 berasal dari populasi dan definisi yang berbeda (ekspor CSV dan master 2 November), jadi tidak direkonsiliasi di sini. Berkas `spbu_lingkungan`, `poi_sekitar`, `hak_spbu` dan `schema.sql` yang dikutip Paket 3 tidak ada di repository ini. Berkas itu berada di proyek eksperimen `bright-match/` di folder induk. Uraian lengkap data ada di DATA_ASSESSMENT.md.

## 4. Klasifikasi requirement

| Klasifikasi | Isi | Sumber |
|---|---|---|
| Confirmed Requirement | 24 business rule dan prinsip pengembangan dalam instruksi pengguna 22 Desember 2026. Keputusan P1-D01 sampai D06, DEC-256–267, DEC-273–280, DEC-286–293 dan DEC-300–304. Arah 55 baris RTM bertanda K. | Instruksi pengguna, Paket 1 bagian 18 dan 19, DEC-324 sampai DEC-326 |
| Proposed Requirement | 39 baris RTM bertanda U. DEC-268–272, DEC-281–285, DEC-294–299, DEC-305–323. Semua ambang, rumus, hak operasional dan transisi rinci di Paket 2, termasuk pada baris K. Estimasi, urutan dan release gate Paket 4. | Paket 1 sampai 4 |
| Technical Assumption | PostgreSQL dengan PostGIS, worker, outbox, `src/modules`, API v1, ledger sel fisik. Asumsi kerja tambahan DEC-327, DEC-328, DEC-331 sampai DEC-335 dan DEC-337. | Paket 3, DECISIONS.md |
| Existing Behavior | Seluruh isi bagian 3 di atas. | Inspeksi repository |
| Known Limitation | Data hanya satu potret hasil salin. Ownership hanya bisa ditebak dari nomor SPBU. Management fee aktual tidak tersedia. POI tanpa koordinat. Best Use adalah hitungan replika. Daftar lengkap di [TECHNICAL_DEBT.md](TECHNICAL_DEBT.md). | Paket 1 bagian 03, inspeksi |
| Unresolved Decision | DEC-329 (kebijakan password) dan DEC-330 (penyediaan database). G01 sampai G21 di GAPS.csv. | DECISIONS.md, GAPS.csv |

Catatan penting tentang baris K: huruf K menyatakan arah produk sudah dipilih. Rincian perilaku, ambang dan rumus pada baris itu tetap draft sampai disahkan (Paket 1 bagian 08, Paket 2 bagian 01).

## 5. Fitur yang sebagian sudah ada

Tidak satu pun acceptance criteria sudah diverifikasi. Tabel ini hanya menunjukkan titik awal.

| ID | Yang sudah ada | Yang belum |
|---|---|---|
| CORE-01 | Dua jalur pencarian publik dan dashboard setelah login. | Login selalu menuju `/dashboard`, tidak kembali ke hasil pencarian (BR-001). |
| MKT-01, MKT-02 | Homepage, pencarian, filter gabungan, tawaran hapus filter saat kosong. | Verifikasi terhadap AC, sumber data pindah ke adapter. |
| MKT-03 | Informasi dasar publik. Best Use dibatasi login dan role. | Proyeksi publik bersama untuk daftar, detail dan API. |
| MKT-04 | Peta, foto, fasilitas, dimensi, tarif di detail. | Tenant mix, perbandingan shortlist, normalisasi tarif, label on request (BR-015). |
| GEO-01 | Sinkron peta, cluster dan daftar. | Pilih beberapa SPBU, ringkasan lokasi, filter wilayah lanjutan. |
| GEO-07 | Red dan Blue Ocean dengan Actual, Expected, Gap. | Demand–supply matrix, penanganan Expected nol (BR-040), pemisahan benchmark legacy. |
| ADM-01 | Admin membuat akun, mengganti password, mengaktifkan dan menonaktifkan. | Uji negatif bahwa admin tidak punya hak bisnis (baru bisa penuh di M5). |
| AUTH-03 | Logout. Penonaktifan mengakhiri sesi. | Reset mandiri, link sekali pakai, kirim ulang undangan. |
| ORG-01 | Satu akun satu role, email unik ternormalisasi. | Organisasi, PIC tunggal, lima role. |

## 6. Ketidaksesuaian dokumentasi dan repository

| No. | Temuan | Dampak | Tindak lanjut |
|---|---|---|---|
| 1 | Role repository (`admin`, `tenant`, `spbu`) berbeda dari target (Manager, Officer, Dealer, Tenant, Admin). | Semua guard, menu dan akun uji berubah di M1. | DEC-328, G10 |
| 2 | Kebijakan replika "password selalu dibuat sistem" berbenturan dengan AUTH-01 (pengguna membuat password sendiri). | Keputusan keamanan, karena tampilan menyerupai situs asli. | DEC-329, G09. Perlu keputusan pengguna |
| 3 | Paket 3 mengandaikan PostgreSQL dengan PostGIS. Repository memakai berkas JSON. PostGIS belum terpasang di komputer ini. | M1 tidak bisa menyimpan akun secara transaksional tanpa database. | DEC-330, G11. Perlu izin |
| 4 | Konvensi kode berbahasa Indonesia, sedangkan instruksi terbaru meminta penamaan teknis English. | Dua konvensi hidup berdampingan selama transisi. | DEC-327, TD-05 |
| 5 | Sumber data lingkungan yang dikutip Paket 3 tidak ada di repository ini. Yang ada hanya POI tanpa koordinat. | GEO-02 dan GEO-03 butuh sumber berizin atau fixture sintetis. | G12 |
| 6 | Beberapa AC di M1 dan M2 merujuk operasi yang baru dibangun di milestone belakang. | AC tidak bisa diverifikasi penuh pada milestone asalnya. | DEC-332, G13 |
| 7 | Tidak ada layanan email, sedangkan AUTH-01 sampai 03 memerlukan link aktivasi dan reset. | Perlu pengganti aman untuk demo. | DEC-333, G14 |
| 8 | `Archive.zip` di akar proyek memuat `data/akun.json`, `data/sesi.json` dan dua berkas password replika. `.gitignore` tidak mengecualikan berkas zip. | Paket 3 dan 4 melarang kredensial arsip dipakai atau ikut artefak. | G15, TD-14 |
| 9 | Seluruh teks UI tertanam dalam bahasa Indonesia. | CORE-02 menyentuh hampir semua komponen. | G16, TD-06 |
| 10 | Angka baseline Paket 1 berbeda dari potret repository. | Laporan dan uji tidak boleh mencampur dua populasi. | G17 |
| 11 | Folder proyek bukan repository git. | Tinjauan diff, rollback dan bukti per revisi (DoD) tidak mungkin. | G18, TD-01 |
| 12 | Harga kosong tampil sebagai "Rp. " tanpa keterangan. | Melanggar arah BR-015 dan business rule "data kosong bukan nol" bila dibiarkan. | Masuk MKT-04 di M2 |
| 13 | Sumber memakai angka 0 untuk atribut yang tidak diisi (luas, daya, tinggi). | Nol palsu ikut filter dan screening. | G19, TD-25 |
| 14 | Nomor SPBU tidak unik dan tidak baku, sedangkan BR-009 mengandaikan satu objek per nomor. | Claim berdasarkan nomor bisa mengenai dua SPBU. | G21 |
| 15 | Foto dan sumber pembangun data berada di luar repository. Belum ada penyimpanan file privat. | Dokumen, bukti dan ekspor belum punya tempat. | G20, TD-24 |
| 16 | Rencana M0 di Paket 4 memuat scaffolding, sedangkan instruksi M0 melarang perubahan source. | Scaffolding dikerjakan pada slice M1-0. | DEC-336 |

Tidak ditemukan konflik antara 24 business rule dalam instruksi pengguna dan Paket 1 sampai 4. Pemetaan tiap rule ke requirement ada di IMPLEMENTATION_PLAN.md bagian 3.

## 7. Keputusan dan izin yang dibutuhkan

Hanya hal yang material. Pilihan teknis rutin dicatat sebagai asumsi kerja di DECISIONS.md dan akan dipakai kecuali dikoreksi.

| No. | Yang dibutuhkan | Dibutuhkan sebelum | Rekomendasi |
|---|---|---|---|
| 1 | Izin menyediakan database lokal (DEC-330). | Slice M1-0 dan M1-1 | Database khusus `brightspace_dev` dan `brightspace_test` pada PostgreSQL 17 yang sudah berjalan, lalu pasang PostGIS saat M3 membutuhkannya. |
| 2 | Izin `git init` dan pengecualian `Archive.zip` (G18, G15). | Slice M1-0 | Buat repository lokal tanpa remote, tambahkan `*.zip` ke `.gitignore`. |
| 3 | Kebijakan password dan registrasi (DEC-329). | Story AUTH-01 | Izinkan password pilihan pengguna hanya di lingkungan lokal dengan akun sintetis, pita "Replika prototipe" tetap terpasang, dan peringatan agar tidak memakai password Pertamina. |
| 4 | Penutupan G01 (transfer PIC) dan G02 (mandat). | Story ORG-02, ORG-03, ADM-02 | Usulan penyelesaian sudah ada di GAPS.csv. Perlu disahkan atau direvisi. |
| 5 | Perlakuan nilai 0 di sumber (G19). | Impor data pada M2 | Luas, tinggi, panjang, lebar dan daya bernilai 0 diperlakukan sebagai tidak diketahui. |

## 8. Risiko utama

| Risiko | Tanda yang dipantau | Mitigasi |
|---|---|---|
| Scope 94 baris dan 96 operasi untuk satu developer. | Slice melewati estimasi dua iterasi berturut-turut. | Vertical slice kecil, tunda Should, kalibrasi ulang setelah dua iterasi (DEC-323). |
| Usulan diperlakukan sebagai keputusan. | Parameter demo muncul di kode tanpa label. | Setiap parameter U disimpan sebagai konfigurasi berversi dan berlabel demo. |
| Data hasil salin dianggap data resmi. | Angka replika muncul di materi tanpa label sumber. | Label sumber dan tanggal di UI, status Unverified, fixture sintetis untuk transaksi. |
| Kebocoran data privat tenant atau harga bid. | Uji akses lintas akun gagal. | Policy terpusat di server, uji negatif per slice, severity S0. |
| Alokasi ganda. | Uji 50 pasang reservasi serentak gagal. | Ledger sel fisik dan constraint database sejak M2. |
| Tumpang tindih dengan fitur Brightspace asli. | Fitur diklaim baru padahal sudah ada. | Brightspace asli sudah menyediakan Best Use dan, untuk tenant, panel analitik POI, trafik dan demografi. Posisikan GEO sebagai penguatan, bukan fitur baru. |

## 9. Langkah berikutnya

M0 selesai. Menunggu instruksi M1 dan keputusan nomor 1 dan 2 pada bagian 7. Urutan yang direkomendasikan:

1. Slice M1-0 • fondasi teknis (version control, environment, database dan migrasi, kerangka test). Tidak mengubah perilaku aplikasi.
2. Slice M1-1 • akun dan sesi pindah ke database, UX login tidak berubah.
3. Story CORE-01 sebagai story RTM pertama menuju Definition of Ready.

Rincian persiapan ada di IMPLEMENTATION_PLAN.md bagian 10.

## Riwayat dokumen

| Tanggal | Perubahan |
|---|---|
| 2026-12-22 | Dibuat dari pembacaan Paket 1 sampai 4 dan inspeksi repository (RUN-20261222-01). |
| 2026-12-22 | M0 selesai: status, hasil baseline RUN-20261222-02, temuan 13 sampai 16, G19 sampai G21. Koreksi: luas bernilai 0 (bukan kosong) pada 912 baris, daya kosong 6.221 dan nol 4.534. |
