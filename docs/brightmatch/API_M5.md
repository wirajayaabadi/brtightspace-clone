# API v1 • operasi yang ditambahkan pada M5

Terakhir diperbarui: 23 Desember 2026 • Kontrak acuan: `Brightspace_Paket_3_OpenAPI.yaml` versi 0.9.0 • Bukti: RUN-20261223-07

Hasil uji: `npm run test:api` 28 test, 28 lulus. 80 operasi tercakup dan schema jawabannya divalidasi terhadap OpenAPI 0.9.0. 21 contract check M5 lulus (CT-067 sampai CT-079, CT-083 sampai CT-088, CT-090 dan CT-091).

Dokumen ini melanjutkan `API_M1.md` sampai `API_M4.md`. Aturan umum pada bagian 1 `API_M1.md` (sesi cookie, CSRF, `Idempotency-Key`, schema Error, `X-Request-Id`) berlaku tanpa perubahan. Berkas OpenAPI 0.9.0 tidak diubah. Operasi di luar kontrak (bagian 2) dan isi permintaan yang lebih rinci ditulis sebagai adendum pada `Brightspace_Paket_3_OpenAPI_M5_addendum.yaml`.

Dari 96 operasi kontrak, 80 tersedia: 16 dari M1, 12 dari M2, 13 dari M3, 18 dari M4 dan 21 dari M5. 16 lainnya menjawab 404 sampai M6 dikerjakan, termasuk `POST /contracts/{id}/openings` (CT-089) dan `POST /contracts/{id}/economic-events` (CT-092).

## 1. Operasi

Role: O NFR Officer, M NFR Manager, D Dealer Owner, T Corporate Tenant. Admin tidak memiliki hak bisnis: ia menerima 403 pada pembuatan dan 404 pada objek milik pihak lain.

Setiap handler memetakan permintaan ke use case pada `src/modules/pipeline`. Otorisasi, kunci baris dan transaksi berada di use case dan diperiksa pada setiap permintaan. Pihak di luar lingkup sebuah objek menerima 404, sehingga keberadaan objek itu tidak terungkap. Mandat dealer selalu dibaca ulang oleh server di dalam transaksi dan tidak pernah diambil dari isi permintaan.

Waktu. Tenggat putaran, masa berlaku penawaran dan akhir penahanan dibandingkan dengan jam server database. Jam peramban tidak dipakai.

`If-Match`. Pada operasi yang mewajibkannya, header memuat `row_version` objek yang disebut pada kolom catatan. Versi yang sudah lewat menjawab 412 tanpa perubahan data.

### 1.1 Direct Negotiation

| Operasi | Role | Sukses | Header wajib | Catatan perilaku | Contract check |
|---|---|---|---|---|---|
| `POST /offers` | O, M, D bermandat, T (PIC) | 201 `{offer, offerVersion}` | CSRF, Idempotency-Key | Tiga bentuk, dibedakan oleh isi permintaan. Tanpa `parent` dan `round`: penawaran awal atas `opportunity` yang berstatus `negotiating`, dengan `rent` (satu unit) atau `units[]` (satu nilai per unit), `period` berbentuk `YYYY-MM-DD/YYYY-MM-DD`, dan `paymentSchedule`. Dengan `parent`: revisi (pihak yang sama) atau counter offer (pihak lain) atas versi itu; syarat yang tidak dikirim terbawa dari versi yang dijawab. Dengan `round`: bid tertutup, lihat 1.2. Satu peluang hanya memiliki satu penawaran langsung yang berjalan. Versi yang dibuat suatu pihak sekaligus menjadi persetujuan pihak itu. | CT-073 |
| `POST /offers/{id}/revisions` | O, M, D bermandat, T (PIC) | 201 `{offerVersion}` | CSRF, Idempotency-Key, If-Match (penawaran) | Versi baru menggantikan versi berlaku. Versi lama tetap tersimpan sebagai `superseded` dan tidak lagi dapat disetujui. Persetujuan atas versi lama tidak terbawa. Untuk bid, operasi ini mengganti nilai tertutup sebelum tenggat dan hanya dapat dipanggil organisasi pemilik bid. | CT-074 |
| `POST /offer-versions/{id}/approvals` | D bermandat, T (PIC) | 200 `{state}` | CSRF, Idempotency-Key, If-Match (penawaran) | `decision`: `accept` atau `reject` (wajib beralasan). Hanya versi yang sedang berlaku dan belum kedaluwarsa yang dapat disetujui: versi yang sudah digantikan menjawab 409 `offer_version_stale`, versi yang lewat masa berlakunya 409 `offer_expired`. Penawaran disepakati bila PIC tenant dan dealer pemegang mandat setiap SPBU pada peluang menyetujui versi yang sama; saat itu peluang menjadi `selected`. Untuk bid terpilih, lihat 1.2. | CT-077 |
| `POST /offer-versions/{id}/withdraw` | pembuat versi; setelah sepakat: salah satu pihak | 200 `{state}` | CSRF, Idempotency-Key, If-Match (penawaran) | Menarik penawaran yang versi berlakunya disebut, dengan alasan. Setelah kesepakatan, penarikan melepas reservasi dan mengembalikan peluang ke `negotiating`. Ditolak 409 bila kontraknya sudah ditandatangani. Untuk bid, lihat 1.2. | CT-075 |

