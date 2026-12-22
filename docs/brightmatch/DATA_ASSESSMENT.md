# Data Assessment • brightspace-v2 dan sumber terkait

Milestone M0 • 22 Desember 2026 • Bukti: RUN-20261222-02 di [EVIDENCE.md](EVIDENCE.md)

Pemeriksaan seluruh sumber data yang tersedia di komputer pengembangan. Semua sumber hanya dibaca. Tidak ada data yang diubah, dihapus atau disalin ke repository. Laporan ini tidak memuat credential, nilai kontrak atau nilai privat lain. Untuk sumber rahasia hanya nama kolom dan jumlah baris yang dicatat.

## 1. Ringkasan

- Repository memakai satu potret hasil salin halaman publik Brightspace (14 November 2026). Potret ini utuh secara relasi: tidak ada lahan tanpa SPBU dan hitungan turunan cocok.
- Kualitas atribut lemah: sepertiga baris tanpa harga, nilai 0 dipakai sumber untuk "tidak diisi", dan kode lahan tidak unik per SPBU.
- Identitas tenant tidak ada. Yang tersedia hanya nama outlet berupa teks bebas.
- Kontrak tidak ada di potret. Kontrak hanya ada di master internal yang rahasia dan pemetaannya ke lahan ambigu.
- Data lingkungan dan SQL schema tersedia di proyek lain di folder induk, tidak di repository ini.
- Kesiapan migrasi: siap diimpor sebagai source batch berstatus Unverified. Belum siap menjadi dasar transaksi tanpa konfirmasi dealer.

## 2. Inventaris sumber

| Sumber | Lokasi | Isi | Sifat | Dipakai repository |
|---|---|---|---|---|
| Potret replika | `brightspace-v2/data/*.json` | 6.627 SPBU, 33.990 baris lahan, area sekitar, kota, merek, meta | Salinan halaman publik | Ya |
| Hasil scrape asal | `../out/data.json` | Sumber potret replika: `spbu`, `lahan`, `area_sekitar`, `meta` | Salinan halaman publik | Lewat `npm run data` |
| Gambar | `../out/gambar/` | 93.182 berkas, 7,4 GB, dirujuk dengan hash | Salinan halaman publik | Ya, lewat `/foto/[sha]` |
| CSV analitik | `../data_analytics/data/*.csv` | 9 berkas turunan, termasuk `lahan.csv` dengan kolom tenant dan kontrak | Sebagian turunan dari master rahasia | Tidak |
| Lingkungan | `../bright-match/supabase/lingkungan/` | `spbu_lingkungan.csv`, `poi_sekitar.csv`, `tempat_peta.csv.gz` | Turunan sumber terbuka | Tidak |
| Ekspor eksperimen | `../bright-match/data/ekspor_csv_2026-12-21/` | `schema.sql` (38 tabel `public`) dan satu CSV per tabel | Database eksperimen lama, termasuk tabel pengguna | Tidak |
| Master internal | `../NFR Master Lahan 02-November-2026.xlsx` | 1 lembar, 35.847 baris, 10 kolom | Rahasia, tingkat kontrak | Tidak |
| Akun replika | `brightspace-v2/data/akun.json`, `sesi.json`, dua berkas `.txt` | 22 akun, sesi, password awal | Credential replika | Ya. Tidak dibuka isinya |

## 3. Potret replika

### Struktur dan identifier

| Berkas | Baris | Primary identifier | Relasi |
|---|---|---|---|
| `spbu.json` | 6.627 | `id` (22 karakter, unik) | `kotaId` ke `kota.json` |
| `lahan.json` | 33.990 | `id` (22 karakter, 33.986 unik) | `spbuId` ke `spbu.json` |
| `sekitar.json` | 1.197 kunci, 2.725 butir | kunci = `spbuId` | ke `spbu.json` |
| `kota.json` | 454 | `id` (slug nama kota) | — |
| `merek.json` | 107 | `nama` | tidak ada kunci ke lahan |
| `meta.json` | 1 | — | — |

