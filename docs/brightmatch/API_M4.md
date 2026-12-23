# API v1 • operasi yang ditambahkan pada M4

Terakhir diperbarui: 23 Desember 2026 • Kontrak acuan: `Brightspace_Paket_3_OpenAPI.yaml` versi 0.9.0 • Bukti: RUN-20261223-01

Hasil uji: `npm run test:api` 24 test, 24 lulus. 59 operasi tercakup dan schema jawabannya divalidasi terhadap OpenAPI 0.9.0. 18 contract check M4 lulus (CT-052 sampai CT-066 dan CT-080 sampai CT-082).

Dokumen ini melanjutkan `API_M1.md`, `API_M2.md` dan `API_M3.md`. Aturan umum pada bagian 1 `API_M1.md` (sesi cookie, CSRF, `Idempotency-Key`, schema Error, `X-Request-Id`) berlaku tanpa perubahan. Berkas OpenAPI tidak diubah.

Dari 96 operasi kontrak, 59 tersedia: 16 dari M1, 12 dari M2, 13 dari M3 dan 18 dari M4. 37 lainnya menjawab 404 sampai milestone-nya dikerjakan.

## 1. Operasi

Role: O NFR Officer, M NFR Manager, D Dealer Owner, T Corporate Tenant. Admin tidak memiliki hak bisnis: ia menerima 403 pada daftar dan pembuatan, dan 404 pada objek milik pihak lain.

Setiap handler hanya memetakan permintaan ke satu use case pada `src/modules/pipeline` atau `src/modules/strategy`. Otorisasi berada di use case dan diperiksa pada setiap permintaan. Pihak di luar lingkup sebuah objek menerima 404, sehingga keberadaan objek itu tidak terungkap.

### 1.1 Peluang komersial

| Operasi | Role | Sukses | Header wajib | Catatan perilaku | Contract check |
|---|---|---|---|---|---|
| `GET /opportunities` | O, M, T, D | 200 `{items[], nextCursor?}` | — | NFR membaca semua kasus. Tenant membaca kasus organisasinya. Dealer membaca kasus yang menyentuh SPBU bermandat sah, dan hanya unit miliknya. Saringan `state`, `cursor`, `limit`. Akun tenant tanpa keanggotaan organisasi 403. | CT-053 |
| `POST /opportunities` | O, M, T (PIC) | 201 `{opportunity, state}` | CSRF, Idempotency-Key | Promosi kandidat menjadi peluang berstatus `qualified`. Wajib: `brief`, `units` (minimal satu), `start`, `end` (akhir eksklusif), `owner`, `action`. Unit harus berstatus Eligible pada evaluasi resmi terbaru milik sisi pemanggil (NFR atau tenant). 409 `opportunity_hold` selama mandat, evaluasi atau syarat wajib belum jelas. Kombinasi format, periode dan himpunan unit yang sama membuka kasus yang sudah ada dan mencatat minat baru, tidak membuat kasus kedua. Brief organisasi lain 404. Dealer 403. | CT-052 |
| `GET /opportunities/{id}` | O, M, T, D | 200 `{opportunity, history[]}` | — | Kasus dan linimasanya dalam lingkup pembaca. Di luar lingkup 404. | CT-054 |
| `POST /opportunities/{id}/transitions` | O, M, T (PIC) | 200 `{state}` | CSRF, Idempotency-Key, If-Match | Hanya transisi yang dicatat orang: `negotiating` setelah proposal terkirim, `lost` dan `cancelled` dengan `reasonCode` dan `reason`. `proposed` hanya terjadi lewat pengiriman proposal. `selected`, `reserved` dan `won` menjawab 503 `not_available` sampai alokasi dan kontrak M5 tersedia. Transisi yang tidak sah 409 `transition_invalid`. Versi lama pada `If-Match` 412, tanpa header 400. | CT-055 |

### 1.2 Simulasi finansial dan izin

