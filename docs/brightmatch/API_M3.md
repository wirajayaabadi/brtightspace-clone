# API v1 • operasi yang ditambahkan pada M3

Terakhir diperbarui: 22 Desember 2026 • Kontrak acuan: `Brightspace_Paket_3_OpenAPI.yaml` versi 0.9.0 • Bukti: RUN-20261222-05

Hasil uji: `npm run test:api` 19 test, 19 lulus. 41 operasi tercakup dan schema jawabannya divalidasi terhadap OpenAPI 0.9.0. 13 contract check M3 lulus (CT-039 sampai CT-051), CT-038 tertahan.

Dokumen ini melanjutkan `API_M1.md` dan `API_M2.md`. Aturan umum pada bagian 1 `API_M1.md` (sesi cookie, CSRF, `Idempotency-Key`, `If-Match`, schema Error, `X-Request-Id`) berlaku tanpa perubahan. Berkas OpenAPI tidak diubah.

Dari 96 operasi kontrak, 41 tersedia: 16 dari M1, 12 dari M2 dan 13 dari M3. 55 lainnya menjawab 404 sampai milestone-nya dikerjakan.

RTM M3 merujuk 16 operasi. Dua di antaranya (`GET /stations`, `GET /units`) sudah tersedia sejak M2, 13 dibangun pada M3, dan satu (`POST /brands/{id}/outlets`) belum dapat dibangun (bagian 3).

## 1. Operasi

Role: O NFR Officer, M NFR Manager, D Dealer Owner, T Corporate Tenant, L semua akun yang sudah masuk. Admin tidak memiliki hak bisnis dan menerima 403 pada semua operasi di bawah.

Setiap handler hanya memetakan permintaan ke satu use case pada `src/modules/intelligence` atau `src/modules/strategy`. Otorisasi tetap berada di use case. Semua schema jawaban pada kontrak tertutup (`additionalProperties: false`), jadi jawaban hanya memuat field kontrak.

