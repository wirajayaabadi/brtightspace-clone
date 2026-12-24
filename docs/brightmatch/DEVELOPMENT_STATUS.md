# Development Status • Brightspace / BrightMatch

Terakhir diperbarui: 24 Desember 2026 • Fase: M6 selesai dengan catatan; Release 2 ditinjau dengan keputusan CONDITIONALLY READY; di-commit, migrasi cloud 0022 sampai 0024 dipasang dan di-push pada 23 Desember 2026 atas instruksi pengguna; proposal tanpa akun (DEC-429) di-commit, migrasi cloud 0025 dipasang dan di-push pada 24 Desember 2026 atas instruksi pengguna • Database development di Supabase cloud sejak 22 Desember 2026 (DEC-391)

Hasil M6: **selesai dengan catatan**. 6 dari 6 baris RTM selesai dan lulus (BI-01 sampai BI-06); enam baris milestone sebelumnya yang menunggu operasi belakang kini lulus penuh. Pemantauan gerai dan kontrak, kontribusi ekonomi dengan empat jenis nilai, dashboard empat peran, atribusi bisnis dan laporan portofolio berjalan. G07 ditutup dengan asumsi kerja. Kinerja diukur dan tiga masalah yang ditemukan diperbaiki; latihan backup dan pemulihan lulus pada lingkungan uji. Seluruh 94 baris RTM kini memiliki implementasi dan hasil uji: 94 baris dikerjakan (88 Selesai, 6 Selesai sebagian); pada kolom uji 83 Lulus, 11 Lulus sebagian dan 0 gagal. Tidak ada uji yang gagal pada kode yang ditutup dan tidak ada temuan S0 atau S1 yang terbuka. **Keputusan Release 2: CONDITIONALLY READY.** Fungsi MVP lengkap dan teruji secara otomatis pada lingkungan lokal; syaratnya adalah UAT bersama pengguna, pengesahan aturan bisnis yang masih asumsi kerja (DEC-407 sampai DEC-427), verifikasi unit agar occupancy terukur (TD-97), aturan status gerai ketika kontrak berakhir (TD-98), dan kesiapan lingkungan pilot (TD-81, TD-96). Sepuluh rancangan (DEC-418 sampai DEC-427) menunggu review pemilik produk. Seluruhnya dikerjakan dan diuji pada database lokal; database cloud dan deployment baru disentuh setelah penutupan, saat pemasangan atas instruksi pengguna (RUN-20261223-10). Laporan lengkap di [milestones/M6.md](milestones/M6.md) bagian 8, tinjauan rilis di [RELEASE_2_REVIEW.md](RELEASE_2_REVIEW.md), hasil uji di [TEST_REPORT.md](TEST_REPORT.md), kinerja di [PERFORMANCE_REPORT.md](PERFORMANCE_REPORT.md), keterbatasan di [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md), panduan pengguna di [USER_GUIDE.md](USER_GUIDE.md), operasi API di [API_M6.md](API_M6.md), model data di [ERD_M6.md](ERD_M6.md).

Hasil M5: **selesai dengan catatan**. 12 dari 12 baris RTM selesai dan lulus (AST-05, AST-06, CTR-01 sampai CTR-04, NEG-01 sampai NEG-05, OPT-03). Negosiasi langsung, bidding undangan dengan bid tertutup, penilaian tingkat penawaran, reservasi dan kontrak berjalan sampai renewal dan pengakhiran. G05, G06 dan G08 ditutup dengan asumsi kerja. Lima puluh pasangan reservasi serentak tidak menghasilkan alokasi ganda. Tidak ada critical issue yang terbuka pada kode yang diuji; risiko kehilangan dokumen pada deployment serverless dicatat sebagai TD-81. Sebelas rancangan (DEC-407 sampai DEC-417) menunggu review pemilik produk. Seluruhnya dikerjakan pada database lokal: database cloud dan deployment Vercel tidak disentuh. **Integrated MVP belum selesai**: M6 belum dimulai. Laporan lengkap di [milestones/M5.md](milestones/M5.md) bagian 8, operasi API di [API_M5.md](API_M5.md), model data di [ERD_M5.md](ERD_M5.md).

Hasil M4: **selesai dengan catatan**. 12 dari 17 baris RTM selesai dan lulus, 3 lulus dengan uji peramban belum lengkap (OPP-03, PRP-01, PRP-03), 2 selesai sebagian (ADM-04, GEO-09). G04 dan G08 ditutup dengan asumsi kerja. Alur demonstrasi dua belas langkah berjalan lewat peramban dengan login manual per role. Tiga belas rancangan (DEC-392 sampai DEC-404) menunggu review pemilik produk. **Integrated MVP belum selesai**: M5 dan M6 belum dimulai. Laporan lengkap di [milestones/M4.md](milestones/M4.md) bagian 8, tinjauan di [RELEASE_1_REVIEW.md](RELEASE_1_REVIEW.md), panduan demo di [DEMO_GUIDE.md](DEMO_GUIDE.md), rumus finansial di [FINANCIAL_METHODOLOGY.md](FINANCIAL_METHODOLOGY.md), operasi API di [API_M4.md](API_M4.md).

Setelah M3: pengguna memutuskan memindahkan database development ke Supabase cloud (DEC-391). Pembantu koneksi (TLS wajib, skema khusus `brightspace`), pengaman reset dan alat `npm run db:cloud` sudah ada dan lulus gladi lokal (RUN-20261222-06). Keadaan terakhir (RUN-20261222-06): data sudah disalin ke proyek Supabase pengguna di region Tokyo dan **terverifikasi identik** (64 dari 64 tabel, 1.910.395 baris), PostGIS 3.3.7 aktif di sana. Pengguna memutuskan tetap di Tokyo dan `switch` sudah dijalankan: **aplikasi kini memakai database cloud**, database uji tetap lokal, database lokal `brightspace_dev` menjadi salinan keadaan sebelum pindah. Konsekuensi terukur: 93 ms per kueri, operasi M3 0,3 sampai 0,9 detik, pemuatan pertama 25 sampai 40 detik, matching penuh 14 sampai 20 detik (TD-64, TD-65). PostGIS aktif tetapi belum dipakai kueri (TD-50 menunggu TD-62). Kalimat semula ("belum ada data yang dikirim") berlaku sampai penyalinan itu.

Hasil M3: **selesai dengan catatan**. 24 dari 26 baris RTM selesai dan lulus, GEO-06 selesai sebagian (impor berkas outlet tertahan layanan file), MAT-02 lulus dengan rancangan G03 yang menunggu pengesahan. PostGIS **terblokir** menunggu izin pemasangan dan digantikan sementara oleh mesin spasial bawaan PostgreSQL. Seluruh parameter analisis berlabel demo. Laporan lengkap di [milestones/M3.md](milestones/M3.md) bagian 8. Rumus dan sumber di [SCORING_METHODOLOGY.md](SCORING_METHODOLOGY.md) dan [GEOSPATIAL_METHODOLOGY.md](GEOSPATIAL_METHODOLOGY.md). Operasi API di [API_M3.md](API_M3.md).

Hasil M2: **selesai dengan catatan**. 13 dari 21 baris RTM lulus penuh, 2 lulus dengan uji browser belum lengkap, 6 lulus sebagian, lima rancangan menunggu keputusan pemilik produk. Laporan lengkap di [milestones/M2.md](milestones/M2.md) bagian 8. Tinjauan Release 0 di [RELEASE_0_REVIEW.md](RELEASE_0_REVIEW.md). Operasi API yang ditambahkan ada di [API_M2.md](API_M2.md).

Hasil M1: **selesai dengan catatan**. 8 dari 12 baris RTM lulus penuh, 4 lulus sebagian, empat rancangan menunggu pengesahan pengguna. Laporan lengkap di [milestones/M1.md](milestones/M1.md) bagian 8. Operasi API yang tersedia ada di [API_M1.md](API_M1.md).

Rekomendasi M0 (riwayat): **CONDITIONALLY READY FOR M1**. Laporan di [milestones/M0.md](milestones/M0.md).

Dokumen ini adalah potret kondisi proyek. Rencana kerja ada di [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md), assessment di [EXISTING_SYSTEM_ASSESSMENT.md](EXISTING_SYSTEM_ASSESSMENT.md), [FEATURE_INVENTORY.md](FEATURE_INVENTORY.md) dan [DATA_ASSESSMENT.md](DATA_ASSESSMENT.md), keputusan di [DECISIONS.md](DECISIONS.md), bukti uji di [EVIDENCE.md](EVIDENCE.md), dan laporan per milestone di [milestones/](milestones/).

