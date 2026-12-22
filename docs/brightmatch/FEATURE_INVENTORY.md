# Feature Inventory • brightspace-v2

Milestone M0 • 22 Desember 2026 • Bukti: RUN-20261222-02 di [EVIDENCE.md](EVIDENCE.md)

Inventaris 13 fitur existing: status, sumber data, letak business logic, cakupan test, dan hubungannya dengan requirement BrightMatch. Status diberikan terhadap lingkup replika saat ini, bukan terhadap acceptance criteria BrightMatch. Tidak satu pun acceptance criteria BrightMatch sudah diverifikasi.

## 1. Ringkasan

| No. | Fitur | Status | Test browser | Klasifikasi | Requirement terkait |
|---|---|---|---|---|---|
| 1 | Homepage | Fully Functional, sebagian Hardcoded | 4 | Reuse | MKT-01, CORE-01 |
| 2 | SPBU Search | Fully Functional | 1 | Reuse, Extend | MKT-02 |
| 3 | Commercial Space Search | Fully Functional | 9 | Reuse, Extend | MKT-02, MKT-05 |
| 4 | Marketplace Filtering | Fully Functional, Requires Refactoring | termasuk no. 3 | Extend | MKT-02, MKT-04, BR-013, BR-015 |
| 5 | Interactive Maps | Fully Functional, Requires Refactoring, Missing Dependency | 17 | Refactor, Extend | GEO-01, GEO-09 |
| 6 | SPBU Detail | Fully Functional, sebagian UI Only | 6 | Reuse, Extend | MKT-03, MKT-04 |
| 7 | Commercial Space Detail | Fully Functional | 2 | Reuse, Extend | MKT-04, AST-03 |
| 8 | Best Use Recommendation | Experimental | 6 | Reuse sebagai legacy, Extend | GEO-07, GEO-08, GEO-04 |
| 9 | Login | Fully Functional, Requires Refactoring | 8 | Extend, penyimpanan Replace | AUTH-01 sampai AUTH-03, CORE-01 |
| 10 | Dashboard | Partially Functional | 3 | Extend | CORE-01, CORE-02 |
| 11 | Account Management | Partially Functional | 2 | Extend | ADM-01, ADM-02 |
| 12 | Contact Form | UI Only | 3 | Extend | MSG-01, MSG-02 |
| 13 | Partner Page | Fully Functional, sebagian Hardcoded | 0 (hanya uji lebar ponsel) | Reuse | MKT-01, PRT-02 |

Empat belas pemeriksaan lainnya bersifat lintas fitur: 13 menguji lebar tampilan 375 px dan menu ponsel pada delapan halaman dan peta, 1 menguji halaman tidak ditemukan. Jumlah seluruhnya 75.

Arti status: Fully Functional berarti bekerja penuh dalam lingkup replika. Partially Functional berarti sebagian kemampuan belum ada. UI Only berarti tampilan ada tetapi tidak ada data yang tersimpan atau terkirim. Hardcoded berarti isi ditulis di kode atau berkas kurasi. Experimental berarti hitungan buatan replika yang belum divalidasi. Missing Dependency berarti bergantung pada sesuatu di luar repository. Requires Refactoring berarti perlu ditata ulang sebelum diperluas.

## 2. Rincian per fitur

### 1. Homepage

- Route dan komponen: `/` • `Hero`, `Saring` (tab cari kota dan cari kode), `Bagian`, `Korsel`, `AjakanDaftar`.
- Sumber data: `data/*.json` dan `src/lib/unggulan.json` (kurasi 11 SPBU, 19 lahan, 16 kota). Gambar kota dan mitra dari `public/assets`.
- Business logic: `src/lib/data.ts`.
- Catatan: tombol "Daftar Jadi Mitra" dan "Registrasi Tenant" hanya membuka modal login (UI Only). Rekomendasi lahan sama untuk semua pengunjung, bukan personal.
- Dampak BrightMatch: dipertahankan. Tombol registrasi dihubungkan ke wizard pada M1.

