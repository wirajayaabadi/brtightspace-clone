# Brightspace • Development Readiness

Versi 0.9 • 22 Desember 2026 • Draft untuk review.

Salin folder docs/brightmatch ke repository yang disetujui setelah membandingkan file bernama sama. Pertahankan instruksi AGENTS.md repository. Paket ini berisi dokumentasi, tanpa source aplikasi, kredensial atau data transaksi.

## Mulai dari sini

1. Baca Brightspace_Paket_4.md bagian 02 dan 10 untuk M0. Gunakan MASTER_PROMPT.md dalam mode review sampai scope perubahan disepakati.
2. Filter Brightspace_Paket_4_RTM.csv berdasarkan milestone. Ada 94 baris fungsional dari 19 epic. M1 hingga M6 masing-masing memuat 12, 21, 26, 17, 12 dan 6 baris. M0 merupakan persiapan lintas modul di luar 94 baris.
3. Kolom Asal K menunjukkan keputusan arah produk dan U adalah usulan. M dan S pada Prioritas berarti Must dan Should sementara. 83 Must dan 11 Should belum menyatakan jumlah jam kerja. Detail BR dan desain baru tetap perlu review.
4. Dependensi awal berisi ID fitur atau milestone yang mendahului. Kolom API terkait menunjukkan kandidat integrasi. Beberapa acceptance criteria memerlukan UI, worker dan transisi yang belum ada pada API. Periksa GAPS.csv dan validasi respons sebelum menerima story.
5. Gunakan NFR.csv, API_CHECKS.csv dan UAT.csv untuk pemeriksaan tambahan. CT memetakan operasi HTTP ke kontrak, berbeda dari TC yang menguji hasil bisnis. ID US-P4 memperinci enam user story inti Paket 2. Kode role API mengikuti Paket 3. Data CSV memakai UTF-8 BOM dengan pemisah koma.
6. Gunakan EVIDENCE.md untuk hasil aktual. Jangan menyalin informasi pribadi, token, bukti transaksi nyata, nilai privat atau dokumen sumber ke repository.

## Referensi

- Brightspace_Paket_1.md memuat BRD, PRD dan scope.
- Brightspace_Paket_2.md memuat SRS, aturan dan contoh perhitungan.
- Brightspace_Paket_3.md memuat desain teknis usulan dan ERD Mermaid.
- Brightspace_Paket_3_OpenAPI.yaml adalah kontrak draft v0.9.0.
- Brightspace_Paket_4.md memuat strategi, fixture, gate dan roadmap.
- SCORING_METHODOLOGY.md memuat rumus, parameter dan keterbatasan Best Use, matching, Portfolio Optimization dan rencana ekspansi (sejak M3).
- GEOSPATIAL_METHODOLOGY.md memuat sumber, radius, pita jarak, estimasi penduduk, cakupan dan mesin spasial (sejak M3).
- FINANCIAL_METHODOLOGY.md memuat masukan, rumus, nilai yang tidak terdefinisi, reproduksi dan aturan kerahasiaan simulasi finansial (sejak M4).
- DEMO_GUIDE.md memuat alur demonstrasi Release 1 dua belas langkah dengan akun sintetis (sejak M4).
- ERD_M5.md memuat ERD model transaksi yang dibangun pada M5 (penawaran, bidding, reservasi, kontrak) beserta aturan integritas pada tingkat database. Dibangkitkan dari berkas migrasi.
- Brightspace_Paket_3_OpenAPI_M5_addendum.yaml adalah adendum atas kontrak 0.9.0 untuk operasi M5 di luar kontrak dan isi permintaan yang lebih rinci. Kontrak 0.9.0 tidak diubah. Penyimpangan per operasi ada di API_M1.md sampai API_M5.md.
- ERD_M6.md memuat ERD pemantauan gerai, ekonomi dan atribusi yang dibangun pada M6. Dibangkitkan dari berkas migrasi.
- API_M1.md sampai API_M6.md memuat operasi yang tersedia per milestone dan penyimpangannya dari kontrak 0.9.0.
- RELEASE_0_REVIEW.md, RELEASE_1_REVIEW.md dan RELEASE_2_REVIEW.md memuat tinjauan rilis. Release 1 adalah preview. Release 2 adalah tinjauan Integrated Commercial MVP dan memuat keputusan kesiapannya.
- TEST_REPORT.md memuat hasil stabilisasi M6: regresi, izin per peran, privasi, responsif, lokalisasi, aksesibilitas, penanganan galat dan latihan pemulihan.
- PERFORMANCE_REPORT.md memuat hasil ukur terhadap NFR.csv dan optimasi yang dilakukan.
- KNOWN_LIMITATIONS.md merangkum hal yang belum dilakukan, tidak dijamin atau sengaja dibatasi.
- USER_GUIDE.md adalah panduan pemakaian per peran.
- DEVELOPMENT_STATUS.md adalah titik mulai untuk kondisi terkini. Laporan per milestone ada di milestones/.

Jika ada konflik, catat dalam DECISIONS.md. Keputusan terbaru yang dikonfirmasi pengguna menjadi acuan sesuai lingkupnya. Persetujuan desain aplikasi tidak memberikan izin akses ke data atau sistem Pertamina.
