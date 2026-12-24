# Template bukti uji

Salin satu blok per eksekusi. Status awal Belum diuji. Status hasil dapat berupa Lulus, Gagal atau Terblokir. Terblokir memerlukan alasan, pemilik dan tindak lanjut.

- Run ID, waktu dan zona waktu
- Environment, revisi aplikasi dan versi kontrak
- ID FR, BR, story, AC, TC atau CT, UAT atau NFR
- Aktor, scope dan versi fixture
- Precondition, tindakan, hasil yang diharapkan
- Hasil aktual dan bukti tersamarkan
- Status, defect, severity dan pemilik
- Hasil retest, regresi terkait dan bukti rollback
- Reviewer dan tanggal penerimaan

## Catatan rilis

Catat jumlah lulus, gagal, belum diuji dan terblokir terhadap denominator scope yang disepakati. Cantumkan S0/S1 aktif, penundaan Should dan penerimaan risiko, bukti restore, versi izin data, keputusan Go atau Hold, penanggung jawab dan tanggal.

## Hasil eksekusi

Blok di bawah ditambahkan per eksekusi, yang terbaru di bawah. Template di atas tidak diubah.

### RUN-20261222-01 • Inspeksi baseline sebelum M0

- Run ID, waktu dan zona waktu: RUN-20261222-01, 22 Desember 2026, sekitar 12:20 WIB (UTC+7).
- Environment, revisi aplikasi dan versi kontrak: salinan lokal macOS, Node 24.4.1, npm 11.4.2, `brightspace-v2` 0.1.0 tanpa version control (identik dengan `Archive.zip`, 204 berkas, CRC sama). Dokumentasi v0.9, OpenAPI 0.9.0.
- ID FR, BR, story, AC, TC atau CT, UAT atau NFR: tidak ada. Ini pemeriksaan baseline untuk M0, di luar 94 baris RTM.
- Aktor, scope dan versi fixture: developer, read-only. Fixture sintetis belum ada. Data yang terbaca adalah potret hasil salin 14 November 2026.
- Precondition, tindakan, hasil yang diharapkan: server pengembangan sudah berjalan di port 3220. Tindakan: `npm test`, `npm run typecheck`, `npx tsc --noEmit`, permintaan GET ke halaman publik, hitungan data, perbandingan arsip. Harapan: baseline terdokumentasi tanpa perubahan source atau data.

| Pemeriksaan | Hasil aktual | Status |
|---|---|---|
| `npm test` (unit) | 10 test, 10 lulus, 0 gagal | Lulus |
| `npm run typecheck` dan `npx tsc --noEmit` | selesai tanpa error, exit code 0 | Lulus |
| GET `/`, `/explore`, `/list/lahan`, `/list/spbu`, `/map/lahan`, `/map/lahan/items`, `/mitra`, `/about` | HTTP 200 | Lulus |
| GET `/dashboard` dan `/dashboard/admin` tanpa sesi | HTTP 307 ke `/?masuk=1` | Lulus |
| GET `/api/v1/stations` | HTTP 404, API v1 belum ada | Sesuai harapan |
| GET alamat tak dikenal | HTTP 404 | Lulus |
| Hitungan data | 6.627 SPBU (6.595 berkoordinat), 33.990 baris lahan (33.986 ID unik), 28.073 Tersewa, 5.917 Tersedia, 11.664 tanpa harga, 750 pasangan SPBU dan kode berulang | Tercatat |
| Perbandingan `Archive.zip` dengan checkout | 204 berkas sama, 0 berbeda. 14 berkas baru, seluruhnya di `docs/brightmatch` | Tercatat |
| `npm run build` | tidak dijalankan pada sesi ini | Belum diuji |
| `npm run uji-peramban` (E2E browser) | tidak dijalankan karena suite ini login dan menulis ke `data/sesi.json`, sedangkan sesi ini dibatasi tanpa perubahan data | Terblokir |
| NFR-01 sampai NFR-10, CT-001 sampai CT-096, U01 sampai U15 | belum ada implementasi | Belum diuji |

- Status, defect, severity dan pemilik: tidak ada defect baru. Temuan dicatat sebagai G09 sampai G18 di GAPS.csv dan TD-01 sampai TD-19 di TECHNICAL_DEBT.md.
- Hasil retest, regresi terkait dan bukti rollback: tidak berlaku. Tidak ada perubahan source, data atau database.
- Tindak lanjut untuk yang Terblokir: pemilik developer. Jalankan `npm run build` dan `npm run uji-peramban` pada slice M0-2 setelah M0 diinstruksikan.
- Catatan: angka waktu respons pada permintaan GET berasal dari server pengembangan dan tidak dipakai sebagai bukti NFR-01.
- Reviewer dan tanggal penerimaan: belum ditinjau.
- Catatan 22 Desember 2026 (setelah M0): tindak lanjut di atas sudah dikerjakan pada RUN-20261222-02. Penomoran slice M0-2 berasal dari rencana awal yang digantikan DEC-336.

### RUN-20261222-02 • Baseline kualitas M0

- Run ID, waktu dan zona waktu: RUN-20261222-02, 22 Desember 2026, sekitar 12:25 sampai 12:35 WIB (UTC+7).
- Environment, revisi aplikasi dan versi kontrak: salinan lokal macOS, Node 24.4.1, npm 11.4.2, Next.js 16.5.3, `brightspace-v2` 0.1.0 tanpa version control. Dokumentasi v0.9, OpenAPI 0.9.0.
- ID FR, BR, story, AC, TC atau CT, UAT atau NFR: tidak ada. Baseline regresi M0, di luar 94 baris RTM.
- Aktor, scope dan versi fixture: developer. Akun uji replika dibaca oleh skrip uji dari berkas lokal, isinya tidak ditampilkan. Fixture sintetis BrightMatch belum ada.
- Precondition, tindakan, hasil yang diharapkan: dependency terpasang, server pengembangan berjalan di port 3220. Tindakan: periksa dependency, type check, unit test, build produksi, jalankan hasil build di port 3221, permintaan GET, suite browser. Harapan: hasil dicatat apa adanya tanpa mengubah source atau data.

| Pemeriksaan | Hasil aktual | Status |
|---|---|---|
| `npm ls --depth=0` | semua dependency terpasang dan sesuai lockfile, tanpa peringatan | Lulus |
| `npm run typecheck` | exit code 0 | Lulus |
| `npm test` (unit) | 10 test, 10 lulus, 0 gagal | Lulus |
| `npx next build` | exit code 0, 0 peringatan, 14 route (12 Partial Prerender termasuk `/_not-found`, 2 dinamis), Proxy terdaftar | Lulus |
| Hasil build di port 3221: `/`, `/explore`, `/list/lahan` (dengan dan tanpa filter), `/list/spbu`, `/map/lahan`, `/map/lahan/items`, `/mitra`, `/about`, satu detail SPBU | HTTP 200 | Lulus |
| `/dashboard` tanpa sesi | HTTP 307 | Lulus |
| Alamat tak dikenal | HTTP 404 | Lulus |
| `/detail/spbu?id=` dengan ID tak dikenal | HTTP 200 dengan pesan tidak ditemukan (soft 404) | Masalah existing, TD-21 |
| `/foto/<sha tak dikenal>` | HTTP 200 dengan gambar pengganti | Tercatat, perilaku existing |
| Header respons | `X-Robots-Tag: noindex, nofollow` ada. `X-Powered-By: Next.js` masih dikirim | Tercatat, TD-23 |
| Ukuran HTML beranda | 525 KB | Tercatat, TD-22 |
| `npm run uji-peramban`, percobaan pertama | gagal dengan "Chrome tidak siap" sebelum satu pun pemeriksaan berjalan | Masalah environment, TD-20 |
| `npm run uji-peramban`, percobaan kedua | 75 lolos, 0 gagal, tanpa error console | Lulus |
| Integritas data setelah suite browser | SHA-256 sepuluh berkas `data/` dicatat sebelum uji. Hanya `data/sesi.json` yang berubah dan dipulihkan dari cadangan, sepuluh hash kembali sama | Lulus |
| Integritas source | 204 berkas di `Archive.zip` dibandingkan dengan checkout lewat CRC (diulang pada akhir M0): 196 sama, 8 berbeda. Yang berbeda seluruhnya artefak: 7 potret layar hasil uji di `tests/peramban/potret/` dan `tsconfig.tsbuildinfo` (cache type check) | Lulus |
| `npm audit` dan `npm outdated` | tidak dijalankan karena menghubungi registry luar | Belum diuji |
| Tombol lokasi pengguna, pembuatan akun, ganti password dan penonaktifan akun yang berhasil, menu login di lebar ponsel | tidak tercakup suite, sebagian menulis ke `data/akun.json` | Belum diuji |
| NFR-01 sampai NFR-10, CT-001 sampai CT-096, U01 sampai U15 | belum ada implementasi | Belum diuji |

- Rincian masalah environment: port debugging 9335 masih dipegang Chrome headless sisa eksekusi harness 21 Desember. Proses itu dan proses Chrome dari percobaan pertama dihentikan (keduanya dibuat harness, profil sementara `cdp-`), lalu suite diulang tanpa mengubah kode uji. Ini kelemahan harness, bukan defect aplikasi.
- Status, defect, severity dan pemilik: tidak ada defect S0 atau S1. Temuan baru: TD-20 sampai TD-26 dan G19 sampai G21. Pemilik developer kecuali G19 (pemilik produk).
- Hasil retest, regresi terkait dan bukti rollback: suite browser diulang satu kali dan lulus. Tidak ada perubahan source. `data/sesi.json` dipulihkan byte demi byte. Folder `.next` dan potret layar dibuat ulang sebagai artefak.
- Catatan: waktu respons tidak diukur sebagai bukti NFR-01. Server produksi di port 3221 sudah dihentikan.
- Reviewer dan tanggal penerimaan: belum ditinjau.

### RUN-20261222-03 • Verifikasi akhir M1

- Run ID, waktu dan zona waktu: RUN-20261222-03, 22 Desember 2026, WIB (UTC+7). Eksekusi terakhir setelah perbaikan terakhir.
- Environment, revisi aplikasi dan versi kontrak: salinan lokal macOS, Node 24.4.1, Next.js 16.5.3, PostgreSQL 17.5 pada cluster proyek (127.0.0.1:55432). Revisi git lokal `657ac1c`. Dokumentasi v0.9, OpenAPI 0.9.0.
- ID FR, BR, story, AC, TC atau CT, UAT atau NFR: 12 baris RTM M1 (AC-001, 002, 004 sampai 011, 091, 092). CT-001 sampai CT-008, CT-010, CT-011, CT-013 sampai CT-018. Mendukung NFR-03, NFR-05, NFR-07 dan NFR-09 tanpa pengukuran formal.
- Aktor, scope dan versi fixture: developer. Fixture `synthetic-fixture-v1`: 7 akun sintetis (admin, manager, officer, 2 tenant, 2 dealer), organisasi sintetis, 3 SPBU simulasi. Referensi SPBU dari potret 14 November 2026 berstatus Unverified. Password akun sintetis dibaca skrip uji dari berkas lokal dan tidak ditampilkan. Email dibaca dari outbox sandbox di database uji. Tidak ada email nyata yang dikirim.
- Precondition, tindakan, hasil yang diharapkan: cluster database berjalan, migrasi 0001 sampai 0005 terpasang. Uji integrasi, API dan browser berjalan pada `brightspace_test` yang dikosongkan dan diisi ulang tiap eksekusi. Uji API dan browser memakai build produksi di port 3223. Server dev (port 3220) dan `brightspace_dev` tidak disentuh uji.

| Pemeriksaan | Hasil aktual | Status |
|---|---|---|
| `npm run typecheck` | exit code 0 | Lulus |
| `npm test` (unit) | 22 test, 22 lulus, 0 gagal | Lulus |
| `npm run test:integration` | 19 test, 19 lulus, 0 gagal (10 autentikasi, 9 organisasi) | Lulus |
| Build produksi (`next build` di dalam `npm run uji-peramban`) | berhasil, server uji menyala dari hasil build | Lulus |
| `npm run test:api` (kontrak) | 10 test, 10 lulus. Semua jawaban divalidasi terhadap schema OpenAPI, 16 operasi tercakup | Lulus |
| `npm run uji-peramban` (browser) | 158 lolos, 0 gagal, tanpa error console | Lulus |
| Regresi marketplace (bagian suite browser) | beranda, cari kode dan kota, saring, urut, paginasi, detail, galeri, peta jelajah, Best Use, Kontak SPBU, tampilan 375 px | Lulus |
| Server dev setelah perubahan | `/`, `/explore`, `/list/lahan`, `/map/lahan`, `/register`, `/auth/recovery` menjawab 200. `/dashboard` dan `/onboarding` tanpa sesi 307. `/api/v1/me` tanpa sesi 401 dengan schema Error | Lulus |
| `npm run db:status` | `brightspace_dev` memuat 5 migrasi. PostGIS belum terpasang | Tercatat |