## 1. Ringkasan

Setelah M6 (23 Desember 2026):

- Modul baru `monitoring`: gerai dan pembukaan, observasi manual, pengingat kontrak, niat renewal, isu komersial, hak Pertamina per kontrak, peristiwa ekonomi dan referensi pembayaran, atribusi, laporan dan dashboard. 11 tabel baru dalam tiga migrasi (0022 sampai 0024). 86 dari 96 operasi `/api/v1`.
- Workspace baru: Gerai, Laporan, serta dashboard per peran untuk NFR Manager, NFR Officer, Dealer Owner dan Corporate Tenant. Technical Administrator tidak memiliki dashboard bisnis.
- Kontrak bertanda tangan, kontrak aktif dan gerai beroperasi adalah tiga fakta terpisah. Tanggal buka dicatat orang, satu kali. Omzet tenant opsional dan privat.
- Nilai ekonomi dipisah menjadi estimasi, simulasi, kontrak dan realisasi. Sewa DODO tidak dihitung sebagai pendapatan Pertamina; bagian Pertamina hanya dari hak yang dicatat per kontrak. Satu pembayaran yang dilaporkan dua entitas dihitung satu kali; nilai yang berbeda ditahan dari agregasi.
- Atribusi (generated, assisted, organic, unknown) diputuskan NFR dan hanya diterima bila didukung jejak. Tren historis tidak ditampilkan: tanggal sebelum catatan pertama menjawab data belum tersedia.
- Kinerja diukur pada 6.630 SPBU dan 33.995 unit serta 500 kontrak sintetis. Tiga perbaikan dari hasil ukur: kamus ke peramban 836 dari 4.103 kunci, dashboard dealer dari 421 ms ke 30,5 ms, daftar berhalaman.
- Bukti RUN-20261223-09: type check bersih, 182 dari 182 unit test, 186 dari 186 integration test, 29 dari 29 uji kontrak API (86 operasi), peramban M1 158, M2 103, M3 153, M4 124, M5 106 dan M6 107 pemeriksaan lulus tanpa kegagalan pada rangkaian penuh ketiga (dua rangkaian sebelumnya tidak bersih karena tab uji tersembunyi dan satu harapan uji yang keliru; aplikasi tidak diubah). Latihan pemulihan 8 dari 8 pemeriksaan. Tinjauan responsif, lokalisasi, aksesibilitas dan galat: 100 pemuatan dari 25 halaman tanpa halaman melebar, tanpa isian tak berlabel dan tanpa kunci kamus mentah; temuan pada atribut `lang`, heading dan ukuran target (TD-43, TD-100).
- RTM: 94 baris dikerjakan (88 Selesai, 6 Selesai sebagian); pada kolom uji 83 Lulus, 11 Lulus sebagian dan 0 gagal. Selesai berarti terimplementasi dan teruji, belum disahkan pemilik produk.
- Gap: G07 ditutup dengan asumsi kerja. G13 ditinjau ulang.
- Lingkungan: M6 dikerjakan dan diuji pada database lokal. Pada 23 Desember 2026, atas instruksi pengguna, M6 di-commit (`b6d40ad`), migrasi 0022 sampai 0024 dipasang pada database cloud, lalu di-push ke `origin/main` (bukti RUN-20261223-10). Deployment Vercel kini menjalankan kode M6 pada database cloud; alur M6 belum diuji pada deployment itu, dan TD-81 tetap berlaku di sana.
- Temuan terbuka dari regresi penuh: gerai dari kontrak yang sudah diakhiri tetap terhitung beroperasi, karena status gerai hanya berubah lewat observasi orang (TD-98, perlu keputusan).
- Yang belum ada: UAT bersama pengguna, email, penjadwal, tanda tangan elektronik, ekspor laporan, cache laporan, object storage privat, jadwal backup, sepuluh operasi API. Rinciannya di `KNOWN_LIMITATIONS.md`.

Setelah M5 (23 Desember 2026):

- Modul `pipeline` diperluas: penawaran dan versinya, putaran bidding, reservasi, kontrak. 17 tabel baru dalam empat migrasi (0018 sampai 0021). 80 dari 96 operasi `/api/v1`, ditambah empat operasi di luar kontrak.
- Workspace baru: Bidding undangan dan Kontrak, serta bagian negosiasi, reservasi dan perbandingan penawaran pada halaman peluang. Portfolio Optimization tingkat penawaran aktif.
- Selected, Reserved dan Won tidak dapat diatur dengan tangan: masing-masing mengikuti kesepakatan, penahanan pada ledger dan kontrak bertanda tangan.
- Integritas dijaga pada tingkat database: exclusion constraint ledger (M2), sebelas unique index dan enam trigger baru, serta transaksi dengan urutan kunci tetap. Rinciannya di `ERD_M5.md` bagian 4.
- Tenggat bid, masa berlaku penawaran dan akhir penahanan memakai jam server database. Parameter transaksi (penahanan 72 jam, tenggat minimum 24 jam, masa berlaku 14 hari) berlabel demo.
- Bukti RUN-20261223-07: type check bersih, 149 dari 149 unit test, 149 dari 149 integration test (50 pasangan reservasi serentak, 0 alokasi ganda), 28 dari 28 uji kontrak API (80 operasi), peramban M1 158, M2 103, M3 153, M4 124 dan M5 106 pemeriksaan lulus tanpa kegagalan pada rangkaian penuh ketiga.
- RTM: 88 baris dikerjakan (76 Selesai, 12 Selesai sebagian), 6 Draft (M6). Selesai berarti terimplementasi dan teruji, belum disahkan pemilik produk.
- Gap: G05 dan G06 ditutup dengan asumsi kerja, G08 diperluas ke dokumen kontrak.
- Lingkungan: M5 dikerjakan dan diuji pada database lokal. Pada 23 Desember 2026, atas instruksi pengguna, M5 di-commit (`0d383a2`), migrasi 0018 sampai 0021 dipasang pada database cloud, lalu di-push ke `origin/main` (bukti RUN-20261223-08). Deployment Vercel kini menjalankan kode M5 pada database cloud; alur M5 belum diuji pada deployment itu, dan TD-81 (dokumen kontrak tidak bertahan pada penyimpanan serverless) berlaku di sana.
- Yang belum ada: realisasi pendapatan, laporan BI, email, penjadwal, tanda tangan elektronik, perpanjangan penahanan. Itu lingkup M6 atau menunggu keputusan.

Setelah M4 (23 Desember 2026):

- Modul baru `pipeline`: peluang komersial, simulasi finansial privat, proposal, percakapan dan berkas privat. 15 tabel baru dan satu kolom dalam enam migrasi (0012 sampai 0017). 59 dari 96 operasi `/api/v1`.
- Workspace baru: Pipeline (daftar dan Kanban), halaman peluang, Kelayakan Finansial, Proposal, Inbox. Portfolio Optimization tingkat peluang aktif.
- Hasil matching tidak menjadi peluang dengan sendirinya. Setiap sisi (NFR, tenant) hanya membaca evaluasinya sendiri.
- Simulasi finansial dapat direproduksi: contoh Paket 2 bagian 11 menghasilkan NPV Rp11.908.340, IRR 16,65% dan payback 2,22 tahun pada uji unit, integrasi dan layar.
- Kerahasiaan: masukan finansial hanya dibaca tenant pemilik; NFR membaca metrik yang diizinkan per akun; dealer dan admin tidak punya jalur; catatan internal tidak ikut pada proposal.
- Bukti RUN-20261223-01: type check bersih, 112 dari 112 unit test, 112 dari 112 integration test, 24 dari 24 contract test, peramban M1 158, M2 103, M3 152 dan M4 124 pemeriksaan, semuanya lulus.
- RTM: 76 baris dikerjakan (64 Selesai, 12 Selesai sebagian), 18 Draft. Selesai berarti terimplementasi dan teruji, belum disahkan pemilik produk.
- Gap: G04 dan G08 ditutup dengan asumsi kerja. G03 diperbarui.
- Setelah M4 (RUN-20261223-02): pengguna memasang aplikasi di Vercel. Koneksi database kini dapat memakai sertifikat CA dari `DATABASE_CA_CERT` (DEC-405). Batasan deployment serverless dicatat pada TD-77. Deployment itu sendiri belum diuji.
- Yang belum ada: negosiasi, bidding, reservasi, kontrak, pencatatan outlet, laporan BI, email, worker latar. Itu lingkup M5 dan M6.

Setelah M3 (22 Desember 2026):

