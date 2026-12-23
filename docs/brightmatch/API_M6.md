# API v1 • operasi yang ditambahkan pada M6

Terakhir diperbarui: 23 Desember 2026 • Kontrak acuan: `Brightspace_Paket_3_OpenAPI.yaml` versi 0.9.0 • Bukti: RUN-20261223-09

Hasil uji: `npm run test:api` 29 test, 29 lulus. 86 operasi tercakup dan schema jawabannya divalidasi terhadap OpenAPI 0.9.0. Enam contract check M6 lulus (CT-089, CT-092 sampai CT-096).

Dokumen ini melanjutkan `API_M1.md` sampai `API_M5.md`. Aturan umum pada bagian 1 `API_M1.md` (sesi cookie, CSRF, `Idempotency-Key`, schema Error, `X-Request-Id`) berlaku tanpa perubahan. Berkas OpenAPI 0.9.0 tidak diubah.

Dari 96 operasi kontrak, 86 tersedia: 16 dari M1, 12 dari M2, 13 dari M3, 18 dari M4, 21 dari M5 dan 6 dari M6. Sepuluh lainnya menjawab 404 (bagian 4).

## 1. Operasi

Role: O NFR Officer, M NFR Manager, D Dealer Owner, T Corporate Tenant. Admin tidak memiliki hak bisnis.

Setiap handler memetakan permintaan ke use case pada `src/modules/monitoring`. Otorisasi dan transaksi berada di use case dan diperiksa pada setiap permintaan.

| Operasi | Role | Sukses | Header wajib | Catatan perilaku | Contract check |
|---|---|---|---|---|---|
| `POST /contracts/{id}/openings` | O, M, T organisasi kontrak, D pemegang mandat | 201 `{opening}` | CSRF, Idempotency-Key, If-Match (kontrak) | Mencatat hari gerai dibuka. `opened` wajib, tidak di masa depan dan tidak mendahului awal kontrak (422). `outlet` opsional: bila tidak dikirim, gerai dibuat bersama pembukaannya; bila dikirim harus gerai kontrak itu (422). Hanya untuk kontrak aktif. Pembukaan kedua 409 `contract_state`. Tenant organisasi lain 404, admin 403, versi lama 412. Tanda tangan dan aktivasi tidak pernah membuat pembukaan (BR-085). | CT-089 |
| `POST /outlets/{id}/observations` | O, M, T organisasi kontrak, D pemegang mandat | 201 `{observation}` | CSRF, Idempotency-Key, If-Match (gerai) | `observed` (hari, tidak di masa depan) dan `status` (`operating`, `paused`, `closed`, `not_open`) wajib. `turnover`, `turnoverPeriod` dan `shareTurnover` opsional dan hanya diterima dari tenant; dari pihak lain 422. Tanpa `turnover` tidak ada nilai yang disimpan dan tidak ada laporan yang membacanya sebagai nol (BR-089). Pihak di luar lingkup 404, admin 403, versi lama 412. | CT-094 |
| `POST /contracts/{id}/economic-events` | O, M | 201 `{event, state}` | CSRF, Idempotency-Key, If-Match (kontrak) | `kind` (`rent`, `management_fee`, `revenue_share`), `amount` (bilangan bulat rupiah), `source` (`pertamina_retail`, `ppn`, `dealer`, `tenant`, `bank`, `other`), `reference`, `booked` (hari, tidak mendahului tanda tangan, tidak di masa depan). Laporan kedua atas pembayaran yang sama dari sumber lain menjawab 201 dengan `event` yang sudah ada: total tidak bertambah (BR-087). `state` bernilai `confirmed`, atau `held` bila nilai dua sumber berbeda dan Manager harus memutuskan. Referensi yang sudah dipakai untuk pembayaran lain atau nilai lain 409 `conflict`. Tenant, dealer dan admin 403. Kontrak tak dikenal 404. | CT-092 |
| `POST /openings/{id}/attribution` | O, M | 200 `{state}` | CSRF, Idempotency-Key, If-Match (lihat catatan) | `channel` (`generated`, `assisted`, `organic`, `unknown`) dan `reason` wajib. Klasifikasi yang tidak didukung jejak tercatat 422 dan tidak disimpan; `unknown` selalu diterima (BR-088). `If-Match` adalah jumlah keputusan yang sudah ada ditambah satu (1 untuk keputusan pertama); nilai lain 412. Tenant, dealer dan admin 403. Pembukaan tak dikenal 404. | CT-093 |
| `GET /reports/portfolio` | O, M | 200 `{occupied, eligible, excluded, basis, contribution}` | — | `asOf` (hari, bawaan hari ini) dan `region` (kunci kota) opsional. `eligible` adalah penyebut: unit terverifikasi yang layak. `excluded` adalah jumlah unit di luar penyebut. `basis` memuat dasar perhitungan dan tanggal acuan (BR-086). `contribution` adalah penerimaan Pertamina yang terkonfirmasi sampai tanggal acuan; penerimaan yang ditahan tidak termasuk (BR-087). Hari sebelum catatan pertama 422 `history_unavailable`; hari di masa depan atau kota tak dikenal 422 `invalid_input`. Tenant, dealer dan admin 403. | CT-095 |
| `GET /reports/pipeline` | O, M | 200 `{proposed, won, opened, unknown}` | — | `start` dan `end` (hari) opsional. Cohort peluang yang dipromosikan dalam jendela: yang mencapai proposal terkirim, kontrak ditandatangani (`won`) dan pembukaan tercatat (`opened`). `unknown` adalah gerai dibuka tanpa klasifikasi yang didukung, termasuk yang belum diputuskan. Jendela yang berakhir sebelum catatan pertama 422 `history_unavailable` (BR-090). `start` setelah `end` 422. Tenant, dealer dan admin 403. | CT-096 |