Hasil per acceptance criteria:

| AC | Fitur | Bukti | Status |
|---|---|---|---|
| AC-001 | CORE-01 | Unit "return path after sign-in". E2E "jalur kembali (AC-001)": login dari `/list/lahan?IdKota=kodya-jakarta-selatan` kembali ke alamat itu, 24 tautan lahan sebelum dan sesudah, saringan tetap terpilih. E2E jalur kembali dari detail lahan | Lulus |
| AC-002 | CORE-02 | Unit "language changes presentation only". E2E: harga sewa "IDR 27,777,778" pada English dan "Rp. 27,777,778" pada Indonesia dengan nilai 27777778 dan alamat yang sama, role tetap | Lulus |
| AC-004 | AUTH-01 | Integrasi registrasi role internal ditolak dan diaudit, undangan terikat akun. CT-001, CT-002, CT-003. E2E formulir registrasi | Lulus |
| AC-005 | AUTH-02 | Integrasi "onboarding: progress is saved and resumed". E2E "setelah login lagi dilanjutkan dari langkah terakhir" | Lulus |
| AC-006 | AUTH-03 | Integrasi recovery dan deactivation. CT-006, CT-007, CT-017. E2E reset dan nonaktivasi | Lulus |
| AC-007 | ORG-01 | Unit dan integrasi isolasi organisasi. Email unik tanpa beda huruf besar | Lulus |
| AC-008 | ORG-02 | Integrasi "PIC transfer: one-time invitation, acceptance, atomic switch". CT-015, CT-016. E2E transfer PIC sampai audit | Lulus |
| AC-009 | ORG-03 | Integrasi "two claims on one station, one mandate, re-checked at commit". CT-013, CT-014, CT-018. E2E claim SPBU | Lulus |
| AC-010 | ORG-04 | Integrasi "a similar name opens nothing until the claim is accepted". CT-011. Bagian "buka kontrak" belum bisa diuji | Lulus sebagian |
| AC-011 | ORG-05 | Unit dan integrasi profil Level 1, 2 dan penolakan Level 3. Matching dan simulator belum ada | Lulus sebagian |
| AC-091 | ADM-01 | Unit "administrator: technical administration only". Integrasi dan E2E admin. Bagian "memilih pemenang" belum bisa diuji | Lulus sebagian |
| AC-092 | ADM-02 | Integrasi tampilan reviewer transfer. E2E Manager meninjau transfer. Bagian "input simulasi" belum bisa diuji | Lulus sebagian |

- Hasil aktual dan bukti tersamarkan: keluaran uji tidak memuat password, token atau hash. Uji kontrak memeriksa bahwa tidak ada jawaban API yang memuat password, hash atau digest token. Potret layar hasil uji berada di `tests/peramban/potret/` dan tidak masuk git.
- Status, defect, severity dan pemilik: tidak ada S0 atau S1 terbuka. Tujuh defect ditemukan dan diperbaiki selama M1 (daftar di milestones/M1.md bagian 8). Utang baru TD-27 sampai TD-39. Pemilik developer.
- Hasil retest, regresi terkait dan bukti rollback: suite browser dijalankan ulang setelah tiap perbaikan sampai seluruhnya lulus. Dua eksekusi terakhir lulus berturut-turut (158 dari 158). Rollback database lewat `npm run db:reset`, rollback kode lewat revisi git `c5dd7a3`. Rollback tidak dieksekusi sebagai uji tersendiri.
- Yang tidak dijalankan: `npm audit` dan `npm outdated` (menghubungi registry luar), UAT U02 dan U10, pengukuran NFR formal, lebar layar 360 dan 1366 px (uji memakai 375 dan 1440), halaman `/dev/mailbox` pada mode dev lewat browser, CT-009 dan CT-012 (operasi belum ada).
- Reviewer dan tanggal penerimaan: belum ditinjau.

### RUN-20261222-04 • Verifikasi akhir M2 dan Release 0

- Run ID, waktu dan zona waktu: RUN-20261222-04, 22 Desember 2026, WIB (UTC+7). Eksekusi terakhir setelah perbaikan terakhir.
- Environment, revisi aplikasi dan versi kontrak: salinan lokal macOS, Node 24.4.1, Next.js 16.5.3, PostgreSQL 17.5 pada cluster proyek (127.0.0.1:55432). Revisi git lokal ff87e93 (commit M2; baris ini dicatat pada commit dokumentasi berikutnya). Dokumentasi v0.9, OpenAPI 0.9.0.
- ID FR, BR, story, AC, TC atau CT, UAT atau NFR: 21 baris RTM M2 (AC-003, 012 sampai 020, 023 sampai 033). CT-020 sampai CT-022, CT-024, CT-025, CT-028, CT-032 sampai CT-037. Mendukung NFR-01, NFR-03, NFR-04 dan NFR-05 tanpa pengukuran formal.
- Aktor, scope dan versi fixture: developer. Fixture `synthetic-fixture-v1` diperluas pada M2: 7 akun sintetis, 5 organisasi, SPBU simulasi S1 sampai S3 dengan 9 unit, 3 brand, 4 format, 2 brief, kontrak fixture pada unit K dan U. Sumber utama: potret `data/*.json` versi 2026-11-14. Sumber acuan: ekspor eksperimen 2026-12-21, hanya kolom pengenal. Password akun sintetis dibaca skrip uji dari berkas lokal dan tidak ditampilkan. Kolom tenant dan kontrak pada ekspor tidak dibaca.
- Precondition, tindakan, hasil yang diharapkan: cluster database berjalan, migrasi 0001 sampai 0008 terpasang. Uji integrasi, API dan browser berjalan pada `brightspace_test` yang dikosongkan, diisi fixture dan diimpor potret tiap eksekusi. Uji API dan browser memakai build produksi di port 3223. Impor acuan dan impor ulang dijalankan pada `brightspace_dev`.

| Pemeriksaan | Hasil aktual | Status |
|---|---|---|
| `npx tsc --noEmit` | exit code 0 | Lulus |
| `npm test` (unit) | 38 test, 38 lulus, 0 gagal | Lulus |
| `npm run test:integration` | 53 test, 53 lulus (10 autentikasi, 9 organisasi, 11 migrasi, 15 inventori, 8 mitra) | Lulus |
| Build produksi (`next build` di dalam `npm run uji-peramban`) | berhasil, server uji menyala dari hasil build | Lulus |
| `npm run test:api` (kontrak) | 14 test, 14 lulus, 28 operasi tercakup, schema divalidasi terhadap OpenAPI | Lulus |
| Uji browser M1 dan regresi marketplace (`tests/peramban/uji.mjs`) | 158 lolos, 0 gagal, tanpa error console | Lulus |
| Uji browser M2 (`tests/peramban/uji-m2.mjs`) | 103 lolos, 0 gagal, tanpa error console | Lulus |
| `npm run db:reset` pada `brightspace_dev` | 8 migrasi, seed fixture, potret 2026-11-14: 6.630 SPBU, 33.995 unit, 1.052 isu terbuka (termasuk fixture) | Lulus |
| `npm run db:import -- reference` pada `brightspace_dev` | 6.533 SPBU dan 33.979 unit `matched`. Hanya di potret: 94 SPBU dan 7 unit. Kanonik tidak berubah. 101 isu `source_only` | Lulus |
| Impor ulang potret dan acuan | "sudah pernah diimpor, tidak ada yang berubah" untuk keduanya | Lulus |
| Baris sumber tanpa hasil | 0 dari 84.415 (43.903 potret, 40.512 acuan) | Lulus |
| Agregat sumber dan kanonik (potret) | SPBU 6.627, unit 33.986, bertarif 22.323, kosong 5.916, ditempati 28.070, jumlah luas 10.209.817 m², jumlah tarif Rp573.550.279.845: ketujuhnya sama | Lulus |
| Kode berulang | Ekspor: 746 kode, 2.423 baris. Potret: 750 kunci mentah, 746 setelah 4 baris kembar dilebur. 746 isu `duplicate_code` | Sesuai baseline |

Hasil per acceptance criteria:

| AC | Fitur | Bukti | Status |
|---|---|---|---|
| AC-003 | CORE-03 | Integrasi "a dealer that loses its mandate is stopped at the next step". E2E dealer tanpa mandat dan dealer lain mendapat keterangan tanpa detail | Lulus |
| AC-012 | MKT-01 | E2E beranda tanpa login: dua tab cari, tiga jalur cari, daftar terbuka tanpa profil | Lulus |
| AC-013 | MKT-02 | E2E chip saringan: dua saringan aktif, melepas satu mempertahankan yang lain, hasil kosong menawarkan pelepasan | Lulus |
| AC-014 | MKT-03 | Integrasi "the public catalogue shows only what a visitor may see". CT-021 dan CT-022: daftar dan detail satu proyeksi, unit ditarik 404 pada keduanya | Lulus |
| AC-015 | MKT-04 | Integrasi "shortlist and comparison: one yearly basis, on request is labelled". E2E perbandingan A tahunan dan B bulanan pada basis tahunan | Lulus |
| AC-016 | MKT-05 | Integrasi unit U. E2E detail FX-U "indicative" | Lulus |
| AC-017 | AST-01 | Integrasi "an area split into cells keeps parent, children and dates" dan alokasi atomik. Bagian BI belum bisa diuji | Lulus sebagian |
| AC-018 | AST-02 | Integrasi "a size correction on a committed unit waits for review and keeps the old figure". E2E belum ada | Lulus pada integrasi |
| AC-019 | AST-03 | Integrasi dan unit tarif. CT-025 rentang 66 dan 60 juta ditolak 422, mulai dari diterima dan tidak final | Lulus |
| AC-020 | AST-04 | Integrasi "an ended contract on a space still occupied opens a check". E2E pemeriksaan oleh Officer: FX-K menjadi Perlu konfirmasi dengan satu tugas | Lulus |
| AC-023 | PRT-01 | Integrasi impor ulang menampilkan kandidat. CT-032 nama sama 409. E2E nama sama tidak dibuat dua kali | Lulus |
| AC-024 | PRT-02 | Integrasi "one company, several brands and formats; another company's are never shown". Bagian kontrak belum bisa diuji | Lulus sebagian |
| AC-025 | PRT-03 | Integrasi dan CT-035: penolakan menyimpan alasan, brand tetap aktif | Lulus |
| AC-026 | PRT-04 | Integrasi dan CT-036: brief Booth tidak berubah saat Kios diubah. Bobot kategori belum ada | Lulus sebagian |
| AC-027 | PRT-05 | Integrasi draf Officer dan konfirmasi PIC. CT-037. E2E konfirmasi dan nilai privat tidak tampil bagi Officer. Matching belum ada | Lulus sebagian |
| AC-028 | DGV-01 | Integrasi: nilai sumber yang berbeda dari koreksi manusia menjadi isu `value_conflict`, tarif lama ditutup | Lulus |
| AC-029 | DGV-02 | Integrasi "a repeated space code never joins units". E2E antrean dan rincian isu kode ganda | Lulus |
| AC-030 | DGV-03 | Integrasi "ownership inferred from a station number stays Unverified and opens no right". Bidding belum ada | Lulus sebagian |
| AC-031 | DGV-04 | Integrasi tarif berubah ditandai pada shortlist. Analisis belum ada | Lulus sebagian |
| AC-032 | DGV-05 | Integrasi "a status change keeps old and new value; a late-recorded correction stays traceable". E2E riwayat unit | Lulus |
| AC-033 | DGV-06 | Integrasi "a merge moves relations and records them; undoing it restores exactly those". E2E belum ada | Lulus pada integrasi |