- Dua modul baru: `intelligence` (geospasial, pembacaan lokasi, Best Use, matching) dan `strategy` (Portfolio Optimization, rencana ekspansi). 21 tabel baru dalam tiga migrasi (0009 sampai 0011). 41 dari 96 operasi `/api/v1`.
- Enrichment berversi dari berkas lokal: Overture Maps places 2026-10-21.0 dan WorldPop 2026. 6.591 dari 6.627 SPBU nyata punya catchment di empat radius (1.251.367 tempat, 300.912 sel penduduk). 36 SPBU tanpa koordinat layak tampil sebagai tidak diketahui.
- Workspace baru: peta berlapis dengan cluster dan pemuatan menurut kotak pandang, analisis lokasi dan Enhanced Best Use per SPBU, matching per format, konfigurasi analisis, Portfolio Optimization tingkat partner, rencana ekspansi, outlet brand. Blue Ocean dan Red Ocean lama tidak diubah.
- Matching pada data nyata: satu brief terhadap 5.924 kandidat selesai dalam 0,55 detik. 2.037 Eligible, 1.434 diberi skor.
- Bukti RUN-20261222-05: type check bersih, 81 dari 81 unit test (43 uji matematika M3 dengan oracle Paket 2 dan Paket 4), 82 dari 82 integration test, 19 dari 19 contract test, 158 dari 158 pemeriksaan browser M1 dan regresi, 103 dari 103 pemeriksaan browser M2, 152 dari 152 pemeriksaan browser M3.
- RTM: 59 baris dikerjakan (49 Selesai, 10 Selesai sebagian), 35 Draft. Selesai berarti terimplementasi dan teruji, belum disahkan pemilik produk.
- Gap: G12 terjawab sebagian (tempat dan penduduk ada, mobilitas tidak). G24 (PostGIS) dan G25 (parameter analisis) baru. G03 dan G08 diperbarui.
- Yang tidak tersedia dan tidak dikarang: data mobilitas, lalu lintas, footfall, management fee aktual, tarif final. Penduduk adalah penduduk bermukim.
- Peluang komersial, simulasi, proposal, negosiasi dan kontrak belum diimplementasikan. Itu lingkup M4 sampai M6.

Setelah M2 (22 Desember 2026, dipertahankan sebagai riwayat):

- Data komersial berada di database: potret 14 November 2026 diimpor lewat pipeline non-destruktif (6.627 SPBU, 33.986 unit, 22.323 tarif) dan dicocokkan dengan ekspor acuan 21 Desember 2026. Enam angka baseline pada instruksi M2 sesuai. Tujuh agregat sumber sama dengan kanonik.
- Tiga modul baru: `governance`, `inventory`, `partner`. 27 tabel baru dalam tiga migrasi. 28 dari 96 operasi `/api/v1`.
- Marketplace membaca database lewat satu proyeksi publik, dengan label status, cara tarif, "Belum tersedia" untuk data kosong, chip saringan, shortlist dan perbandingan lokasi. Identitas visual dan URL lama dipertahankan.
- Workspace baru: aset SPBU dan unit menurut mandat, kualitas data dengan laporan migrasi dan antrean isu, basis data mitra, brand dan format, brief kebutuhan, lokasi tersimpan.
- Bukti RUN-20261222-04: type check bersih, 38 dari 38 unit test, 53 dari 53 integration test, 14 dari 14 contract test, 158 dari 158 pemeriksaan browser M1 dan regresi, 103 dari 103 pemeriksaan browser M2, tanpa error console.
- RTM: 21 baris Selesai, 2 Selesai dengan uji browser belum lengkap, 10 Selesai sebagian, 61 Draft. Selesai berarti terimplementasi dan teruji, belum disahkan pemilik produk.
- Gap: G17 selesai. G21 selesai untuk impor. G03 dan G19 diterapkan dari usulan dan menunggu pengesahan. G22 dan G23 baru.
- Kualitas data apa adanya: 0 unit terverifikasi, 1.153 isu terbuka, 2.423 unit berkode ganda tertahan sampai diputuskan manusia.
- Matching, simulasi, proposal, negosiasi dan kontrak belum diimplementasikan. Itu lingkup M3 sampai M6.

Setelah M1 (22 Desember 2026, dipertahankan sebagai riwayat):

- Fondasi platform berjalan: PostgreSQL dengan 5 migrasi, lima role dengan policy terpusat, registrasi dan onboarding, organisasi dengan PIC tunggal, claim dan mandat, workspace per role, dua bahasa, 16 dari 96 operasi `/api/v1`.
- Marketplace existing dipertahankan dan lulus regresi.
- Bukti RUN-20261222-03: type check bersih, 22 dari 22 unit test, 19 dari 19 integration test, 10 dari 10 contract test, 158 dari 158 pemeriksaan browser tanpa error console.
- RTM: 8 baris Selesai, 4 Selesai sebagian (DEC-332), 82 Draft. Selesai berarti terimplementasi dan teruji, belum disahkan pemilik produk.
- Gap: G10 dan G18 selesai. G01, G02 dan G09 diterapkan dari usulan dan menunggu pengesahan. G11, G14, G15, G16 dan G21 sebagian. Sisanya terbuka.
- Enam hal perlu keputusan pengguna sebelum atau selama M2. Lihat bagian 7.
- BrightMatch (matching, simulasi, negosiasi, kontrak) belum diimplementasikan. Itu lingkup M2 sampai M6.

Potret sebelum M1 (setelah M0, dipertahankan sebagai riwayat):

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
| M1 | Akses, bilingual, akun, organisasi, kewenangan | 12 | 12 / 0 | 10 / 2 | 2–3 minggu | Selesai dengan catatan 22 Desember 2026. 8 lulus, 4 lulus sebagian |
| M2 | Commercial master data dan data governance (katalog, alokasi, rekonsiliasi, brief) | 21 | 19 / 2 | 14 / 7 | 2–4 minggu | Selesai dengan catatan 22 Desember 2026. 13 lulus, 2 lulus dengan uji browser belum lengkap, 6 lulus sebagian. Release 0 ditinjau |
| M3 | Commercial intelligence dan portfolio optimization (GIS, matching, partner assessment, expansion plan) | 26 | 22 / 4 | 16 / 10 | 3–5 minggu | Selesai dengan catatan 22 Desember 2026. 24 lulus, 1 lulus dengan rancangan menunggu pengesahan, 1 lulus sebagian. PostGIS terblokir |
| M4 | Pipeline, simulasi, proposal, inbox | 17 | 14 / 3 | 8 / 9 | 2–3 minggu | Selesai dengan catatan 23 Desember 2026. 12 lulus, 3 lulus dengan uji peramban belum lengkap, 2 selesai sebagian. Release 1 ditinjau |
| M5 | Negosiasi, bidding, hold, kontrak, renewal | 12 | 11 / 1 | 6 / 6 | 3–5 minggu | Selesai dengan catatan 23 Desember 2026. 12 lulus pada lingkungan lokal. Di-commit, dipasang pada database cloud dan di-push pada hari yang sama |
| M6 | Opening, BI, atribusi, hardening, UAT | 6 | 5 / 1 | 1 / 5 | 2–3 minggu | Selesai dengan catatan 23 Desember 2026. 6 lulus pada lingkungan lokal. Release 2 ditinjau: CONDITIONALLY READY. UAT bersama pengguna belum dijalankan. Di-commit, dipasang pada database cloud dan di-push pada hari yang sama |
| Jumlah | | 94 | 83 / 11 | 55 / 39 | 15–24 minggu | |

Register lain: 10 NFR, 96 contract check (CT), 15 langkah UAT. Setelah M6: 86 CT lulus (57 di antaranya dengan penyimpangan tercatat), 6 tertahan (TD-71), 4 Belum diuji. NFR: 6 lulus (NFR-01 dan NFR-02 pada lingkungan lokal dengan target usulan; NFR-03, NFR-04, NFR-05 dan NFR-09 pada uji otomatis), 3 lulus sebagian (NFR-06, NFR-07, NFR-08), 1 tertahan menunggu keputusan (NFR-10). UAT: 15 langkah lulus pada uji otomatis, belum diuji bersama pengguna. Setelah M5 (riwayat): 80 CT lulus (51 di antaranya dengan penyimpangan tercatat), 6 tertahan (TD-71), 10 Belum diuji (M6). UAT belum dijalankan. Setelah M4 (riwayat): 59 CT lulus (35 di antaranya dengan penyimpangan tercatat), 6 tertahan (operasinya belum dibangun, TD-71), 31 Belum diuji. UAT belum dijalankan. Setelah M3 (riwayat): 41 CT lulus (21 di antaranya dengan penyimpangan tercatat), 6 tertahan layanan file, 49 Belum diuji. NFR-01 dan NFR-02 diukur secara informal (milestones/M3.md bagian 8), UAT belum dijalankan. Setelah M2 (riwayat): 28 CT lulus (11 di antaranya dengan penyimpangan tercatat), 5 tertahan layanan file, 63 Belum diuji. NFR dan UAT belum diuji secara formal. Setelah M1 (riwayat): 16 CT lulus, 80 Belum diuji.