### 1.2 Invitation-Based Bidding

Hanya bidding undangan dengan bid tertutup. Yang dikompetisikan hanya tarif sewa per tahun. Open Bidding tidak dibangun.

| Operasi | Role | Sukses | Header wajib | Catatan perilaku | Contract check |
|---|---|---|---|---|---|
| `POST /rounds` | D bermandat; O, M bila mandat SPBU tercatat | 201 `{round, state}` | CSRF, Idempotency-Key | Putaran dibuat sebagai `draft`. `units` (satu SPBU), `start`, `end`, `deadline`, dan `terms` berupa objek: `title`, `paymentSchedule`, `selectionCriteria`, serta `deposit`, `includedServices`, `conditions`, `minAnnualRent`, `tieBreak`, `bidValidDays` yang opsional. SPBU diturunkan dari unit pertama. Tenggat di masa lalu 422. | CT-068 |
| `GET /rounds/{id}` | penyelenggara, O, M, T yang diundang (setelah dibuka) | 200 `{state, deadline, terms}` | — | `terms` memuat id putaran itu sendiri karena ketentuan disimpan bersama putaran. Tenant tanpa undangan, dealer lain dan admin 404. | CT-067 |
| `POST /rounds/{id}/invitations` | penyelenggara | 201 `{invitation}` | CSRF, Idempotency-Key, If-Match (putaran) | Mengundang organisasi tenant terverifikasi lewat peluangnya atas objek yang sama (unit dan periode sama, unit sudah dikonfirmasi dealer, tidak sedang bernegosiasi langsung atau mengikuti putaran lain). `tenant`, bila dikirim, harus organisasi pemilik peluang itu. | CT-069 |
| `POST /rounds/{id}/open` | penyelenggara | 200 `{state}` | CSRF, Idempotency-Key, If-Match (putaran) | Paling sedikit dua peserta yang masih memenuhi syarat, dan tenggat menyisakan waktu minimum dari parameter transaksi (demo: 24 jam). Sejak dibuka ketentuan tidak dapat diubah dan peserta diberi tahu. | CT-070 |
| `POST /offers` dengan `round` | T (PIC) yang diundang | 201 `{offer, offerVersion}` | CSRF, Idempotency-Key | Bid tertutup. Diterima hanya bila waktu terima menurut jam server sebelum tenggat: bid tepat pada tenggat atau sesudahnya 409 `bid_late` dan dicatat pada `bid_refusal` tanpa nilainya. Tenant tanpa undangan 403 `not_invited`, juga dicatat. Bid di bawah sewa minimum 422. Bid yang sama dikirim ulang tidak membuat versi baru. | CT-073 |
| `GET /rounds/{id}/offers` | penyelenggara, O, M setelah tenggat; T hanya bid sendiri | 200 `{items[]}` | — | Sebelum tenggat penyelenggara dan NFR menerima 409 `round_state` (tertutup); mereka hanya mengetahui jumlah bid. Putaran yang dibatalkan tetap tertutup selamanya. Tenant yang diundang menerima versi bid organisasinya saja dan tidak pernah nama atau nilai peserta lain. `state` per baris: `recommended`, `valid` atau `not_valid` bagi penyelenggara. | CT-072 |
| `POST /offer-versions/{id}/award` | D pemegang mandat SPBU | 201 `{award, state}` | CSRF, Idempotency-Key, If-Match (putaran) | Penetapan pemenang setelah evaluasi, wajib beralasan. Menyimpan versi bid, peringkat, apakah sesuai rekomendasi, pelaku dan mandat yang berlaku saat itu. `mandate`, bila dikirim, harus sama dengan mandat yang berlaku (403 `mandate_invalid`). Ditolak 409 `award_state` bila hanya ada satu bid sah, seri belum diselesaikan, atau bid tidak sah. Penetapan baru mengikat setelah pemenang menerimanya. | CT-076 |
| `POST /offer-versions/{id}/approvals` atas bid terpilih | T (PIC) pemenang | 200 `{state}` | CSRF, Idempotency-Key, If-Match | `accept`: bid menjadi kesepakatan pada peluang pemenang (`selected`), peserta lain diberi tahu. `reject`: pemenang mengundurkan diri dengan alasan. Penerimaan atas versi yang bukan versi terpilih 409 `offer_version_stale`. | CT-077 |
| `POST /offer-versions/{id}/withdraw` atas bid | T (PIC) pemilik bid; D pemegang mandat untuk penetapan | 200 `{state}` | CSRF, Idempotency-Key, If-Match | Sebelum tenggat: tenant menarik bidnya. Setelah penetapan: pemenang mengundurkan diri atau pemegang mandat membatalkan penetapan. Reservasi yang ada dilepas. Tidak ada peserta lain yang otomatis naik: putaran kembali ke tahap evaluasi untuk diputuskan orang. | CT-075 |
| `POST /rounds/{id}/close` | penyelenggara | 200 `{state}` | CSRF, Idempotency-Key, If-Match (putaran) | Pembatalan putaran dengan alasan. Putaran menutup sendiri pada tenggatnya; tidak ada cara menutup lebih awal lalu membaca bid. Ditolak bila penetapan sudah diterima pemenang. | CT-071 |