- Hasil aktual dan bukti tersamarkan: keluaran uji tidak memuat password, token atau hash. Laporan tidak memuat nama tenant nyata, nilai kontrak atau input finansial. Potret layar hasil uji berada di `tests/peramban/potret/` (awalan `m2-`) dan tidak masuk git.
- Status, defect, severity dan pemilik: tidak ada S0 atau S1 terbuka. Lima defect ditemukan dan diperbaiki selama M2 (daftar di milestones/M2.md bagian 8). Satu anomali belum terjelaskan: 83 detik pada permintaan katalog pertama di satu eksekusi uji kontrak, tidak terulang (TD-46). Utang baru TD-40 sampai TD-49. Pemilik developer.
- Hasil retest, regresi terkait dan bukti rollback: suite dijalankan ulang setelah tiap perbaikan. Eksekusi sebelum yang terakhir: API 14 dari 14, browser M1 158 dari 158, browser M2 97 dari 98 (satu pemeriksaan keliru mengandaikan baris kriteria privat tidak tampil sama sekali, diperbaiki pada uji, bukan pada aplikasi: nilainya memang tidak tampil). Eksekusi penuh terakhir (`npm run uji-peramban`): API 14 dari 14, browser M1 158 dari 158, lalu suite M2 berhenti setelah 97 pemeriksaan lolos tanpa gagal karena helper login pada skrip uji tidak menemukan dialog login (logout sebelumnya belum selesai ketika langkah berikutnya dimulai). Helper `masuk` dan `keluar` di `tests/peramban/uji-m2.mjs` diubah agar menunggu menu akun dan dialog secara eksplisit dan berhenti dengan pesan jelas. Kode aplikasi tidak diubah. Suite M2 lalu dijalankan ulang sendiri (`HANYA=m2 LEWATI_BUILD=1`) pada build yang sama dengan database uji yang dibangun ulang: 103 dari 103, tanpa error console. Terakhir, ketiga suite dijalankan berurutan dalam satu eksekusi pada build yang sama (`LEWATI_BUILD=1`): API 14 dari 14, browser M1 158 dari 158, browser M2 103 dari 103, tanpa error console, exit code 0. Rollback batch diuji pada integrasi 03-migration. Rollback database lewat `npm run db:reset`, rollback kode lewat revisi git `d7be225`.
- Yang tidak dijalankan: `npm audit` dan `npm outdated` (menghubungi registry luar), UAT U01 sampai U03, pengukuran NFR formal, lebar layar 360 dan 1366 px (uji memakai 375 dan 1440), uji browser untuk koreksi luas, keputusan klasifikasi strategis dan penggabungan mitra, CT-019, CT-023, CT-026, CT-029 dan CT-031 (tertahan layanan file).
- Catatan lingkungan: ruang disk mesin pengembangan tersisa antara 0,35 dan 1,6 GB selama eksekusi (terisi 100%).
- Reviewer dan tanggal penerimaan: belum ditinjau.

### RUN-20261222-05 • Verifikasi akhir M3

- Run ID, waktu dan zona waktu: RUN-20261222-05, 22 Desember 2026, WIB (UTC+7). Eksekusi terakhir setelah perubahan kode terakhir.
- Environment, revisi aplikasi dan versi kontrak: salinan lokal macOS, Node 24.4.1, Next.js 16.5.3, PostgreSQL 17.5 pada cluster proyek (127.0.0.1:55432) tanpa PostGIS. Revisi git lokal: commit M3 di atas ad43790 (baris ini dicatat pada commit yang sama). Dokumentasi v0.9, OpenAPI 0.9.0.
- ID FR, BR, story, AC, TC atau CT, UAT atau NFR: 26 baris RTM M3 (AC-034 sampai AC-041, AC-043 sampai AC-051, AC-054, AC-057 sampai AC-063, AC-093). CT-039 sampai CT-051. NFR-01 dan NFR-02 diukur secara informal.
- Aktor, scope dan versi fixture: developer. Fixture `synthetic-fixture-v1` dari M2 ditambah enrichment fixture berlabel "Fixture simulasi • tempat dan penduduk rekaan" (S1: 20 tempat dalam 500 m dan 65 dalam 1 km. S3: tercakup tanpa tempat, penduduk tanpa cakupan). Parameter, bobot dan rubrik demo versi 1. Data nyata hanya dipakai pada `brightspace_dev` untuk pengukuran kinerja: enrichment `39d2802a-4e26-42f0-859f-4c6cc409c12d` (Overture Maps places 2026-10-21.0, WorldPop 2026 R2025A). Password akun sintetis dibaca skrip uji dari berkas lokal dan tidak dicetak.
- Precondition, tindakan, hasil yang diharapkan: cluster database berjalan, migrasi 0001 sampai 0011 terpasang. Uji integrasi, API dan browser berjalan pada `brightspace_test` yang dibangun ulang tiap eksekusi. Uji API dan browser memakai build produksi di port 3223. Harapan: seluruh pemeriksaan lulus tanpa error console, dan angka oracle Paket 2 dan Paket 4 terhitung ulang.

| Pemeriksaan | Hasil aktual | Status |
|---|---|---|
| `npx tsc --noEmit` | exit code 0 | Lulus |
| `npm test` (unit) | 81 test, 81 lulus, 0 gagal. 43 di antaranya `tests/unit/m3-math.test.mjs` | Lulus |
| `npm run test:integration` | 82 test, 82 lulus (10 autentikasi, 9 organisasi, 11 migrasi, 15 inventori, 8 mitra, 10 geo, 11 matching, 8 strategy) | Lulus |
| Build produksi (`next build` di dalam `npm run uji-peramban`) | berhasil | Lulus |
| `npm run test:api` (kontrak) | 19 test, 19 lulus, 41 operasi tercakup, schema divalidasi terhadap OpenAPI | Lulus |
| Uji browser M1 dan regresi marketplace (`tests/peramban/uji.mjs`) | 158 lolos, 0 gagal, tanpa error console | Lulus |
| Uji browser M2 (`tests/peramban/uji-m2.mjs`) | 103 lolos, 0 gagal, tanpa error console | Lulus |
| Uji browser M3 (`tests/peramban/uji-m3.mjs`) | 152 lolos, 0 gagal, tanpa error console | Lulus |
| Enrichment jaringan pada `brightspace_dev` | 3.161.185 baris sumber, 1.307.498 di dekat SPBU, 1.251.367 tempat tersimpan, 300.912 sel penduduk, 26.364 catchment, 6.591 profil. 36,46 detik | Tercatat |
| Cakupan versi aktif | 6.591 SPBU `covered` untuk tempat dan penduduk di empat radius. 36 SPBU nyata tanpa koordinat layak tidak dihitung | Tercatat |
| `npm run perf:m3` pada `brightspace_dev` | Tabel di bawah | Tercatat |

Oracle matematis (dihitung ulang oleh uji unit, lalu oleh uji integrasi dan browser untuk baris bertanda *):

| Butir | Nilai yang diharapkan | Hasil | Status |
|---|---|---|---|
| Matching Score | 80,5 | 80,5 | Lulus |
| Pita jarak * | 20 dan 65 menjadi 45, tepat 500 m di pita pertama | sama | Lulus |
| Category gap | −57,14%, Expected nol tidak terdefinisi | sama | Lulus |
| Normalisasi AHP * | 4/7, 2/7, 1/7 | sama | Lulus |
| Consistency ratio * | CR 0. Matriks tidak konsisten ditahan | sama | Lulus |
| Economic score * | 77,14 | 77,14 | Lulus |
| Viability score * | 71,43 | 71,43 | Lulus |
| Sensitivitas * | 69,70 | 69,70 | Lulus |
| Transisi kuadran * | prioritize menjadi resolve_barriers | sama | Lulus |
| Data kosong * | Skor dan kuadran ditahan | sama | Lulus |
| Validasi bobot * | Total 95 ditolak | sama | Lulus |
| Penghitungan ganda * | A dan B, atau C. Fee sekali per outlet dan periode | sama | Lulus |

Kinerja pada `brightspace_dev` (6.630 SPBU, 33.995 unit), pengukuran use case di dalam proses, median lima panggilan hangat dan panggilan pertama:

| Operasi | Median (ms) | Pertama (ms) | Isi jawaban |
|---|---|---|---|
| Peta Jakarta zoom 12 | 0,9 | 1.937 | 315 SPBU |
| Peta Jawa zoom 8 | 3,1 | 4 | 3.730 SPBU, 106 cluster |
| Peta Indonesia zoom 5 | 3 | 5 | 6.595 SPBU, 49 cluster |
| Lapisan peluang | 1 | 1 | |
| Heatmap penduduk | 2,7 | 10 | 984 sel |
| Heatmap tempat | 97,4 | 296 | 947 sel |
| Kompetitor jendela 3 km | 8 | 11 | 1.500 titik, terpotong |
| Pembacaan satu SPBU | 1 | 6 | |
| Best Use | 1 | 1 | |
| Persaingan | 9,8 | 19 | 502 langsung, 40 tidak langsung |
| Gap ekspansi | 7,6 | 10 | 6.627 SPBU, 455 kota |
| Matching satu brief | 554 | | 5.924 kandidat, 2.037 Eligible, 1.434 diberi skor (rata-rata 59,12, tertinggi 84,96) |
| Halaman hasil 20 baris | 31,3 | | |
| Hasil per kota | 4,8 | | |
| Daftar assessment | 0,3 | | |

Hasil per acceptance criteria:

| AC | Fitur | Bukti | Status |
|---|---|---|---|
| AC-034 | GEO-01 | Integrasi "the map answers for the current view only, follows the city filter and clusters at low zoom". E2E daftar dan penanda selaras, URL menyimpan pilihan | Lulus |
| AC-035 | GEO-02 | Unit "distance band: an object at exactly 500 m…". Integrasi kumulatif dan pita. CT-039. E2E S1 20, 65, 45 | Lulus |
| AC-036 | GEO-03 | Unit "zero is shown only where coverage is known". Integrasi S3. CT-039. E2E S3 tidak diketahui | Lulus |
| AC-037 | GEO-04 | Integrasi "a prospect without an explicit brief gets the location analysis and no personal ranking". E2E format tanpa brief ditahan | Lulus |
| AC-038 | GEO-05 | Unit outlet sendiri 600 m terhadap 1 km. Integrasi outlet terpisah dari pesaing | Lulus |
| AC-039 | GEO-06 | Integrasi outlet yang dideklarasikan privat dan arah tumpang tindih. E2E tenant lain tertutup. Impor berkas dan CT-038 tertahan | Lulus sebagian |
| AC-040 | GEO-07 | Unit oracle gap. Integrasi. CT-040 | Lulus |
| AC-041 | GEO-08 | Unit matriks. Integrasi kuadran ditahan lalu dihitung setelah parameter terbit. E2E | Lulus |
| AC-043 | GEO-10 | Unit dan integrasi transit tanpa data mobilitas | Lulus |
| AC-044 | MAT-01 | Unit sidik. Integrasi satu evaluasi dan satu notifikasi. CT-041, CT-042 | Lulus |
| AC-045 | MAT-02 | Integrasi pencabutan menahan ranking. CT-041 draf 409 | Lulus |
| AC-046 | MAT-03 | Unit dan integrasi bobot. CT-048. E2E total 95 ditolak | Lulus |
| AC-047 | MAT-04 | Unit dan integrasi Café 80 m² terhadap unit 40 m². E2E | Lulus |
| AC-048 | MAT-05 | Unit dan integrasi empat status dengan alasan dan tindakan. CT-043 | Lulus |
| AC-049 | MAT-06 | Unit dan integrasi tarif wajib kosong menahan, listrik kosong tidak | Lulus |
| AC-050 | MAT-07 | Unit dan integrasi what-if. E2E brief tidak berubah | Lulus |
| AC-051 | MAT-08 | Integrasi feedback. CT-044. E2E | Lulus |
| AC-054 | OPT-01 | Integrasi brand tanpa akun dinilai Preliminary. CT-050 | Lulus |
| AC-057 | OPT-04 | Unit dan integrasi skenario tidak menaikkan tahap. E2E validasi oleh Manager lain | Lulus |
| AC-058 | OPT-05 | Unit oracle AHP dan sensitivitas. Integrasi matriks ditahan. CT-049. E2E 77,14, 71,43, 69,70 | Lulus |
| AC-059 | OPT-06 | Unit dan integrasi faktor wajib kosong. CT-051. E2E | Lulus |
| AC-060 | OPT-07 | Unit dan integrasi proyeksi ganda masuk sekali. E2E dua baris uang | Lulus |
| AC-061 | EXP-01 | Integrasi rencana dua brand terpisah. CT-045 sampai CT-047. E2E | Lulus |
| AC-062 | EXP-02 | Unit dan integrasi A, B, C. CT-046. E2E shared_cell | Lulus |
| AC-063 | EXP-03 | Unit dan integrasi selisih skenario. E2E | Lulus |
| AC-093 | ADM-03 | Integrasi versi rubrik dan bobot. CT-049, CT-051. E2E penerbitan dengan alasan | Lulus |

