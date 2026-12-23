# Laporan Uji • BrightMatch M6.6 (System Stabilization)

Status: selesai pada lingkungan lokal • Bukti: RUN-20261223-09 • Terakhir diperbarui: 23 Desember 2026

Laporan ini merangkum pengujian stabilisasi sebelum Release 2 Review. Sumber kebenaran per baris tetap register: `Brightspace_Paket_4_RTM.csv` (94 requirement), `API_CHECKS.csv` (96 contract check), `UAT.csv` (15 langkah) dan `NFR.csv` (10 target mutu). Arti status: **Passed** dijalankan dan sesuai; **Failed** dijalankan dan tidak sesuai; **Blocked** tidak dapat dijalankan karena prasyarat di luar kode; **Not Tested** dapat dijalankan tetapi belum.

## 1. Ringkasan

| Jenis pengujian (instruksi M6.6) | Cara | Hasil | Status |
|---|---|---|---|
| Full regression | Seluruh rangkaian pada kode akhir, database uji dibangun ulang | 182 unit, 186 integrasi, 29 API, 751 pemeriksaan peramban; 0 gagal | Passed |
| Functional | Uji unit aturan murni dan uji integrasi use case | 182 dari 182; 186 dari 186 | Passed |
| Integration | 22 berkas uji integrasi pada PostgreSQL nyata, termasuk lima flow lintas modul | 186 dari 186 | Passed |
| API contract | 86 operasi lewat HTTP, schema jawaban divalidasi terhadap OpenAPI 0.9.0 | 29 dari 29 | Passed; 6 operasi Blocked, 4 Not Tested |
| End-to-end | Chrome headless pada build produksi, login manual per peran, enam rangkaian | M1 158, M2 103, M3 153, M4 124, M5 106, M6 107 | Passed |
| Role permission | Uji negatif per peran pada setiap lapisan | Bagian 3 | Passed |
| Data privacy | Uji isolasi organisasi, masukan finansial, omzet, bid tertutup, berkas, audit | Bagian 4 | Passed |
| Responsive | Tinjauan peramban pada 360 dan 1366 px | Bagian 5 | Passed |
| Localization | Kamus dua bahasa dan tinjauan halaman dalam bahasa Inggris | Bagian 5 | Passed sebagian |
| Error handling review | Uji penolakan pada API dan tinjauan halaman galat | Bagian 6 | Passed; satu temuan S3 |
| Accessibility review | Tinjauan otomatis: label, nama tindakan, heading, keyboard | Bagian 5 | Passed sebagian; pembaca layar dan kontras Not Tested |
| Backup and recovery rehearsal | `scripts/db/recovery-rehearsal.mjs` pada lingkungan uji | 8 dari 8 pemeriksaan | Passed (lingkungan uji) |
| UAT bersama pengguna | — | Belum dijadwalkan | Not Tested |

Tidak ada uji yang dilewati, dinonaktifkan atau dilonggarkan untuk mendapatkan hasil ini. Angka di atas berasal dari rangkaian penuh ketiga; dua rangkaian sebelumnya tidak bersih, dan sebab serta perbaikannya (pada uji dan penjalan uji, bukan pada aplikasi) dijelaskan pada bagian 2 dan 8.

## 2. Regresi penuh

Lingkungan: macOS, Apple M1, Node 24.4.1, PostgreSQL 17 lokal (`brightspace_test`, dibangun ulang oleh penjalan uji), build produksi Next.js 16.5.3. Fixture sintetis berlabel. Urutan: type check, unit, integrasi, lalu `npm run uji-peramban` (build, API, enam rangkaian peramban).

| Rangkaian | Perintah | Jumlah | Lulus | Gagal | Baseline M5 |
|---|---|---|---|---|---|
| Type check | `npx tsc --noEmit` | — | bersih | — | bersih |
| Unit | `npm test` | 182 | 182 | 0 | 149 |
| Integrasi | `npm run test:integration` | 186 | 186 | 0 | 149 |
| Kontrak API | `npm run test:api` (bagian dari `uji-peramban`) | 29 | 29 | 0 | 28 |
| Peramban M1 | `uji.mjs` | 158 | 158 | 0 | 158 |
| Peramban M2 | `uji-m2.mjs` | 103 | 103 | 0 | 103 |
| Peramban M3 | `uji-m3.mjs` | 153 | 153 | 0 | 153 |
| Peramban M4 | `uji-m4.mjs` | 124 | 124 | 0 | 124 |
| Peramban M5 | `uji-m5.mjs` | 106 | 106 | 0 | 106 |
| Peramban M6 | `uji-m6.mjs` | 107 | 107 | 0 | baru |

