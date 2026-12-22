# Database

PostgreSQL 17 menjadi sumber kebenaran untuk akun, sesi, organisasi, klaim, mandat, audit dan notifikasi.
Data marketplace (SPBU, lahan, foto) masih dibaca dari `data/*.json` seperti sebelumnya; hanya master SPBU
yang disalin ke tabel `station` supaya klaim dan mandat punya objek yang dirujuk.

## Klaster lokal

Proyek memakai klaster PostgreSQL sendiri di `var/pg` (port 55432, hanya `127.0.0.1`), terpisah dari server
PostgreSQL lain di komputer ini. Isinya dua database: `brightspace_dev` dan `brightspace_test`.

| Perintah | Guna |
| --- | --- |
| `npm run db:init` | membuat klaster, peran `brightspace_app`, kedua database, dan menulis alamat koneksi ke `.env.local` |
| `npm run db:start`, `npm run db:stop` | menyalakan dan mematikan klaster |
| `npm run db:migrate` | menjalankan migrasi yang belum diterapkan pada `brightspace_dev` |
| `npm run db:seed` | mengisi master SPBU dan fixture sintetis |
| `npm run db:reset` | mengosongkan lalu membangun ulang `brightspace_dev` (hanya untuk database lokal) |
| `npm run db:status` | migrasi terpasang, jumlah baris, dan ketersediaan PostGIS |

Tambahkan `-- --test` untuk `brightspace_test`. Uji integrasi dan uji peramban mengosongkan database uji sendiri.

## Migrasi

Berkas SQL di `db/migrations`, bernomor dan hanya maju. Runner (`scripts/db/db.mjs`) mencatat nama dan checksum
tiap berkas di `schema_migrations`; berkas yang sudah diterapkan tidak boleh diubah, perubahan ditulis sebagai
berkas baru. Setiap migrasi berjalan dalam satu transaksi.

| Berkas | Isi |
| --- | --- |
| `0001_foundation.sql` | ekstensi `citext`, `audit_event`, `outbox_event` |
| `0002_identity.sql` | `account`, `session`, `auth_link`, `login_throttle` |
| `0003_organization.sql` | `organization`, `business_profile`, `membership`, `onboarding`, `station`, `claim`, `mandate`, `pic_transfer` |
| `0004_workspace.sql` | `notification` |
| `0005_api.sql` | `idempotency_key` |

Hanya entitas yang dipakai M1 yang dibuat. Entitas lahan, brand, matching, penawaran dan kontrak menyusul di
milestone masing-masing.

## Data awal

Sejak M2, `npm run db:reset` menjalankan tiga langkah: migrasi, seed fixture sintetis, lalu impor potret
`data/*.json` lewat pipeline (`scripts/db/import.mjs`). Master SPBU dan unit tidak lagi ditulis oleh seed.
Fixture M2: tiga SPBU simulasi dengan sembilan unit, tiga brand, empat format usaha dan dua brief, semuanya
bertanda `is_synthetic`. Impor potret versi 2026-11-14 menghasilkan 6.627 SPBU dan 33.986 unit berstatus
Unverified serta 1.051 isu untuk ditinjau. Lihat bagian "Impor sumber data" di bawah.

Keterangan M1 (riwayat). `scripts/db/seed.mjs` menulis dua batch dan menandai asalnya:

- `brightspace-snapshot-2026-11-14`: 6.627 master SPBU dari `data/spbu.json`. Sepuluh di antaranya bernomor ganda di
  data sumber dan ditandai `number_conflict`; klaim atas SPBU itu ditahan sampai datanya dibereskan.
- `synthetic-fixture-v1`: tiga SPBU simulasi, lima organisasi dan tujuh akun bertanda `is_synthetic`. Di layar,
  data ini berlabel "Data simulasi". Password akun dibuat acak dan ditulis ke `var/akun-sintetis.txt`
  (database uji: `var/akun-sintetis-uji.txt`); berkas itu tidak ikut git.

Tidak ada akun, sesi atau password dari replika lama yang diimpor.

## Impor sumber data

```bash
npm run db:import -- snapshot [--dir data] [--test]
npm run db:import -- reference --dir <folder berisi spbu.csv dan lahan.csv> [--source nama] [--version label]
npm run db:import -- status
npm run db:import -- rollback <id batch> --reason "<alasan>"
npm run db:expiries [-- --as-of YYYY-MM-DD] [--test]
```

- Sumber utama (`snapshot`) membuat dan memperbarui data kanonik. Sumber acuan (`reference`) hanya dicocokkan:
  yang dibaca hanya kolom pengenal, tidak ada data kanonik yang berubah, selisihnya menjadi isu `source_only`.
- Pengenal dari sumber disimpan di `identity_crosswalk` dan `entity_link`. Baris mentah disimpan di `source_row`
  beserta hasilnya. Laporan tiap batch ada di `source_batch.report` dan di `/dashboard/data/batches/{id}`.
- Versi yang sama tidak diimpor dua kali. Label versi yang sama dengan isi berbeda ditolak.
- Rollback menghapus yang dibuat batch itu dan mempertahankan baris mentahnya. Batch yang hasilnya sudah dipakai
  objek lain ditolak.
- Migrasi 0006 sampai 0008 (M2) dan 0009 sampai 0011 (M3: geospasial, matching, strategi) sudah terpasang.
  Perubahan skema berikutnya memakai nomor 0012 ke atas.

## PostGIS

Sejak M3: PostGIS tetap belum terpasang (pemasangan memerlukan izin pengguna, DEC-372). Migrasi 0009 memakai
indeks GiST bawaan pada `point(longitude, latitude)` dan `box(...)`, dan jarak dihitung di aplikasi pada ellipsoid
WGS84. Rincian dan rencana pindah ke PostGIS ada di `docs/brightmatch/GEOSPATIAL_METHODOLOGY.md` bagian 10.

Catatan awal (M1), dipertahankan sebagai riwayat. PostGIS belum terpasang di komputer ini, dan M1 tidak membutuhkannya. Persiapannya:

- `station` menyimpan `latitude` dan `longitude` sebagai `numeric`, jadi kolom `geography` dapat diisi dari
  kedua kolom itu tanpa memuat ulang data.
- `npm run db:status` melaporkan apakah ekstensi `postgis` tersedia di server.
- Pencarian menurut jarak (`GET /stations?lat=&lng=&radius=`) dan kolom geografi direncanakan pada M3, dalam
  migrasi tersendiri yang mengaktifkan ekstensi.