- Hasil aktual dan bukti tersamarkan: keluaran uji tidak memuat password, token atau hash. Laporan tidak memuat nama tenant nyata, nilai kontrak atau input finansial privat. Potret layar hasil uji berada di `tests/peramban/potret/` (awalan `m3-`) dan tidak masuk git.
- Status, defect, severity dan pemilik: tidak ada S0 atau S1 terbuka. Sebelas cacat ditemukan dan diperbaiki selama M3 (daftar di milestones/M3.md bagian 8). Utang baru TD-50 sampai TD-61. Pemilik developer.
- Hasil retest, regresi terkait dan bukti rollback: suite dijalankan ulang setelah tiap perbaikan. Uji browser M3 selama pengerjaan: 132 dari 149, lalu 150 dari 151, lalu 152 dari 152. Dua eksekusi penuh pertama setelah perubahan kode terakhir (`npm run uji-peramban`): API 19 dari 19, browser M1 158 dari 158, browser M2 103 dari 103, browser M3 151 dari 152. Pemeriksaan yang gagal (format tanpa brief terkonfirmasi) dibuka dengan akun `tenant02`. Pada alur penuh, uji kontrak transfer PIC (CT-015, CT-016) sudah mengakhiri keanggotaan akun itu, sehingga aplikasi dengan benar menjawab tidak ditemukan. Tiga eksekusi sebelumnya lulus karena dijalankan dari salinan database tanpa langkah uji kontrak. Pemeriksaan dipindahkan ke sesi Officer, yang berhak membuka format itu pada kedua keadaan. Aplikasi tidak diubah. Eksekusi penuh berikutnya pada database baru adalah angka pada tabel di atas. Rollback migrasi belum diuji.
- Yang tidak dijalankan: PostGIS (terblokir, DEC-372). CT-038 (tertahan layanan file). UAT U01, U04 dan U10. Pengukuran NFR formal dari sisi browser dan uji beban. `npm audit` dan `npm outdated` (menghubungi registry luar). Lebar layar selain 375 dan 1440 px.
- Catatan lingkungan: PostGIS tidak terpasang. Ruang disk mesin pengembangan tersisa sekitar 19 GB (91% terisi).
- Reviewer dan tanggal penerimaan: belum ditinjau.

### RUN-20261222-06 • Pemindahan database development ke Supabase cloud (DEC-391)

- Run ID, waktu dan zona waktu: RUN-20261222-06, 22 Desember 2026, WIB (UTC+7).
- Environment: sumber klaster lokal PostgreSQL 17.5 (`brightspace_dev`, skema `public`). Target proyek Supabase milik pengguna, PostgreSQL 17.12, region ap-northeast-1 (Tokyo), lewat session pooler port 5432 dengan TLS `verify-full` terhadap sertifikat "Supabase Root 2021 CA" (diunduh dari alamat resmi Supabase, sidik SHA-256 berawalan AD:62:1A:B5, berlaku sampai 26 April 2031). Proyek itu sudah berisi 38 tabel di `public` dan 1 di `private`; keduanya tidak disentuh.
- ID terkait: DEC-391, DEC-372, G24, TD-50, TD-62 sampai TD-64, NFR-01.
- Precondition, tindakan, hasil yang diharapkan: server dev mati, tidak ada penulisan ke `brightspace_dev` selama penyalinan. Harapan: target identik dengan sumber, dan tidak ada yang berubah di luar skema `brightspace` dan tiga ekstensi.

| Pemeriksaan | Hasil aktual | Status |
|---|---|---|
| `npx tsc --noEmit` | exit code 0 | Lulus |
| `npm test` (unit) | 90 test, 90 lulus. 9 baru di `tests/unit/db-connection.test.mjs` | Lulus |
| `npm run test:integration` (database uji lokal) | 82 test, 82 lulus | Lulus |
| `npm run uji-peramban` (API, M1, M2, M3 pada database uji lokal) | API 19 dari 19. Browser 413 lolos (158 + 103 + 152), 0 gagal, tanpa galat konsol, exit code 0 | Lulus |
| Gladi lokal: salin `brightspace_dev` ke skema `brightspace` di `brightspace_test` | 64 tabel, 387,9 MB teks, satu transaksi, 29,4 detik. Verifikasi 64 dari 64 tabel identik. Skema gladi dihapus setelahnya | Lulus |
| Gladi lokal: uji negatif | satu baris `poi` diubah: `verify` melaporkan 1 perbedaan dan keluar dengan kode 1. Setelah dipulihkan: identik | Lulus |
| Gladi lokal: salin kedua ke skema yang sudah terisi | ditolak, tidak ada yang ditimpa | Lulus |
| Gladi lokal: aplikasi di atas skema terpisah | `db:status`, `perf:m3`, halaman `/`, `/map/lahan` dan `GET /api/v1/units` berjalan | Lulus |
| `npm run db:cloud check` (target Supabase) | TLS terverifikasi, `session_replication_role = replica` diizinkan, PostGIS 3.3.7 tersedia | Lulus |
| `npm run db:cloud prepare` | skema `brightspace` dibuat. `citext` 1.6, `btree_gist` 1.7 dan `postgis` 3.3.7 aktif di skema `extensions`. Skema tertutup bagi `anon`, `authenticated` dan PUBLIC | Lulus |
| `npm run db:cloud copy` | 11 migrasi diterapkan, 64 tabel, 387,9 MB teks, satu transaksi, 148,3 detik (seluruh perintah 3 menit 48 detik) | Lulus |
| `npm run db:cloud verify` | tabel 65, kolom 715, indeks 167, constraint 420, trigger 8 (semua aktif), fungsi 1, daftar migrasi dan sidiknya, 1 sequence: sama. 64 dari 64 tabel identik menurut jumlah baris dan sidik isi, 1.910.395 baris. Diulang setelah pengukuran baca: tetap identik | Lulus |
| `npm run db:cloud switch` | belum dijalankan: menunggu keputusan region dari pengguna | Belum dijalankan |

Pengukuran latensi dari jaringan pengembang (informal, satu kali ukur):

| Yang diukur | Hasil |
|---|---|
| Satu kueri `SELECT 1`, session pooler 5432 (25 kali) | median 93,8 ms, terendah 92,1 ms |
| Satu kueri, transaction pooler 6543 | median 93,0 ms |
| Direct connection dan pooler khusus | tidak terjangkau: host hanya memiliki alamat IPv6, jaringan pengembang tanpa IPv6 |
| Jabat tangan TCP ke pooler per region | Singapura 33 ms, Seoul 89 ms, Tokyo 100 ms, Mumbai 172 ms |
| Permintaan pertama `/` setelah server menyala (memuat katalog ke memori) | lokal 4,2 detik, Supabase Tokyo 40,6 detik |
| `/` setelah hangat | lokal 0,22 sampai 0,62 detik, Supabase 0,21 sampai 1,13 detik |
| `GET /api/v1/units?limit=20` setelah hangat | lokal 8 ms, Supabase 8 sampai 12 ms (dilayani dari katalog di memori) |

- Hasil aktual dan bukti tersamarkan: keluaran alat hanya memuat nama host, database dan skema. Connection string, password, kunci dan referensi proyek tidak dicatat.
- Status, defect, severity dan pemilik: tidak ada cacat. Temuan: latensi 93 ms per kueri dan pemuatan katalog pertama 40,6 detik pada region Tokyo (TD-64). Pemilik developer; keputusan region pada pengguna.
- Yang tidak dijalankan: `switch`. Halaman workspace setelah login pada database cloud (login menulis sesi dan akan membuat sumber dan target berbeda sebelum `switch`). `npm run perf:m3` pada database cloud (meninggalkan satu run what-if). Kueri PostGIS apa pun: ekstensi aktif tetapi belum dipakai (TD-50).
- Catatan lingkungan: database uji tetap lokal tanpa PostGIS (TD-62).
- Reviewer dan tanggal penerimaan: belum ditinjau.

Lanjutan RUN-20261222-06 setelah keputusan pengguna "tetap di Tokyo, jalankan switch":

| Pemeriksaan | Hasil aktual | Status |
|---|---|---|
| `npm run db:cloud verify` sesaat sebelum `switch` | identik | Lulus |
| `npm run db:cloud switch` | `DATABASE_URL` menunjuk Supabase (skema `brightspace`, `sslmode=verify-full`), `DATABASE_URL_LOCAL` menyimpan database lokal, `DATABASE_URL_TEST` tetap lokal. Izin berkas `.env.local` tetap 600 | Lulus |
| `npm run db:status` pada database cloud | skema `brightspace`, server jauh, 11 migrasi, dua versi enrichment aktif, PostGIS aktif 3.3.7 | Lulus |
| Pengaman reset terhadap URL cloud (`rebuild` dipanggil tanpa koneksi) | ditolak sebelum menyentuh database | Lulus |
| `CLUSTER poi USING poi_position_idx` pada database cloud | 265 detik. Jumlah baris dan sidik isi `poi` sebelum dan sesudah sama. Halaman heap yang dibaca kueri kepadatan Jakarta turun dari 25.698 menjadi 4.533 | Lulus |

`npm run perf:m3` pada database cloud (Tokyo, median; lokal dari RUN-20261222-05 sebagai pembanding):

| Operasi | Lokal | Cloud sebelum CLUSTER | Cloud sesudah CLUSTER |
|---|---|---|---|
| Peta SPBU Jakarta zoom 12 | 0,9 sampai 3 ms | 368 ms | 324 ms |
| Panggilan peta pertama setelah proses menyala | 1.937 ms | 14.231 ms | 25.298 ms |
| Kepadatan tempat Jakarta zoom 12 | 97 ms | 12.912 ms | 784 ms |
| Panas penduduk Jakarta zoom 12 | tidak dicatat terpisah | 673 ms | 921 ms |
| Analisis satu SPBU (empat radius) | tidak dicatat terpisah | 556 ms | 608 ms |
| Best Use | tidak dicatat terpisah | 467 ms | 778 ms |
| Matching satu brief terhadap 5.924 kandidat (what-if, disimpan) | 554 ms | 14.089 ms | 20.129 ms |
| Hasil matching, halaman pertama | sekitar 30 ms | 730 ms | 800 ms |

- Pembacaan: kueri tunggal di server kini cepat (kepadatan tempat 102 ms di server setelah hangat), tetapi setiap bolak-balik ke Tokyo memakan sekitar 93 ms, sehingga operasi dengan tiga sampai delapan kueri berurutan memakan 0,3 sampai 0,9 detik. Dua operasi berat (pemuatan pertama dan penyimpanan hasil matching) memakan 14 sampai 25 detik. Angka antar-eksekusi berfluktuasi; satu kali ukur per kolom.
- Efek samping pengukuran: dua run what-if tersimpan di database cloud (satu per eksekusi `perf:m3`). Sejak `switch`, database lokal `brightspace_dev` tidak lagi diperbarui dan menjadi salinan keadaan sebelum pindah.
- Yang tidak dijalankan: halaman workspace lewat browser pada database cloud. Rangkaian uji tidak dijalankan terhadap cloud (sengaja: tetap lokal). Kueri PostGIS (TD-50).

### RUN-20261223-01 • Verifikasi akhir M4 dan Release 1

- Run ID, waktu dan zona waktu: RUN-20261223-01, 23 Desember 2026, WIB (UTC+7). Eksekusi terakhir setelah perubahan kode terakhir.
- Environment, revisi aplikasi dan versi kontrak: salinan lokal macOS, Node 24.4.1, Next.js 16.5.3. Uji berjalan pada database uji lokal `brightspace_test` (PostgreSQL 17.5, 127.0.0.1:55432, tanpa PostGIS). Database development berada di Supabase cloud dan tidak dipakai oleh uji. Revisi git lokal: commit M4 di atas 876ae9d (baris ini dicatat pada commit yang sama). Kontrak OpenAPI 0.9.0, tidak diubah.
- ID FR, BR, story, AC, TC atau CT, UAT atau NFR: 17 baris RTM M4 (AC-042, AC-052, AC-053, AC-055, AC-064 sampai AC-075, AC-094). CT-052 sampai CT-066 dan CT-080 sampai CT-082. Gap G03, G04, G08.
- Aktor, scope dan versi fixture: developer. Fixture `synthetic-fixture-v1` dengan enam akun sintetis (Officer, Manager, dua tenant, dua dealer) dan satu admin. Parameter, bobot, rubrik dan skenario fee versi demo. Tidak ada data nyata tenant, kontrak atau finansial.
- Precondition, tindakan, hasil yang diharapkan: migrasi 0001 sampai 0017 terpasang pada database uji yang dibangun ulang tiap eksekusi. Uji API dan peramban memakai build produksi di port 3223. Uji peramban M4 menjalankan skenario dua belas langkah M4.7 dengan login manual per role.

| Pemeriksaan | Hasil aktual | Status |
|---|---|---|
| `npx tsc --noEmit` | exit code 0 | Lulus |
| `npm test` (unit) | 112 test, 112 lulus, 0 gagal. Termasuk `m4-domain` (rumus finansial, lifecycle) dan `m4-proposal` (PDF, tampilan penerima, lapisan, penanda tinjau) | Lulus |
| `npm run test:integration` | 112 test, 112 lulus (10 autentikasi, 9 organisasi, 11 migrasi, 15 inventori, 8 mitra, 10 geo, 11 matching, 8 strategy, 8 pipeline, 6 finance, 8 proposal, 6 messaging, 2 optimization) | Lulus |
| Build produksi (`next build` di dalam `npm run uji-peramban`) | berhasil, tanpa peringatan penelusuran berkas | Lulus |
| `npm run test:api` (kontrak) | 24 test, 24 lulus, 59 operasi tercakup, schema divalidasi terhadap OpenAPI | Lulus |
| Uji browser M1 dan regresi marketplace (`tests/peramban/uji.mjs`) | 158 lolos, 0 gagal, tanpa error console | Lulus |
| Uji browser M2 (`tests/peramban/uji-m2.mjs`) | 103 lolos, 0 gagal, tanpa error console | Lulus |
| Uji browser M3 (`tests/peramban/uji-m3.mjs`) | 152 lolos, 0 gagal, tanpa error console | Lulus |
| Uji browser M4 (`tests/peramban/uji-m4.mjs`), demo dua belas langkah | 124 lolos, 0 gagal, tanpa error console | Lulus |
| `npm run db:migrate` pada database development (cloud) | 0012 sampai 0017 terpasang, tanpa perubahan pada tabel lama selain kolom `plan.kept_by` | Tercatat |