Jumlah pemeriksaan M1 sampai M5 sama dengan baseline penutupan M5 (RUN-20261223-07): tidak ada pemeriksaan yang hilang setelah perubahan M6 pada tata letak dashboard, kamus klien dan pembagian halaman. Galat konsol peramban: tidak ada pada keenam rangkaian.

Riwayat rangkaian peramban pada kode akhir:

| Rangkaian | Hasil | Sebab dan tindakan |
|---|---|---|
| Penuh pertama | API 29 dari 29; M1 158, M2 103, M3 153, M4 124, M5 106 lulus; M6 106 lulus, 1 gagal | Lihat dua baris berikut |
| M6 diulang tiga kali | Dua kali berhenti pada login tenant, satu kali 107 lulus | Tab uji tersembunyi saat layar mesin tidur: bagian halaman yang di-stream tidak ditampilkan, dialog login tidak terbuka. Penjalan peramban diperbaiki (bagian 8 butir 10); probe 14 dari 14 putaran |
| Penuh kedua, penjalan sudah diperbaiki | API 29; M1 sampai M5 lulus dengan jumlah yang sama; M6 106 lulus, 1 gagal | Pemeriksaan "dashboard tenant berbahasa Inggris" mengharapkan angka tetap 1 gerai beroperasi; sesudah uji M5 angkanya 2 dan itu benar menurut data. Uji diperbaiki (bagian 8 butir 11); temuan produknya dicatat (butir 12) |
| M5 lalu M6 pada database yang sama; M6 pada database baru | M6 107 lulus, 0 gagal pada keduanya | Perbaikan uji diverifikasi pada dua keadaan data |
| Penuh ketiga | Tabel di atas | Hasil yang dilaporkan |

Uji baru pada M6:

| Lapisan | Berkas | Jumlah | Isi |
|---|---|---|---|
| Unit | `m6-monitoring`, `m6-economics`, `m6-reports`, `paging`, `i18n` (1 uji baru) | 33 | Aturan status gerai, ambang pengingat, rekonsiliasi referensi, pembagian nilai kontrak, klasifikasi unit, atribusi, pembagian halaman, keluarga kunci untuk klien |
| Integrasi | `19-monitoring` | 10 | Onboarding, pembukaan, observasi tanpa omzet, lingkup pembaca, isu, pengingat, perpanjangan dan retensi, riwayat ekspansi |
| Integrasi | `20-economics` | 10 | Siapa boleh mencatat, satu fee dua entitas, laporan serentak, nilai berbeda ditahan, referensi ambigu, pembatalan, aturan bisnis 21, empat jenis nilai, bacaan para pihak |
| Integrasi | `21-reports` | 10 | Hak baca laporan, penyebut occupancy, unit gabungan, rincian yang berjumlah sama, AC-085, AC-090, AC-088, cohort, ukuran bisnis, dashboard per peran |
| Integrasi | `22-release2` | 7 | F01 sampai F05, keadaan akhir lintas modul, jejak audit (NFR-05) |
| API | `api.test.mjs` | 1 | Enam operasi M6 dengan header, penolakan dan schema |
| Peramban | `uji-m6.mjs` | 107 | Enam peran berganti lewat login manual; pemantauan, ekonomi, laporan, atribusi, dashboard |

## 3. Izin per peran

Otorisasi diputuskan di use case pada setiap permintaan, dari satu tabel policy. Uji negatif yang dijalankan:

| Aturan | Diuji pada | Hasil |
|---|---|---|
| Admin tidak memiliki hak bisnis pada tindakan apa pun | Unit policy (semua tindakan bisnis); integrasi 01, 10, 15, 19, 21; API; peramban M1 dan M6 | Passed |
| Dealer hanya atas SPBU bermandat; mandat dibaca ulang pada setiap langkah | Integrasi 02, 04, 14, 15, 17, 19, 22 (F03); peramban M2, M5, M6 | Passed |
| Mandat yang dicabut tidak dapat menyetujui, menetapkan atau menahan | Integrasi 14, 15, 17 | Passed |
| Tenant hanya atas organisasinya; hanya PIC untuk keputusan | Integrasi 02, 05, 09, 14, 15, 19 | Passed |
| Officer menyiapkan dan tidak memutuskan: tidak menetapkan pemenang, tidak menyetujui kontrak, tidak memutuskan rekonsiliasi | Integrasi 15, 18, 20, 22; peramban M5, M6 | Passed |
| Manager memutuskan hal strategis, hak Pertamina dan rekonsiliasi; tidak menetapkan pemenang tanpa mandat | Integrasi 08, 15, 20 | Passed |
| Laporan, ekonomi dan atribusi hanya untuk NFR | Integrasi 20, 21; API M6 (403 untuk tenant, dealer, admin); peramban M6 | Passed |
| Pihak di luar lingkup tidak mengetahui keberadaan objek (404) | Integrasi dan API pada setiap modul | Passed dengan catatan: empat use case M3 dan modul inventaris menjawab `forbidden` (TD-56) |

Yang tidak diuji: peran ganda pada satu akun (tidak ada pada model: satu akun satu peran).

## 4. Privasi data

| Data | Aturan | Diuji pada | Hasil |
|---|---|---|---|
| Masukan finansial tenant | Hanya tenant pemilik; NFR membaca metrik yang diizinkan per akun sampai izin dicabut atau kedaluwarsa | Integrasi 10 (AC-067, AC-069, AC-070); API M4; peramban M4 | Passed |
| Omzet tenant | Opsional; hanya dari tenant; NFR hanya bila dibagikan; dealer tidak pernah | Integrasi 19, 22 (F02); API M6; peramban M6 | Passed |
| Bid tertutup | Sebelum tenggat hanya jumlah bid; peserta hanya bidnya sendiri; tetap tertutup bila dibatalkan | Integrasi 15; API M5; peramban M5 | Passed |
| Hak Pertamina dan fee | Dealer dan tenant hanya membaca sewa kontraknya sendiri | Integrasi 20; peramban M6 | Passed |
| Catatan internal dan penilaian NFR | Tidak ikut pada pratinjau, proposal terkirim atau PDF | Integrasi 11 (AC-072); peramban M4 | Passed |
| Berkas privat | Tidak ada tautan pembawa hak; hak diputuskan pada setiap baca; setiap baca dicatat | Integrasi 11, 12, 18 (G08) | Passed |
| Outlet yang dideklarasikan brand | Privat bagi organisasi brand | Integrasi 06 (AC-039) | Passed |
| Jejak audit | Metadata tanpa password, token, masukan finansial, nilai sewa atau omzet | Integrasi 22 (NFR-05); peramban M6; API ("no response carries a password, a hash or a token digest") | Passed |
| Jawaban API laporan | Tidak memuat omzet atau masukan privat | API M6 | Passed |
| Kredensial | Password akun sintetis tidak pernah dicetak oleh skrip uji atau laporan | Tinjauan skrip | Passed |

Yang belum: kategori data, tujuan, pemilik dan masa simpan belum disetujui (NFR-10, Blocked). Belum ada penghapusan data atas permintaan dan belum ada ekspor data per organisasi.

## 5. Responsif, lokalisasi dan aksesibilitas

Tinjauan dijalankan oleh `tests/peramban/tinjau-m6.mjs` setelah regresi, pada keadaan database yang ditinggalkan uji peramban (ada kontrak, gerai, isu dan penerimaan). Skrip hanya membaca.

Cakupan: 100 pemuatan dari 25 halaman: tiga halaman publik (beranda, daftar lahan, peta jelajah) dan halaman workspace NFR Manager (7), NFR Officer (5), Dealer Owner (5) dan Corporate Tenant (5), yaitu dashboard peran, laporan, pipeline, kualitas data, SPBU, daftar dan rincian gerai, daftar dan rincian kontrak. Setiap halaman dibuka dalam bahasa Indonesia dan Inggris pada 360×740 dan 1366×768.