### 1.3 Reservasi

| Operasi | Role | Sukses | Header wajib | Catatan perilaku | Contract check |
|---|---|---|---|---|---|
| `POST /reservations` | O, M, D bermandat, T (PIC) | 201 `{reservation, expires}` | CSRF, Idempotency-Key | `versionId` adalah versi penawaran yang disepakati; server mencari peluangnya (404 bila bukan versi yang disepakati). Seluruh unit peluang ditahan bersama dalam satu transaksi atau tidak sama sekali. Lama penahanan dibaca dari parameter `transaction` yang berlaku (demo: 72 jam) dan rujukan parameternya disimpan. Ruang yang sudah dialokasikan untuk periode yang beririsan 409 `allocation_conflict`. Satu peluang hanya memiliki satu penahanan hidup: permintaan kedua mengembalikan penahanan yang sama. | CT-078 |
| `POST /reservations/{id}/release` | O, M, D bermandat, T (PIC) | 200 `{state}` | CSRF, Idempotency-Key, If-Match (reservasi) | Melepas penahanan dengan alasan. Ruang kembali tersedia; kesepakatan tidak berubah dan peluang kembali `selected`. Penahanan yang lewat waktunya dianggap berakhir saat dibaca dan oleh pemeriksaan berkala. | CT-079 |

### 1.4 Kontrak