Tidak ada jawaban operasi M6 yang memuat omzet atau masukan privat pihak mana pun. Uji API memeriksa hal itu pada seluruh jawaban dua laporan.

## 2. Operasi di luar kontrak

Tidak ada operasi API baru di luar kontrak pada M6. Tindakan berikut hanya tersedia lewat workspace (Server Actions) dan belum memiliki operasi API (melanjutkan TD-84):

- menyiapkan gerai dan mencatat langkah onboarding;
- membuka, menangani dan menutup isu komersial;
- menyatakan minat perpanjangan;
- mencatat hak Pertamina (`entitlement`) pada kontrak;
- memutuskan penerimaan yang ditahan (pembayaran sama, terpisah atau batal);
- dashboard per peran dan rincian laporan (per kota, per SPBU, per saluran).

## 3. Penyimpangan dari kontrak

Nomor melanjutkan `API_M5.md`. Semua butir adalah asumsi kerja yang menunggu review (DEC-418 sampai DEC-425).

| No | Operasi | Kontrak | Yang dibangun | Alasan |
|---|---|---|---|---|
| 52 | `POST /contracts/{id}/openings`, `POST /contracts/{id}/economic-events` | — | Tersedia. Menggantikan butir 51 `API_M5.md` | Lingkup M6. |
| 53 | `POST /contracts/{id}/openings` | `outlet` dan `opened` wajib | `outlet` opsional. Tanpa `outlet`, gerai dibuat bersama pembukaannya | Kontrak tidak memiliki operasi untuk membuat gerai lebih dulu. |
| 54 | `POST /openings/{id}/attribution` | `If-Match` versi objek | `If-Match` adalah nomor keputusan berikutnya | Pembukaan tidak berubah setelah dicatat dan tidak memiliki nomor versi; yang berurutan adalah keputusan atribusinya. |
| 55 | `POST /outlets/{id}/observations` | `observed`, `status` | `turnover`, `turnoverPeriod`, `shareTurnover` dan `note` diterima sebagai tambahan. `turnover` hanya dari tenant | Omzet opsional dan milik tenant (DEC-419). |
| 56 | `POST /contracts/{id}/economic-events` | 201 untuk peristiwa baru | 201 juga untuk laporan kedua atas pembayaran yang sama, dengan `event` yang sudah ada. `state` menambah nilai `held` | Dua entitas melaporkan satu pembayaran; yang kedua adalah bukti tambahan, bukan konflik (DEC-422). |
| 57 | `GET /reports/portfolio` | `asOf` wajib | `asOf` opsional (bawaan hari ini). `region` memakai kunci kota. `excluded` berupa jumlah; rinciannya hanya di workspace | Penyebut dan pengecualian mengikuti DEC-421. |
| 58 | `GET /reports/pipeline` | `start`, `end` wajib | Keduanya opsional | Jendela bawaan mencakup seluruh riwayat sampai hari ini. |
| 59 | Dua laporan | — | Kode galat baru `history_unavailable` (422) | BR-090: data yang belum ada tidak dijawab dengan nol. |

## 4. Operasi kontrak yang belum tersedia

Sepuluh operasi kontrak 0.9.0 masih menjawab 404. Semuanya sudah tercatat sebelum M6 dan tidak berubah pada milestone ini.

| Status pada `API_CHECKS.csv` | Operasi | Sebab | Rujukan |
|---|---|---|---|
| Tertahan (6) | `POST /stations` (CT-019), `PATCH /units/{id}` (CT-023), `POST /units/{id}/availability` (CT-026), `POST /issues/{id}/resolve` (CT-029), `POST /imports` (CT-031), `POST /brands/{id}/outlets` (CT-038) | Kontrak mewajibkan bukti atau berkas berupa UUID berkas. Layanan berkas privat sudah ada sejak M4, tetapi operasi ini belum dibangun di atasnya. Fungsinya tersedia di workspace dengan bukti berupa catatan | TD-42; TD-71 |
| Belum diuji (4) | `GET /versions/{id}` (CT-009), `POST /organizations` (CT-012), `POST /mandates` (CT-027), `GET /audit-events` (CT-030) | Operasi belum dibangun. Mandat dan organisasi dibuat lewat alur claim di workspace; jejak audit dibaca lewat halaman audit (admin dan NFR Manager) | TD-34 |

## 5. Cara menguji

```
npm run test:api
```

Uji membangun ulang database uji lokal, menjalankan build produksi pada port uji dan memanggil operasi lewat HTTP. Untuk M6 uji menyiapkan dua kontrak aktif (satu lead lama yang dibantu proposal, satu lead tanpa jejak), lalu memeriksa enam operasi dengan header wajib, penolakan per role, versi lama, dan schema jawaban.

## Riwayat dokumen

| Tanggal | Perubahan |
|---|---|
| 2026-12-23 | Dibuat pada M6 (RUN-20261223-09). |