`id` adalah identifier teknis situs sumber. `nomor` (SPBU) dan `kode` (lahan) adalah atribut bisnis dan tidak layak menjadi kunci, sebagaimana diuraikan di bawah.

### Integritas relasi

| Pemeriksaan | Hasil |
|---|---|
| Lahan tanpa SPBU induk | 0 |
| Kunci area sekitar tanpa SPBU | 0 |
| `jumlahLahan` dan `lahanTersedia` SPBU dibanding hitungan baris lahan | cocok seluruhnya |
| Tersewa tanpa nama outlet | 0 |
| Tersedia dengan nama outlet | 0 |
| SPBU tanpa `kotaId` | 3 |
| SPBU tanpa satu pun lahan | 790 |

### Duplikasi

| Temuan | Jumlah | Catatan |
|---|---|---|
| `id` lahan muncul dua kali | 4 ID | Keempatnya identik di semua kolom. |
| Pasangan SPBU dan kode lahan berulang | 750 pasangan, 2.431 baris | Paling banyak 18 baris untuk satu pasangan. |
| Kode berulang dengan outlet berbeda | 700 dari 750 | Indikasi satu kode dipakai beberapa penyewa. |
| Pola status pada kode berulang | 273 pasangan berisi dua Tersewa, 130 berisi tiga Tersewa, 64 berisi satu Tersedia dan satu Tersewa | Kode tidak mengidentifikasi satu ruang fisik. |
| Nomor SPBU dipakai dua SPBU | 5 nomor | Lihat G21. |
| Titik koordinat yang sama dipakai lebih dari satu SPBU | 14 titik, 30 SPBU | Perlu ditinjau sebagai kemungkinan duplikat. |

### Nilai kosong dan nilai nol

Sumber memakai dua cara untuk "tidak diisi": nilai kosong dan angka 0. Keduanya harus dibedakan dari nol yang sungguh-sungguh.

| Kolom | Kosong | Bernilai 0 | Catatan |
|---|---|---|---|
| `harga` (lahan) | 11.664 (34,3%) | 0 | 9.700 Tersewa, 1.964 Tersedia. |
| `daya` | 6.221 (18,3%) | 4.534 | Bukan syarat wajib awal menurut business rule 12. |
| `luas` | 0 | 912 | Luas 0 tidak mungkin nyata. Lihat G19. |
| `tinggi` | 0 | 7.509 | |
| `panjang`, `lebar` | 0 | 462 dan 577 | |
| `deskripsi` | 321 | — | |
| `foto` (lahan) | 29 | — | |
| `logo` | 21.101 (62,1%) | — | |
| `lat` atau `lng` (SPBU) | 32 SPBU | 0 | 5 di antaranya punya `lat` tanpa `lng`. |
| `fasilitas` | 3.893 (58,7%) | — | Daftar kosong bisa berarti tidak ada atau tidak diisi. |
| `foto` (SPBU) | 3.746 (56,5%) | — | |
| `hargaMin` | 1.496 | 0 | SPBU tanpa satu pun harga. |

### Inkonsistensi

| Temuan | Jumlah |
|---|---|
| `panjang × lebar` berbeda lebih dari 10% dari `luas` | 12.535 baris |
| Luas di atas 10.000 m² | 48 baris |
| Harga di bawah Rp100.000 | 168 baris |
| Harga di atas Rp10 miliar | 3 baris |
| Periode harga | 31.300 per Tahun, 2.690 per Bulan. Aplikasi membandingkannya tanpa normalisasi. |
| Nomor SPBU bukan angka murni | 71: 29 memakai koma pemisah, 8 mengandung huruf, sisanya berisi teks nama atau alamat |
| Koordinat di luar wilayah Indonesia | 3 SPBU (tanda bujur terbalik atau salah desimal) |

### Area sekitar