## 3. Kondisi repository saat ini (Existing Behavior)

### 3.00000 Setelah M6

Diperiksa 23 Desember 2026. Hanya aspek yang berubah terhadap 3.0000.

| Aspek | Kondisi aktual |
|---|---|
| Modul | Modul kedelapan `src/modules/monitoring` (gerai, ekonomi, atribusi, laporan, dashboard). `pipeline` hanya berubah pada pembacaan daftar kontrak |
| Database | Migrasi 0022 sampai 0024. Dipasang pada database cloud 23 Desember 2026 (RUN-20261223-10): cloud berada pada 24 migrasi, tabel M6 kosong |
| Workspace | Halaman baru di bawah `/dashboard/outlets` dan `/dashboard/reports`; `/dashboard` menampilkan dashboard sesuai peran; halaman kontrak memuat hak Pertamina, peristiwa ekonomi dan niat renewal; halaman peluang memuat atribusi |
| API | Enam operasi kontrak baru (CT-089, CT-092 sampai CT-096). Kontrak 0.9.0 tidak diubah; penyimpangan 52 sampai 59 pada `API_M6.md` |
| Parameter | Kunci baru `monitoring` pada parameter analisis berversi, berlabel demo |
| Kamus | 4.103 kunci per bahasa; komponen klien menerima 836 kunci yang dipakainya |
| Daftar | Daftar gerai, kontrak dan pipeline berhalaman (pembagian di memori, TD-93) |
| Uji | `HANYA=m6` pada penjalan uji peramban; `tests/integration/22-release2` menjalankan lima flow F01 sampai F05; `tests/peramban/tinjau-m6.mjs` meninjau responsif, bahasa, aksesibilitas dan galat |
| Kinerja dan pemulihan | Skrip ukur di `scripts/perf/`; latihan backup dan pemulihan `scripts/db/recovery-rehearsal.mjs`, hanya untuk database lokal |
| Worker dan email | Tetap belum ada. Pemeriksaan berkala pemantauan ikut `npm run db:expiries` |
| Berkas privat | Sejak 23 Desember 2026 (setelah M6): lapisan penyimpanan `src/shared/private-store.ts` dengan pilihan `disk` (bawaan) dan `r2` (bucket R2 privat, DEC-428). Deployment dan mesin pengembang masih memakai disk sampai `FILE_STORAGE=r2` dan `R2_PRIVATE_BUCKET` diisi. Alat `npm run files:r2` memeriksa bucket dan menyalin berkas lama |
| Proposal tanpa akun | Sejak 23 Desember 2026 (setelah M6, DEC-429): Officer dapat memberlakukan brief perusahaan tanpa akun sebagai catatan NFR dan mencatat jawaban proposalnya dengan sumber dan bukti. Persetujuan sewa, reservasi dan kontrak tetap memerlukan akun perusahaan. Migrasi 0025, hanya pada database lokal saat ditulis; dipasang pada database cloud 24 Desember 2026 (RUN-20261224-02): cloud berada pada 25 migrasi. Uji peramban `HANYA=prospek` |
| Git | M6 di-commit sebagai `b6d40ad` dan di-push ke `origin/main` pada 23 Desember 2026. Penyimpanan berkas privat R2 di-commit sebagai `c24615c` dan di-push pada hari yang sama. Proposal tanpa akun (DEC-429) di-commit sebagai `a197b4b` dan di-push pada 24 Desember 2026 (RUN-20261224-02) |

### 3.0000 Setelah M5

Diperiksa 23 Desember 2026. Hanya aspek yang berubah terhadap 3.000.

| Aspek | Kondisi aktual |
|---|---|
| Modul | `src/modules/pipeline` diperluas dengan negosiasi, bidding, reservasi, kontrak dan pemeriksaan berkala transaksi. Jumlah modul tetap tujuh |
| Database | Migrasi 0018 sampai 0021, hanya pada database lokal. Belum dipasang pada database cloud |
| Berkas privat | Dokumen kontrak dan salinan bertanda tangan pada disk lokal yang sama (`FILE_STORAGE_DIR`), dibaca hanya lewat rute aplikasi |
| Workspace | Halaman baru di bawah `/dashboard/bidding` dan `/dashboard/contracts`; halaman peluang memuat negosiasi, reservasi dan perbandingan penawaran |
| API | 21 operasi kontrak baru dan empat rute di luar kontrak. Adendum OpenAPI terpisah; kontrak 0.9.0 tidak diubah |
| Parameter | Kunci baru `transaction` pada parameter analisis berversi, berlabel demo |
| Uji | `HANYA=m5` pada penjalan uji peramban. Rangkaian penuh (API dan lima uji peramban) memakan lebih dari satu jam |
| Worker dan email | Belum ada. Pemeriksaan berkala dijalankan lewat `npm run db:expiries` atau tombol pada halaman kualitas data |
| Git | M5 di-commit sebagai `0d383a2` dan di-push ke `origin/main` bersama `dfc6be7` (data uji coba) pada 23 Desember 2026 |

### 3.000 Setelah M4

Diperiksa 23 Desember 2026. Hanya aspek yang berubah terhadap 3.00.

| Aspek | Kondisi aktual |
|---|---|
| Modul | `src/modules/pipeline` ditambahkan. Tujuh modul ada: platform, governance, inventory, partner, intelligence, strategy, pipeline |
| Database | Migrasi 0012 sampai 0017. Database development di Supabase cloud (skema `brightspace`), database uji lokal |
| Berkas privat | Disk lokal `var/files` (`FILE_STORAGE_DIR`), dibaca hanya lewat rute aplikasi |
| Workspace | Halaman baru di bawah `/dashboard/pipeline`, `/dashboard/finance`, `/dashboard/proposals`, `/dashboard/inbox` |
| API | 18 operasi kontrak baru dan empat rute di luar kontrak |
| Uji | `HANYA=m4` pada penjalan uji peramban. Uji peramban M4 memakan sekitar 25 menit |
| Worker dan email | Belum ada. Pemberitahuan hanya di dalam aplikasi |
| Git | Repository lokal tanpa remote. Pekerjaan M4 di-commit lokal |

### 3.00 Setelah M3

Diperiksa 22 Desember 2026. Hanya aspek yang berubah terhadap 3.0.

| Aspek | Kondisi aktual |
|---|---|
| Modul | `src/modules/intelligence` dan `src/modules/strategy` ditambahkan. Enam modul ada: platform, governance, inventory, partner, intelligence, strategy |
| Database | Migrasi 0009 sampai 0011, 21 tabel baru. PostGIS tidak terpasang. Indeks GiST bawaan pada `point` dan `box` |
| Data lingkungan | Enrichment jaringan aktif `39d2802a-4e26-42f0-859f-4c6cc409c12d` pada `brightspace_dev`. Database uji hanya memuat enrichment fixture berlabel simulasi |
| Parameter | Enam parameter analisis, bobot sebelas kategori dan rubrik tingkat partner, semuanya versi 1 berlabel demo |
| Workspace | 13 halaman baru di bawah `/dashboard/geo`, `/dashboard/matching`, `/dashboard/analysis`, `/dashboard/portfolio`, `/dashboard/plans`, `/dashboard/brands/{id}/outlets` |
| API | 13 operasi kontrak baru dan satu rute di luar kontrak (`/api/v1/geo/map`) |
| Perintah | `npm run db:configure`, `geo:stations`, `geo:enrich`, `matching:evaluate`, `perf:m3`. `HANYA=m3` dan `PAKAI_DB=1` pada penjalan uji browser |
| Worker dan layanan file | Belum ada. Matching berjalan di dalam permintaan. Bukti berupa catatan teks |
| Git | Repository lokal tanpa remote. Pekerjaan M3 di-commit lokal |

### 3.0 Setelah M2

Diperiksa 22 Desember 2026. Hanya aspek yang berubah terhadap 3.1.