Oracle finansial (contoh Paket 2 bagian 11; dihitung ulang oleh uji unit, uji integrasi dan dibaca dari layar oleh uji peramban):

| Butir | Nilai yang diharapkan | Hasil | Status |
|---|---|---|---|
| Omzet per tahun | 100 × Rp20.000 × 300 = Rp600.000.000 | sama | Lulus |
| Arus kas per tahun | Rp45.000.000 | sama | Lulus |
| NPV dasar, 3 tahun, 10% | Rp11.908.340 | sama | Lulus |
| IRR dasar | 16,65% | sama | Lulus |
| Payback | 2,22 tahun | sama | Lulus |
| Omzet titik impas | Rp500.000.000 | sama | Lulus |
| Downside, arus kas Rp18.000.000 | NPV −Rp55,24 juta, IRR dan payback tidak terdefinisi dengan alasan | sama | Lulus |
| Masukan kosong | Tidak dihitung sebagai nol; metrik membawa alasan | sama | Lulus |

Acceptance criteria M4:

| AC | Fitur | Bukti | Status |
|---|---|---|---|
| AC-067 | FIN-01 | Integrasi dua skenario privat. CT-056. E2E langkah 10 | Lulus |
| AC-068 | FIN-02 | Unit dan integrasi oracle di atas. E2E angka layar | Lulus |
| AC-069 | FIN-03 | Integrasi izin status saja. CT-057, CT-059. E2E Officer, Manager, dealer, admin | Lulus |
| AC-070 | FIN-04 | Integrasi pencabutan dan kedaluwarsa, termasuk ekspor. CT-058. E2E | Lulus |
| AC-052 | MAT-09 | Unit penanda tinjau. Integrasi tarif baru menandai proposal | Lulus |
| AC-053 | MAT-10 | Integrasi shortlist tidak membuat peluang. CT-053. E2E | Lulus |
| AC-074 | MSG-01 | Integrasi thread hanya bagi peserta. CT-064, CT-065. E2E | Lulus |
| AC-075 | MSG-02 | Integrasi pesan setuju tidak mengubah status. CT-066. E2E | Lulus |
| AC-064 | OPP-01 | Integrasi kandidat sampai promosi sah. CT-052, CT-054. E2E langkah 5 | Lulus |
| AC-065 | OPP-02 | Integrasi urutan unit terbalik. E2E pencegahan duplikat | Lulus |
| AC-066 | OPP-03 | Integrasi penolakan dealer. CT-055. E2E hanya konfirmasi | Lulus sebagian |
| AC-055 | OPT-02 | Integrasi sewa dealer dan kontribusi Grup terpisah. E2E langkah 6 | Lulus |
| AC-071 | PRP-01 | Integrasi dua lokasi, final dan indikatif. CT-061. E2E satu lokasi | Lulus sebagian |
| AC-072 | PRP-02 | Unit tampilan penerima. Integrasi kirim sekali. CT-060, CT-062. E2E | Lulus |
| AC-094 | ADM-04 | Integrasi unit dalam peninjauan menahan, isu selesai menandai. Tanpa tugas | Lulus sebagian |
| AC-042 | GEO-09 | Unit dan integrasi lapisan yang diizinkan. Area tersimpan belum | Lulus sebagian |
| AC-073 | PRP-03 | Integrasi tolak satu lokasi dan revisi. CT-063. E2E hanya terima | Lulus sebagian |

- Hasil aktual dan bukti tersamarkan: keluaran uji tidak memuat password, token atau hash. Laporan tidak memuat nama tenant nyata, nilai kontrak atau input finansial privat; angka finansial pada laporan adalah contoh hitung Paket 2. Potret layar hasil uji berada di `tests/peramban/potret/` (berkas `m4-*.png`) dan hanya memuat data sintetis.
- Status, defect, severity dan pemilik: tidak ada S0 atau S1 terbuka. Satu cacat kerahasiaan S1 ditemukan oleh uji peramban dan diperbaiki sebelum penutupan (kandidat NFR membaca run sisi tenant, DEC-403). Empat cacat lain diperbaiki (daftar di `RELEASE_1_REVIEW.md` bagian 8). Utang baru TD-66 sampai TD-76. Pemilik developer.
- Hasil retest, regresi terkait dan bukti rollback: uji peramban M4 selama pengerjaan: berhenti di langkah 5 (20 lolos), lalu 119 lolos dan 5 gagal, lalu 124 dari 124. Pada rangkaian penuh terakhir (API, M1, M2, M3, M4 berurutan pada satu build) API, M1, M2 dan M3 lulus seluruhnya dan M4 123 dari 124: pemeriksaan langkah 7 membuka halaman rencana sebelum butirnya selesai tersimpan (butir itu ada di database setelahnya). Waktu tunggu pada uji diperbaiki, lalu uji M4 dijalankan ulang pada build yang sama: 124 dari 124. Angka M4 pada tabel di atas berasal dari eksekusi ulang itu. Setelah perbaikan DEC-403, 24 uji integrasi yang memakai run sisi tenant untuk promosi NFR disesuaikan agar setiap sisi menjalankan evaluasinya sendiri. Satu pernyataan uji M3 diubah karena aturannya berubah (Officer kini boleh membuat rencana kerja NFR, DEC-404). Seluruh suite dijalankan ulang setelah perubahan terakhir.
- Yang tidak dijalankan: alur demo pada database development cloud. UAT U04 sampai U06, U09 dan U10. Pengukuran NFR formal dan uji beban. Tinjauan keamanan independen. PostGIS (DEC-372, TD-62). `npm audit` dan `npm outdated`.
- Reviewer dan tanggal penerimaan: belum ditinjau.

### RUN-20261223-02 • Koneksi database dengan sertifikat dari environment (DEC-405)

- Run ID, waktu dan zona waktu: RUN-20261223-02, 23 Desember 2026, WIB (UTC+7).
- Environment, revisi aplikasi dan versi kontrak: mesin pengembang, Node 24.4.1, `pg` 8.23.1. Database development di Supabase cloud. Revisi git lokal: commit di atas d93b154.
- ID FR, BR, story, AC, TC atau CT, UAT atau NFR: NFR-09 (konfigurasi dan rahasia). Laporan galat pengguna dari deployment Vercel: `ENOENT ... var/supabase-ca.crt`.
- Aktor, scope dan versi fixture: developer. Hanya membaca (`SELECT count(*) FROM station`).
- Precondition, tindakan, hasil yang diharapkan: `DATABASE_URL` tanpa `sslrootcert`, sertifikat diberikan lewat nilai yang setara dengan `DATABASE_CA_CERT`. Sambungan harus berhasil dengan TLS terverifikasi, dan sertifikat CA lain harus ditolak.

| Pemeriksaan | Hasil aktual | Status |
|---|---|---|
| `npx tsc --noEmit` | exit code 0 | Lulus |
| `npm test` (unit) | 116 test, 116 lulus. Empat uji baru: bentuk sertifikat, URL tanpa jalur sertifikat, tanpa variabel tidak ada yang berubah, ukuran pool | Lulus |
| Sambungan dengan sertifikat sebagai teks PEM | Tersambung, TLS terverifikasi, 6.630 SPBU terbaca | Lulus |
| Sambungan dengan sertifikat sebagai base64 | Tersambung, TLS terverifikasi | Lulus |
| Sambungan dengan sertifikat CA lain | Ditolak (`SELF_SIGNED_CERT_IN_CHAIN`) | Lulus |

- Hasil aktual dan bukti tersamarkan: keluaran tidak memuat URL koneksi, password maupun isi sertifikat.
- Yang tidak dijalankan: uji pada deployment Vercel itu sendiri (saya tidak memiliki akses ke sana). Uji integrasi, API dan peramban tidak diulang: perubahan hanya menyentuh `db-connection.ts`, dan tanpa `DATABASE_CA_CERT` perilakunya tidak berubah (uji unit).
- Reviewer dan tanggal penerimaan: belum ditinjau.

### RUN-20261223-03 • Sertifikat CA yang rusak saat ditempel dan pesan galat TLS (DEC-405)

- Run ID, waktu dan zona waktu: RUN-20261223-03, 23 Desember 2026, WIB (UTC+7).
- Environment, revisi aplikasi dan versi kontrak: mesin pengembang, Node 24.4.1, `pg` 8.23.1. Database development di Supabase cloud (hanya membaca) dan database uji lokal. Revisi git lokal: commit di atas d7e4d95.
- ID FR, BR, story, AC, TC atau CT, UAT atau NFR: NFR-09. Laporan galat kedua dari deployment pengguna: `SELF_SIGNED_CERT_IN_CHAIN`.
- Aktor, scope dan versi fixture: developer.
- Precondition, tindakan, hasil yang diharapkan: `DATABASE_URL` tanpa `sslrootcert`. Sertifikat diberikan dalam sembilan bentuk. Setiap bentuk yang masih memuat sertifikat utuh harus tersambung; tanpa sertifikat, pesan harus menyebut penyebabnya.

| Pemeriksaan | Hasil aktual | Status |
|---|---|---|
| Sebelum perbaikan: tanpa variabel, baris baru menjadi spasi, baris baru hilang, dalam tanda kutip | Keempatnya gagal dengan pesan yang sama, `SELF_SIGNED_CERT_IN_CHAIN` | Penyebab terkonfirmasi |
| Sesudah perbaikan: PEM utuh, baris baru menjadi spasi, baris baru hilang, tanda kutip, `\r\n`, base64, base64 dalam tanda kutip | Semuanya tersambung dengan TLS terverifikasi | Lulus |
| Sesudah perbaikan, lewat pool aplikasi (`src/shared/db.ts`): spasi dan tanda kutip | Tersambung, 6.630 SPBU terbaca | Lulus |
| Sesudah perbaikan, lewat pool aplikasi: tanpa variabel dan tanpa `sslrootcert` | Ditolak. Pesan menyebut `DATABASE_CA_CERT` kosong pada environment itu | Lulus |
| `npx tsc --noEmit` | exit code 0 | Lulus |
| `npm test` (unit) | 118 test, 118 lulus. Dua uji baru: sertifikat yang rusak bentuknya, dan penjelasan galat | Lulus |
| `npm run test:integration` untuk `01-auth` | 10 dari 10 | Lulus |
| `npm run test:api` (build produksi lalu uji kontrak) | Build berhasil, 24 dari 24 | Lulus |

- Hasil aktual dan bukti tersamarkan: keluaran tidak memuat URL koneksi, password maupun isi sertifikat.
- Yang tidak dijalankan: uji pada deployment Vercel itu sendiri. Uji integrasi lain dan uji peramban tidak diulang.
- Reviewer dan tanggal penerimaan: belum ditinjau.

### RUN-20261223-04 • URL database tanpa `search_path` (DEC-405)

- Run ID, waktu dan zona waktu: RUN-20261223-04, 23 Desember 2026, WIB (UTC+7).
- Environment, revisi aplikasi dan versi kontrak: mesin pengembang, Node 24.4.1. Database development di Supabase cloud (hanya membaca). Revisi git lokal: commit di atas 4761562.
- ID FR, BR, story, AC, TC atau CT, UAT atau NFR: NFR-09. Laporan galat ketiga dari deployment pengguna: `42P01 relation "catalog_state" does not exist`.

| Pemeriksaan | Hasil aktual | Status |
|---|---|---|
| Pool aplikasi dengan `DATABASE_URL` tanpa `search_path`, membaca `catalog_state` | Gagal dengan `42P01`, sama dengan laporan pengguna. Pesan kini memuat petunjuk `search_path` | Penyebab direproduksi |
| Pool aplikasi dengan `search_path=brightspace,extensions` (RUN-20261223-03) | Tersambung, tabel terbaca | Lulus |
| `npx tsc --noEmit` | exit code 0 | Lulus |
| `npm test` (unit) | 119 test, 119 lulus. Satu uji baru | Lulus |

