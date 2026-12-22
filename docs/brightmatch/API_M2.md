# API v1 • operasi yang ditambahkan pada M2

Terakhir diperbarui: 22 Desember 2026 • Kontrak acuan: `Brightspace_Paket_3_OpenAPI.yaml` versi 0.9.0 • Bukti: RUN-20261222-04 di EVIDENCE.md

Dokumen ini melanjutkan `API_M1.md`. Aturan umum pada bagian 1 dokumen itu (sesi cookie, CSRF, `Idempotency-Key`, `If-Match`, schema Error, `X-Request-Id`) berlaku tanpa perubahan. Berkas OpenAPI tidak diubah.

Dari 96 operasi kontrak, 28 tersedia: 16 dari M1 dan 12 dari M2. 68 lainnya menjawab 404 sampai milestone-nya dikerjakan.

## 1. Operasi

Role: P publik, O NFR Officer, M NFR Manager, D Dealer Owner pemegang mandat aktif atas SPBU terkait, T PIC Corporate Tenant atas organisasinya sendiri.

| Operasi | Role | Sukses | Header wajib | Catatan perilaku | Contract check |
|---|---|---|---|---|---|
| `GET /stations/{id}` | P | 200 `{station, facilities[], photos[]}` | — | Proyeksi publik yang sama dengan halaman marketplace. `lat` dan `lng` tidak dikirim bila koordinat tidak tercatat. ID tidak dikenal 404. | CT-020 |
| `GET /units` | P | 200 `{items[], nextCursor?}` | — | Saringan `station`, `city`, `number`, `minArea`, `maxArea`, `minRent`, `maxRent`, `status`, `position`, `period`, `cursor`, `limit` (1 sampai 100, bawaan 25). `area` dan `askingRent` tidak dikirim bila tidak tercatat, dan saringan pada atribut itu tidak pernah mencocokkan unit tersebut (kosong bukan nol). `status` di luar empat label publik 422. | CT-021 |
| `GET /units/{id}` | P | 200 `{unit, verified}` | — | Proyeksi yang sama dengan daftar. Unit yang tidak ditawarkan dan kosong menjawab 404 bagi siapa pun. | CT-022 |
| `POST /stations/{id}/units` | D, O | 201 `{unit, state}` | CSRF, Idempotency-Key, If-Match | Unit dibentuk dari sel fisik. `area` harus sama dengan jumlah luas sel, selain itu 422 tanpa penyesuaian. Ketersediaan unit baru `needs_confirmation` sampai pihak berwenang mengaturnya. | CT-024 |
| `POST /units/{id}/tariffs` | D | 201 `{tariff}` | CSRF, Idempotency-Key, If-Match | Hanya dealer bermandat. NFR tidak menetapkan tarif (403). Rentang terbalik 422. Tarif sebelumnya ditutup, tidak ditimpa. | CT-025 |
| `GET /issues` | O, M, D | 200 `{items[], nextCursor?}` | — | Antrean rekonsiliasi. Dealer wajib menyertakan `station` yang mandatnya ia pegang, selain itu 403. Saringan `state`, `station`, `cursor`, `limit`. | CT-028 |
| `POST /partners` | O | 201 `{organization, state}` | CSRF, Idempotency-Key | Prospek tanpa akun. Bila ada kandidat bernama mirip, tidak ada yang dibuat dan jawabannya 409. | CT-032 |
| `POST /partners/{id}/brands` | O, T | 201 `{brand}` | CSRF, Idempotency-Key, If-Match | Officer hanya selama organisasi masih prospek. Setelah perusahaan mendaftar, brand dikelola PIC-nya. | CT-033 |
| `POST /brands/{id}/formats` | O, T | 201 `{format}` | CSRF, Idempotency-Key, If-Match | Satu brand dapat memiliki banyak format usaha. Nama format unik per brand. | CT-034 |
| `POST /brands/{id}/reviews` | O, M | 201 `{review, state}` | CSRF, Idempotency-Key, If-Match | `outcome` `propose` oleh Officer, `approve` atau `reject` oleh Manager yang bukan pengusul. `reason` wajib. Penolakan tidak menghapus brand atau relasinya. | CT-035 |
| `POST /formats/{id}/briefs` | T, O | 201 `{brief, version}` | CSRF, Idempotency-Key, If-Match | Menyimpan draf. Officer tidak dapat mengisi kriteria privat (`annual_rent`). Listrik minimum tidak dapat ditandai wajib (422). Format organisasi lain 404. | CT-036 |
| `POST /briefs/{id}/confirm` | T | 200 `{state}` | CSRF, Idempotency-Key, If-Match | Hanya PIC tenant pemilik format. Versi yang dikonfirmasi menggantikan versi berlaku sebelumnya. | CT-037 |

