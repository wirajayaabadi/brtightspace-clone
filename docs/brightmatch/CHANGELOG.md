# Changelog • Brightspace / BrightMatch

Perubahan dicatat per tanggal, yang terbaru di atas. Setiap entri menyebut milestone, ID requirement bila ada, dan bukti di EVIDENCE.md. Perubahan yang belum diuji ditandai demikian.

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
