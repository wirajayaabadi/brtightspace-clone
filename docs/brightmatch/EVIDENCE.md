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