### 2. SPBU Search

- Route: `/list/spbu`, `/explore`.
- Kemampuan: cari per kota atau nama dan nomor, filter area sekitar, urut nama, "Lokasi Saya" (urut jarak), paginasi.
- Sumber data: `spbu.json`, `sekitar.json`, `kota.json`. Logic: `cariSpbu` di `data.ts`.
- Catatan: tombol "Eksplor di Peta" pada daftar SPBU dimatikan (peta SPBU belum ada). "Lokasi Saya" tidak diuji otomatis karena memerlukan izin lokasi browser.

### 3. Commercial Space Search

- Route: `/list/lahan`.
- Kemampuan: cari per kode, nomor atau nama SPBU, filter kota, periode, posisi, status, luas dan harga. Urutan, paginasi, tautan "Explor di Peta" yang membawa filter. Hasil kosong menawarkan "Hapus saringan".
- Sumber data: `lahan.json`, `spbu.json`. Logic: `cariLahan` dan `lolosSaring` di `data.ts`.
- Nama parameter URL mengikuti situs asli (`NoSPBU`, `IdKota`, `MinLuas`, `MaxHarga`, `TypePeriod`, `Page`).

### 4. Marketplace Filtering

- Logic: `lolosSaring` di `data.ts`, dipakai daftar lahan dan peta.
- Perilaku terhadap nilai kosong, relevan untuk business rule "data kosong tidak otomatis nol":
  - Harga kosong tidak lolos filter harga minimum maupun maksimum. Ini sesuai arah rule.
  - Luas bernilai 0 di sumber (912 baris) diperlakukan sebagai angka nyata, sehingga lolos filter luas maksimum. Lihat G19.
  - Harga bulanan dan tahunan dibandingkan mentah tanpa normalisasi periode pada filter dan urutan. Ini belum memenuhi arah BR-015.
- Semua filter berjalan linear di memori atas 33.990 baris.
- Dampak BrightMatch: logic pindah ke query database lewat adapter (M2), dengan normalisasi tarif dan label "on request".

### 5. Interactive Maps

- Route: `/map/lahan` (halaman) dan `/map/lahan/items` (JSON). Peta lokasi kecil di kedua halaman detail lewat `Peta.tsx`.
- Kemampuan: daftar dan peta tersinkron, satu marker per SPBU dengan rentang harga, cluster grid di bawah zoom 15, popup "Daftar Lahan", muat ulang saat digeser, filter yang sama dengan daftar lahan, laci daftar di ponsel.
- Sumber data: `peta.ts` dan `peta-bersama.ts`. Maksimum 150 SPBU per muatan, radius mengikuti zoom.
- Missing Dependency: tile dari server publik OpenStreetMap. Tanpa koneksi, peta dasar kosong.
- Requires Refactoring: `PetaJelajah.tsx` 499 baris dengan state imperatif.
- Belum ada: peta SPBU, pilih beberapa SPBU, layer, POI di peta.

### 6. SPBU Detail

- Route: `/detail/spbu?id=`.
- Kemampuan: galeri foto, fasilitas, area sekitar, peta lokasi, daya listrik, daftar lahan, tombol bagikan.
- Sumber data: `spbu.json`, `lahan.json`, `sekitar.json`, foto lewat `/foto/[sha]`.
- UI Only: tombol tur 360° tampil tetapi dimatikan.
- Existing issue: `id` tidak dikenal menampilkan "tidak ditemukan" dengan HTTP 200 (TD-21).
- Missing Dependency: foto berada di folder luar repository. Tanpa folder itu, gambar pengganti yang tampil.

### 7. Commercial Space Detail

- Route: `/detail/lahan?id=&lahanId=`.
- Kemampuan: dimensi, lantai, posisi, harga dan periode, foto, peta, lahan lain di SPBU yang sama.
- Catatan: harga kosong tampil sebagai "Rp. " tanpa label. Tidak ada deposit, status "akan tersedia", atau jenis tarif.

