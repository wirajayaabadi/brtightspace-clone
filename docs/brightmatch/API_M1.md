# API v1 • operasi yang tersedia setelah M1

Terakhir diperbarui: 22 Desember 2026 • Kontrak acuan: `Brightspace_Paket_3_OpenAPI.yaml` versi 0.9.0 • Bukti: RUN-20261222-03 di EVIDENCE.md

Dokumen ini mencatat operasi `/api/v1` yang sudah diimplementasikan, aturan yang berlaku untuk semua operasi, dan penyimpangan dari kontrak. Berkas OpenAPI tidak diubah. Bentuk request dan response tetap dibaca dari berkas itu.

Dari 96 operasi kontrak, 16 tersedia. 80 lainnya menjawab 404 sampai milestone-nya dikerjakan.

## 1. Aturan umum

| Hal | Perilaku |
|---|---|
| Alamat dasar | `/api/v1`. Server dev di `http://localhost:3220`. |
| Format | JSON. Body yang bukan objek JSON dijawab 400 `invalid_input`. |
| Sesi | Cookie `bs_session` (HttpOnly, SameSite=Lax, 12 jam) yang dipasang `POST /auth/login`. Sesi diperiksa ke database pada setiap permintaan, jadi pencabutan langsung berlaku. |
| CSRF | Mutasi dengan sesi wajib membawa header `X-CSRF-Token` berisi `csrfToken` dari jawaban login. Tanpa itu 403 `csrf`. Mutasi tanpa sesi (registrasi, login, recovery, reset, aktivasi) ditolak bila header `Origin` berasal dari situs lain. |
| Idempotensi | Mutasi dengan sesi wajib membawa `Idempotency-Key` (8 sampai 128 karakter: huruf, angka, `_`, `.`, `:` atau `-`). Kunci disimpan per akun bersama hash permintaan. Permintaan ulang yang identik menerima jawaban semula dengan header `Idempotent-Replay: true` tanpa efek kedua. Kunci yang sama dengan isi berbeda dijawab 409 `conflict`. Permintaan yang gagal tidak mengunci kuncinya. |
| Versi objek | Operasi keputusan wajib membawa `If-Match` berisi nomor versi baris, misalnya `"3"`. Tanpa header 400, versi lama 412 `version_mismatch` tanpa perubahan. |
| Bahasa pesan | Mengikuti cookie `bs_locale`, lalu header `Accept-Language`. Kode error tidak berubah antarbahasa. |
| Jejak | Setiap jawaban membawa `X-Request-Id`. Nilai yang sama ada di body error dan di log. |
| Cache | `Cache-Control: no-store` pada semua jawaban. |
| Otorisasi | Diputuskan use case lewat policy terpusat (`src/modules/platform/domain/policy.ts`), bukan di route. Route hanya menerjemahkan HTTP. |

Schema error (sama dengan `Error` pada kontrak):

```json
{ "code": "invalid_input", "message": "Periksa kembali isian Anda.", "requestId": "0b6f…", "fields": ["password"] }
```

`fields` hanya berisi nama field yang ditolak. `code` berasal dari satu daftar terpusat (`src/shared/errors.ts`) dan menentukan status HTTP:

| Status | Kode |
|---|---|
| 400 | `invalid_input` untuk kerangka permintaan: JSON rusak, `If-Match` atau `Idempotency-Key` tidak ada |
| 401 | `unauthenticated`, `invalid_credentials` |
| 403 | `forbidden`, `csrf`, `role_not_allowed`, `account_inactive`, `invitation_mismatch`, `self_review`, `not_pic`, `mandate_invalid`, `onboarding_incomplete` |
| 404 | `not_found` |
| 409 | `conflict`, `email_taken`, `claim_open`, `claim_decided`, `station_conflict`, `mandate_exists`, `transfer_open`, `transfer_state`, `already_member`, `last_admin`, `self_action` |
| 412 | `version_mismatch` |
| 422 | `invalid_input` untuk isi field, `weak_password`, `wrong_password`, `link_invalid`, `successor_invalid` |
| 429 | `rate_limited` |
| 500 | `internal` |