Hanya 1.197 dari 6.627 SPBU memiliki data. Tiap butir berisi nama, keterangan, kategori dan jarak dalam kilometer, tanpa koordinat. Delapan kategori, yang terbanyak `other` (734). Data ini tidak cukup untuk hitungan radius di GEO-02.

## 4. Identitas ruang komersial

- Potret menyimpan listing, bukan ruang fisik. Satu ruang fisik dapat muncul sebagai beberapa baris dengan kode sama, dan satu baris tidak membawa informasi area induk atau pembagian.
- Model sasaran (area, sel, unit di Paket 3 bagian 10) tidak dapat diturunkan otomatis dari potret. Setiap baris diimpor sebagai satu kandidat unit berstatus Unverified dengan tautan ke baris sumber. Pembagian fisik menunggu konfirmasi dealer.
- 750 pasangan kode berulang masuk karantina untuk ditinjau, tanpa penggabungan otomatis (DEC-316, BR-029).
- Tidak ada riwayat. Status Tersedia dan Tersewa adalah keadaan pada satu tanggal.

## 5. Identitas tenant

- Potret tidak punya identifier tenant. Kolom `outlet` berisi teks bebas: 1.885 nama berbeda pada 28.073 baris Tersewa.
- `merek.json` (107 butir) adalah daftar logo untuk halaman Mitra, tanpa kunci ke lahan.
- CSV analitik memuat `tenant_kunci` turunan (3.681 nilai) dan `tenant_profil.csv` (3.654 baris), hasil pencocokan nama dengan master. Ini turunan, bukan identitas resmi.
- Konsekuensi: perusahaan, brand dan format tidak boleh dibuat otomatis dari nama outlet. Prospek dibuat NFR dan identitas dikonfirmasi lewat claim (PRT-01, ORG-04). Nama outlet hanya menjadi petunjuk kandidat duplikasi.
- Riwayat outlet tidak dipakai untuk membentuk preferensi matching (business rule 22).

## 6. Pemetaan kontrak

- Potret tidak memuat kontrak, tanggal sewa atau pihak.
- Master internal memuat 35.847 baris dengan kolom: No SPBU, Kode Lahan, Luas (M2), Harga (Rp), Tenant, Tanggal Mulai Sewa, Tanggal Berakhir Sewa, Harga Sewa (Rp), Status Sewa, Status Approval. Kunci gabungannya adalah No SPBU dan Kode Lahan, yang tidak unik.
- Jumlah baris master (35.847) melebihi potret (33.990). Tanggal keduanya berbeda (2 dan 14 November).
- `data_analytics/data/lahan.csv` adalah hasil gabungan potret dan master: kolom tenant terisi pada 28.402 baris dan tanggal kontrak pada 28.511 baris.
- Penilaian: pemetaan kontrak ke lahan ambigu untuk kode berulang dan tidak dapat dipakai sebagai kebenaran. Sesuai Paket 3 bagian 19, kontrak direkonsiliasi terpisah dan join satu kontrak ke semua baris berkode sama dilarang tanpa bukti.
- Master dan turunannya tidak diimpor ke repository ini. Kontrak dalam demo memakai fixture sintetis.

## 7. Data geospasial

| Data | Cakupan | Kualitas | Guna |
|---|---|---|---|
| Koordinat SPBU | 6.595 dari 6.627 | 3 di luar Indonesia, 14 titik ganda. Sumber asal menandai koordinat yang diperbaiki (`koordinat_diperbaiki`). | Peta, radius |
| Area sekitar potret | 1.197 SPBU | Tanpa koordinat | Hanya tampilan |
| `spbu_lingkungan.csv` | 6.565 SPBU, 30 kolom | Hitungan POI per kategori pada 500 m dan 1 km, penduduk per km² dan 3 km, tipe lokasi | Kandidat masukan GEO, perlu versi dan sumber |
| `poi_sekitar.csv` | 32.686 baris | Nama, jenis, jarak dalam meter, tanpa koordinat | Daftar terdekat |
| `tempat_peta.csv.gz` | 6.565 SPBU | Titik POI sebagai offset meter dari SPBU, dengan kategori dan nama | POI berposisi untuk peta dan pita jarak |