| Operasi | Role | Sukses | Header wajib | Catatan perilaku | Contract check |
|---|---|---|---|---|---|
| `GET /stations/{id}/catchment` | O, M, D, T | 200 `{coverage, dataVersion, poiCount?, population?}` | — | `radius` wajib: 500, 1000, 3000 atau 5000 meter. Nilai lain 422. `coverage` adalah cakupan sumber tempat: `covered`, `partial` atau `unknown`. `poiCount` tidak dikirim bila cakupan `unknown`. Nilai 0 hanya muncul bila sumber mencakup lingkaran dan tidak mencatat tempat. `population` hanya dikirim bila sumber penduduk mencakup seluruh lingkaran. Angka penduduk adalah perkiraan penghuni, bukan footfall. `dataVersion` adalah label versi enrichment yang aktif. | CT-039 |
| `GET /stations/{id}/best-use` | O, M, D, T | 200 `{quadrant, evidence[], demand?, supply?, gap?}` | — | `category` dan `radius` wajib. Kategori di luar 11 kategori usaha 422. `quadrant`: `white_space`, `competitive`, `uncertain`, `saturation_risk` atau `insufficient_data`. `demand` dan `supply` bernilai 0 sampai 100 relatif terhadap kelompok pembanding. `gap` adalah Category Representation Gap dalam persen. Nilai yang tidak dapat dihitung tidak dikirim. Format `evidence` ada di bagian 1.1. | CT-040 |
| `POST /matching/runs` | O, M, T | 202 `{run, job}` | CSRF, Idempotency-Key | Brief harus berstatus terkonfirmasi, selain itu 409 `brief_not_confirmed`. Tenant hanya untuk brief organisasinya sendiri, organisasi lain 404. Dealer 403. `overrides` hanya untuk `mode: what_if` dan tidak mengubah brief. Run resmi dengan masukan yang sama mengembalikan run yang sudah ada. | CT-041 |
| `GET /jobs/{id}` | L | 200 `{state, progress, reason?, result?}` | — | Dibaca oleh akun peminta, atau oleh pihak yang boleh membaca run hasilnya. Pihak lain 404. `progress` bernilai 0 sampai 1. `result` berisi ID run. | CT-042 |
| `GET /matching/runs/{id}/results` | O, M, T | 200 `{items[], nextCursor?}` | — | Saringan `eligibility`, `cursor`, `limit` (1 sampai 100, bawaan 25). Urutan: eligible, conditionally_eligible, insufficient_data, ineligible, lalu peringkat. `score` hanya ada pada kandidat `eligible`. Run sisi tenant hanya dibaca organisasi tenant itu. Run sisi NFR hanya dibaca NFR. Pihak lain 404. Format `reasons` ada di bagian 1.1. | CT-043 |
| `POST /matches/{id}/feedback` | O, M, T | 201 `{feedback}` | CSRF, Idempotency-Key, If-Match | `useful` boolean dan `reason` minimal 3 karakter. Hanya pihak yang boleh membaca run. Feedback disimpan apa adanya dan tidak mengubah bobot atau skor. | CT-044 |
| `POST /plans` | T, O | 201 `{plan}` | CSRF, Idempotency-Key | PIC tenant untuk organisasinya sendiri. Officer hanya untuk brand milik prospek. `brand` wajib bila organisasi memiliki lebih dari satu brand aktif. Periode bawaan dua belas bulan dari hari ini. | CT-045 |
| `POST /plans/{id}/items` | T, O | 201 `{plan, conflicts[]}` | CSRF, Idempotency-Key, If-Match | `results` berisi ID hasil matching dari run sisi yang sama dan brand yang sama dengan rencana, selain itu 422. `If-Match` berisi versi rencana, versi lama 412. Rencana organisasi lain 404. `conflicts` memuat pasangan kandidat yang saling eksklusif. | CT-046 |
| `GET /plans/{id}` | T, O | 200 `{plan, items[], conflicts[]}` | — | Rencana bersifat privat bagi organisasinya. NFR hanya membaca rencana prospek yang dikelolanya. Pihak lain 404. Format `items` dan `conflicts` ada di bagian 1.1. | CT-047 |
| `POST /weight-sets` | M | 201 `{weightSet, version}` | CSRF, Idempotency-Key | Lima bobot dengan urutan ruang, komersial, lingkungan, kompetisi, preferensi. Bobot negatif, jumlah selain 100 atau jumlah bobot selain lima ditolak 422 `weights_invalid` tanpa perubahan. Versi sebelumnya dipensiunkan, tidak ditimpa. Run resmi kategori itu ditandai memakai bobot lama. | CT-048 |
| `POST /rubrics` | M | 201 `{rubric, crX, crY}` | CSRF, Idempotency-Key | Matriks harus persegi, positif, berdiagonal 1 dan resiprokal, selain itu 422 `matrix_invalid`. Bobot dan Consistency Ratio dihitung server. Bila CR tidak di bawah batas, versi disimpan berstatus `held` dan rubrik yang berlaku tidak diganti. Tingkat selain `partner` 409 `level_unavailable`. | CT-049 |
| `POST /assessments` | O, M | 201 `{assessment, state}` | CSRF, Idempotency-Key | `target` adalah ID brand. Tanpa `rubric`, rubrik yang berlaku dipakai. Rubrik berstatus `held` 409 `rubric_held`. Nilai faktor 0 sampai 100. Kriteria di luar rubrik 422. `state` selalu `preliminary`. Matching Score bukan masukan. | CT-050 |
| `GET /assessments/{id}` | O, M | 200 `{stage, quadrant, sensitivity[], x?, y?}` | — | `quadrant`: `prioritize`, `resolve_barriers`, `review_strategic_value`, `defer` atau `withheld`. Sumbu yang faktor wajibnya belum bernilai tidak memiliki skor: `x` atau `y` tidak dikirim dan kuadran `withheld`. Tenant dan dealer 403. | CT-051 |

### 1.1 Format teks pada field daftar

Kontrak mendefinisikan `evidence`, `reasons`, `conflicts` dan `sensitivity` sebagai daftar teks. Nilainya berupa kode yang stabil untuk kedua bahasa, dibentuk di `src/lib/api-analysis.ts`.

| Field | Format | Contoh |
|---|---|---|
| `evidence` pada Best Use | `supporting:<kode>`, `limiting:<kode>`, `parameters:<kunci>@<versi>`, `data:<label versi enrichment>` | `supporting:demand_high`, `limiting:partial_coverage`, `parameters:market@1` |
| `reasons` pada hasil matching | `<kode>`, `<kode>:<kriteria>` atau `<kode>:<kriteria>:<tindakan>`. Tanpa kriteria tetapi dengan tindakan: `<kode>::<tindakan>` | `mandatory_failed:annual_rent`, `mandatory_unknown:size_m2:ask_dealer_size` |
| `conflicts` pada rencana | `<alasan>:<ID item>:<ID item>`, alasan `same_unit` atau `shared_cell` | `same_unit:<uuid>:<uuid>` |
| `items` pada `GET /plans/{id}` | Bentuk hasil matching. `id` adalah ID item rencana. `eligibility` berisi `not_evaluated` bila item tidak berasal dari hasil matching. `reasons` berisi `origin:<matching, shortlist atau manual>`, lalu bila berlaku `result_stale`, `rent_unknown`, `rent_not_final`, `unit_under_review`, `unit_not_listed`, `selected` | `origin:matching`, `rent_unknown` |
| `sensitivity` pada assessment | `<sumbu>:<kriteria>:<perubahan bobot>:<kuadran>:<shifted atau stable>` | `x:net_contribution:-10%:review_strategic_value:stable` |

