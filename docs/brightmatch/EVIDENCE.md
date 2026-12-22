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
