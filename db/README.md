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

Tabel di atas memuat migrasi M1. Migrasi milestone berikutnya dijelaskan pada laporan milestone masing-masing
(`docs/brightmatch/milestones/`). Migrasi M5:

| Berkas | Isi |
| --- | --- |
| `0018_negotiation.sql` | parameter `transaction`, `offer`, `offer_version`, `offer_version_unit`, `offer_approval`, kolom `opportunity.agreed_version_id` |
| `0019_bidding.sql` | `bid_round`, `round_unit`, `invitation`, `award`, `bid_refusal` |
| `0020_reservation.sql` | `reservation`, `reservation_unit`, trigger pada ledger `allocation` |
| `0021_contract.sql` | `contract_template`, `contract`, `contract_unit`, `contract_document`, `contract_approval`, `contract_event` |

Kolom, rujukan dan aturan integritasnya ada di `docs/brightmatch/ERD_M5.md`.

Migrasi M6:

| Berkas | Isi |
| --- | --- |
| `0022_monitoring.sql` | parameter `monitoring`, `outlet`, `outlet_step`, `opening`, `outlet_observation`, `contract_reminder`, `renewal_intent`, `commercial_issue` |
| `0023_economics.sql` | `contract_entitlement`, `economic_event`, `payment_ref`, kolom `commercial_issue.event_id` |
| `0024_attribution.sql` | `attribution` |
| `0025_on_behalf.sql` | Setelah M6 (DEC-429): kolom `brief.basis`, `recorded_by`, `recorded_at`, `evidence`; kolom `proposal_item.response_basis`, `response_conveyed_by`, `response_conveyed_on`, `response_channel`, `response_evidence`; dua constraint yang mewajibkan sumber pada catatan atas nama perusahaan. Tanpa tabel baru; baris lama mendapat nilai bawaan `tenant` dan `recipient` |

Kolom, rujukan dan aturan integritasnya ada di `docs/brightmatch/ERD_M6.md`. Tidak ada tabel agregat: laporan dan
dashboard dihitung saat dibaca.

Status per 23 Desember 2026: migrasi 0018 sampai 0021 terpasang pada database lokal (`brightspace_test`, dibangun ulang
oleh penjalan uji) dan, sejak hari yang sama atas instruksi pengguna, **pada database cloud** (21 migrasi; 17 tabel dan
6 trigger M5 diperiksa ada; parameter `transaction` dan templat kontrak berlabel demo). Migrasi dipasang lebih dulu, baru
kemudian kode M5 di-push. Urutan itu berlaku juga untuk migrasi berikutnya (0022 dan seterusnya).

Status M6 per 23 Desember 2026: migrasi 0022 sampai 0024 diuji **pada database lokal** (`brightspace_test` dan
salinan kinerja `brightspace_perf`). Pada salinan data pengembangan, 13 migrasi (0012 sampai 0024) berjalan bersih
dalam satu kali jalan. Pada hari yang sama, atas instruksi pengguna, ketiga migrasi dipasang pada database cloud
(24 migrasi, tabel M6 kosong, parameter `monitoring` berlabel demo), lalu kode M6 di-push (RUN-20261223-10).

Migrasi 0025 (setelah M6, 23 Desember 2026) diuji **pada database lokal** saja saat ditulis. Kode yang memakainya tidak boleh
di-push sebelum migrasi ini dipasang pada database cloud: halaman proposal dan brief membaca kolom barunya.
Pada 24 Desember 2026, atas instruksi pengguna, migrasi 0025 dipasang pada database cloud (25 migrasi; sembilan
kolom baru ada, baris lama berdasar `tenant` dan `recipient`), lalu kodenya di-push (RUN-20261224-02).

## Latihan backup dan pemulihan (M6)

`node --env-file=.env.local scripts/db/recovery-rehearsal.mjs` membackup `brightspace_test` (`pg_dump -Fc`) dan berkas
privatnya, mencatat satu transaksi setelah backup, memulihkan ke database `brightspace_restore`, lalu membandingkan
migrasi, jumlah baris per tabel, checksum tabel kritis, constraint, trigger, indeks, SHA-256 berkas, penjaga double
booking dan pembacaan oleh aplikasi. Database hasil pemulihan dan berkas backup dihapus pada akhir latihan. Skrip
menolak berjalan pada database selain `brightspace_test` di mesin ini. Hasil terakhir ada di
`docs/brightmatch/TEST_REPORT.md` bagian 7.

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

## Database cloud (Supabase)

Sejak 22 Desember 2026 database development dipindahkan ke Supabase cloud atas instruksi pengguna (DEC-391).
Status (RUN-20261222-06): selesai. Aplikasi memakai database cloud (region Tokyo, skema `brightspace`, PostGIS 3.3.7 aktif). `brightspace_dev` di klaster lokal adalah salinan keadaan sebelum pindah (`DATABASE_URL_LOCAL`) dan tidak lagi diperbarui. Dampak latensi ada di TD-64.
Database uji tetap di klaster lokal. Aplikasi tetap berjalan di komputer ini.