| Operasi | Role | Sukses | Header wajib | Catatan perilaku | Contract check |
|---|---|---|---|---|---|
| `GET /templates` | O, M | 200 `{items[]}` | — | Templat yang sedang terbit: `id`, `name`, `version`. | CT-083 |
| `POST /contracts` | O, M | 201 `{contract, state}` | CSRF, Idempotency-Key | `reservation`, `template` (id templat terbit) dan `effective` yang harus sama dengan awal periode yang disepakati. Syarat komersial disalin dari versi yang disepakati dan tidak dapat diubah. Naskah PDF dibuat dari templat sebagai dokumen versi 1. | CT-085 |
| `GET /contracts/{id}` | para pihak: O, M, T organisasi itu, D pemegang mandat | 200 `{id, state, effective, documents[]}` | — | Pihak luar 404. | CT-084 |
| `POST /contracts/{id}/documents` | O, M | 201 `{document, version}` | CSRF, Idempotency-Key, If-Match (kontrak) | `kind: draft` dengan `file` (PDF yang sudah diunggah lewat `/files`) atau `clauses`: versi dokumen baru; persetujuan versi lama tidak dihitung dan kontrak kembali ditinjau. `kind: signed` dengan `file`, `document` (versi yang disetujui) dan `signedOn`: mencatat tanda tangan. Dalam transaksi yang sama penahanan diubah di tempat menjadi alokasi kontrak dan peluang menjadi `won`. Bila alokasi tidak dapat dipastikan, tanda tangan tetap dicatat, tidak ada ruang yang dialokasikan, `allocation_state` menjadi `missing`, dan kasusnya dieskalasi. | CT-086 |
| `POST /contracts/{id}/approvals` | M (bukan penyusun versi), D pemegang mandat, T (PIC) | 200 `{state}` | CSRF, Idempotency-Key, If-Match (kontrak) | `document` adalah versi yang ditinjau. `accept` atau `reject` (mengembalikan dengan alasan). Tiga persetujuan atas versi yang sama membuat kontrak `approved`. Persetujuan atas versi yang bukan versi berlaku ditolak. | CT-087 |
| `POST /contracts/{id}/activate` | O, M | 200 `{state}` | CSRF, Idempotency-Key, If-Match (kontrak) | `evidence` harus menyebut salinan bertanda tangan (id dokumen atau id berkasnya). Syarat: kontrak `signed`, salinan bertanda tangan tercatat, baris alokasi pada ledger sah, dan tanggal efektif sudah tiba. Bila alokasi tidak sah 409 `allocation_missing`, aktivasi ditahan dan dieskalasi. | CT-088 |
| `POST /contracts/{id}/renewals` | O, M | 201 `{opportunity}` | CSRF, Idempotency-Key, If-Match (kontrak) | Kontrak baru dengan `predecessor`, untuk periode yang dimulai tepat pada akhir kontrak sebelumnya (`start` harus sama dengan akhir itu) sampai `end`. Sewa mengikuti kontrak sebelumnya kecuali `units[]` dikirim. Kontrak pertama dan riwayat tarifnya tidak diubah. Renewal melewati tinjauan, persetujuan dan tanda tangannya sendiri. | CT-090 |
| `POST /contracts/{id}/end` | M | 200 `{state}` | CSRF, Idempotency-Key, If-Match (kontrak) | `date` adalah hari pertama ruang tidak lagi terikat, `reason` wajib, `evidence` (id berkas PDF) opsional. Baris ledger dipendekkan sampai tanggal itu. Unit yang masih dilaporkan terisi tidak menjadi tersedia: tugas verifikasi dibuat. | CT-091 |

## 2. Operasi di luar kontrak

Empat operasi berikut tidak ada pada kontrak 0.9.0. Jawabannya tidak divalidasi terhadap OpenAPI.

| Operasi | Role | Kegunaan |
|---|---|---|
| `POST /rounds/{id}/evaluate` | penyelenggara, O, M | Mengurutkan bid sah putaran yang sudah ditutup dan mencatat rekomendasi: `winner`, `no_valid_bid`, `single_bid` atau `tie`. Rekomendasi tidak menetapkan siapa pun. |
| `GET /contracts` | para pihak | Daftar kontrak dalam lingkup pembaca. Saringan `state` dan `opportunity`. |
| `POST /contracts/{id}/submit` | O, M | Mengajukan dokumen berlaku untuk ditinjau tiga pihak. |
| `POST /contracts/{id}/cancel` | O, M | Membatalkan kontrak yang belum ditandatangani, dengan alasan. Reservasi dan kesepakatan tidak berubah. |