| Operasi | Role | Sukses | Header wajib | Catatan perilaku | Contract check |
|---|---|---|---|---|---|
| `POST /simulations` | T | 201 `{simulation, metrics[]}` | CSRF, Idempotency-Key | Simulasi privat untuk satu brief terkonfirmasi milik organisasi sendiri. Dua bentuk masukan yang tidak boleh dicampur: bentuk kontrak (`initial`, `flows`, `discount`) atau bentuk komponen (`inputs`). Masukan yang tidak diisi berarti tidak diketahui, bukan nol: metrik yang membutuhkannya kembali dengan `reason` tanpa `value`. NFR dan dealer 403. Brief organisasi lain 404. | CT-056 |
| `GET /simulations/{id}/metrics` | T, O, M | 200 `{metrics[]}` | — | Organisasi pemilik membaca semua metrik. Akun NFR hanya menerima metrik yang diizinkan untuk akun itu dan belum kedaluwarsa atau dicabut. Masukan tidak pernah dikirim. Tanpa izin yang sah jawabannya 404. Setiap pembacaan dari luar organisasi dicatat pada riwayat akses. | CT-059 |
| `POST /simulations/{id}/consents` | T (PIC) | 200 `{grants[]}` | CSRF, Idempotency-Key | Izin per metrik kepada satu akun NFR sampai `expires`, paling lama 365 hari. Penerima selain akun NFR aktif 422. Izin baru untuk metrik yang sama menggantikan izin sebelumnya. | CT-057 |
| `POST /consents/{id}/revoke` | T (PIC) | 200 | CSRF, Idempotency-Key | Mengakhiri izin saat itu juga, dengan alasan. Pembacaan berikutnya oleh penerima ditolak. | CT-058 |

### 1.3 Proposal

| Operasi | Role | Sukses | Header wajib | Catatan perilaku | Contract check |
|---|---|---|---|---|---|
| `POST /proposals` | O, M | 201 `{proposal, version}` | CSRF, Idempotency-Key | Draf untuk satu organisasi dari satu atau beberapa peluangnya. Setiap lokasi menyimpan versi unit, tarif dan asalnya (final atau indikatif) serta versi brief. Tenant dan dealer 403. | CT-061 |
| `GET /proposals/{id}` | O, M, T | 200 `{id, version, state, opportunities[]}` | — | NFR membaca semua versi. Organisasi penerima hanya membaca versi yang sudah dikirim. Draf bagi penerima 404. | CT-060 |
| `POST /proposals/{id}/send` | O, M | 200 `{state, sentAt}` | CSRF, Idempotency-Key, If-Match | Membekukan isi yang dibaca penerima, menyimpan PDF sebagai berkas privat, memindahkan peluang ke `proposed` dan memberi tahu PIC penerima di dalam aplikasi. Mengirim ulang versi yang sama mengembalikan pengiriman pertama dan tidak mengulang apa pun. 409 `unit_not_confirmed` selama dealer belum mengonfirmasi unit, atau selama penawaran perlu ditinjau ulang. | CT-062 |
| `POST /proposals/{id}/responses` | T (PIC) | 200 `{state}` | CSRF, Idempotency-Key | Jawaban per peluang, atau per lokasi dengan `unit`: `accept`, `reject` atau `revise`. Dua yang terakhir wajib beralasan. Jawaban bukan reservasi dan bukan kontrak. Jawaban kedua untuk lokasi yang sudah dijawab 409 `proposal_state`. | CT-063 |

### 1.4 Percakapan

| Operasi | Role | Sukses | Header wajib | Catatan perilaku | Contract check |
|---|---|---|---|---|---|
| `POST /threads` | O, M, T, D | 201 `{thread}` | CSRF, Idempotency-Key | Percakapan pada satu peluang. Pemanggil dan setiap akun pada `participants` harus menjadi pihak peluang itu saat ini. Akun di luar pihak 422. | CT-064 |
| `GET /threads/{id}/messages` | peserta | 200 `{items[], nextCursor?}` | — | Urutan dari yang terlama. Hanya peserta yang masih menjadi pihak peluang. NFR yang bukan peserta juga 404. | CT-065 |
| `POST /threads/{id}/messages` | peserta | 201 `{message, sentAt}` | CSRF, Idempotency-Key | Menyimpan pesan dan memberi tahu peserta lain. Pesan tidak mengubah status peluang, proposal atau unit, apa pun isinya. `file` opsional berisi ID berkas milik pengirim dengan tujuan `message_attachment`. | CT-066 |

### 1.5 Berkas privat (G08)