| Aspek | Kondisi aktual |
|---|---|
| Modul | `platform` (M1), `governance`, `inventory`, `partner`. Tiap modul memiliki `domain/`, `application/` dan satu `index.ts`. |
| Penyimpanan | 43 tabel. Data marketplace dibaca dari database lewat read model di memori (DEC-360). Berkas `data/*.json` menjadi sumber impor dan tidak diubah. |
| Halaman baru | `/dashboard/assets`, `/dashboard/stations/{id}`, `/dashboard/units/{id}`, `/dashboard/data`, `/dashboard/data/issues/{id}`, `/dashboard/data/batches/{id}`, `/dashboard/partners`, `/dashboard/partners/{id}`, `/dashboard/brands`, `/dashboard/brands/formats/{id}`, `/dashboard/shortlist`. |
| Marketplace | Empat label status (Tersedia, Tersewa, Akan tersedia, Perlu konfirmasi), lima cara tarif, "Belum tersedia" untuk nilai kosong, chip saringan, asal data, simpan lokasi. URL lama tetap berlaku. |
| API | 28 operasi `/api/v1` (API_M1.md, API_M2.md). |
| Otorisasi | 44 aksi pada policy. Dealer hanya bertindak pada SPBU yang mandatnya ia pegang. NFR tidak menetapkan tarif. |
| Impor | `npm run db:import -- snapshot`, `reference`, `status`, `rollback`. Impor ulang versi yang sama tidak mengubah apa pun. |
| Fixture | S1 (unit A, B dan gabungan C), S2 (tanpa tarif, on request), S3 (kontrak berakhir masih ditempati, akan tersedia, dua unit berkode sama), tiga brand, empat format, dua brief. Semuanya berlabel sintetis. |
| Bahasa | Kamus 1.295 kunci untuk workspace. Teks marketplace masih Indonesia saja. |
| Pengujian | Unit (38), integrasi (53), kontrak API (14), browser (158 dan 103). Belum ada CI. |

### 3.1 Setelah M1

Diperiksa 22 Desember 2026 pada revisi git lokal `657ac1c`. Hanya aspek yang berubah. Aspek lain tetap seperti tabel baseline di 3.2.

| Aspek | Kondisi aktual |
|---|---|
| Stack | Tetap. Ditambah `pg` dan `zod`. Node 24 ke atas dinyatakan di `engines`. |
| Halaman baru | `/register`, `/auth/activate`, `/auth/recovery`, `/auth/reset`, `/onboarding`, `/dev/mailbox` (bukan mode produksi), `/dashboard` dengan `account`, `security`, `notifications`, `organization`, `stations`, `reviews`, `audit`, `admin`. |
| API | 16 operasi `/api/v1` (API_M1.md). |
| Penyimpanan | PostgreSQL 17 pada cluster proyek (`var/pg`, port 55432): `brightspace_dev` dan `brightspace_test`. 16 tabel. Data marketplace tetap dibaca dari berkas JSON di `data/`. |
| Role | Lima: `manager`, `officer`, `dealer`, `tenant`, `admin`. Satu akun satu role. Admin tanpa hak bisnis. |
| Akun | Registrasi mandiri untuk tenant dan dealer dengan verifikasi email. Akun internal lewat undangan admin. Password dibuat pengguna (DEC-339, menunggu konfirmasi). 7 akun sintetis dari seed. |
| Sesi | Cookie `bs_session`, digest token di database, 12 jam, dicabut saat logout, reset, penonaktifan dan transfer PIC. Rem login di database. |
| Organisasi | Organisasi, keanggotaan, PIC tunggal, claim identitas dan SPBU, mandat, transfer PIC dengan persetujuan Manager. Status Verified atau Unverified. |
| Otorisasi | Policy terpusat `can(actor, action, target)` dipanggil di setiap use case. Guard halaman dan menu dari satu sumber. `proxy.ts` mengalihkan `/dashboard` dan `/onboarding` tanpa cookie. |
| Bahasa | Indonesia dan English untuk workspace, autentikasi, onboarding, navbar, email dan pesan error. Isi halaman marketplace masih Indonesia saja. |
| Email | Outbox sandbox di database. Tidak ada email nyata. |
| Pengujian | Unit (22), integrasi (19), kontrak API (10), browser (158) pada instans uji tersendiri. Belum ada CI. |
| Version control | Repository git lokal tanpa remote. |
| Konfigurasi | `.env.local` (tidak masuk git), contoh di `.env.example`. |

### 3.2 Baseline sebelum M1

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
| Technical Assumption | PostgreSQL dengan PostGIS, worker, outbox, `src/modules`, API v1, ledger sel fisik. Asumsi kerja tambahan DEC-327, DEC-328, DEC-331 sampai DEC-335 dan DEC-337. Sejak M1: DEC-338, DEC-342 sampai DEC-346 dan DEC-348 sampai DEC-351. | Paket 3, DECISIONS.md |
| Existing Behavior | Seluruh isi bagian 3 di atas. | Inspeksi repository |
| Known Limitation | Data hanya satu potret hasil salin. Ownership hanya bisa ditebak dari nomor SPBU. Management fee aktual tidak tersedia. POI tanpa koordinat. Best Use adalah hitungan replika. Daftar lengkap di [TECHNICAL_DEBT.md](TECHNICAL_DEBT.md). | Paket 1 bagian 03, inspeksi |
| Unresolved Decision | Sejak M1: DEC-339 (kebijakan password, menjawab DEC-329 sementara), DEC-340 (G01), DEC-341 (G02) dan DEC-347 (isi profil) menunggu pengesahan pengguna. DEC-330 terjawab DEC-338 sebagai asumsi kerja. Gap yang masih terbuka ada di GAPS.csv. | DECISIONS.md, GAPS.csv |

Catatan penting tentang baris K: huruf K menyatakan arah produk sudah dipilih. Rincian perilaku, ambang dan rumus pada baris itu tetap draft sampai disahkan (Paket 1 bagian 08, Paket 2 bagian 01).

## 5. Fitur yang sebagian sudah ada

Pembaruan M1: CORE-01, AUTH-03 dan ORG-01 pada tabel ini kini selesai dan lulus AC. ADM-01 lulus sebagian (uji penolakan award menunggu M5). Baris MKT dan GEO belum disentuh. Status per fitur ada di RTM.

Potret sebelum M1: tidak satu pun acceptance criteria sudah diverifikasi. Tabel ini hanya menunjukkan titik awal.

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

Tindak lanjut M1 atas tabel di atas: nomor 1 selesai (lima role). Nomor 2 diterapkan dengan Pilihan A dan menunggu konfirmasi (DEC-339). Nomor 3 selesai untuk PostgreSQL, PostGIS masih terbuka (DEC-338). Nomor 4 berjalan sesuai DEC-327. Nomor 6 berlaku pada empat AC M1. Nomor 7 selesai untuk pengembangan (outbox sandbox). Nomor 8 selesai sebagian (arsip dikecualikan dari git, masih di disk). Nomor 9 selesai sebagian (TD-28). Nomor 11 selesai. Nomor 14 ditangani dengan menahan claim atas nomor ganda (DEC-351). Nomor lain belum berubah.

Tidak ditemukan konflik antara 24 business rule dalam instruksi pengguna dan Paket 1 sampai 4. Pemetaan tiap rule ke requirement ada di IMPLEMENTATION_PLAN.md bagian 3.

## 7. Keputusan dan izin yang dibutuhkan

Hanya hal yang material. Pilihan teknis rutin dicatat sebagai asumsi kerja di DECISIONS.md dan akan dipakai kecuali dikoreksi.

Setelah M6. Nomor 29 sampai 34 pada tabel M5 dan semua nomor sebelumnya yang belum dijawab tetap berlaku:

| No. | Yang dibutuhkan | Dibutuhkan sebelum | Kondisi saat ini dan rekomendasi |
|---|---|---|---|
| 36 | Definisi laporan G07 (DEC-421, DEC-425): penyebut occupancy, unit di luar penyebut, cohort pipeline, tanggal acuan. | Angka dipakai di luar demo | Sudah berjalan sebagai asumsi kerja. Sahkan atau revisi. |
| 37 | Aturan pemantauan (DEC-418 sampai DEC-420): satu gerai per kontrak, tanggal buka dicatat satu kali, pengingat 180, 90 dan 30 hari, jendela renewal 180 hari, observasi usang setelah 90 hari. | UAT | Angka berlabel demo. Sahkan atau revisi. |
| 38 | Aturan kontribusi ekonomi (DEC-422, DEC-423): empat jenis nilai, hak Pertamina dicatat per kontrak dengan bukti, identitas pembayaran untuk rekonsiliasi, siapa yang mencatat dan mengonfirmasi. | Angka dilaporkan ke manajemen | Sudah berjalan. Perlu disahkan bersama pihak keuangan; skenario fee tetap berlabel simulasi. |
| 39 | Aturan atribusi (DEC-424): bukti untuk generated dan assisted, jendela pengamatan konversi 180 hari. | Angka dilaporkan ke manajemen | Sudah berjalan. Sahkan atau revisi. |
| 40 | Verifikasi unit hasil impor (TD-97): siapa memverifikasi dan dengan urutan apa. | Occupancy dilaporkan | 33.995 unit berstatus belum diverifikasi, sehingga occupancy pada data nyata belum dapat diukur. Rekomendasi: mulai dari SPBU pilot. |
| 41 | Penyimpangan kontrak API M6 nomor 52 sampai 59 dan sepuluh operasi yang belum tersedia (`API_M6.md` bagian 4). | Integrasi pihak lain | Putuskan: ubah kontrak, bangun, atau keluarkan dari lingkup MVP. |
| 42 | Target NFR dan lingkungan pilot: target NFR-01 dan NFR-02 masih usulan; ketersediaan (NFR-06), retensi data (NFR-10), jadwal backup (TD-96), object storage privat (TD-81), cache laporan (TD-90). | Pilot | Diukur hanya pada mesin pengembang. Tetapkan lingkungan pilot lebih dulu. |
| 43 | UAT bersama pengguna: peserta, jadwal dan data. | Pernyataan siap pakai | 15 langkah lulus pada uji otomatis; belum ada sesi dengan pengguna. |
| 46 | Rincian proposal untuk perusahaan tanpa akun (DEC-429, TD-101): apakah bukti wajib berupa berkas terlampir; apakah Manager juga boleh mencatat; apakah atribusi membedakan penerimaan yang dicatat NFR; apakah Officer boleh mengundang PIC prospek langsung. | Dipakai di luar demo | Arahnya sudah diputuskan pengguna. Rinciannya berjalan sebagai asumsi kerja: bukti teks, hanya Officer, atribusi tidak membedakan, tanpa undangan. Sahkan atau revisi. |
| 44 | Waktu commit, pemasangan migrasi 0022 sampai 0024 pada database cloud, dan push M6. | M6 dipakai di luar mesin pengembang | Terjawab 23 Desember 2026: pengguna menginstruksikan commit, migrasi dan push (RUN-20261223-10). |
| 45 | Status gerai ketika kontraknya berakhir atau diakhiri tanpa penerus (TD-98). | Angka gerai dilaporkan | Status hanya berubah lewat observasi orang, sehingga gerai tanpa kontrak berjalan tetap terhitung beroperasi. Rekomendasi: jangan tutup otomatis; tandai dan hitung terpisah, serta buka isu pada pemeriksaan berkala. |

Setelah M5 (riwayat). Nomor 35 terjawab pada 23 Desember 2026 (RUN-20261223-08); nomor 21 sampai 28 pada tabel M4 dan semua nomor sebelumnya yang belum dijawab tetap berlaku:

| No. | Yang dibutuhkan | Dibutuhkan sebelum | Kondisi saat ini dan rekomendasi |
|---|---|---|---|
| 29 | Aturan negosiasi dan bidding (DEC-407 sampai DEC-409, usulan DEC-309): bid tertutup, tenggat minimum, bid tunggal, seri, pembatalan, pengunduran diri pemenang. | UAT | Sudah berjalan sebagai asumsi kerja. Sahkan atau revisi; angka berlabel demo. |
| 30 | Lama penahanan, perpanjangan dan prioritas renewal (DEC-411, DEC-415, usulan DEC-310, TD-86). | UAT | Penahanan 72 jam dari parameter demo. Perpanjangan dan prioritas renewal belum ada. |
| 31 | Siapa yang menetapkan pemenang bila NFR menjadi penyelenggara (TD-82). | UAT | Hanya dealer pemegang mandat. Rekomendasi: pertahankan, dan wajibkan dealer bermandat aktif sebelum putaran dibuka. |
| 32 | Aturan kontrak (DEC-412 sampai DEC-414): tiga persetujuan per versi dokumen, Officer tidak menyetujui, pengakhiran hanya oleh Manager, kontrak lintas SPBU (TD-80). | UAT | Sudah berjalan. Kontrak lintas SPBU ditolak sampai diputuskan. |
| 33 | Zona waktu bisnis untuk tanggal efektif dan akhir kontrak (TD-79). | UAT | Tanggal memakai UTC; tenggat pada formulir dibaca sebagai WIB. |
| 34 | Penyimpangan kontrak API M5 nomor 37 sampai 51 dan adendum OpenAPI (DEC-417). | M6 | Putuskan: ubah kontrak atau ubah perilaku. |
| 35 | Waktu commit, pemasangan migrasi 0018 sampai 0021 pada database cloud, dan push M5; serta penyimpanan berkas sebelum M5 dipakai pada deployment (TD-81). | M5 dipakai di luar mesin pengembang | Ditahan selama mentor menguji deployment. Urutan aman: migrasi cloud, lalu push. Kontrak sungguhan jangan dibuat di deployment sebelum object storage privat. |

Setelah M4 (riwayat). Semua nomor pada tabel M1 sampai M3 yang belum dijawab tetap berlaku:

| No. | Yang dibutuhkan | Dibutuhkan sebelum | Kondisi saat ini dan rekomendasi |
|---|---|---|---|
| 21 | Rumus simulasi finansial, daftar masukan dan kriteria kelayakan bawaan (DEC-395, G04). | Angka dipakai di luar demo | Rumus `fin-v1` berjalan dan terdokumentasi. Sahkan atau revisi bersama pihak keuangan. |
| 22 | Aturan izin finansial: per metrik, per akun, paling lama 365 hari (DEC-396, DEC-311). | Pilot | Sudah berjalan. Sahkan atau revisi. |
| 23 | Peran dealer pada peluang: mengonfirmasi unit, tidak membuat peluang (DEC-393). | M5 | Sudah berjalan. Kontrak API menyebut dealer pada pembuatan peluang. |
| 24 | Setiap sisi hanya membaca evaluasinya sendiri; tenant tidak melihat skor sisi NFR (DEC-403). | M5 | Sudah berjalan sebagai pengaman kerahasiaan. |
| 25 | Rencana kerja NFR untuk mitra aktif (DEC-404, merevisi sebagian DEC-386). | M5 | Sudah berjalan karena diminta skenario demo. |
| 26 | Penyimpanan berkas privat dan kebijakan email (DEC-397, TD-66, TD-67). | M6 | Disk lokal dan notifikasi di dalam aplikasi. |
| 27 | Penyimpangan kontrak API M4 nomor 27 sampai 36 (`API_M4.md`). | M6 | Putuskan: ubah kontrak atau ubah perilaku. |
| 28 | Cakupan deployment Vercel (DEC-405, TD-77): demo tertutup atau terbuka, dan siapa yang boleh masuk. | Alamat deployment dibagikan ke orang lain | Pengguna sudah memasang aplikasi di Vercel. Rekomendasi: aktifkan perlindungan akses Vercel, pertahankan pita "Replika prototipe" dan noindex, pastikan repository GitHub privat. DEC-339 mengandaikan pemakaian lokal dan perlu ditinjau ulang. |

Setelah M3. Nomor 8 sampai 13 pada tabel M2 dan nomor 1 sampai 4 dan 7 pada tabel M1 belum dijawab dan tetap berlaku:

| No. | Yang dibutuhkan | Dibutuhkan sebelum | Kondisi saat ini dan rekomendasi |
|---|---|---|---|
| 15 | Izin memasang PostGIS (DEC-372, G24). | Penutupan M3.1 | Terblokir. Homebrew mengubah 120 paket pengguna, unduhan biner alternatif ditolak pengaman lingkungan, Docker tidak berjalan. Rekomendasi: pengguna memasang sendiri atau memberi izin eksplisit. Mesin pengganti berjalan dan teruji. |
| 21 | Region database cloud (DEC-391, TD-64). | `switch` | Terjawab 22 Desember 2026: tetap di proyek Tokyo. `switch` dijalankan. |
| 22 | Cara database uji memperoleh PostGIS (TD-62). | TD-50 | Rekomendasi: pengguna menjalankan sendiri `sh scripts/db/postgis.sh build` lalu `install`. |
| 16 | Pengesahan parameter analisis (G25): bobot matching per kategori, ambang matriks, aturan archetype, rubrik AHP, ambang kuadran, pita ukuran format. | Pemakaian hasil untuk keputusan | Semua berlabel demo. NFR Manager menerbitkan versi approved lewat `/dashboard/analysis`. |
| 17 | Sumber dan rilis data lingkungan untuk pilot, serta ketersediaan data mobilitas (G12, DEC-373). | Pilot | Overture 2026-10-21.0 dan WorldPop 2026 dipakai dari berkas lokal. Mobilitas tidak tersedia. |
| 18 | Pemetaan kategori tempat ke kategori usaha (DEC-376). | Pemakaian Best Use dan matching | Pemetaan kerja. Lima kategori usaha tanpa bukti supply. |
| 19 | Pengesahan lifecycle brief pada matching (DEC-382, bersama DEC-361). | Pilot | Sudah berjalan dari usulan G03. |
| 20 | Skenario management fee (DEC-384). | Portfolio Optimization tingkat opportunity pada M4 | Hanya skenario simulasi Rp6 juta dari contoh Paket 4. |