Tindakan berikut tersedia lewat halaman workspace dan belum memiliki operasi API: mengubah ketentuan putaran draf, menghapus undangan, menolak undangan, melanjutkan bid tunggal menjadi negosiasi langsung, membuka putaran tambahan, menutup putaran tanpa pemenang, menarik versi dokumen kontrak, mengalokasikan ulang ruang kontrak yang alokasinya `missing`, mencatat pembukaan outlet, menerbitkan templat, serta penilaian dan perbandingan penawaran (OPT-03).

## 3. Penyimpangan dari kontrak

Nomor melanjutkan `API_M4.md`. Semua butir di bawah adalah asumsi kerja yang menunggu review (DEC-407 sampai DEC-417).

| No | Operasi | Kontrak | Yang dibangun | Alasan |
|---|---|---|---|---|
| 37 | `POST /rounds`, `GET /rounds/{id}` | `terms` sebagai rujukan | `terms` diterima sebagai objek ketentuan. Pada jawaban `GET`, `terms` berisi id putaran | Kontrak tidak memiliki sumber daya ketentuan tersendiri. Ketentuan disimpan bersama putaran dan tidak berubah setelah dibuka. |
| 38 | `POST /rounds/{id}/close` | Menutup putaran | Pembatalan dengan alasan. Putaran menutup sendiri pada tenggat menurut jam server | Menutup lebih awal lalu membaca bid akan merugikan peserta yang masih berhak mengirim. |
| 39 | `GET /rounds/{id}/offers` | Role O, M, D | 409 `round_state` sebelum tenggat dan setelah pembatalan. Tenant yang diundang menerima bidnya sendiri | Bid tertutup (DEC-408). |
| 40 | `POST /offers` | `opportunity`, `rent`, `period` | `paymentSchedule` wajib pada penawaran awal. `units[]` menggantikan `rent` untuk peluang dengan beberapa unit. `parent` dan `round` membedakan counter offer dan bid | Tidak ada nilai yang diandaikan untuk syarat pembayaran. `rent` tunggal tidak dapat mewakili beberapa unit. |
| 41 | `POST /offer-versions/{id}/award` | Role M, D. `mandate` wajib | Manager selalu 403 karena tidak memegang mandat. `mandate` opsional dan hanya dicocokkan; mandat dibaca server | Aturan bisnis 5 dan 24: persetujuan NFR saja tidak mengikat ruang. Mandat dari isi permintaan tidak dipercaya. |
| 42 | `POST /offer-versions/{id}/approvals` | Role M, D, T | Manager 403 pada negosiasi langsung. Untuk bid terpilih operasi ini adalah penerimaan atau pengunduran diri pemenang | NFR memfasilitasi dan tidak memutuskan sewa. |
| 43 | `POST /offer-versions/{id}/withdraw`, `POST /offer-versions/{id}/approvals` atas bid | `If-Match` dibandingkan | Header diwajibkan tetapi tidak dibandingkan untuk bid | Pengaman bid adalah jam server, kunci baris putaran dan pemeriksaan versi terpilih di dalam transaksi (TD-83). |
| 44 | `POST /reservations` | Role O, M, D | PIC tenant juga dapat menahan ruang atas kesepakatannya sendiri | Kesepakatan dibuat dua pihak; keduanya berkepentingan menahan ruang. |
| 45 | `POST /contracts`, `POST /contracts/{id}/documents`, `POST /contracts/{id}/activate`, `POST /contracts/{id}/renewals`, `GET /templates` | Role mencakup D dan T | Hanya O dan M. Dealer dan tenant 403 | Administrasi kontrak dipegang NFR. Dealer dan tenant menyetujui lewat `approvals`. |
| 46 | `POST /contracts/{id}/end` | Role M, D | Hanya Manager | Pengakhiran lebih awal adalah keputusan Manager (DEC-414). |
| 47 | `POST /contracts` | `effective` bebas | `effective` harus sama dengan awal periode yang disepakati. `template` harus templat terbit | Syarat kontrak tidak boleh berbeda dari kesepakatan. |
| 48 | `POST /contracts/{id}/documents` | `file`, `kind` | `kind: signed` juga mewajibkan `document` dan `signedOn`. `kind: draft` menerima `clauses` tanpa `file` | Tanda tangan harus menunjuk versi yang disetujui. |
| 49 | `POST /contracts/{id}/renewals` | `start`, `end` | `start` harus sama dengan akhir kontrak sebelumnya. Jawaban `opportunity` adalah peluang yang sama | Periode bersebelahan tanpa celah dan tanpa irisan. Renewal tidak membuat peluang baru. |
| 50 | `POST /contracts/{id}/approvals`, `POST /offer-versions/{id}/approvals` | `decision` | `accept` atau `reject`; pada kontrak `reject` berarti mengembalikan untuk diperbaiki | Mengikuti enum kontrak. |
| 51 | `POST /contracts/{id}/openings`, `POST /contracts/{id}/economic-events` | Tersedia | 404 | Pembukaan outlet dicatat lewat workspace. Realisasi pendapatan adalah lingkup M6. |