| Operasi | Role | Sukses | Header wajib | Catatan perilaku | Contract check |
|---|---|---|---|---|---|
| `POST /files` | O, M, T, D | 201 `{file, uploadUrl, expires}` | CSRF, Idempotency-Key | Mengumumkan berkas: nama, jenis isi, ukuran dan tujuan. Jenis isi di luar daftar yang diizinkan 422 `file_rejected`. `uploadUrl` adalah alamat aplikasi ini dan hanya bekerja dengan sesi pemilik. | CT-080 |
| `POST /files/{id}/complete` | pemilik | 200 | CSRF, Idempotency-Key | Menyatakan isi telah diterima utuh. Ukuran dan isi diperiksa terhadap yang diumumkan. | CT-081 |
| `GET /files/{id}/access` | yang berhak | 200 `{downloadUrl, expires}` | — | `downloadUrl` adalah alamat aplikasi ini, bukan tautan pembawa hak. Hak dihitung ulang pada setiap unduhan dari sesi pemanggil dan keadaan objek tempat berkas itu melekat. Pihak lain 404. | CT-082 |

### 1.6 Operasi M3 yang diperluas

| Operasi | Perubahan pada M4 |
|---|---|
| `POST /assessments` | `level: "opportunity"` kini aktif. `target` berisi ID peluang. Sewa dealer dan estimasi kontribusi Grup disimpan bersama penilaian sebagai dua baris terpisah, menurut skenario fee pada `feeScenario`. Hanya NFR. |
| `POST /plans` | Officer kini dapat membuat rencana kerja NFR untuk brand mitra mana pun yang aktif (DEC-404). Rencana itu tidak terbaca oleh tenant. Rencana milik tenant tetap tidak terbaca oleh NFR. |

## 2. Operasi di luar kontrak

Operasi berikut tidak ada pada kontrak 0.9.0 dan ditambahkan karena alurnya membutuhkan.

| Operasi | Role | Kegunaan |
|---|---|---|
| `POST /opportunities/{id}/units/{unit}` | D bermandat sah | Dealer mengonfirmasi atau menolak ruangnya untuk periode peluang. `decision`: `confirm` atau `decline`, penolakan wajib beralasan. |
| `PUT /files/{id}/content` | pemilik berkas | Mengirim isi berkas yang sudah diumumkan. Memerlukan sesi dan CSRF. Isi yang lebih besar dari yang diumumkan 422. |
| `GET /files/{id}/content` | yang berhak | Isi berkas. Tanpa sesi 401. Pihak lain 404. Setiap percobaan dicatat pada `file_access`. Jawaban membawa `Cache-Control: private, no-store`. |
| `GET /proposals/{id}/pdf` | O, M | Pratinjau dokumen seperti yang akan diterima penerima. Dibuat pada setiap permintaan dan tidak disimpan. |

## 3. Penyimpangan dari kontrak

Nomor melanjutkan `API_M3.md`.