- Yang tidak dijalankan: uji pada deployment Vercel itu sendiri; build, uji integrasi, API dan peramban tidak diulang setelah perubahan kecil ini.
- Reviewer dan tanggal penerimaan: belum ditinjau.

### RUN-20261223-05 • Foto dari bucket R2 bila salinan lokal tidak ada (TD-77)

- Run ID, waktu dan zona waktu: RUN-20261223-05, 23 Desember 2026, WIB (UTC+7).
- Environment, revisi aplikasi dan versi kontrak: mesin pengembang, Node 24.4.1, build produksi Next 16.5.3. Database development di Supabase cloud (hanya membaca). Revisi git lokal: commit di atas e477697.
- ID FR, BR, story, AC, TC atau CT, UAT atau NFR: laporan pengguna, foto tidak tampil pada deployment Vercel.

| Pemeriksaan | Hasil aktual | Status |
|---|---|---|
| `npx tsc --noEmit` | exit code 0 | Lulus |
| `npm test` (unit) | 123 test, 123 lulus. Uji baru `photo-store`: kunci objek, tanpa pengaturan tidak ada permintaan, permintaan bertanda tangan ke endpoint akun, objek tidak ada dan bucket tak terjangkau menghasilkan null (dengan `fetch` tiruan) | Lulus |
| `next build` | exit code 0, tanpa peringatan | Lulus |
| `next start` dengan folder foto lokal: `/foto/<sha>` dan `?k=1` | 200 `image/webp` (10.286 dan 6.062 byte) | Lulus |
| `next start` tanpa folder foto dan tanpa R2 (keadaan Vercel saat ini) | 307 ke `/assets/placeholder.webp`, yang menjawab 200 `image/webp` | Lulus |
| Hash tidak sah | 404 | Lulus |
| Modul `photo-store` terhadap bucket R2 sungguhan (setelah pengguna menambahkan `R2_*` ke `.env.local`): tiga logo dan tiga foto lahan, ukuran kecil dan besar | 12 dari 12 terambil, 229 sampai 846 ms per foto | Lulus |
| `next start` tanpa folder foto, dengan R2: `/foto/<sha>` dan `?k=1` | 200 `image/webp`, isi identik byte demi byte dengan berkas lokal, `Cache-Control: public, max-age=31536000, immutable` | Lulus |
| Hash yang tidak ada di bucket, percobaan pertama | 20 detik sampai macet: badan jawaban 404 dibatalkan dengan `body.cancel()`, yang tertahan di dalam server Next | Gagal, diperbaiki |
| Hash yang tidak ada di bucket, setelah perbaikan (badan galat dibaca habis, pengulangan 5xx dibatasi 2 kali) | 307 ke gambar pengganti dalam 0,3 sampai 0,4 detik, tiga hash | Lulus |
| Semua foto pada halaman `/mitra` dan beranda, server tanpa folder foto | 30 dari 30 dan 106 dari 106 menjawab 200 dari R2 | Lulus |

- Yang tidak dijalankan: uji pada deployment Vercel, uji integrasi, API dan peramban.
- Reviewer dan tanggal penerimaan: belum ditinjau.

### RUN-20261223-06 • Data uji coba dengan SPBU dan brand asli (DEC-406)

- Run ID, waktu dan zona waktu: RUN-20261223-06, 23 Desember 2026, WIB (UTC+7).
- Environment, revisi aplikasi dan versi kontrak: database uji lokal (dibangun ulang dengan `db.mjs reset --test`) lalu database development di Supabase cloud yang juga dipakai deployment Vercel. Revisi git lokal: commit di atas d31afca.
- ID FR, BR, story, AC, TC atau CT, UAT atau NFR: permintaan pengguna untuk uji coba mentor; aturan bisnis 22 (brief tidak diturunkan dari profil historis).

| Pemeriksaan | Hasil aktual | Status |
|---|---|---|
| `uji-coba.mjs` pada database uji, dua kali | Jalan pertama 11 perubahan, jalan kedua tidak ada perubahan | Lulus |
| Database uji yang keanggotaan tenant02-nya sudah diakhiri uji lain | Ditolak dengan pesan jelas, transaksi dibatalkan, tidak ada perubahan | Lulus |
| `uji-coba.mjs` pada database cloud, dua kali | 11 perubahan, lalu tidak ada perubahan | Lulus |
| Lewat use case aplikasi (login, `listMandates`, `getStationWorkspace`) di cloud | dealer01 memegang 5 mandat (4 SPBU pilot dan S1) dan dapat mengelola unit, tarif dan ketersediaan | Lulus |
| Matching resmi lewat `runMatching` di cloud | Kiosk Grab & Go: 56 lolos dari 5.924 unit, skor tertinggi 76,9. Store: 468 lolos, 88,2. Kiosk Tomoro: 78 lolos, 69,6. Ketiganya memuat kandidat di SPBU pilot | Lulus |
| Berkas Excel: arsip, XML dan rumus | Arsip utuh, 14 bagian XML valid, 21 hasil rumus cocok dengan hitungan terpisah, tidak ada password di dalam berkas. Excel sendiri tidak dijalankan; pratinjau Quick Look membaca berkas dan menampilkan nilainya | Lulus |

- Yang tidak dijalankan: pemeriksaan tampilan di deployment Vercel dan di Microsoft Excel.
- Reviewer dan tanggal penerimaan: belum ditinjau.

### RUN-20261223-07 • M5 Commercial Transactions

- Run ID, waktu dan zona waktu: RUN-20261223-07, 23 Desember 2026, WIB (UTC+7).
- Environment, revisi aplikasi dan versi kontrak: mesin pengembang, Node 24.4.1, build produksi Next 16.5.3 di port 3223. Database uji lokal `brightspace_test` pada klaster 127.0.0.1:55432, dibangun ulang oleh penjalan uji dengan migrasi 0001 sampai 0021. Database cloud dan deployment Vercel tidak dipakai. Revisi git lokal: perubahan yang belum di-commit di atas `dfc6be7`. Kontrak OpenAPI 0.9.0.
- ID FR, BR, story, AC, TC atau CT, UAT atau NFR: AST-05, AST-06, CTR-01 sampai CTR-04, NEG-01 sampai NEG-05, OPT-03. AC-021, AC-022, AC-056, AC-076 sampai AC-084. CT-067 sampai CT-079, CT-083 sampai CT-088, CT-090, CT-091. G05, G06, G08.
- Aktor, scope dan versi fixture: akun sintetis keempat role dan admin dari fixture uji. Bidding memakai dua organisasi tenant berbeda dan satu tenant tanpa undangan. Semua organisasi, SPBU, unit dan angka pada uji ini sintetis dan berlabel simulasi.

| Pemeriksaan | Hasil aktual | Status |
|---|---|---|
| `npx tsc --noEmit -p .` | exit code 0 | Lulus |
| `npm test` (unit) | 149 uji, 149 lulus, 0 gagal (26 uji M5) | Lulus |
| `npm run test:integration` | 149 uji, 149 lulus, 0 gagal (37 uji M5); dijalankan ulang setelah rangkaian penuh ketiga | Lulus |
| Integrasi 17, AC-022: 50 pasangan reservasi serentak atas unit yang beririsan | 50 pasangan, A menang 42 kali dan C menang 8 kali, 0 alokasi ganda (jalan sebelumnya: A 46, C 4, 0 alokasi ganda) | Lulus |
| Integrasi 18: tanda tangan yang gagal di tengah transaksi | Tidak ada baris yang tersimpan; penahanan tetap berstatus `held` | Lulus |
| `npm run test:api` (kontrak, di dalam rangkaian penuh) | 28 uji, 28 lulus, 0 gagal; 80 operasi kontrak | Lulus |
| Rangkaian penuh pertama `npm run uji-peramban` | API 28 dari 28; peramban M1 158 dari 158, M2 103 dari 103, M5 106 dari 106. M3 150 lulus dan 2 gagal; M4 berhenti di langkah 8 | Gagal, diperbaiki |
| Sebab kegagalan M3 (1): "data tidak cukup" | Uji API M5 menerbitkan kelompok pembanding minimal tiga SPBU pada database yang sama. Uji M3 kini menerbitkan kembali nilai bawaan sebagai prasyaratnya | Uji diperbaiki |
| Sebab kegagalan M3 (2): "tingkat penawaran belum aktif" | Harapan lama. Tingkat Commercial Offer aktif sejak M5 (OPT-03). Harapan uji dan dua teks halaman Portfolio diperbarui | Uji dan teks diperbarui |
| Sebab kegagalan M4 langkah 8 | Halaman proposal dibuka ulang sebelum simpanannya selesai; pengiriman lalu ditolak sebagai versi lama, sesuai rancangan. Uji kini menunggu fakta tersimpan di database | Uji diperbaiki |
| Rangkaian penuh kedua, setelah perbaikan di atas | API 28 dari 28. Uji peramban M1 berhenti setelah 99 pemeriksaan lulus: pembantu login menunggu dialog dengan jeda tetap 300 ms dan isian belum ada (`Illegal invocation`). Kelemahan uji lama, tidak menyangkut kode M5. Rangkaian dihentikan | Gagal, uji diperbaiki |
| Rangkaian penuh ketiga, setelah pembantu login M1 menunggu dialog benar-benar terbuka | exit code 0. API 28 dari 28; peramban M1 158 lulus, M2 103 lulus, M3 153 lulus, M4 124 lulus, M5 106 lulus; 0 gagal di semua bagian | Lulus |
| Error console pada uji peramban | "GALAT KONSOL: tidak ada" pada kelima bagian (M1 sampai M5) rangkaian penuh ketiga | Lulus |
| Pemeriksaan ledger pada akhir uji peramban M5 | Tidak ada dua alokasi aktif pada sel yang sama dengan periode beririsan | Lulus |
| Tangkapan layar halaman kontrak dan putaran bidding | Diperiksa secara visual; tata letak dan isi sesuai | Lulus |

- Temuan keamanan selama pengerjaan: revisi bid dengan id bid milik peserta lain semula jatuh ke bid si pemanggil sendiri (201). Ditutup sebelum uji API ditulis; kini 404. Bid organisasi lain tidak pernah berubah.
- Yang tidak dijalankan: uji pada database cloud dan pada deployment Vercel; UAT U07 dan U11 sampai U15; pengukuran formal NFR-04, NFR-05 dan NFR-09; pengunduran diri pemenang, seri, bid tunggal dan tanda tangan tanpa alokasi lewat layar (diuji pada integrasi dan API).
- Reviewer dan tanggal penerimaan: belum ditinjau.

### RUN-20261223-08 • Pemasangan M5 pada database cloud dan deployment

- Run ID, waktu dan zona waktu: RUN-20261223-08, 23 Desember 2026, WIB (UTC+7).
- Dasar: instruksi pengguna "commit, push dan migrasi" setelah laporan penutup M5.
- Environment: database development Supabase cloud (skema `brightspace`), repository `origin/main`, deployment Vercel milik pengguna.

| Langkah | Hasil aktual | Status |
|---|---|---|
| Pemeriksaan berkas yang di-commit | 110 berkas; tidak ada berkas `.env`, akun, sertifikat, dump atau isi `var/` | Lulus |
| Commit lokal | `0d383a2` di atas `dfc6be7` | Selesai |
| Status migrasi cloud sebelum | 17 migrasi diterapkan (terakhir `0017_plan_keeper`) | Sesuai |
| `npm run db:migrate` pada cloud | `0018_negotiation`, `0019_bidding`, `0020_reservation`, `0021_contract` diterapkan, masing-masing dalam satu transaksi; konfigurasi demo menambah satu rubrik | Lulus |
| Status migrasi cloud sesudah | 21 migrasi diterapkan (terakhir `0021_contract`) | Lulus |
| Pemeriksaan baca saja pada cloud | Skema `brightspace`; 17 tabel M5 ada; 6 trigger M5 ada; parameter `transaction` 1 baris berlabel demo; templat kontrak 1 baris berlabel demo; tabel `offer`, `bid_round`, `reservation`, `contract` kosong | Lulus |
| `git push origin main` | `d31afca..0d383a2` | Selesai |
| Status commit di GitHub | Vercel: success, "Deployment has completed" | Lulus |

- Yang tidak dijalankan: membuka halaman pada deployment (alamatnya tidak ada di repository) dan alur M5 pada deployment; uji yang menulis data tidak dijalankan terhadap database cloud.
- Catatan: migrasi dipasang sebelum push, sehingga deployment tidak pernah menjalankan kode M5 tanpa tabelnya. TD-81 berlaku pada deployment.
- Reviewer dan tanggal penerimaan: belum ditinjau.

### RUN-20261223-09 • M6 Performance Monitoring, Business Intelligence & Stabilization dan Release 2