| Pemeriksaan | Hasil pada 100 pemuatan | Status |
|---|---|---|
| Halaman melebar ke samping pada 360 dan 1366 px | 0 | Passed |
| Elemen di luar wadah gulir yang melewati tepi layar | 0 | Passed |
| Isian tanpa label | 0 | Passed |
| Tombol atau tautan tanpa nama | 0 | Passed |
| Gambar tanpa atribut alt | 0 | Passed |
| Id ganda pada satu halaman | 0 | Passed |
| Tabel tanpa sel judul | 0 | Passed |
| `tabindex` positif | 0 | Passed |
| Satu landmark `main` per halaman | 100 dari 100 | Passed |
| Kunci kamus tampil mentah (bahasa Indonesia dan Inggris) | 0 | Passed |
| Galat konsol peramban | 0 | Passed |
| Keyboard: 20 tekan Tab pada 1366 px, 50 penelusuran | Setiap halaman punya perhentian; fokus tidak jatuh ke elemen tersembunyi; cincin fokus terlihat pada setiap perhentian | Passed |
| Atribut `lang` mengikuti bahasa yang dipilih | 50 dari 100: pada bahasa Inggris tetap `id` di semua halaman | Failed (TD-43, sudah diketahui sejak M2) |
| Tepat satu h1 yang terlihat | 98 dari 100: peta jelajah pada 360 px tidak menampilkan h1 | Temuan S3 (TD-100) |
| Tingkat heading berurutan | Melompat pada dua halaman publik: beranda (h1 ke h4) dan daftar lahan (h1 ke h5). Halaman workspace berurutan | Temuan S3 (TD-100) |
| Target sentuh paling kecil 24 px pada 360 px | 698 tautan atau tombol di bawah 24 px pada 25 halaman; 519 di antaranya tautan di dalam teks atau sel tabel setinggi 19 sampai 21 px (437 pada rincian laporan). Sisanya tautan menu dan dua tombol 16×24 px pada daftar lahan | Temuan S3 (TD-100) |

Cara membaca: Responsive **Passed**. Localization **Passed sebagian**: teks tampil utuh pada kedua bahasa, tetapi `lang` tidak mengikuti dan teks bahasa Inggris belum ditinjau manusia. Accessibility **Passed sebagian**: pemeriksaan struktur dan keyboard lulus; empat hal di atas menjadi temuan.

Yang **tidak** dicakup tinjauan otomatis ini, dan berstatus Not Tested: kontras warna, pembaca layar, zoom 200%, urutan baca, perangkat fisik, peramban selain Chrome, dan penilaian manusia atas mutu teks bahasa Inggris (TD-61, TD-73, TD-94).

Dari regresi peramban, yang juga relevan: laci navigasi dan laci daftar peta dapat ditutup dengan Escape; halaman publik dan workspace tidak melebar pada 375 px; pilihan bahasa bertahan setelah muat ulang; uji unit memastikan kedua kamus memuat 4.103 kunci yang sama dan komponen klien hanya memakai keluarga kunci yang dikirim.

## 6. Penanganan galat

Bentuk galat API diuji pada setiap operasi: 400 tanpa header wajib, 401 tanpa sesi, 403 atau 404 di luar lingkup, 409 pada benturan keadaan dan kunci idempotensi yang dipakai ulang, 412 pada versi lama, 422 pada masukan tidak sah dengan galat per isian. Kode baru M6: `history_unavailable` (422). Use case kritis berjalan dalam satu transaksi dan gagal seluruhnya (integrasi 18 "transaction rollback").

Tinjauan halaman galat (`tinjau-m6.mjs`):

| Keadaan | Jawaban | Yang tampil | Status |
|---|---|---|---|
| Halaman tak dikenal (tanpa sesi) | 404 | Halaman bantuan; tanpa jejak galat | Passed |
| Halaman workspace tanpa sesi | 307 ke `/?masuk=1&kembali=…` | Dialihkan ke login dan kembali ke halaman semula setelah masuk | Passed |
| Laporan NFR dibuka tenant | 200 | Tanpa data laporan; peramban dialihkan (uji peramban M6 "tenant tidak dapat membuka laporan NFR") | Passed |
| Laporan NFR dibuka administrator | 200 | Tanpa data laporan (uji peramban M6, AC-091) | Passed |
| Gerai tak dikenal | 200 | Pemberitahuan tanpa akses, sama dengan gerai milik pihak lain (CORE-03); tanpa data | Passed |
| Kontrak tak dikenal | 200 | Pemberitahuan tanpa akses; tanpa data | Passed |
| Id bukan UUID | 200 | Pemberitahuan tanpa akses; tanpa jejak galat | Passed |
| API laporan dengan tanggal salah | 422 | `invalid_input` dengan pesan, `requestId` dan nama isian | Passed |
| Jalur API tak dikenal | 404 | Halaman HTML bawaan, bukan bentuk `Error` kontrak | Temuan S3 (TD-100) |
| Nomor halaman daftar di luar jangkauan atau bukan angka | 200 | Halaman daftar yang ada; tanpa galat | Passed |