Yang perlu disiapkan pengguna, satu kali:

1. Pilih proyek Supabase. Tabel Brightspace menempati skema `brightspace`, jadi proyek yang sudah berisi
   tabel lain di `public` tidak terganggu, tetapi proyek tersendiri lebih bersih.
2. Tambahkan satu baris ke `.env.local` (jangan ke berkas lain, jangan ke percakapan):
   `DATABASE_URL_CLOUD=<connection string>` (nama `SUPABASE_DB_URL` juga dibaca). Pakai Session pooler atau Direct connection, port 5432.
   Transaction pooler (port 6543) ditolak. Karakter khusus pada password harus di-percent-encode.
3. Unduh sertifikat CA dari dashboard (Project Settings, Database, SSL Configuration) dan simpan sebagai
   `var/supabase-ca.crt`.

Lalu:

| Perintah | Guna |
|---|---|
| `npm run db:cloud check` | hanya membaca: versi server, TLS, latensi, ekstensi, isi skema, hak akses |
| `npm run db:cloud prepare` | membuat skema `brightspace`, mengaktifkan `citext`, `btree_gist` dan `postgis`, menutup skema bagi `anon`, `authenticated` dan PUBLIC |
| `npm run db:cloud copy` | menerapkan migrasi di target, lalu memuat semua tabel dari database lokal dalam satu transaksi |
| `npm run db:cloud verify` | membandingkan struktur, jumlah baris dan sidik isi setiap tabel; keluar dengan kode 1 bila ada beda |
| `npm run db:cloud switch` | menjadikan target sebagai `DATABASE_URL`; yang lokal disimpan sebagai `DATABASE_URL_LOCAL` |
| `npm run db:cloud switch -- --back` | kembali memakai database lokal |

Aturan yang dijaga kode (`src/shared/db-connection.ts`, teruji di `tests/unit/db-connection.test.mjs`):

- host jauh hanya dijangkau lewat TLS dengan verifikasi server. `sslmode=disable`, `allow` dan `prefer`
  ditolak. `sslmode=no-verify` hanya berlaku bila ditulis sendiri pada URL dan dilaporkan sebagai tidak terverifikasi;
- parameter `search_path=brightspace,extensions` pada URL adalah milik aplikasi: dicabut dari URL sebelum
  sampai ke driver dan dipasang pada setiap koneksi. URL lokal tanpa parameter tidak berubah;
- `copy` hanya mengisi skema yang dibuatnya sendiri. Skema yang sudah berisi tabel lain ditolak, tidak ada
  yang ditimpa. Kegagalan di tengah membatalkan seluruh muatan;
- `db:reset` dan rangkaian uji hanya berjalan pada `brightspace_dev` atau `brightspace_test` di host lokal.
  Setelah berpindah, `npm run db:reset` tanpa `--test` akan menolak, dan itu disengaja;
- `db:migrate`, `db:configure`, `geo:enrich` dan `matching:evaluate` mengikuti `DATABASE_URL`, jadi setelah
  berpindah mereka bekerja pada database cloud.

Alat ini tidak menampilkan connection string, password maupun kunci. Yang dicetak hanya nama host,
database dan skema.

### Host tanpa berkas sertifikat (misalnya Vercel)

Di mesin pengembang, `DATABASE_URL` menunjuk berkas sertifikat CA lewat `sslrootcert=<jalur>`. Jalur itu hanya ada di
mesin tersebut. Pada host yang tidak memiliki berkasnya, driver berhenti dengan `ENOENT ... supabase-ca.crt`.

Untuk host seperti itu, sertifikat diberikan lewat variabel lingkungan:

| Variabel | Isi |
|---|---|
| `DATABASE_URL` | Sama seperti di `.env.local`. Parameter `sslrootcert` boleh tetap ada: ia diabaikan bila `DATABASE_CA_CERT` diisi |
| `DATABASE_CA_CERT` | Isi `var/supabase-ca.crt` sebagai teks PEM, atau base64-nya (`base64 -i var/supabase-ca.crt`) |
| `DATABASE_POOL_MAX` | Jumlah koneksi per proses. Pada serverless gunakan angka kecil (misalnya 3): session pooler membatasi jumlah koneksi dan setiap instans membuka pool sendiri |
| `APP_BASE_URL` | Alamat deployment |
| `FILE_STORAGE` | `r2` agar berkas privat (dokumen kontrak, PDF proposal, lampiran) disimpan di bucket R2 privat. Tanpa ini berkas ditulis ke folder, dan di Vercel folder itu tidak bertahan |
| `R2_PRIVATE_BUCKET` | Nama bucket privat. Harus berbeda dari `R2_BUCKET` (foto) dan tidak punya akses publik |
| `R2_PRIVATE_ACCESS_KEY_ID`, `R2_PRIVATE_SECRET_ACCESS_KEY` | Opsional. Bila kosong dipakai `R2_ACCESS_KEY_ID` dan `R2_SECRET_ACCESS_KEY`, yang tokennya harus berizin baca dan tulis objek pada bucket privat |
| `FILE_STORAGE_DIR` | Hanya untuk `FILE_STORAGE=disk`: folder yang dapat ditulis. Di Vercel hanya `/tmp` yang dapat ditulis, dan isinya tidak bertahan |