Setelah M2 (riwayat). Nomor 1 sampai 4 dan 6 sampai 7 pada tabel M1 di bawah belum dijawab dan tetap berlaku. Nomor 5 (G19) sudah berjalan dari usulan. Nomor 14 (ruang disk) tetap berlaku:

| No. | Yang dibutuhkan | Dibutuhkan sebelum | Kondisi saat ini dan rekomendasi |
|---|---|---|---|
| 8 | Perlakuan nilai 0 di sumber (DEC-356, G19). | Matching pada M3 | Sudah berjalan: nilai 0 disimpan kosong dengan catatan. Nilai asli ada di baris sumber. Sahkan atau revisi. |
| 9 | Siapa yang membuat data berstatus Verified (DEC-359). | Matching pada M3 | Usulan: pernyataan dealer bermandat dan verifikasi Officer. Perlu konfirmasi. |
| 10 | Siklus brief dan aturan kriteria privat (DEC-361, G03). | Matching pada M3 | Sudah berjalan dari usulan GAPS.csv. Termasuk: NFR mengetahui bahwa batas sewa dinyatakan, tanpa nilainya. |
| 11 | Daftar kriteria brief (DEC-362) dan ambang kesegaran data (DEC-365). | Rancangan matching M3 | Usulan teknis. |
| 12 | Pemilik data dan aturan penyelesaian antrean rekonsiliasi (G22). | Transaksi pada M5 | 2.423 unit berkode ganda tertahan. |
| 13 | Perbaikan kontrak OpenAPI: batas `lat` dan `lng`, bukti berupa berkas (G23). | M4 | Lihat API_M2.md bagian 2 dan 3. |
| 14 | Ruang disk mesin pengembangan (99% terpakai). | M3 | Kosongkan sebelum memasang PostGIS dan data GIS. |

Setelah M1:

| No. | Yang dibutuhkan | Dibutuhkan sebelum | Kondisi saat ini dan rekomendasi |
|---|---|---|---|
| 1 | Kebijakan password (DEC-339). | M2 | Pilihan A sudah berjalan dengan pengaman lokal. Rekomendasi: sahkan A untuk lingkungan lokal. |
| 2 | Rancangan transfer PIC (DEC-340, G01). | M2 | Sudah berjalan dari usulan GAPS.csv. Sahkan atau revisi. |
| 3 | Rancangan mandat (DEC-341, G02). | DGV-03 pada M2 | Sudah berjalan dari usulan GAPS.csv. Sahkan atau revisi. |
| 4 | Isi Basic Business Profile (DEC-347), termasuk arti "jenis usaha" untuk dealer. | PRT pada M2 | Daftar field saat ini usulan. |
| 5 | Perlakuan nilai 0 di sumber (G19). | Impor data pada M2 | Luas, tinggi, panjang, lebar dan daya bernilai 0 diperlakukan sebagai tidak diketahui. |
| 6 | Cara memasang PostGIS. | M3 | Pasang pada cluster proyek. Perlu izin memasang paket. |
| 7 | Izin menghapus `Archive.zip` dan berkas akun lama (G15, TD-30). | Tidak mendesak | Hapus setelah tidak diperlukan. |

Sebelum M1 (riwayat). Nomor 1 dan 2 terjawab oleh otorisasi M1 (DEC-338, DEC-343), nomor 3 dan 4 pindah ke tabel di atas:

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
| Alokasi ganda. | Uji 50 pasang reservasi serentak gagal. | Ledger sel fisik dan constraint database sejak M2. Sejak M5 diuji: 50 dari 50 pasangan menghasilkan tepat satu penahanan. |
| Kode dan skema database tidak sejalan pada deployment. | Kode M5 terpasang sebelum migrasi 0018 sampai 0021 ada di database cloud. | Migrasi cloud lebih dulu, lalu push. Keduanya menunggu keputusan pengguna. |
| Dokumen kontrak hilang pada deployment serverless. | Kontrak ditandatangani pada deployment sebelum berkas dipindah. | TD-81: object storage privat sebelum M5 dipakai di sana. Kodenya tersedia sejak 23 Desember 2026 (DEC-428); risiko tetap ada sampai bucket dipasang pada deployment. |
| Angka laporan dibaca sebagai fakta bisnis. | Occupancy 0 atau nilai kontrak sintetis dikutip di materi. | Setiap angka memuat penyebut, tanggal acuan dan label jenis nilai; data transaksi sintetis berlabel; TD-97. |
| Kode M6 terpasang sebelum migrasinya. | Kode M6 di-push sebelum migrasi 0022 sampai 0024 ada di database cloud. | Migrasi cloud lebih dulu, lalu push. Dijalankan dalam urutan itu pada 23 Desember 2026 (RUN-20261223-10). |
| Pulih dari kegagalan belum teruji di luar mesin pengembang. | Lingkungan pilot berjalan tanpa jadwal backup. | Latihan lokal lulus (RUN-20261223-09); TD-96 sebelum pilot. |
| Tumpang tindih dengan fitur Brightspace asli. | Fitur diklaim baru padahal sudah ada. | Brightspace asli sudah menyediakan Best Use dan, untuk tenant, panel analitik POI, trafik dan demografi. Posisikan GEO sebagai penguatan, bukan fitur baru. |

## 9. Langkah berikutnya

M6 selesai dengan catatan pada lingkungan lokal dan Release 2 ditinjau dengan keputusan CONDITIONALLY READY. Tidak ada milestone berikutnya dalam rencana; pekerjaan sesudah ini mengikuti syarat pada `RELEASE_2_REVIEW.md`. Urutan yang direkomendasikan:

1. Pengguna meninjau `RELEASE_2_REVIEW.md`, `KNOWN_LIMITATIONS.md` dan `milestones/M6.md` bagian 8, lalu memutuskan nomor 36 sampai 45 pada bagian 7.
2. Selesai 23 Desember 2026: commit, migrasi cloud 0022 sampai 0024, lalu push, dalam urutan itu (RUN-20261223-10). Yang tersisa: mencoba alur M6 pada deployment dengan akun uji coba.
3. Demo lima flow mengikuti `DEMO_GUIDE.md` bagian 8 dan 9 pada server lokal, lalu UAT U01 sampai U15 bersama pengguna dengan `USER_GUIDE.md`.
4. Verifikasi unit pada SPBU pilot agar occupancy terukur (TD-97).
5. Sebelum pilot: nyalakan object storage privat (kodenya ada sejak 23 Desember 2026, DEC-428; yang tersisa pada TD-81: bucket dari pengguna, penyalinan berkas lama, percobaan pada deployment, dan jalur unggah di atas 4,5 MB), jadwal backup dan latihan pemulihan pada lingkungan itu (TD-96), zona waktu bisnis (TD-79), pengukuran kinerja pada database cloud (TD-64), cache laporan bila beban menuntut (TD-90).

Riwayat (setelah M5). M5 selesai dengan catatan dan sudah dipasang pada database cloud serta deployment. M6 tidak dimulai sebelum ada instruksi. Urutan yang direkomendasikan saat itu:

1. Pengguna meninjau `milestones/M5.md` bagian 8, lalu memutuskan nomor 29 sampai 35 pada bagian 7.
2. Selesai 23 Desember 2026: commit, migrasi cloud 0018 sampai 0021, lalu push, dalam urutan itu (RUN-20261223-08). Yang tersisa: mencoba alur M5 pada deployment dengan akun uji coba.
3. Sebelum M5 dipakai untuk kontrak sungguhan pada deployment: TD-81 (object storage privat) dan TD-79 (zona waktu bisnis).
4. UAT U07 dan U11 sampai U15 pada server lokal.
5. Slice pertama M6 sesuai `milestones/M6.md`.

