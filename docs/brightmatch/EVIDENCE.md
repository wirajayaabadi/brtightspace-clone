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