## 2. Penyimpangan dari kontrak v0.9.0

Dicatat sebagai DEC-367. Nomor melanjutkan `API_M1.md` bagian 3.

| No. | Operasi | Kontrak | Implementasi M2 | Alasan |
|---|---|---|---|---|
| 9 | `POST /partners` | 201 saja | 409 `conflict` bila ada kandidat mirip | Prospek dibuat hanya setelah kandidat ditampilkan (AC-023). Pernyataan "perusahaan berbeda" dilakukan di workspace. |
| 10 | `GET /issues` | `cursor` buram, `reason` teks bebas | `cursor` adalah nomor halaman, `reason` adalah kode jenis isu (misalnya `duplicate_code`) | Daftar isu dipaginasi per halaman. Kode jenis stabil untuk kedua bahasa. |
| 11 | `POST /formats/{id}/briefs` | `value` teks | Rentang ditulis `"min..max"`, daftar dipisah koma, `mandatory` boolean | Kontrak hanya menyediakan satu field teks untuk nilai. |
| 12 | `GET /units` | `cursor` buram | `cursor` adalah offset | Katalog publik dibaca dari read model di memori (TD-40). |
| 13 | `GET /stations/{id}` | `lat` dan `lng` memakai `exclusiveMinimum: -1` | Lintang negatif dikirim apa adanya | Cacat kontrak: sebagian besar SPBU Indonesia berada di lintang selatan. Validator uji mengabaikan batas itu. Perlu perbaikan berkas OpenAPI. |
| 14 | `POST /stations/{id}/units` | `state` pada jawaban | `state` berisi siklus hidup unit (`active`), bukan ketersediaannya | Ketersediaan unit baru selalu `needs_confirmation` dan dibaca lewat `GET /units/{id}`. Kode yang sudah dipakai unit aktif pada SPBU yang sama ditolak. |

## 3. Operasi M2 pada kontrak yang belum tersedia

Fungsinya tersedia di workspace lewat Server Action dan teruji pada lapisan integrasi dan browser. Endpoint API-nya ditunda karena kontrak mewajibkan `evidence` atau `file` berupa UUID berkas, sedangkan layanan file privat belum dibangun (G08, G20, TD-42).

| Operasi | Contract check | Fungsi setara di workspace | Rencana |
|---|---|---|---|
| `PATCH /units/{id}` | CT-023 | Ubah spesifikasi unit, koreksi luas lewat review | Bersama layanan file pada M4. |
| `POST /units/{id}/availability` | CT-026 | Atur ketersediaan dan catat okupansi | Bersama layanan file pada M4. |
| `POST /issues/{id}/resolve` | CT-029 | Selesaikan isu dengan alasan | Bersama layanan file pada M4. |
| `POST /imports` | CT-031 | Impor mitra lewat tempel CSV. Impor sumber lewat `npm run db:import` | Bersama layanan file pada M4. |
| `POST /stations` | CT-019 | Tambah SPBU oleh Officer | Bersama layanan file pada M4. |
| `POST /mandates`, `GET /audit-events` | CT-027, CT-030 | Mandat lewat claim (M1). Jejak audit di workspace | Belum dijadwalkan. Dirujuk AC M2 hanya sebagai pendukung. |
| `GET /versions/{id}`, `POST /organizations` | CT-009, CT-012 | — | Tetap terbuka dari M1. |

## 4. Cara menguji

```
npm run test:api        # build produksi di port 3223, database brightspace_test, lalu tests/api/api.test.mjs
```

Empat uji M2 pada `tests/api/api.test.mjs`: katalog publik, aset (unit dan tarif), mitra sampai brief, dan antrean isu. Uji terakhir pada berkas itu memastikan 28 operasi pernah menjawab sukses dengan schema yang sesuai.

Contoh alur dengan akun sintetis (password ada di `var/akun-sintetis.txt`, jangan ditempel ke dokumen):

```
GET  /api/v1/units?station=<id SPBU simulasi S1>                                              → 200, tiga unit fixture
POST /api/v1/auth/login            {"email":"dealer01@brightspace.test","password":"…"}       → 200, cookie, csrfToken
POST /api/v1/units/<id>/tariffs    X-CSRF-Token, Idempotency-Key, If-Match
                                   {"mode":"starting_from","amount":4000000,"period":"month"} → 201
GET  /api/v1/units/<id>                                                                       → 200, askingRent 4000000
```

## Riwayat dokumen

| Tanggal | Perubahan |
|---|---|
| 2026-12-22 | Dibuat pada akhir M2. |