Riwayat (setelah M4). M4 selesai dengan catatan dan Release 1 sudah ditinjau. M5 tidak dimulai sebelum ada instruksi. Urutan yang direkomendasikan saat itu:

1. Pengguna meninjau `RELEASE_1_REVIEW.md` dan `milestones/M4.md` bagian 8, lalu memutuskan nomor 21 sampai 27 pada bagian 7.
2. Demo dijalankan mengikuti `DEMO_GUIDE.md` pada server dev, lalu UAT U04 sampai U06 dan U09.
3. TD-62 diputuskan (PostGIS untuk database uji), kinerja pada database cloud diukur (TD-64, TD-75).
4. Slice pertama M5 sesuai `milestones/M5.md`.

Riwayat (setelah M3). M3 selesai dengan catatan. M4 tidak dimulai sebelum ada instruksi. Urutan yang direkomendasikan saat itu:

1. Pengguna meninjau `milestones/M3.md` bagian 8 dan dua dokumen metodologi, lalu memutuskan nomor 15 sampai 20 pada bagian 7.
2. Database development sudah dipindah ke Supabase cloud (DEC-391, selesai 22 Desember 2026). Berikutnya: TD-64 butir 1 sampai 3 (mengurangi bolak-balik kueri), lalu TD-62 diputuskan dan TD-50 dikerjakan serta dibandingkan dengan uji oracle. Butir semula ("PostGIS dipasang, perlu izin") digantikan oleh jalur ini.
3. NFR Manager menerbitkan parameter berlabel approved.
4. UAT U01, U04 dan U10 dijalankan pada server dev.
5. Slice pertama M4 sesuai `milestones/M4.md`, dimulai dari layanan file yang membuka enam operasi API tertahan.

Riwayat (setelah M2). M2 selesai dan Release 0 sudah ditinjau. M3 tidak dimulai sebelum ada instruksi. Urutan yang direkomendasikan saat itu:

1. Pengguna meninjau `milestones/M2.md` bagian 8 dan `RELEASE_0_REVIEW.md`, lalu memutuskan butir pada bagian 7.
2. UAT U01, U02 dan U03 dijalankan pada server dev.
3. Ruang disk dikosongkan dan PostGIS dipasang (perlu izin).
4. Slice pertama M3 sesuai `milestones/M3.md`.

Riwayat (setelah M1). Urutan yang direkomendasikan saat itu:

1. Pengguna meninjau laporan M1 dan memutuskan nomor 1 sampai 5 pada bagian 7.
2. Slice pertama M2 sesuai `milestones/M2.md`: adapter database untuk katalog, lalu impor potret sebagai source batch dengan karantina.
3. Operasi API pendukung yang tertunda (`GET /versions/{id}`, `POST /organizations`, cursor) dibangun bersama slice M2 yang membutuhkannya.

Riwayat (setelah M0): menunggu instruksi M1 dan keputusan nomor 1 dan 2 pada bagian 7. Urutan yang direkomendasikan saat itu:

1. Slice M1-0 • fondasi teknis (version control, environment, database dan migrasi, kerangka test). Tidak mengubah perilaku aplikasi.
2. Slice M1-1 • akun dan sesi pindah ke database, UX login tidak berubah.
3. Story CORE-01 sebagai story RTM pertama menuju Definition of Ready.

Rincian persiapan ada di IMPLEMENTATION_PLAN.md bagian 10.

## Riwayat dokumen

| Tanggal | Perubahan |
|---|---|
| 2026-12-22 | Dibuat dari pembacaan Paket 1 sampai 4 dan inspeksi repository (RUN-20261222-01). |
| 2026-12-22 | M0 selesai: status, hasil baseline RUN-20261222-02, temuan 13 sampai 16, G19 sampai G21. Koreksi: luas bernilai 0 (bukan kosong) pada 912 baris, daya kosong 6.221 dan nol 4.534. |
| 2026-12-22 | M1 selesai: ringkasan, status milestone, kondisi repository 3.1, keputusan yang dibutuhkan dan langkah berikutnya diperbarui. Isi sebelum M1 dipertahankan sebagai riwayat. |
| 2026-12-22 | M2 selesai dan Release 0 ditinjau: ringkasan, status milestone, kondisi repository 3.0, keputusan nomor 8 sampai 14 dan langkah berikutnya ditambahkan. Isi sebelum M2 dipertahankan sebagai riwayat. |
| 2026-12-22 | M3 selesai dengan catatan: ringkasan, status milestone, kondisi repository 3.00, keputusan nomor 15 sampai 20 dan langkah berikutnya ditambahkan. Isi sebelum M3 dipertahankan sebagai riwayat. |
| 2026-12-22 | Setelah M3: keputusan pindah ke Supabase cloud (DEC-391), keputusan nomor 21 dan 22, langkah berikutnya nomor 2 diperbarui. Nomor 15 dipertahankan sebagai riwayat. |
| 2026-12-22 | `switch` dijalankan: aplikasi memakai database cloud di Tokyo. Nomor 21 terjawab. TD-64 dan TD-65 mencatat dampak kinerja. |
| 2026-12-23 | M4 selesai dengan catatan dan Release 1 ditinjau: ringkasan, status milestone, kondisi repository 3.000, keputusan nomor 21 sampai 27 dan langkah berikutnya ditambahkan. Isi sebelum M4 dipertahankan sebagai riwayat. |
| 2026-12-23 | Setelah M4: deployment Vercel oleh pengguna dicatat (DEC-405, TD-77), keputusan nomor 28 ditambahkan. |
| 2026-12-23 | M5 selesai dengan catatan pada lingkungan lokal: ringkasan, status milestone, kondisi repository 3.0000, keputusan nomor 29 sampai 35, risiko dan langkah berikutnya ditambahkan. Isi sebelum M5 dipertahankan sebagai riwayat. |
| 2026-12-23 | Setelah M5: commit `0d383a2`, migrasi cloud 0018 sampai 0021 dan push dicatat (instruksi pengguna, RUN-20261223-08). Pernyataan "belum di-commit" dan "belum dipasang di cloud" pada ringkasan, tabel milestone, kondisi repository dan langkah berikutnya diganti. |
| 2026-12-23 | M6 selesai dengan catatan pada lingkungan lokal dan Release 2 ditinjau (CONDITIONALLY READY): ringkasan, status milestone, kondisi repository 3.00000, keputusan nomor 36 sampai 45, risiko dan langkah berikutnya ditambahkan (RUN-20261223-09). Isi sebelum M6 dipertahankan sebagai riwayat. |
| 2026-12-23 | Setelah M6: commit `b6d40ad`, migrasi cloud 0022 sampai 0024 dan push dicatat (instruksi pengguna, RUN-20261223-10). Pernyataan "belum di-commit" dan "belum dipasang di cloud" pada kepala dokumen, ringkasan, tabel milestone, kondisi repository, keputusan nomor 44 dan langkah berikutnya diganti. |
| 2026-12-23 | Setelah M6: penyimpanan berkas privat di bucket R2 privat ditambahkan ke kode atas instruksi pengguna (DEC-428, RUN-20261223-11). Baris berkas privat pada 3.00000, risiko dokumen kontrak dan langkah nomor 5 diperbarui. Belum dinyalakan: menunggu bucket dari pengguna. |
| 2026-12-23 | Setelah M6: proposal untuk perusahaan tanpa akun dibangun atas keputusan pengguna (DEC-429, RUN-20261223-12). Baris pada 3.00000 dan keputusan nomor 46 ditambahkan. Migrasi 0025 belum dipasang pada database cloud saat catatan ini ditulis. |
| 2026-12-24 | Setelah M6: daftar brand kini menandai brief yang dicatat NFR (kelanjutan DEC-429, RUN-20261224-01); uji peramban prospek menjadi 40 pemeriksaan dan regresi penuh 791 pemeriksaan lulus. TD-103 dicatat. Belum di-commit; migrasi 0025 belum dipasang pada database cloud. |
| 2026-12-24 | Setelah M6: proposal tanpa akun di-commit (`a197b4b`), migrasi 0025 dipasang pada database cloud, lalu di-push, dalam urutan itu (instruksi pengguna "commit, push dan migrasi", RUN-20261224-02). Kepala dokumen, baris Proposal tanpa akun dan baris Git diperbarui; pernyataan "belum di-commit" pada dua baris riwayat di atas menggambarkan keadaan saat ditulis. |
