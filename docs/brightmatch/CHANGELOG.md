# Changelog • Brightspace / BrightMatch

Perubahan dicatat per tanggal, yang terbaru di atas. Setiap entri menyebut milestone, ID requirement bila ada, dan bukti di EVIDENCE.md. Perubahan yang belum diuji ditandai demikian.

## 2026-12-22 • M1 • Platform foundation

Perubahan source, database baru dan dokumentasi. Marketplace existing dipertahankan dan lulus regresi. Laporan lengkap di `milestones/M1.md` bagian 8. Revisi git lokal `c5dd7a3` (baseline) sampai `657ac1c`.

### Ditambahkan

- Database PostgreSQL pengembangan dan uji pada cluster proyek, lima migrasi berversi, seed fixture sintetis (DEC-338).
- Modul `platform`: lima role, policy terpusat, akun, sesi, link sekali pakai, organisasi, keanggotaan, PIC tunggal, claim, mandat, transfer PIC, notifikasi, audit.
- Autentikasi: registrasi mandiri tenant dan dealer, verifikasi email, undangan akun internal, aktivasi, lupa dan ganti password, daftar dan pencabutan sesi, aktivasi dan penonaktifan akun (AUTH-01, AUTH-02, AUTH-03).
- Onboarding tiga langkah dengan simpan dan lanjut, Basic Business Profile Level 1 dan Level 2 (ORG-05).
- Workspace per role: ringkasan, organisasi, SPBU dan mandat, tinjauan, jejak audit, kelola akun, notifikasi, profil akun, keamanan (ORG-01 sampai ORG-04, ADM-01, ADM-02).
- Dua bahasa: kamus `id` dan `en`, pemilih bahasa, format mata uang, tanggal dan angka (CORE-02).
- API v1: 16 operasi dengan CSRF, Idempotency-Key, If-Match dan schema Error (`API_M1.md`).
- Kotak surat sandbox `/dev/mailbox`, hanya di luar mode produksi (DEC-333).
- Pengujian: integration test, contract test dengan validasi schema OpenAPI, suite browser pada instans uji tersendiri.
- Repository git lokal, `.env.example`, `db/README.md`.
- `API_M1.md`: operasi yang tersedia dan penyimpangan dari kontrak.

### Diubah

- Login mengembalikan pengguna ke halaman asal (CORE-01). Modal login existing dipertahankan.
- Dashboard lama diganti workspace baru di route group `(workspace)`.
- Best Use, Kontak SPBU dan navbar membaca akun dari sesi database.
- Harga sewa di detail lahan mengikuti bahasa.
- README proyek: cara menjalankan, akun, susunan kode.
- `Brightspace_Paket_4_RTM.csv`: status 12 baris M1. `API_CHECKS.csv`: status CT-001 sampai CT-018.
- `DECISIONS.md` (DEC-338 sampai DEC-351), `TECHNICAL_DEBT.md` (TD-27 sampai TD-39, tujuh butir selesai), `GAPS.csv`, `EVIDENCE.md` (RUN-20261222-03), `DEVELOPMENT_STATUS.md`, `IMPLEMENTATION_PLAN.md`, `milestones/M1.md`.

### Dihapus

- Penyimpanan akun dan sesi di berkas JSON beserta skrip `npm run akun-uji`. Berkas datanya sendiri dibiarkan di disk (TD-30).
- Role `spbu` dan ikatan `spbuId`. Diganti role `dealer` dengan mandat lewat claim.

### Diperbaiki

- Halaman workspace melebar pada layar 375 px.
- Harness browser: port tetap dan proses Chrome tersisa (TD-20).
- `favicon.ico` 404.
- Tiga ketidaksesuaian response API terhadap kontrak (logout, `fields`, `profile`).

### Belum selesai

- Empat AC lulus sebagian karena merujuk operasi M3 sampai M5 (DEC-332).
- Isi halaman marketplace existing belum dua bahasa (TD-28).
- PostGIS belum terpasang.
- Empat keputusan menunggu pengguna: DEC-339, DEC-340, DEC-341, DEC-347.

### Bukti

- RUN-20261222-03: type check bersih, 22 dari 22 unit test, 19 dari 19 integration test, 10 dari 10 contract test, 158 dari 158 pemeriksaan browser tanpa error console.