- Run ID, waktu dan zona waktu: RUN-20261223-09, 23 Desember 2026, WIB (UTC+7).
- Environment: MacBook Apple M1 8 GB, macOS 15.7, Node 24.4.1, Next.js 16.5.3 (build produksi untuk uji API, peramban dan kinerja), PostgreSQL 17 lokal. Database `brightspace_test` (dibangun ulang oleh penjalan uji) dan `brightspace_perf` (salinan data pengembangan dengan 6.630 SPBU dan 33.995 unit, migrasi 0012 sampai 0024). Database cloud dan deployment tidak disentuh.
- ID FR, AC, CT, UAT, NFR: BI-01 sampai BI-06; AC-085 sampai AC-091; CT-089, CT-092 sampai CT-096; U01 sampai U15 (pemetaan otomatis); NFR-01 sampai NFR-10. Gap G07.
- Aktor dan data: akun sintetis `@brightspace.test` untuk lima peran; data transaksi sintetis berlabel. Volume kinerja: 500 kontrak sintetis.
- Commit: belum di-commit. Basis `f068b9e`.

| Pemeriksaan | Hasil aktual | Status |
|---|---|---|
| `npx tsc --noEmit` | keluar 0 | Lulus |
| `npm test` (unit) | 182 dari 182 | Lulus |
| `npm run test:integration` (22 berkas) | 186 dari 186, termasuk 50 dari 50 pasangan reservasi serentak tanpa alokasi ganda | Lulus |
| `22-release2` percobaan pertama | 4 dari 7. Tiga kegagalan berasal dari harapan uji yang keliru, bukan dari aplikasi: dealer di luar mandat dijawab `forbidden` (perilaku sejak M2), bukan `not_found`; baris audit `contract.reminder` ditulis pemeriksaan berkala tanpa pelaku | Diperbaiki pada uji |
| `22-release2` percobaan kedua | 6 dari 7. Uji membaca bidang ringkasan yang tidak ada (`contracted.mandateHolder`) | Diperbaiki pada uji |
| `22-release2` percobaan ketiga (lima flow F01 sampai F05) | 7 dari 7. Lima kontrak, selisih nilai kontrak Rp296 juta per tahun sesuai jumlah kelima kontrak, nol alokasi aktif yang beririsan | Lulus |
| Uji kontrak API (`tests/api`) | 29 dari 29; 86 operasi divalidasi terhadap OpenAPI 0.9.0 | Lulus |
| Rangkaian peramban penuh pertama | M1 158, M2 103, M3 153, M4 124, M5 106 lulus; M6 106 lulus, 1 gagal ("dashboard tenant berbahasa Inggris") | Gagal pada uji; ditelusuri |
| M6 diulang tiga kali | Dua kali berhenti pada login tenant ("dialog login tidak terbuka"), satu kali 107 lulus | Tidak stabil; ditelusuri |
| Probe logout dan login | Pada putaran yang gagal: `visibilityState` "hidden", `requestAnimationFrame` tidak berjalan dalam 2 detik, cangkang ter-hidrasi, 7 segmen yang di-stream menunggu; setelah satu frame dipaksa, dialog terbuka | Sebab ditemukan: tab uji tersembunyi saat layar tidur |
| Probe setelah penjalan diperbaiki (`tests/peramban/cdp.mjs`) | 14 dari 14 putaran: tab terlihat dan frame berjalan | Lulus |
| Rangkaian peramban penuh kedua | API 29 dari 29; M1 158, M2 103, M3 153, M4 124, M5 106 lulus; M6 106 lulus, 1 gagal (pemeriksaan yang sama) | Gagal pada uji; ditelusuri |
| Penelusuran pemeriksaan itu | Sesudah uji M5, kartu gerai beroperasi tenant bernilai 2 dan database mencatat 2; uji mengharapkan angka tetap 1. Gerai kedua berasal dari kontrak uji M5 yang sudah diakhiri | Harapan uji keliru; temuan produk TD-98 dicatat |
| M5 lalu M6 pada database yang sama; M6 pada database baru | M6 107 lulus, 0 gagal pada keduanya | Lulus |
| Rangkaian peramban penuh ketiga: API | 29 dari 29; 86 operasi divalidasi terhadap OpenAPI 0.9.0 | Lulus |
| Rangkaian peramban penuh ketiga: M1 sampai M6 | M1 158, M2 103, M3 153, M4 124, M5 106, M6 107 lulus; 0 gagal (751 pemeriksaan); jumlah M1 sampai M5 sama dengan baseline RUN-20261223-07; galat konsol: tidak ada | Lulus |
| NFR-01 pencarian, filter dan peta (100 percobaan per jalur) | HTTP p95 tertinggi 28,6 ms; lapisan peta p95 117 ms (maksimum 1.139 ms saat dingin); peta jelajah di peramban p50 435 ms, p95 468 ms; peta analisis p50 193 ms, p95 540 ms | Lulus pada lingkungan lokal |
| NFR-02 matching (30 brief, 5.924 kandidat) | p50 437 ms, p95 546 ms, maksimum 853 ms | Lulus pada lingkungan lokal |
| Volume 500 kontrak, sebelum perbaikan | Dashboard dealer p50 421 ms; halaman gerai p50 258 ms dan 4,1 MB; daftar kontrak p50 59 ms | Diukur |
| Volume 500 kontrak, sesudah perbaikan (DEC-426) | Dashboard dealer p50 30,5 ms, p95 36,2 ms; halaman gerai p50 42 ms, p95 53 ms, 559 kB; daftar kontrak p50 23,7 ms; pipeline p50 75,8 ms; halaman laporan p50 275 ms, p95 363 ms | Lulus |
| Beban 20 klien serentak | API unit p95 131 ms (152 permintaan per detik); dashboard Manager p95 1.874 ms; portofolio nasional p95 1.460 ms; memori 164 MB, puncak 748 MB, 177 MB setelah 30 detik | Diukur; laporan berat di bawah beban dicatat (TD-90) |
| Kamus ke peramban | 836 dari 4.103 kunci (49 kB, sebelumnya 255 kB) | Lulus |
| Latihan pemulihan, percobaan pertama | Pemeriksaan berkas melaporkan lulus atas 0 berkas karena salah nama status (`stored`, yang benar `ready`) | Diperbaiki pada skrip |
| Latihan pemulihan (`scripts/db/recovery-rehearsal.mjs`) | 108 tabel, 291.309 baris, 24 migrasi, 500 kontrak, 14.783 baris audit, 1.500 berkas. Backup 2,8 detik, pemulihan 3,7 detik. Migrasi, jumlah baris, checksum tabel kritis, 877 constraint, 14 trigger, 295 indeks, ekstensi dan SHA-256 berkas sama. Penjaga alokasi ganda menolak salinan alokasi aktif. Satu peristiwa setelah backup tidak ada pada hasil pemulihan | Lulus, 8 dari 8 |
| Tinjauan responsif, lokalisasi, aksesibilitas dan penanganan galat (`tests/peramban/tinjau-m6.mjs`) | 100 pemuatan dari 25 halaman (publik dan empat peran, dua bahasa, 360 dan 1366 px): tidak ada halaman melebar, isian tanpa label, tindakan tanpa nama, gambar tanpa alt, id ganda atau kunci kamus mentah; fokus keyboard terlihat pada 50 penelusuran; tidak ada jejak galat pada sepuluh pemeriksaan penolakan. Temuan: atribut `lang` tetap `id` pada bahasa Inggris (TD-43); tingkat heading melompat pada dua halaman publik, peta jelajah tanpa h1 pada 360 px, tautan teks setinggi 19 sampai 21 px, dan jalur API tak dikenal menjawab halaman HTML (TD-100) | Lulus sebagian; temuan dicatat |

- Yang tidak dijalankan: UAT bersama pengguna (15 langkah berstatus lulus pada uji otomatis saja); pengukuran pada database cloud dan deployment; ketersediaan (NFR-06); pembaca layar dan uji kontras warna; latihan pemulihan pada penyimpanan cloud; uji beban di atas 20 klien; sepuluh operasi API (enam tertahan, empat belum diuji).
- Catatan: tidak ada pemeriksaan yang dihapus atau dilonggarkan untuk meluluskan uji. Perbaikan pada uji tercatat pada baris masing-masing. Hasil ukur lengkap di `var/perf/*.json` (tidak masuk repository).
- Reviewer dan tanggal penerimaan: belum ditinjau.

### RUN-20261223-10 • Pemasangan M6 pada database cloud dan deployment

- Run ID, waktu dan zona waktu: RUN-20261223-10, 23 Desember 2026, WIB (UTC+7).
- Dasar: instruksi pengguna "commit, push dan migrasi" setelah laporan penutup M6.
- Environment: database development Supabase cloud (skema `brightspace`), repository `origin/main`, deployment Vercel milik pengguna.

| Langkah | Hasil aktual | Status |
|---|---|---|
| Pemeriksaan berkas yang di-commit | 95 berkas; tidak ada berkas `.env`, akun, sertifikat, dump, potret layar atau isi `var/`; tidak ada alamat koneksi atau kunci di dalamnya | Lulus |
| Commit lokal | `b6d40ad` di atas `f068b9e` | Selesai |
| Status migrasi cloud sebelum | 21 migrasi diterapkan (terakhir `0021_contract`) | Sesuai |
| `npm run db:migrate` pada cloud | `0022_monitoring`, `0023_economics`, `0024_attribution` diterapkan; konfigurasi demo tidak menambah apa pun | Lulus |
| Status migrasi cloud sesudah | 24 migrasi diterapkan (terakhir `0024_attribution`) | Lulus |
| Pemeriksaan baca saja pada cloud | Skema `brightspace`; 11 dari 11 tabel M6 ada dan kosong; 30 indeks pada tabel itu; parameter `monitoring` aktif berlabel demo; data lama utuh (6.630 SPBU) | Lulus |
| `git push origin main` | `f068b9e..b6d40ad` | Selesai |
| Status commit di GitHub | Vercel: success, "Deployment has completed" | Lulus |

- Yang tidak dijalankan: membuka halaman pada deployment (alamatnya tidak ada di repository) dan alur M6 pada deployment; uji yang menulis data tidak dijalankan terhadap database cloud.
- Catatan: migrasi dipasang sebelum push, sehingga deployment tidak pernah menjalankan kode M6 tanpa tabelnya. TD-81 tetap berlaku pada deployment. Temuan terbuka Release 2 (TD-97, TD-98, UAT) tidak berubah oleh pemasangan ini.
- Reviewer dan tanggal penerimaan: belum ditinjau.

### RUN-20261223-11 • Berkas privat di bucket R2 privat (kode dan uji lokal)

- Run ID, waktu dan zona waktu: RUN-20261223-11, 23 Desember 2026, WIB (UTC+7).
- Dasar: instruksi pengguna ("iya" atas tawaran memindahkan berkas privat ke R2, setelah pertanyaan tentang TD-81). Keputusan DEC-428.
- Environment: mesin pengembang, database uji lokal `brightspace_test`, build produksi pada port 3223. Bucket diwakili tiruan S3 pada 127.0.0.1 (`tests/helpers/s3-double.mjs`). Tidak ada permintaan ke Cloudflare R2 dan tidak ada tulisan ke database cloud.

| Pemeriksaan | Hasil aktual | Status |
|---|---|---|
| `npx tsc --noEmit -p .` | Keluar 0 | Lulus |
| `npm test` | 189 dari 189 (7 uji baru lapisan penyimpanan: disk, bolak-balik R2 dengan permintaan bertanda tangan, bucket mati dibedakan dari berkas tidak ada, aturan pemilihan penyimpanan) | Lulus |
| `npm run test:integration` | 192 dari 192 pada 23 berkas (6 uji baru: unggah masuk bucket dan tidak ke disk; hanya pemilik membaca, orang luar dan admin ditolak dan tercatat; bucket mati dijawab tidak tersedia; isi berubah dan isi hilang ditolak; PDF buatan sistem; penghapusan; R2 tanpa bucket menolak dan log hanya menyebut nama variabel; alat salin) | Lulus |
| Alat `files:r2` terhadap tiruan bucket | `copy --dry-run` tidak menulis berkas; `copy` menyalin 1 berkas dan memeriksa ulang; berkas yang isinya hilang disebutkan; dijalankan ulang menyalin 0; isi yang tidak cocok dengan checksum tidak disalin dan alat keluar 1; objek uji terhapus; tidak ada nilai kredensial pada keluaran | Lulus |
| Regresi penuh dengan penyimpanan disk (`npm run uji-peramban`, termasuk build) | Uji API 29 dari 29; peramban 158, 103, 153, 124, 106, 107 = 751 pemeriksaan, 0 gagal | Lulus |
| Uji API dengan `BERKAS_R2=1` | 29 dari 29; 13 objek di tiruan bucket, 0 berkas di folder | Lulus |
| Regresi penuh dengan `BERKAS_R2=1` (aplikasi hasil build menyimpan berkas di tiruan bucket) | Uji API 29 dari 29; peramban 158, 103, 153, 124, 106, 107 = 751 pemeriksaan, 0 gagal, termasuk unggah lewat formulir workspace, unduhan proposal dan dokumen kontrak; di akhir 27 objek di tiruan bucket dan 0 berkas di folder | Lulus |