## 4. Cara menguji

```
npm run test:api        # build produksi di port 3223, database brightspace_test, lalu tests/api/api.test.mjs
```

Empat uji M5 pada `tests/api/api.test.mjs`: negosiasi langsung (CT-073 sampai CT-075, CT-077), reservasi (CT-078, CT-079), bidding dengan dua organisasi tenant berbeda dan satu tenant yang tidak diundang (CT-067 sampai CT-072, CT-076), dan kontrak dari draf sampai pengakhiran (CT-083 sampai CT-088, CT-090, CT-091). Setiap uji memuat jalur tanpa sesi (401), role atau organisasi lain (403 atau 404), masukan tidak valid (422), versi lama (412) dan pengulangan dengan `Idempotency-Key`.

Contoh alur dengan akun sintetis (password ada di `var/akun-sintetis.txt`, jangan ditempel ke dokumen):

```
POST /api/v1/offers                         (sesi dealer bermandat) X-CSRF-Token, Idempotency-Key
                                            {"opportunity":"<id>","rent":60000000,"period":"2027-01-01/2029-01-01","paymentSchedule":"annual_upfront"}  → 201
POST /api/v1/offers                         (sesi PIC tenant) {"opportunity":"<id>","parent":"<versi 1>","rent":54000000}   → 201, versi 2
POST /api/v1/offer-versions/<versi 1>/approvals   {"decision":"accept"}                              → 409 offer_version_stale
POST /api/v1/offer-versions/<versi 2>/approvals   (sesi dealer) If-Match: "<versi penawaran>" {"decision":"accept"}  → 200, peluang selected
POST /api/v1/reservations                   {"versionId":"<versi 2>"}                                → 201, expires
POST /api/v1/contracts                      (sesi Officer) {"reservation":"<id>","template":"<id>","effective":"2027-01-01"}  → 201, draft
POST /api/v1/contracts/<id>/submit                                                                   → 200, in_review
POST /api/v1/contracts/<id>/approvals       (tenant, dealer, Manager) {"document":"<id>","decision":"accept"}  → 200, approved
POST /api/v1/contracts/<id>/documents       {"kind":"signed","file":"<id berkas>","document":"<id>","signedOn":"2026-12-23"}  → 201, peluang won
POST /api/v1/contracts/<id>/activate        {"evidence":"<id dokumen bertanda tangan>"}              → 200 setelah tanggal efektif tiba
```

## Riwayat dokumen

| Tanggal | Perubahan |
|---|---|
| 2026-12-23 | Dibuat pada M5. |
| 2026-12-23 | Adendum OpenAPI M5 dirujuk. Kode `mandate_invalid` dikoreksi menjadi 403 sesuai kode. |