## 2026-12-22 • M0 • Existing system assessment dan development preparation

Tidak ada perubahan source aplikasi, data atau database. Hanya dokumentasi. Rekomendasi akhir: CONDITIONALLY READY FOR M1 (lihat `milestones/M0.md`).

### Ditambahkan

- `EXISTING_SYSTEM_ASSESSMENT.md`: arsitektur, autentikasi, akses data, pengujian, kesesuaian blueprint, klasifikasi komponen.
- `FEATURE_INVENTORY.md`: 13 fitur existing dengan status, sumber data dan cakupan uji.
- `DATA_ASSESSMENT.md`: struktur, identifier, duplikat, nilai kosong dan nol, geospasial, kesiapan migrasi.

### Diubah

- `milestones/M0.md`: ditulis ulang sebagai laporan akhir M0 sesuai lingkup instruksi (DEC-336).
- `IMPLEMENTATION_PLAN.md`: blok M0 diganti hasil aktual, slice M1-0 ditambahkan, bagian 10 persiapan pengembangan.
- `DEVELOPMENT_STATUS.md`: status M0, hasil baseline, koreksi angka nilai kosong dan nol.
- `TECHNICAL_DEBT.md`: TD-20 sampai TD-26, koreksi TD-16, target slice dipindah ke M1-0.
- `DECISIONS.md`: DEC-335 sampai DEC-337.
- `GAPS.csv`: G19 sampai G21, isi G12 diperbarui.
- `EVIDENCE.md`: blok RUN-20261222-02.
- `milestones/M1.md` dan `milestones/M2.md`: prasyarat dan slice fondasi disesuaikan.

### Dikoreksi

- "912 baris tanpa luas" dan "10.755 baris tanpa daya listrik" pada dokumen awal kurang tepat. Yang benar: luas bernilai 0 pada 912 baris, daya kosong pada 6.221 baris dan bernilai 0 pada 4.534 baris.

### Bukti

- RUN-20261222-02: type check bersih, 10 dari 10 unit test lulus, build produksi berhasil tanpa peringatan, 75 dari 75 pemeriksaan browser lulus pada percobaan kedua (percobaan pertama gagal karena masalah environment), source dan data tidak berubah.

## 2026-12-22 • Persiapan dokumentasi (sebelum M0)

Tidak ada perubahan source aplikasi, data atau database.

### Ditambahkan

- `DEVELOPMENT_STATUS.md`: potret kondisi proyek, klasifikasi requirement, ketidaksesuaian dokumentasi dan repository.
- `IMPLEMENTATION_PLAN.md`: vertical slice M0 sampai M6, pemetaan 24 business rule, strategi pengujian.
- `TECHNICAL_DEBT.md`: TD-01 sampai TD-19.
- `CHANGELOG.md`: berkas ini.
- `milestones/M0.md` sampai `milestones/M6.md`: rencana dan kerangka laporan per milestone.

### Diubah

- `DECISIONS.md`: DEC-324 sampai DEC-334 ditambahkan. Isi awal dipertahankan.
- `GAPS.csv`: G09 sampai G18 ditambahkan. G01 sampai G08 tidak diubah.
- `EVIDENCE.md`: blok RUN-20261222-01 (inspeksi baseline) ditambahkan di bawah template.

### Tidak diubah

- Paket 1 sampai 4, OpenAPI, RTM, API_CHECKS.csv, NFR.csv, UAT.csv, MASTER_PROMPT.md, README.md.

### Bukti

- RUN-20261222-01: 10 unit test lulus, type check bersih, halaman publik menjawab 200. Build dan suite browser belum dijalankan pada sesi ini.

## 2026-12-22 • Paket dokumentasi diterima

- Paket dokumentasi v0.9 (14 berkas) ditempatkan pengguna di `docs/brightmatch`.

## Sebelum 2026-12-22 • Baseline brightspace-v2 0.1.0

Riwayat ini dirangkum dari README proyek, bukan dari version control.

- Replika marketplace Brightspace: beranda, pencarian SPBU dan lahan, detail, mitra, about.
- Login replika dengan tiga role, dashboard ringkas, kelola akun untuk admin.
- Peta jelajah lahan `/map/lahan`.
- Setelah login: sapaan di navbar, formulir Kontak SPBU (hanya validasi), Best Use Recommendation di detail SPBU.