### 1.2 Rute di luar kontrak

`GET /api/v1/geo/map` melayani halaman peta workspace (SPBU dalam kotak pandang dan satu lapisan tematik). Rute ini bukan bagian dari kontrak v0.9.0, tidak masuk hitungan 41 operasi dan tidak diuji oleh contract check. Rute ini memakai kerangka yang sama (sesi wajib, schema Error) dan otorisasi `geo.read`.

## 2. Penyimpangan dari kontrak v0.9.0

Nomor melanjutkan `API_M2.md` bagian 2. Keputusan di DECISIONS.md: DEC-388 untuk seluruh daftar, dengan DEC-381 (butir 15), DEC-385 (butir 17), DEC-383 (butir 18 dan 24), DEC-386 (butir 19 dan 20) dan DEC-380 (butir 16 dan 26).

| No. | Operasi | Kontrak | Implementasi M3 | Alasan |
|---|---|---|---|---|
| 15 | `POST /matching/runs`, `GET /jobs/{id}` | 202 lalu pekerjaan berjalan di latar | Evaluasi berjalan di dalam permintaan. Baris job langsung berstatus `succeeded` dengan `progress` 1 | Belum ada worker. Bentuk jawaban sudah mengikuti kontrak, jadi klien tidak perlu berubah saat worker ditambahkan. |
| 16 | `POST /matching/runs` | `overrides[].value` teks | Rentang ditulis `"min..max"`, daftar dipisah koma, `mandatory` boolean. Maksimal 8 aturan. Kriteria privat (`annual_rent`) hanya boleh diubah dari sisi tenant | Sama dengan penyimpangan 11. Batas anggaran hanya diketahui tenant. |
| 17 | `POST /weight-sets`, `POST /rubrics` | Tanpa `reason` | `reason` opsional, minimal 10 karakter bila diisi. Bila kosong, jejak audit mencatat "Diterbitkan melalui API tanpa alasan tertulis." | Use case dan jejak audit mewajibkan alasan. Versi yang diterbitkan lewat API selalu berlabel `demo`. Label `approved` hanya dapat diberikan lewat workspace. |
| 18 | `POST /rubrics` | 201 `{rubric, crX, crY}` | Rubrik tidak konsisten tetap menjawab 201 dan disimpan berstatus `held`. Status tidak ada pada jawaban. CR yang tidak terdefinisi (dua kriteria) dikirim 0. Field tambahan `criteriaX`, `criteriaY`, `crLimit`, `threshold`, `sensitivityChange` diterima | Schema jawaban tertutup, jadi status tidak dapat ditambahkan. Klien membandingkan `crX` dan `crY` dengan batas (bawaan 0,10). Status dapat dibaca di workspace. |
| 19 | `POST /plans` | `{name, region}` | Field tambahan `brand`, `periodFrom`, `periodTo` diterima | Rencana dibuat per brand. Tanpa `brand`, hanya organisasi dengan tepat satu brand aktif yang dapat membuat rencana. |
| 20 | `POST /plans/{id}/items` | `{results}` | Field tambahan `units` berisi `{unit, format}` untuk kandidat dari shortlist atau pilihan manual. Versi pada `If-Match` dibandingkan di handler sebelum use case berjalan | Use case `addPlanItems` belum menerima versi yang diharapkan, jadi pemeriksaan versi dan penulisan belum berada dalam satu transaksi. |
| 21 | `POST /matches/{id}/feedback` | `If-Match` wajib | Header wajib ada (tanpa header 400), nilainya tidak dibandingkan | Hasil matching tidak berubah setelah run selesai dan tidak memiliki nomor versi. |
| 22 | `GET /stations/{id}/catchment` | `coverage` dan dua angka | `population` tidak dikirim bila cakupan penduduk `partial`. `dataVersion` berisi `none` bila SPBU tidak memiliki koordinat valid. Tanpa versi enrichment aktif jawabannya 503 `not_configured` | Kontrak tidak memiliki field cakupan penduduk, jadi angka parsial tidak dapat ditandai. `dataVersion` wajib dan tidak boleh kosong. |
| 23 | `GET /stations/{id}/catchment`, `GET /stations/{id}/best-use` | `poiCount` memakai `minimum: 0` dan `exclusiveMinimum: 0`. `gap` memakai `exclusiveMinimum: -1` | `poiCount` 0 dikirim bila sumber mencakup lingkaran tanpa tempat. `gap` dapat bernilai sampai −100 | Cacat kontrak, sejenis penyimpangan 13. Nol yang jujur dan kategori yang kurang terwakili adalah nilai sah. Validator uji mengabaikan `exclusiveMinimum`. Perlu perbaikan berkas OpenAPI. |
| 24 | `POST /assessments` | `factors[].evidence` berupa UUID berkas, `value` wajib | `evidence` adalah catatan teks. `value` boleh dikosongkan untuk faktor yang belum diketahui. Field tambahan `valueKind` dan `note` diterima | Layanan file belum ada (G08). Faktor tanpa nilai menghasilkan rentang skor, bukan angka nol. |
| 25 | `GET /stations/{id}/catchment`, `GET /stations/{id}/best-use` | `id` berupa UUID | Kunci SPBU pada alamat marketplace juga diterima | Use case yang sama dipakai halaman workspace. |
| 26 | `POST /matching/runs` | Role O, M, D, T | Dealer menerima 403 | Matching dijalankan atas brief tenant. Dealer tidak memiliki brief dan tidak membaca kebutuhan tenant. |