Jawaban tidak pernah memuat password, hash, token sesi atau digest token.

## 2. Operasi

Role: P publik, L login, A Technical Administrator, O NFR Officer, M NFR Manager, D Dealer Owner, T Corporate Tenant.

| Operasi | Role | Sukses | Header wajib | Catatan perilaku | Contract check |
|---|---|---|---|---|---|
| `POST /registrations` | P | 201 `{account, state}` | — | Hanya `dealer` dan `tenant`. Role lain 403 dan dicatat di audit. Akun berstatus `pending_verification` sampai email diverifikasi. | CT-001 |
| `POST /invitations` | A | 201 `{invitation, expires}` | CSRF, Idempotency-Key | Kelima role dapat diundang. Email yang sudah dipakai 409. | CT-002 |
| `POST /auth/activate` | P | 200 `{state}` | — | Memakai link verifikasi, undangan atau transfer PIC. Sekali pakai. Link undangan terikat ke akun yang diundang. | CT-003 |
| `POST /auth/login` | P | 200 `{account, role, csrfToken}` | — | Kegagalan selalu berpesan sama. Lima kegagalan dalam lima menit dijawab 429. | CT-004 |
| `POST /auth/logout` | L | 200 `{state}` | CSRF | Sesi berakhir saat itu juga. | CT-005 |
| `POST /auth/recovery` | P | 202 `{accepted}` | — | Jawaban sama untuk alamat terdaftar maupun tidak. | CT-006 |
| `POST /auth/reset` | P | 200 `{state}` | — | Link sekali pakai. Semua sesi akun berakhir. | CT-007 |
| `GET /me` | L | 200 `{account, role, state, locale, organization?}` | — | `organization` hanya ada bila akun anggota aktif sebuah organisasi. | CT-008 |
| `PATCH /me/profile` | L | 200 `{profile, version}` | CSRF, Idempotency-Key | `name` dan `locale` milik akun. `businessType` dan `scale` milik profil usaha dan hanya bisa diubah PIC. | CT-010 |
| `GET /organizations` | L | 200 `{items[]}` | — | Kandidat claim sebagai proyeksi aman: `id`, `name`, `kind`. Parameter `search` dan `limit`. | CT-011 |
| `POST /claims` | D | 201 `{claim, state}` | CSRF, Idempotency-Key | Claim mandat SPBU oleh PIC dealer untuk organisasinya sendiri. | CT-013 |
| `POST /claims/{id}/review` | O, M | 200 `{state}` | CSRF, Idempotency-Key, If-Match | Reviewer bukan pengaju. `reason` wajib. Claim SPBU yang diterima menerbitkan mandat. | CT-014 |
| `POST /organizations/{id}/pic-transfers` | T | 201 `{transfer, state}` | CSRF, Idempotency-Key, If-Match | Hanya PIC aktif organisasi itu. Satu transfer terbuka per organisasi. | CT-015 |
| `POST /pic-transfers/{id}/approve` | M | 200 `{state}` | CSRF, Idempotency-Key, If-Match | Hanya setelah penerus menyatakan kesediaan. Pergantian PIC atomik. | CT-016 |
| `POST /accounts/{id}/status` | A | 200 `{state}` | CSRF, Idempotency-Key, If-Match | Penonaktifan mengakhiri semua sesi akun. Admin tidak dapat menonaktifkan dirinya sendiri. | CT-017 |
| `GET /stations` | L | 200 `{items[]}` | — | Cari menurut nomor atau nama. Menemukan SPBU tidak memberi hak apa pun. | CT-018 |

## 3. Penyimpangan dari kontrak v0.9.0

Dicatat sebagai DEC-348. Tiap butir perlu diselesaikan dengan menyesuaikan implementasi atau kontrak saat operasi pendukungnya tersedia.