Halaman workspace menjawab 200 pada penolakan karena kerangka halaman dikirim sebelum isinya diputuskan; penolakan tampil sebagai pemberitahuan dan tidak memuat data objek. Tidak ada jawaban yang memuat jejak galat atau nama berkas server.

## 7. Latihan backup dan pemulihan

Dijalankan pada lingkungan uji (`brightspace_test` dengan data volume 500 kontrak), sesuai instruksi. Tidak menyentuh database pengembangan atau cloud.

| Langkah | Hasil |
|---|---|
| Sidik jari sumber | 108 tabel, 291.309 baris, 24 migrasi, 500 kontrak, 14.783 baris audit, 1.500 berkas privat |
| Backup database (`pg_dump -Fc`) | 1,9 detik, 23,2 MB |
| Backup berkas privat (tar) | 0,9 detik, 391 kB |
| Transaksi setelah backup | Satu isu komersial dicatat pada kontrak BM-2026-000500 |
| Pemulihan ke database terpisah (`createdb`, `pg_restore`) | 2,9 detik |
| Pemulihan berkas privat | 0,8 detik |

| Pemeriksaan setelah pemulihan | Hasil | Status |
|---|---|---|
| Migrasi dan checksum | 24 migrasi, sama | Passed |
| Jumlah baris per tabel | 108 tabel, 291.309 baris, sama dengan saat backup | Passed |
| Checksum tabel kritis | Kontrak, alokasi, peristiwa ekonomi, referensi pembayaran, pembukaan, audit, unit: sama | Passed |
| Constraint, trigger, indeks, extension | 877 constraint, 14 trigger, 295 indeks, tiga extension: sama | Passed |
| Berkas privat terhadap SHA-256 di database | 1.500 berkas, 0 hilang, 0 berbeda | Passed |
| Penjaga double booking pada hasil pemulihan | Salinan alokasi aktif ditolak exclusion constraint | Passed |
| Aplikasi membaca hasil pemulihan | Login, daftar gerai dan laporan portofolio sama dengan sumber | Passed |
| Rekonsiliasi transaksi terakhir | Satu peristiwa audit setelah backup (`issue.raise`) tidak ada pada hasil pemulihan, dan terdaftar sebagai yang harus dicatat ulang | Passed |

Cara membaca terhadap NFR-06:

- **RTO**: 3,7 detik untuk database dan berkas pada volume ini. Angka ini hanya menunjukkan bahwa prosedurnya bekerja; RTO sebenarnya ditentukan ukuran data pilot, lokasi backup dan orang yang menjalankannya.
- **RPO**: sama dengan jarak antarbackup. Transaksi setelah backup terakhir hilang, seperti yang ditunjukkan latihan. Target ≤ 24 jam berarti backup paling sedikit harian. Jadwal itu belum ada (TD-96).
- **Ketersediaan 99,5%**: Blocked. Tidak ada lingkungan pilot yang dipantau.
- Database hasil pemulihan dan berkas backup dihapus pada akhir latihan.

## 8. Temuan selama stabilisasi