### 8. Best Use Recommendation

- Tempat: kartu di detail SPBU, hanya setelah login.
- Logic: `jenis-usaha.ts` (17 aturan regex atas nama outlet, 5 unit test) dan `bestuse.ts` (SPBU terdekat sampai 300 ruang tersewa, minimum 100, radius maksimum 50 km, pembanding nasional).
- Akses: role `spbu` melihat pratinjau tiga baris acak dari sepuluh teratas. Role `tenant` dan `admin` melihat semua baris.
- Experimental: angkanya hitungan replika, bukan angka Pertamina. Sekitar 94% ruang tersewa terklasifikasi.
- Dampak BrightMatch: disimpan sebagai benchmark legacy berlabel. Demand–supply matrix, penanganan Expected nol dan gate brief dibangun di M3.

### 9. Login

- Komponen: `ModalLogin`, `aksi-akun.ts` (`masuk`, `keluar`), `akun.ts`, `sesi.ts`, `sandi.ts`, `proxy.ts`.
- Kemampuan: login email dan password, pesan gagal seragam, rem lima percobaan per lima menit, sesi 12 jam, logout.
- Sumber data: `data/akun.json` dan `data/sesi.json`.
- Requires Refactoring: penyimpanan berkas tanpa transaksi. Setelah login selalu menuju `/dashboard`, tidak kembali ke halaman asal (BR-001).
- Belum ada: registrasi, verifikasi email, invitation, reset mandiri.

### 10. Dashboard

- Route: `/dashboard` dengan layout dan `MenuDasbor`.
- Kemampuan: ringkasan akun dan tautan ke pencarian. Guard login bekerja di proxy, layout dan halaman.
- Partially Functional: belum ada modul per role. Halaman ini memang disiapkan sebagai tempat fitur ditambahkan.

### 11. Account Management

- Route: `/dashboard/admin`, hanya role admin. Komponen `KelolaAkun`, aksi `tambahAkun`, `gantiSandiAkun`, `ubahAktifAkun`.
- Kemampuan: daftar akun, buat akun dengan password sekali tampil, ganti password, aktifkan dan nonaktifkan. Admin terakhir tidak bisa dinonaktifkan.
- Cakupan test: daftar akun dan penolakan email kembar. Pembuatan akun yang berhasil, ganti password dan penonaktifan belum diuji otomatis.
- Belum ada: invitation, lima role, organisasi, audit.

### 12. Contact Form

- Komponen: `KontakSpbu`, `FormKontak`, aksi `kirimKontak`.
- Kemampuan: formulir aktif setelah login, nama dan email dari akun, pilihan lahan dan 11 kategori Pertamina, validasi server.
- UI Only: tidak ada pesan yang disimpan atau dikirim. Tombol Handphone dan Whatsapp dimatikan karena nomor SPBU tidak ada di data.
- Dampak BrightMatch: dihubungkan ke thread inbox pada M4.

### 13. Partner Page

- Route: `/mitra` dan `/about`.
- Sumber data: `merek.json` (30 logo teratas dari 107) serta daftar skala dan 11 bidang usaha yang ditulis di kode. Halaman About sepenuhnya statis.
- Dampak BrightMatch: dipertahankan. Profil partner yang sesungguhnya (PRT-02) adalah fitur workspace baru, bukan pengganti halaman ini.

## 3. Kemampuan BrightMatch yang belum ada sama sekali

Registrasi dan onboarding, organisasi dan PIC, claim dan mandat, inventory area–sel–unit, tarif berjenis, tata kelola data dan audit, prospek dan brief, catchment dan POI, matching, AHP dan kuadran, expansion plan, opportunity, simulasi finansial, proposal, inbox, negosiasi, bidding, reservasi, kontrak, renewal, monitoring dan BI, API v1, dua bahasa.

## Riwayat dokumen

| Tanggal | Perubahan |
|---|---|
| 2026-12-22 | Dibuat pada M0. |