| No. | Operasi | Kontrak | Implementasi M1 | Alasan |
|---|---|---|---|---|
| 1 | `POST /claims`, `POST /organizations/{id}/pic-transfers` | `evidence` adalah UUID berkas | `evidence` adalah catatan teks (10 sampai 2.000 karakter) | Penyimpanan file privat baru dibangun pada M4 (G20). |
| 2 | `POST /claims` | `station` opsional | `station` wajib. Claim keanggotaan organisasi hanya lewat onboarding | Claim keanggotaan lewat API menunggu `POST /organizations` (CT-012). |
| 3 | `PATCH /me/profile` | `name`, `locale`, `businessType`, `scale` semuanya wajib | Menerima sebagian field. `profile` pada jawaban berisi ID profil usaha bila field usaha dikirim, selain itu ID akun | Akun internal dan admin tidak memiliki profil usaha. |
| 4 | `POST /auth/logout` | `Idempotency-Key` wajib | Tidak dipakai | Sesi yang akan mengautentikasi permintaan ulang sudah berakhir, jadi permintaan ulang dijawab 401 tanpa efek kedua. |
| 5 | `GET /stations` | Role P, parameter `city`, `number`, `lat`, `lng`, `radius`, `cursor`, `limit` | Perlu login. Hanya `number` (atau `city` sebagai kata cari) dan `limit` | Pencarian posisi menunggu PostGIS (M3). Tabel `station` pada M1 hanya referensi untuk claim. Katalog publik tetap dilayani halaman marketplace. |
| 6 | `GET /organizations`, `GET /stations` | `cursor` dan `nextCursor` | Tidak ada cursor, hasil dibatasi `limit` | Daftar M1 pendek. Cursor dibangun bersama daftar inventory pada M2. |
| 7 | `POST /registrations`, `POST /auth/activate`, `POST /invitations`, `POST /claims/{id}/review` | Body tertutup | Menerima field tambahan opsional: `name` dan `locale` (registrasi), `name` (aktivasi dan undangan), `validUntil` (review, tanggal akhir mandat) | Dipakai antarmuka. Tanpa `name`, registrasi memakai bagian depan alamat email sampai pengguna mengisinya. |
| 8 | Semua operasi keputusan | Versi diperoleh dari operasi baca | Belum ada operasi baca yang mengembalikan versi | `GET /versions/{id}` (CT-009) dan endpoint daftar belum dibangun. Uji mengambil versi dari database uji. |

## 4. Operasi M1 pada kontrak yang belum tersedia

| Operasi | Contract check | Rencana |
|---|---|---|
| `GET /versions/{id}` | CT-009 | Bersama objek berversi pertama pada M2. |
| `POST /organizations` | CT-012 | Pembuatan organisasi saat ini lewat onboarding. API menyusul pada M2. |
| `POST /offer-versions/{id}/award`, `GET /simulations/{id}/metrics`, `GET /units`, `GET /contracts/{id}`, `POST /matching/runs`, `POST /simulations` | CT-076, CT-059, CT-021, CT-084, CT-041, CT-056 | Dirujuk AC M1 tetapi milik M2 sampai M5 (DEC-332). |

## 5. Cara menguji

```
npm run test:api        # build produksi di port 3223, database brightspace_test, lalu tests/api/api.test.mjs
```

Setiap jawaban pada uji divalidasi terhadap schema kontrak: jawaban sukses terhadap schema operasi dan statusnya, jawaban gagal terhadap schema `Error`. Schema diekstrak dari berkas OpenAPI ke `tests/api/contract.json` oleh `python3 tests/api/extract-contract.py` (perlu PyYAML, hanya alat pengembangan). Jalankan ulang skrip itu tiap berkas OpenAPI berubah.

Contoh alur dengan akun sintetis (password ada di `var/akun-sintetis.txt`, jangan ditempel ke dokumen):

```
POST /api/v1/auth/login            {"email":"tenant01@brightspace.test","password":"…"}   → 200, cookie, csrfToken
GET  /api/v1/me                                                                            → 200
PATCH /api/v1/me/profile           X-CSRF-Token, Idempotency-Key  {"locale":"en"}          → 200
POST /api/v1/auth/logout           X-CSRF-Token                                            → 200
```

## Riwayat dokumen

| Tanggal | Perubahan |
|---|---|
| 2026-12-22 | Dibuat pada akhir M1. |