- Yang tidak dijalankan: apa pun terhadap bucket R2 sungguhan (bucket privat belum ada; izin token, perilaku R2 yang berbeda dari tiruan dan waktu tanggap belum teruji); `files:r2` terhadap database cloud; unggah dan unduh pada deployment Vercel; berkas di atas 4,5 MB pada deployment.
- Catatan: tiruan bucket tidak memeriksa tanda tangan permintaan; uji unit hanya memastikan permintaan membawa tanda tangan AWS4. Karena itu kelulusan di atas membuktikan perilaku aplikasi, bukan kesesuaian dengan R2. Tidak ada pemeriksaan lama yang diubah atau dilonggarkan. Belum di-commit dan belum di-push saat catatan ini ditulis.
- Pemasangan (instruksi pengguna "commit dan push", 23 Desember 2026): berkas yang di-commit diperiksa, hanya nama variabel dan kunci uji tiruan di dalamnya; commit `c24615c` di atas `d5c8a68`; `git push origin main` `d5c8a68..c24615c`; status commit di GitHub: Vercel success, "Deployment has completed". Tidak ada migrasi. Deployment tetap memakai disk karena `FILE_STORAGE` dan `R2_PRIVATE_BUCKET` belum diisi di sana; halaman pada deployment tidak dibuka.
- Reviewer dan tanggal penerimaan: belum ditinjau.

### RUN-20261223-12 • Proposal untuk perusahaan tanpa akun (kode dan uji lokal)

- Run ID, waktu dan zona waktu: RUN-20261223-12, 23 sampai 24 Desember 2026, WIB (UTC+7).
- Dasar: instruksi pengguna "kerjakan proposal tanpa akun" (pilihan kedua dari tiga yang ditawarkan). Keputusan DEC-429.
- Environment: mesin pengembang, database uji lokal `brightspace_test`, build produksi pada port 3223, penyimpanan berkas di disk. Tidak ada tulisan ke database cloud. Migrasi 0025 hanya dipasang pada database lokal.

| Pemeriksaan | Hasil aktual | Status |
|---|---|---|
| `npx tsc --noEmit -p .` | Keluar 0 | Lulus |
| `npm test` | 191 dari 191 (2 uji baru kebijakan: hanya Officer, hanya untuk perusahaan tanpa akun; Manager, dealer, tenant dan admin ditolak) | Lulus |
| `npm run test:integration` | 199 dari 199 pada 24 berkas. Berkas baru `24-on-behalf` 7 dari 7: brief prospek diberlakukan sebagai catatan NFR dengan sumber wajib; pencocokan, promosi dan proposal berjalan di atasnya; jawaban dicatat per lokasi dengan penjawab, tanggal, saluran dan bukti; tanggal di masa depan dan sebelum pengiriman ditolak; Manager, dealer dan perusahaan lain ditolak dan penolakannya tercatat di jejak audit; setelah klaim keanggotaan diterima, pencatatan oleh Officer ditolak dan PIC mengonfirmasi versi yang sama; NFR tetap tidak dapat menyetujui penawaran sewa | Lulus |
| Uji peramban baru `HANYA=prospek` pada database uji yang baru | 38 dari 38, tanpa galat konsol: formulir pencatatan brief; peringatan penerima tanpa akun pada peluang dan proposal; PDF versi terkirim terunduh; dua jawaban dicatat (terima lewat email, tolak lewat pertemuan) dan tampil bertanda dicatat NFR; ponsel 360 tidak melebar; bahasa Inggris tanpa kunci mentah; Manager, dealer dan tenant lain tidak mendapat tindakan; PIC membaca jawaban tanpa catatan bukti NFR, menjawab sendiri proposal lain dan mengonfirmasi kebutuhannya | Lulus |
| Regresi penuh `npm run uji-peramban` (termasuk build) setelah perubahan terakhir | Uji API 29 dari 29; peramban 158, 103, 153, 124, 106, 107 dan 38 = 789 pemeriksaan, 0 gagal, tanpa galat konsol pada ketujuh berkas; keluar 0 | Lulus |
| Alur penuh lewat layar pada database rekaman lokal (`brightspace_video`, migrasi 0018 sampai 0025 dipasang di atas salinan Release 1) | Calon mitra, brand, format dan brief dicatat Officer; pencocokan 5.916 unit diperiksa, 33 memenuhi; promosi; konfirmasi dealer; proposal terkirim; jawaban dicatat; perusahaan mendaftar dan klaimnya diterima; PIC mengonfirmasi brief; penawaran versi 1 dan 2, disepakati; reservasi; kontrak BM-2026-000001 disusun, disetujui tiga pihak dan ditandatangani; peluang menjadi Won | Lulus (latihan rekaman, bukan uji otomatis) |

- Yang tidak dijalankan: apa pun pada database cloud atau deployment; pemasangan migrasi 0025 pada database cloud; uji beban; UAT dengan pengguna. Pendaftaran dan aktivasi akun pada alur rekaman memakai tautan dari outbox lokal, karena kotak surat sandbox tidak tersedia pada mode produksi dan email tidak dikirim (TD-36).
- Temuan saat mengerjakan: (1) penolakan otorisasi yang dijalankan di dalam transaksi ikut dibatalkan sehingga tidak tercatat di jejak audit; kedua use case baru memeriksa hak di luar transaksi dan memeriksa ulang keadaan akun di dalamnya di bawah kunci. (2) Pesan validasi tanggal pada draf brief memakai kunci yang keliru (TD-102, perilaku lama, tidak diubah). (3) Formulir promosi pada layar tidak menawarkan pilihan sumber lead; promosi oleh Officer tercatat sebagai `matching` walau pendekatannya dari NFR (dicatat pada TD-101 untuk diputuskan).
- Catatan: tidak ada pemeriksaan lama yang diubah atau dilonggarkan; angka regresi enam berkas lama sama dengan RUN-20261223-11. Belum di-commit, belum dipasang pada database cloud dan belum di-push saat catatan ini ditulis.
- Reviewer dan tanggal penerimaan: belum ditinjau.

### RUN-20261224-01 • Tanda "dicatat NFR" pada daftar brand, dan rekaman alur penuh dari calon mitra sampai kontrak

- Run ID, waktu dan zona waktu: RUN-20261224-01, 24 Desember 2026 dini hari, WIB (UTC+7).
- Dasar: kelanjutan DEC-429. Temuan sendiri saat memeriksa rekaman video peragaan yang diminta pengguna ("mulai dari awal startup, sampai kesepakatan kontrak").
- Environment: mesin pengembang, database uji lokal `brightspace_test`, build produksi pada port 3223. Rekaman pada database lokal `brightspace_video` (port 3230). Tidak ada tulisan ke database cloud.

| Pemeriksaan | Hasil aktual | Status |
|---|---|---|
| `npx tsc --noEmit -p .` | Keluar 0 | Lulus |
| `npm test` | 191 dari 191 | Lulus |
| `npm run test:integration` | 199 dari 199 pada 24 berkas | Lulus |
| `HANYA=prospek npm run uji-peramban` (termasuk build) | 40 dari 40, tanpa galat konsol. Dua pemeriksaan baru: daftar brand menyebut brief itu dicatat NFR selama belum dikonfirmasi, dan berganti menjadi dikonfirmasi setelah PIC mengonfirmasinya | Lulus |
| Regresi penuh `LEWATI_BUILD=1 npm run uji-peramban` pada build yang sama | Uji API 29 dari 29; peramban 158, 103, 153, 124, 106, 107 dan 40 = 791 pemeriksaan, 0 gagal, tanpa galat konsol pada ketujuh berkas; keluar 0 | Lulus |
| Alur penuh lewat layar pada database rekaman lokal, direkam dua kali (sebelum dan sesudah perbaikan), 16 adegan berurutan | Calon mitra, brand dan format dicatat Officer; brief diberlakukan sebagai catatan NFR; pencocokan 5.916 unit diperiksa, 33 memenuhi; promosi; konfirmasi dealer; proposal versi 1 dikirim dan PDF-nya tersedia; jawaban dicatat dengan bukti (peluang Negotiating); pendaftaran, aktivasi dan klaim keanggotaan; klaim diterima; PIC mengonfirmasi versi brief yang sama; penawaran versi 1 dan penawaran balik versi 2 disepakati (Selected); ruang ditahan 72 jam (Reserved); kontrak BM-2026-000001 disusun, disetujui tiga pihak dan ditandatangani (Won). Setiap adegan hanya lanjut bila keadaan yang ditunggu muncul di layar | Lulus |

- Yang berubah: `BrandTree` (daftar brand pada halaman mitra dan halaman Brand & Kebutuhan) menulis "Versi n, dicatat NFR tanggal • belum dikonfirmasi perusahaan" untuk versi berlaku yang berdasar catatan NFR. Sebelumnya baris itu menulis "dikonfirmasi", yang tidak benar selama PIC belum mengonfirmasi. `FormatView.brief` membawa `basis`.
- Yang tidak dijalankan: apa pun pada database cloud atau deployment; pemasangan migrasi 0025 pada database cloud; uji beban; UAT dengan pengguna.
- Temuan: (1) batas hari memakai jam sesi database (UTC pada database lokal) sedangkan layar memakai WIB; antara pukul 00.00 dan 07.00 WIB tanggal jawaban hari itu ditolak sebagai tanggal di masa depan. Dicatat sebagai TD-103, kode tidak diubah; pada database rekaman diatasi dengan setelan zona waktu database. (2) Potret database per adegan sempat memenuhi disk mesin pengembang (15 potret, sekitar 11 GB) sehingga satu potret gagal dibuat; potret buatan sesi ini dihapus dan alat rekam kini menyimpan satu potret saja. Tidak ada data uji atau data cloud yang terdampak.
- Catatan: tidak ada pemeriksaan lama yang diubah atau dilonggarkan; angka enam berkas lama sama dengan RUN-20261223-12. Belum di-commit, belum dipasang pada database cloud dan belum di-push saat catatan ini ditulis. Hasil rekaman ada di luar repository (`out/akun_uji_coba`).
- Reviewer dan tanggal penerimaan: belum ditinjau.

### RUN-20261224-02 • Pemasangan proposal tanpa akun (DEC-429) pada database cloud dan deployment

- Run ID, waktu dan zona waktu: RUN-20261224-02, 24 Desember 2026, WIB (UTC+7).
- Dasar: instruksi pengguna "commit, push dan migrasi" setelah pertanyaan yang menyebut tiga tindakan itu dan urutannya.
- Environment: database development Supabase cloud (skema `brightspace`), repository `origin/main`, deployment Vercel milik pengguna.

| Langkah | Hasil aktual | Status |
|---|---|---|
| Pemeriksaan sebelum commit | `npm run typecheck`: 0 galat; `npm test`: 191 dari 191 lulus. Uji integrasi dan uji peramban tidak diulang: angka terakhirnya ada pada RUN-20261224-01 dan tidak ada kode yang berubah sejak itu | Lulus |
| Pemeriksaan berkas yang di-commit | 26 berkas (22 diubah, 4 baru); tidak ada berkas `.env`, akun, sertifikat, dump atau isi `var/`; tidak ada alamat koneksi atau kunci di dalamnya | Lulus |
| Commit lokal | `a197b4b` di atas `0220ccb` | Selesai |
| Status migrasi cloud sebelum | 24 migrasi diterapkan (terakhir `0024_attribution`) | Sesuai |
| `npm run db:migrate` pada cloud | `0025_on_behalf` diterapkan; konfigurasi demo tidak menambah apa pun | Lulus |
| Status migrasi cloud sesudah | 25 migrasi diterapkan (terakhir `0025_on_behalf`) | Lulus |
| Pemeriksaan baca saja pada cloud | 9 dari 9 kolom baru ada (`brief`: 4, `proposal_item`: 5); 5 brief lama berdasar `tenant`, 1 baris proposal lama berdasar `recipient`; data lama utuh (6.630 SPBU) | Lulus |
| `git push origin main` | `0220ccb..a197b4b` | Selesai |
| Status commit di GitHub | Vercel: success, "Deployment has completed" | Lulus |

- Yang tidak dijalankan: membuka halaman pada deployment dan alur proposal tanpa akun pada deployment; uji yang menulis data tidak dijalankan terhadap database cloud.
- Catatan: migrasi dipasang sebelum push, sehingga deployment tidak pernah menjalankan kode yang membaca kolom baru tanpa kolomnya. Keputusan nomor 46 (rincian DEC-429), TD-101 dan TD-103 tidak berubah oleh pemasangan ini.
- Reviewer dan tanggal penerimaan: belum ditinjau.