## 3. Operasi M3 pada kontrak yang belum tersedia

| Operasi | Contract check | Fungsi setara di workspace | Rencana |
|---|---|---|---|
| `POST /brands/{id}/outlets` | CT-038 | Gerai dideklarasikan satu per satu di workspace (`declareOutlet`), dengan batas 2.000 gerai per brand | Kontrak meminta `file` berupa UUID berkas dan menjawab 202 dengan job impor. Layanan file privat belum dibangun (G08, TD-42). Dibangun bersama layanan file pada M4. |

Fungsi M3 berikut tersedia sebagai use case dan Server Action workspace, dan tidak memiliki operasi pada kontrak v0.9.0: daftar run dan riwayat per format, pengelompokan hasil per kota, daftar rencana, pemilihan kandidat dan skenario rencana, validasi assessment dan skenario assessment, penerbitan parameter analisis, pengelolaan versi enrichment, perbandingan lokasi dan SPBU tersimpan.

## 4. Cara menguji

```
npm run test:api        # build produksi di port 3223, database brightspace_test, lalu tests/api/api.test.mjs
```

Lima uji M3 pada `tests/api/api.test.mjs`: lokasi (catchment dan Best Use), matching (run, job, hasil, feedback), bobot, portofolio (rubrik dan assessment), dan rencana ekspansi. Setiap uji memuat jalur tanpa sesi (401), role atau organisasi lain (403 atau 404), masukan tidak valid (422) dan jalur sukses. Uji terakhir pada berkas itu memastikan 41 operasi pernah menjawab sukses dengan schema yang sesuai.

Angka yang diperiksa berasal dari fixture sintetis berlabel: 20 tempat dalam 500 m dan 65 tempat dalam 1 km di SPBU simulasi S1, nol tempat dengan cakupan penuh dan penduduk tanpa cakupan di S3, serta skor sumbu 480/7 dan 505/7 dari bobot 4:2:1.

Contoh alur dengan akun sintetis (password ada di `var/akun-sintetis.txt`, jangan ditempel ke dokumen):

```
POST /api/v1/auth/login                {"email":"tenant01@brightspace.test","password":"…"}   → 200, cookie, csrfToken
GET  /api/v1/stations/<id S1>/catchment?radius=500                                            → 200, coverage covered, poiCount 20
POST /api/v1/matching/runs             X-CSRF-Token, Idempotency-Key
                                       {"brief":"<id brief terkonfirmasi>","mode":"official"} → 202, run dan job
GET  /api/v1/jobs/<job>                                                                       → 200, state succeeded
GET  /api/v1/matching/runs/<run>/results?limit=25                                             → 200, items dan nextCursor
POST /api/v1/plans                     X-CSRF-Token, Idempotency-Key
                                       {"name":"…","region":"…","brand":"<id brand>"}         → 201
POST /api/v1/plans/<plan>/items        X-CSRF-Token, Idempotency-Key, If-Match
                                       {"results":["<id hasil>"]}                             → 201, conflicts
```

## Riwayat dokumen

| Tanggal | Perubahan |
|---|---|
| 2026-12-22 | Dibuat pada M3. Hasil uji dan nomor keputusan belum diisi. |
| 2026-12-22 | Hasil uji (RUN-20261222-05) dan nomor keputusan diisi saat M3 ditutup. |