| No | Operasi | Kontrak | Yang dibangun | Alasan |
|---|---|---|---|---|
| 27 | `POST /opportunities` | Role O, M, D, T | Dealer menerima 403. Field tambahan `leadSource` diterima | Dealer tidak membuat peluang. Ia mengonfirmasi atau menolak unitnya lewat operasi pada bagian 2 (DEC-393). |
| 28 | `POST /opportunities/{id}/transitions` | Semua target lifecycle | `proposed` ditolak, `selected`, `reserved` dan `won` menjawab 503 `not_available` | `proposed` hanya sah bila ada proposal terkirim. Tiga target terakhir membutuhkan alokasi dan kontrak M5. |
| 29 | `POST /simulations/{id}/consents`, `POST /consents/{id}/revoke`, `POST /proposals/{id}/responses`, `POST /threads/{id}/messages`, `POST /files/{id}/complete` | `If-Match` wajib | Header tidak diwajibkan dan tidak dibandingkan | Objek pada operasi ini tidak ditimpa: izin, jawaban dan pesan adalah baris baru. `If-Match` diwajibkan dan dibandingkan pada transisi peluang dan pengiriman proposal (TD-70). |
| 30 | `GET /simulations/{id}/metrics` | 403 bagi pihak tanpa hak | 404 bagi akun NFR tanpa izin yang sah | Keberadaan simulasi privat tidak dikonfirmasi kepada pihak luar (DEC-396). |
| 31 | `POST /simulations`, `GET /simulations/{id}/metrics` | `metrics[].value` angka | `viability_status` dikirim sebagai 1 (memenuhi kriteria tenant) atau 0. Metrik yang tidak terdefinisi dikirim dengan `reason` tanpa `value` | Schema hanya mengenal angka. Nilai yang tidak dapat dihitung tidak boleh dikirim sebagai nol. |
| 32 | `POST /simulations` | `{brief, initial, flows, discount}` | Bentuk komponen `inputs` juga diterima | G04: komponen omzet dan biaya disimpan sebagai masukan, bukan hanya arus kas. |
| 33 | `POST /files`, `GET /files/{id}/access` | URL unggah dan unduh bertanda tangan | Alamat aplikasi yang memerlukan sesi | G08: izin dapat berakhir lebih cepat daripada masa berlaku tautan. Hak diperiksa pada setiap permintaan (DEC-397). |
| 34 | `POST /assessments` | `factors[].evidence` berupa UUID berkas | Tetap catatan teks. Field tambahan `feeScenario` diterima | Melanjutkan penyimpangan 24. Pengikatan bukti ke berkas belum dibangun (TD-71). |
| 36 | `POST /proposals`, `POST /proposals/{id}/send`, `GET /proposals/{id}` | Role mencakup D | Dealer menerima 403 pada pembuatan dan pengiriman, dan 404 pada pembacaan | Proposal adalah penawaran NFR kepada satu organisasi tenant. Dealer membaca peluang lewat unitnya sendiri dan tidak membaca isi proposal (DEC-398). |
| 35 | `POST /plans`, `GET /plans/{id}` | — | Mengubah catatan CT-045 dan CT-047 pada `API_M3.md`: Officer membuat dan NFR membaca rencana kerja NFR, bukan hanya rencana prospek | Skenario demonstrasi M4 langkah 7 (DEC-404). |

## 4. Cara menguji

```
npm run test:api        # build produksi di port 3223, database brightspace_test, lalu tests/api/api.test.mjs
```

Lima uji M4 pada `tests/api/api.test.mjs`: peluang (CT-052 sampai CT-055), simulasi dan izin (CT-056 sampai CT-059), proposal (CT-060 sampai CT-063), percakapan dan berkas (CT-064 sampai CT-066, CT-080 sampai CT-082), dan penilaian tingkat peluang (OPT-02). Setiap uji memuat jalur tanpa sesi (401), role atau organisasi lain (403 atau 404), masukan tidak valid (422) dan jalur sukses yang divalidasi terhadap schema kontrak.

Contoh alur dengan akun sintetis (password ada di `var/akun-sintetis.txt`, jangan ditempel ke dokumen):

```
POST /api/v1/auth/login                 {"email":"officer.uji@brightspace.test","password":"…"}  → 200, cookie, csrfToken
POST /api/v1/matching/runs              {"brief":"<id brief terkonfirmasi>","mode":"official"}   → 202 (evaluasi sisi NFR)
POST /api/v1/opportunities              X-CSRF-Token, Idempotency-Key
                                        {"brief":"…","units":["…"],"start":"2027-03-01","end":"2028-03-01","owner":"<id akun>","action":"…"}  → 201, state qualified
POST /api/v1/opportunities/<id>/units/<unit>   (sesi dealer bermandat) {"decision":"confirm"}    → 200
POST /api/v1/proposals                  {"opportunities":["<id>"],"recipient":"<id organisasi>","title":"…"}  → 201, version 1
POST /api/v1/proposals/<id>/send        If-Match: "<versi draf>"                                 → 200, state sent
POST /api/v1/proposals/<id>/responses   (sesi PIC tenant) {"opportunity":"<id>","decision":"accept"}  → 200, state negotiating
POST /api/v1/simulations                (sesi tenant) {"brief":"…","initial":100000000,"flows":[45000000,45000000,45000000],"discount":0.1}  → 201
POST /api/v1/simulations/<id>/consents  {"metrics":["viability_status"],"recipient":"<id akun Officer>","expires":"…"}  → 200
GET  /api/v1/simulations/<id>/metrics   (sesi Officer)                                           → 200, hanya metrik yang diizinkan
```

## Riwayat dokumen

| Tanggal | Perubahan |
|---|---|
| 2026-12-23 | Dibuat pada M4. |