Catatan terhadap Paket 3: radius 3 km dan 5 km untuk POI serta grid populasi mentah belum tersedia dalam bentuk yang bisa dihitung ulang. Ringkasan yang ada berhenti di 1 km untuk POI dan 3 km untuk penduduk. GEO-02 dan GEO-03 memerlukan pemrosesan ulang dari sumber terbuka atau fixture sintetis. Ini memperbarui G12.

## 8. SQL schema yang tersedia

`../bright-match/data/ekspor_csv_2026-12-21/schema.sql` berisi 38 tabel skema `public` dari eksperimen lama, antara lain `spbu` (6.533 baris), `lahan` (33.979), `spbu_lingkungan` (6.495), `poi_sekitar` (32.500), `hak_spbu` (1), `organisasi`, `keanggotaan`, `peluang`, `penawaran_versi`, `persetujuan`, `kontrak_peluang`, `ahp_sesi`, `bobot_kecocokan`, `audit_peristiwa`. Angka-angka ini adalah populasi yang dikutip Paket 1 dan Paket 3.

Penilaian: schema ini referensi istilah dan sumber pembanding, sesuai Paket 3 bagian 02. Schema tidak diadopsi karena modelnya berbeda dari ERD Paket 3 (tidak ada sel fisik, mandat atau ledger alokasi) dan penamaannya berbahasa Indonesia. Ekspor itu juga memuat tabel pengguna, sehingga tidak boleh diimpor.

## 9. Selisih antarpopulasi

| Ukuran | Potret replika | Ekspor eksperimen | Master |
|---|---|---|---|
| SPBU | 6.627 | 6.533 | tidak dihitung |
| Baris lahan | 33.990 (33.986 unik) | 33.979 | 35.847 |
| Tersedia | 5.917 | 5.916 menurut Paket 1 | — |
| Lingkungan | 1.197 SPBU (area sekitar) | 6.495 | — |

Setiap angka dalam laporan dan UI harus menyebut sumber dan tanggalnya (G17).

## 10. Kesiapan migrasi

| Objek | Kesiapan | Syarat |
|---|---|---|
| SPBU | Siap sebagai source batch | Nomor tidak dijadikan kunci unik. 3 koordinat salah dan 32 tanpa koordinat masuk antrean koreksi. |
| Lahan sebagai kandidat unit | Siap sebagai Unverified | 4 baris kembar ditautkan. 750 pasangan kode berulang dikarantina. Nilai 0 pada luas, daya dan dimensi diperlakukan sesuai keputusan G19. |
| Tarif | Siap dengan label | Kosong tetap kosong. Periode disimpan. Jenis tarif tidak diketahui dan tidak ditebak. |
| Area sekitar | Siap sebagai tampilan legacy | Tidak dipakai untuk hitungan radius. |
| Foto | Tetap di folder luar repository | Lihat G20. |
| Tenant, brand, format | Tidak dimigrasikan | Dibuat lewat prospek dan claim. |
| Kontrak dan occupancy | Tidak dimigrasikan | Fixture sintetis. Data nyata menunggu izin dan rekonsiliasi. |
| Mandat dan ownership | Tidak dimigrasikan | Tebakan dari nomor SPBU hanya label analisis. |
| Akun dan sesi replika | Tidak dimigrasikan | Akun demo dibuat ulang. |
| Data lingkungan | Belum siap | Perlu keputusan sumber dan versi (G12). |

Kontrol impor yang akan dipakai pada M2: jumlah baris sumber sama dengan jumlah tertaut ditambah duplikat ditambah karantina, dan menjalankan ulang batch yang sama tidak mengubah jumlah kanonis.

## Riwayat dokumen

| Tanggal | Perubahan |
|---|---|
| 2026-12-22 | Dibuat pada M0. |