Berkas privat di bucket R2 (DEC-428). Urutan memasangnya:

1. Buat satu bucket R2 baru khusus berkas privat. Jangan nyalakan akses publik maupun alamat `r2.dev` untuknya.
2. Pastikan token R2 berizin baca dan tulis objek pada bucket itu, atau buat token terpisah untuk `R2_PRIVATE_*`.
3. Isi `FILE_STORAGE=r2` dan `R2_PRIVATE_BUCKET` di `.env.local`, lalu `npm run files:r2 -- check`. Perintah ini
   menulis, membaca dan menghapus satu objek uji, memastikan permintaan tanpa tanda tangan ditolak, lalu menyebutkan
   untuk setiap berkas siap pada database apakah isinya sudah di bucket, masih di folder lokal, atau tidak ditemukan.
4. `npm run files:r2 -- copy --dry-run`, lalu `npm run files:r2 -- copy`. Hanya isi yang cocok dengan checksum di
   database yang disalin, dan setiap salinan dibaca ulang. Tidak ada yang dihapus dari folder. Aman dijalankan ulang.
5. Isi variabel yang sama pada environment deployment, pasang ulang, lalu coba satu unggah dan satu unduh.

Bila `FILE_STORAGE=r2` tetapi pengaturannya belum lengkap, unggah dan baca berkas dijawab 503 dan log menyebut nama
variabel yang kurang; aplikasi tidak pindah diam-diam ke folder. Dengan database lokal (127.0.0.1) berkas selalu di
folder, apa pun isi `FILE_STORAGE`, sehingga uji dan demo lokal tidak menulis ke bucket. Di Vercel, permintaan di atas
sekitar 4,5 MB ditolak platform sebelum sampai ke aplikasi (TD-81).

Nilai `DATABASE_CA_CERT` yang bentuknya rusak saat ditempel (baris baru hilang atau menjadi spasi, tanda kutip) dibangun
ulang saat dibaca. Bentuk base64 tetap yang paling aman karena hanya satu baris. Bila muncul
`Database server certificate not trusted`, pesannya menyebut penyebabnya: variabel kosong pada environment itu (di
Vercel: belum dicentang untuk Production, atau belum Redeploy), atau isinya bukan sertifikat CA database ini.

Server tetap diverifikasi penuh (rantai sertifikat dan nama host). Sertifikat CA lain ditolak; ini diperiksa terhadap
database sungguhan pada RUN-20261223-02. Sertifikat CA adalah bahan publik, bukan rahasia. Password database tetap
hanya berada di `DATABASE_URL`.

Keterbatasan yang diketahui pada deployment serverless (TD-77): berkas privat di `/tmp` tidak bertahan dan tidak
dibagi antarinstans, kotak surat sandbox tidak tersedia saat `NODE_ENV=production` sehingga pendaftaran akun baru
tidak dapat diaktifkan, permintaan pertama setelah instans menyala memuat katalog ke memori dan dapat memakan
puluhan detik, dan region fungsi sebaiknya sama dengan region database (Tokyo).

## PostGIS

Sejak DEC-391: PostGIS akan diaktifkan pada database cloud oleh `npm run db:cloud prepare`. Klaster lokal (dan database uji) tetap tanpa PostGIS, lihat TD-62. `scripts/db/postgis.sh` menyiapkan build dari sumber untuk klaster lokal: `fetch` sudah teruji, `build` dan `install` belum pernah dijalankan.

Sejak M3: PostGIS tetap belum terpasang (pemasangan memerlukan izin pengguna, DEC-372). Migrasi 0009 memakai
indeks GiST bawaan pada `point(longitude, latitude)` dan `box(...)`, dan jarak dihitung di aplikasi pada ellipsoid
WGS84. Rincian dan rencana pindah ke PostGIS ada di `docs/brightmatch/GEOSPATIAL_METHODOLOGY.md` bagian 10.

Catatan awal (M1), dipertahankan sebagai riwayat. PostGIS belum terpasang di komputer ini, dan M1 tidak membutuhkannya. Persiapannya:

- `station` menyimpan `latitude` dan `longitude` sebagai `numeric`, jadi kolom `geography` dapat diisi dari
  kedua kolom itu tanpa memuat ulang data.
- `npm run db:status` melaporkan apakah ekstensi `postgis` tersedia di server.
- Pencarian menurut jarak (`GET /stations?lat=&lng=&radius=`) dan kolom geografi direncanakan pada M3, dalam
  migrasi tersendiri yang mengaktifkan ekstensi.
