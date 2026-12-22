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

`scripts/db/seed.mjs` menulis dua batch dan menandai asalnya:

- `brightspace-snapshot-2026-11-14`: 6.627 master SPBU dari `data/spbu.json`. Sepuluh di antaranya bernomor ganda di
  data sumber dan ditandai `number_conflict`; klaim atas SPBU itu ditahan sampai datanya dibereskan.
- `synthetic-fixture-v1`: tiga SPBU simulasi, lima organisasi dan tujuh akun bertanda `is_synthetic`. Di layar,
  data ini berlabel "Data simulasi". Password akun dibuat acak dan ditulis ke `var/akun-sintetis.txt`
  (database uji: `var/akun-sintetis-uji.txt`); berkas itu tidak ikut git.

Tidak ada akun, sesi atau password dari replika lama yang diimpor.

## PostGIS

PostGIS belum terpasang di komputer ini, dan M1 tidak membutuhkannya. Persiapannya:

- `station` menyimpan `latitude` dan `longitude` sebagai `numeric`, jadi kolom `geography` dapat diisi dari
  kedua kolom itu tanpa memuat ulang data.
- `npm run db:status` melaporkan apakah ekstensi `postgis` tersedia di server.
- Pencarian menurut jarak (`GET /stations?lat=&lng=&radius=`) dan kolom geografi direncanakan pada M3, dalam
  migrasi tersendiri yang mengaktifkan ekstensi.