| No | Temuan | Severity | Tindakan | Status |
|---|---|---|---|---|
| 1 | Kamus penuh terkirim ke peramban pada setiap halaman workspace | S3 | Hanya keluarga kunci untuk komponen klien yang dikirim; dijaga uji unit | Ditutup |
| 2 | Dashboard dealer 0,42 detik pada 500 kontrak karena pemindaian tabel tarif per unit | S3 | Kondisi kueri disesuaikan dengan indeks parsial yang ada | Ditutup |
| 3 | Daftar gerai, kontrak dan isu dikirim utuh; halaman pipeline memotong diam-diam pada 200 | S2 | 50 baris per halaman; pemberitahuan bila ada yang tidak dimuat | Ditutup |
| 4 | Pemeriksaan berkas pada latihan pemulihan melaporkan lulus atas nol berkas (salah nama status) | S2 (pada alat uji) | Diperbaiki; nol berkas kini dilaporkan "tidak teruji"; diulang dengan 1.500 berkas | Ditutup |
| 5 | Pernyataan uji `15-bidding` tidak stabil: deret delapan digit dicari pada teks yang memuat UUID | S3 (pada uji) | UUID dibuang sebelum pencarian; pemeriksaan tetap ada | Ditutup |
| 6 | Uji `20-economics` mengandaikan versi parameter `fee_scenarios@1` | S3 (pada uji) | Uji membaca parameter yang aktif | Ditutup |
| 7 | Tiga asumsi salah pada uji baru `22-release2` (kode penolakan dealer lintas mandat adalah `forbidden`; pengingat ditulis sistem tanpa pelaku; nama field nilai kontrak) | — | Uji disesuaikan dengan perilaku yang sudah ada dan terdokumentasi; aplikasi tidak diubah | Ditutup |
| 8 | Seluruh unit impor belum diverifikasi, occupancy data nyata belum dapat diukur | S2 (data) | Layar menyatakan keadaannya; perlu keputusan (TD-97) | Terbuka |
| 9 | Laporan nasional lambat pada 20 pengguna serentak (p95 1,5 sampai 1,9 detik) | S3 | Dicatat dengan syarat cache yang benar (TD-90) | Terbuka |
| 10 | Uji peramban gagal secara acak saat layar mesin uji tidur: tab Chrome headless berstatus tersembunyi, `requestAnimationFrame` berhenti, bagian halaman yang di-stream tidak ditampilkan dan dialog login tidak terbuka | S3 (pada lingkungan uji) | Penjalan menjaga tab tetap terlihat (empat flag Chrome dan emulasi fokus). Di peramban pengguna bagian itu tampil begitu tab dibuka | Ditutup; sisa pada TD-99 |
| 11 | Satu pemeriksaan M6 memakai angka tetap yang hanya benar pada database baru | S3 (pada uji) | Angka layar dibandingkan dengan catatan database; pemeriksaan kini melaporkan tiap bagiannya | Ditutup |
| 12 | Gerai dari kontrak yang sudah diakhiri tetap terhitung beroperasi, karena status gerai hanya berubah lewat observasi orang | S2 | Sesuai rancangan (DEC-418) tetapi dapat menyesatkan pembaca dashboard; dicatat pada panduan pengguna; perlu keputusan aturan (TD-98) | Terbuka |
| 13 | Atribut `lang` halaman tetap `id` ketika bahasa Inggris dipilih (50 dari 50 pemuatan berbahasa Inggris) | S2 | Sudah tercatat sejak M2 (TD-43); belum dikerjakan | Terbuka |
| 14 | Tingkat heading melompat pada beranda dan daftar lahan; peta jelajah tanpa h1 pada 360 px | S3 | Dicatat (TD-100) | Terbuka |
| 15 | Tautan teks setinggi 19 sampai 21 px pada ponsel, di bawah 24 px | S3 | Dicatat (TD-100) | Terbuka |
| 16 | Jalur `/api/v1` yang tidak dikenal menjawab halaman HTML 404, bukan bentuk `Error` | S3 | Dicatat (TD-100) | Terbuka |

Catatan untuk butir 7: pengingat akhir kontrak ditulis oleh pemeriksaan berkala dan tercatat pada jejak audit tanpa pelaku. Itu bukan keputusan orang; keputusan orang pada kelima flow seluruhnya memuat pelakunya.

## 9. Yang tidak diuji

| Hal | Status | Sebab |
|---|---|---|
| UAT U01 sampai U15 bersama pengguna | Not Tested | Belum dijadwalkan |
| Alur M6 pada database cloud dan deployment | Not Tested | Belum dipasang; uji yang menulis data tidak dijalankan pada database bersama |
| Kinerja pada database cloud | Not Tested | Sama; TD-64 |
| Ketersediaan bulanan | Blocked | Tidak ada lingkungan pilot |
| Pemulihan pada database cloud dan backup terjadwal | Blocked | Belum diatur (TD-96) |
| Pembaca layar, kontras, perangkat fisik, Safari dan Firefox | Not Tested | Di luar alat yang tersedia |
| Beban di atas 20 pengguna dan uji ketahanan | Not Tested | Di luar lingkup lingkungan lokal |
| Uji penetrasi | Not Tested | Di luar lingkup milestone |
| Enam operasi API yang mewajibkan UUID berkas | Blocked | TD-42, TD-71 |
| Cabang M5 lewat layar (pengunduran diri pemenang, seri, pembatalan) | Not Tested pada layar; Passed pada integrasi dan API | TD-87 |

## Riwayat dokumen

| Tanggal | Perubahan |
|---|---|
| 2026-12-23 | Dibuat pada penutupan M6 (RUN-20261223-09). |
