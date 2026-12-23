# Implementation Plan • Brightspace / BrightMatch

Terakhir diperbarui: 22 Desember 2026 (setelah M1) • Status: M0 dan M1 selesai, M2 menunggu instruksi

Rencana ini menurunkan Paket 1 sampai 4 ke urutan kerja yang bisa diuji per bagian. Isinya mengikuti RTM (`Brightspace_Paket_4_RTM.csv`). Yang ditambahkan di sini adalah pembagian tiap milestone menjadi vertical slice, penyesuaian terhadap kondisi repository, dan pemetaan business rule.

## 1. Prinsip kerja

1. Satu milestone dikerjakan setelah ada instruksi. Di dalam milestone, satu slice selesai dan teruji sebelum slice berikutnya dimulai.
2. Sebuah slice mencakup data, aturan domain, otorisasi, UI dan test untuk satu kemampuan yang bisa didemokan. Slice tidak dinyatakan selesai jika hanya tampilannya yang ada.
3. Urutan sumber kebenaran: instruksi terbaru pengguna, keputusan bisnis terkonfirmasi, Decision Log yang disetujui, Paket 1, Paket 2, Paket 3, Paket 4, lalu implementasi existing.
4. Parameter berstatus usulan (ambang, bobot, durasi hold, tenggat) tidak ditanam sebagai konstanta. Parameter disimpan sebagai konfigurasi berversi dan diberi label demo.
5. Fungsi marketplace existing dipertahankan. Setiap slice diakhiri regresi atas suite yang sudah ada.
6. Sebelum menulis kode Next.js, baca panduan terpasang di `node_modules/next/dist/docs/` sesuai AGENTS.md. Yang relevan: `app/guides/authentication.md`, `authentication-with-cache-components.md`, `data-security.md`, `internationalization.md`, `background-jobs.md`, `environment-variables.md`, `forms.md` dan folder `testing`.

## 2. Arsitektur sasaran (Technical Assumption)

Seluruh bagian ini berasal dari Paket 3 (DEC-312 sampai DEC-318, masih usulan) kecuali disebut lain. Arah modular monolith sudah menjadi instruksi pengguna (DEC-325).

| Lapisan | Rancangan | Catatan terhadap repository |
|---|---|---|
| Navigasi | `src/app` tetap menjadi lapisan route. Server Actions dan Route Handlers memanggil use case yang sama. | Grup `(situs)` dan `/map/lahan` dipertahankan. Workspace tumbuh di bawah `/dashboard`. |
| Domain | `src/modules/<domain>` berisi aturan, use case dan adapter. Delapan domain: platform, inventory, partner, intelligence, strategy, pipeline, transaction, monitoring. | Folder baru. `src/lib` existing tetap dipakai halaman lama sampai dipindah bertahap. |
| Shared | Konsep lintas modul: actor, period, money, error, policy. | Baru. |
| Data | PostgreSQL. PostGIS untuk analisis spasial. Migrasi berversi. | PostgreSQL 17 pada cluster proyek sejak M1 (DEC-338), 11 migrasi setelah M3. PostGIS belum terpasang: M3 memakai indeks GiST bawaan dan geodesi di aplikasi (DEC-372). |
| Worker | Proses kedua dari repository yang sama, mengambil job dengan lease. | Belum ada. Impor dan matching berjalan di dalam permintaan atau dari baris perintah (DEC-381, TD-51). Direncanakan pada M5. Tidak dibangun pada M5: pemeriksaan berkala transaksi berjalan lewat `npm run db:expiries` dan saat data dibaca (TD-45, kini bertarget M6). Tidak dibangun pada M6: matching terukur 0,55 detik pada p95 (NFR-02) dan pengingat kontrak memakai perintah yang sama; penjadwal menjadi prasyarat lingkungan pilot (TD-45, TD-51). |
| File | Penyimpanan privat dengan pemeriksaan hak per permintaan. | Belum ada. Dibutuhkan mulai M4. |
| API | `/api/v1` sesuai OpenAPI v0.9.0, 96 operasi. | 16 operasi tersedia sejak M1 (`API_M1.md`). Sisanya dibangun per slice bersama contract check terkait. |

Penamaan: kode baru memakai English (DEC-327). Teks UI tersedia dalam Indonesia dan English.

## 3. Business rule yang wajib dijaga

Ke-24 rule berasal dari instruksi pengguna 22 Desember 2026 dan berstatus Confirmed (DEC-324). Kolom terakhir menunjukkan tempat rule diuji pertama kali.

| No. | Rule | Requirement dan BR | Milestone |
|---|---|---|---|
| 1 | Satu akun satu business role | ORG-01, BR-007 | M1 |
| 2 | Corporate tenant memakai satu PIC resmi | ORG-01, ORG-02, BR-008, G01 | M1 |
| 3 | Satu perusahaan dapat mengelola beberapa brand | PRT-02, BR-024 | M2 |
| 4 | Tiap brand dapat memiliki beberapa business format | PRT-02, PRT-04, BR-026 | M2 |
| 5 | Dealer hanya mengelola SPBU sesuai mandat | ORG-03, BR-009, UAT U10, G02 | M1 |
| 6 | Ownership tidak otomatis memberi kewenangan | DGV-03, BR-030, DEC-314 | M1, M2 |
| 7 | Inference nomor SPBU tidak memberi hak transaksi | DGV-03, BR-030 | M2 |
| 8 | Matching memakai explicit requirements | MAT-02, BR-045, DEC-303 | M3 |
| 9 | Matching memakai category-based weight | MAT-03, BR-046, DEC-302 | M3 |
| 10 | Portfolio Optimization memakai AHP | OPT-05, BR-058 | M3 |
| 11 | Matching Score dan Portfolio Optimization Score terpisah | OPT-04, Paket 2 bagian 09 | M3 |
| 12 | Minimum electricity bukan mandatory screening awal | MAT-06, BR-049 | M3 |
| 13 | Data kosong tidak otomatis nol | DGV-03, DGV-04, MKT-04, GEO-03, BI-05 | M2 sampai M6 |
| 14 | Verification memakai Verified dan Unverified | DGV-03 | M2 |
| 15 | Financial input tenant privat | FIN-03, BR-069 | M4 |
| 16 | NFR hanya mengakses hasil yang diizinkan | FIN-03, FIN-04, BR-069, BR-070 | M4 |
| 17 | Bidding MVP berfokus pada rental rate | NEG-02, NEG-05 | M5 |
| 18 | Direct Negotiation dan Invitation-Based Bidding sebagai mekanisme MVP | NEG-01, NEG-02 | M5 |
| 19 | Management fee mengikuti kesepakatan bisnis | NEG-05, BR-080 | M5 |
| 20 | Nilai simulasi dibedakan dari nilai aktual | DGV-04, OPT-04, BR-057, BI-03 | M2, M3, M6 |
| 21 | Revenue dealer dan kontribusi Pertamina dipisahkan | OPT-02, BR-055, BI-03, BR-087 | M4, M6 |
| 22 | Historical tenant profile tidak dipakai untuk preferensi matching | MAT-02, DEC-303 | M3 |
| 23 | Commercial Opportunity harus lewat tindakan stakeholder yang memenuhi kriteria | OPP-01, BR-064, MAT-10, BR-053 | M4 |
| 24 | Persetujuan NFR tidak menggantikan kewenangan komersial pihak yang berhak | Matriks izin Paket 2 bagian 02, NEG-04, ADM-01 | M1, M5 |

Catatan migrasi untuk rule 5 sampai 7: akun `spbu` existing terikat ke SPBU lewat `spbuId`. Ikatan ini tidak boleh berubah menjadi mandat saat akun dipindahkan. Mandat hanya terbit lewat claim yang direview.

## 4. Vertical slice per milestone

ID fitur mengacu ke RTM. Tanda (S) berarti Should. Gap yang disebut harus ditutup sebelum story terkait berstatus Ready.

### M0 • Existing system assessment dan persiapan (selesai 22 Desember 2026)

Lingkup M0 mengikuti instruksi pengguna 22 Desember 2026 (DEC-336): assessment dan persiapan tanpa perubahan source, business logic atau data. Pekerjaan penyiapan yang semula direncanakan di M0 (version control, database, kerangka test) dipindahkan ke slice M1-0.

| Tugas | Hasil | Dokumen |
|---|---|---|
| 1 • Repository assessment | Selesai | EXISTING_SYSTEM_ASSESSMENT.md |
| 2 • Existing feature inventory | Selesai, 13 fitur | FEATURE_INVENTORY.md |
| 3 • Data assessment | Selesai, 8 sumber | DATA_ASSESSMENT.md |
| 4 • Baseline quality | Selesai: type check, 10 unit test, build, 75 pemeriksaan browser lulus | EVIDENCE.md RUN-20261222-02 |
| 5 • Gap analysis | Selesai, G19 sampai G21 ditambahkan | EXISTING_SYSTEM_ASSESSMENT.md bagian 9 sampai 11, GAPS.csv |
| 6 • Development preparation | Selesai | Bagian 10 dokumen ini |

### M1 • Akses, akun, organisasi, kewenangan (selesai dengan catatan 22 Desember 2026)

Seluruh slice M1-0 sampai M1-7 selesai dan teruji (RUN-20261222-03). Empat AC lulus sebagian menunggu operasi M3 sampai M5. Rancangan G01, G02, kebijakan password dan isi profil menunggu pengesahan pengguna. Laporan di `milestones/M1.md` bagian 8.

| Slice | Fitur | Gap | Bergantung pada |
|---|---|---|---|
| M1-0 Fondasi teknis: version control, konfigurasi environment, database dan migrasi, kerangka integration dan contract test, perbaikan harness browser | tidak ada (enabler) | G11, G18 | DEC-330, izin `git init` |
| M1-1 Penyimpanan akun dan sesi di database, audit minimum | ORG-01, sebagian AUTH-02 | — | M1-0 |
| M1-2 Lima role, policy terpusat, shell workspace per role, admin tanpa hak bisnis | ORG-01, ADM-01 | — | M1-1 |
| M1-3 Registrasi dealer dan tenant, verifikasi email, invitation akun internal, onboarding dan profil dasar | AUTH-01, AUTH-02, ORG-05 | G09, G14 | M1-2 |
| M1-4 Recovery, reset sekali pakai, logout, penonaktifan | AUTH-03 | G14 | M1-3 |
| M1-5 Organisasi, keanggotaan, PIC tunggal, transfer PIC | ORG-01, ORG-02, ADM-02 | G01 | M1-3 |
| M1-6 Claim perusahaan dan SPBU, review, penerbitan mandat | ORG-03, ORG-04 | G02 | M1-5 |
| M1-7 Bahasa Indonesia dan English, return path setelah login | CORE-01, CORE-02 | G16 | M1-2 |

### M2 • Katalog, alokasi, rekonsiliasi, brief (selesai dengan catatan 22 Desember 2026)

Dijalankan sebagai "Commercial Master Data & Data Governance" sesuai instruksi pengguna (DEC-352). Ketujuh slice selesai. DGV-04 sebagian (DEC-369). Lima operasi API tertahan layanan file (TD-42). Hasil dan bukti di `milestones/M2.md` bagian 8 dan `RELEASE_0_REVIEW.md`. Tabel di bawah adalah rencana awal dan dipertahankan.

| Slice | Fitur | Gap | Bergantung pada |
|---|---|---|---|
| M2-1 Impor potret data sebagai source batch, crosswalk, karantina, adapter baca untuk halaman existing | DGV-01, DGV-02, DGV-05, MKT-01, MKT-02, MKT-03 | G17 | M1 |
| M2-2 Area, sel, unit, tarif, availability, label status dan tarif | AST-01, AST-03, AST-04, MKT-04, MKT-05 | — | M2-1, ORG-03 |
| M2-3 Ledger alokasi sel fisik dan uji konflik dengan fixture persetujuan | prasyarat AST-06 (Paket 4 bagian 03) | — | M2-2 |
| M2-4 Antrean koreksi, Verified dan Unverified, riwayat perubahan, penanda stale | AST-02, DGV-03, DGV-04, DGV-06 (S) | G02 | M2-2 |
| M2-5 Prospek, brand, format, review partner strategis | PRT-01, PRT-02, PRT-03 | — | ORG-04 |
| M2-6 Brief berversi per format: draft, konfirmasi, pencabutan | PRT-04, PRT-05 | G03 | M2-5 |
| M2-7 Pemeriksaan ulang akses saat berpindah layar | CORE-03 (S) | — | M2-4 |

### M3 • GIS, matching, prioritas partner, expansion plan (selesai dengan catatan 22 Desember 2026)

Dijalankan sebagai "Commercial Intelligence & Portfolio Optimization" sesuai instruksi pengguna (DEC-371). Kedelapan slice selesai. GEO-06 sebagian (DEC-387). PostGIS terblokir dan digantikan sementara (DEC-372). Portfolio Optimization hanya tingkat Strategic Partner. Hasil dan bukti di `milestones/M3.md` bagian 8.

| Slice | Fitur | Gap | Bergantung pada |
|---|---|---|---|
| M3-1 Workspace GIS: pilih beberapa SPBU, ringkasan, sinkron hitungan | GEO-01 | — | M2-1 |
| M3-2 Catchment: empat radius, pita jarak, coverage, populasi | GEO-02, GEO-03 | G12 | M3-1 |
| M3-3 Best Use: benchmark legacy terpisah, demand–supply matrix, gate brief | GEO-04, GEO-07, GEO-08, GEO-10 (S) | G12 | M3-2 |
| M3-4 Kompetitor, outlet sendiri, overlap | GEO-05, GEO-06 (S) | G08 | M3-2 |
| M3-5 Weight set dan rubric berversi | MAT-03, ADM-03 | — | M2-6 |
| M3-6 Matching: screening, status, reason code, ranking, what-if, penggabungan run identik, job | MAT-01, MAT-02, MAT-04, MAT-05, MAT-06, MAT-07, MAT-08 (S) | G03 | M3-2, M3-5 |
| M3-7 Assessment AHP tingkat partner, kuadran, sensitivitas | OPT-01, OPT-04, OPT-05, OPT-06, OPT-07 | — | M3-6 |
| M3-8 Expansion plan dan kandidat saling eksklusif | EXP-01, EXP-02, EXP-03 (S) | — | M3-6, M2-3 |

### M4 • Pipeline, simulasi, proposal, inbox

| Slice | Fitur | Gap | Bergantung pada |
|---|---|---|---|
| M4-1 Shortlist terpisah dari promosi, opportunity, deduplikasi, transisi | MAT-10, OPP-01, OPP-02, OPP-03 | — | M3-8 |
| M4-2 Assessment tingkat opportunity | OPT-02 | — | M4-1, M3-7 |
| M4-3 Simulasi finansial privat, metrik, consent dan pencabutan | FIN-01, FIN-02, FIN-03, FIN-04 | G04, G08 | M2-6 |
| M4-4 Proposal: susun, pratinjau penerima, kirim, respons per lokasi, penanda perubahan | PRP-01, PRP-02, MAT-09, PRP-03 (S), GEO-09 (S), ADM-04 (S) | G03, G08 | M4-1 |
| M4-5 Inbox: thread per opportunity, pesan terpisah dari persetujuan | MSG-01, MSG-02 | — | M4-1 |

### M5 • Transaksi dan kontrak

| Slice | Fitur | Gap | Bergantung pada |
|---|---|---|---|
| M5-1 Direct Negotiation: offer, versi, counter, approval | NEG-01, OPT-03 | G05 | M4-5 |
| M5-2 Invitation-Based Bidding: round, undangan, sealed bid, tenggat, award, mundur | NEG-02, NEG-03, NEG-04, NEG-05 | G02, G05 | M5-1 |
| M5-3 Reservasi dengan transaksi nyata dan uji serentak | AST-05, AST-06 | G06 | M2-3, M5-1 |
| M5-4 Kontrak: draft dari template, dokumen, persetujuan, aktivasi | CTR-01, CTR-02 | G06, G08 | M5-3 |
| M5-5 Renewal, akhir kontrak, konfirmasi pengosongan | CTR-03, CTR-04 (S) | G06 | M5-4 |

### M6 • Monitoring dan kesiapan rilis (selesai dengan catatan 23 Desember 2026)

Hasil: `milestones/M6.md` bagian 8, `RELEASE_2_REVIEW.md`, `TEST_REPORT.md`, `PERFORMANCE_REPORT.md`. Slice dikerjakan dalam urutan tabel ini. Instruksi M6 menambah dashboard per peran, pemantauan kontrak dan retensi, serta tinjauan Release 2 di atas enam baris RTM.

| Slice | Fitur | Gap | Bergantung pada |
|---|---|---|---|
| M6-1 Opening dan observasi outlet | BI-01, BI-05 | G07 | M5-4 |
| M6-2 Laporan portofolio dengan denominator dan pengecualian | BI-02, BI-06 (S) | G07 | M6-1 |
| M6-3 Economic event dan rekonsiliasi referensi pembayaran | BI-03 | G07 | M6-1 |
| M6-4 Atribusi dan laporan pipeline | BI-04 | G07 | M6-1 |
| M6-5 Hardening: NFR-01 sampai NFR-10, UAT U01 sampai U15, latihan pemulihan | lintas modul | — | seluruh M1 sampai M6 |

## 5. Acceptance criteria yang merujuk milestone belakang

Beberapa AC memakai operasi yang baru dibangun di milestone berikutnya. Usulan (DEC-332): verifikasi dua langkah. Pada milestone asal, AC diuji di tingkat policy atau unit dan story dicatat Partially Completed. Pada milestone yang menyediakan operasinya, AC diuji ulang end-to-end lalu ditutup.

| Fitur | Milestone asal | Operasi yang dirujuk | Tersedia di |
|---|---|---|---|
| ADM-01 | M1 | `POST /offer-versions/{id}/award` | M5 |
| ADM-02 | M1 | `GET /simulations/{id}/metrics` | M4 |
| ORG-04 | M1 | `GET /contracts/{id}` | M5 |
| ORG-05 | M1 | `POST /matching/runs`, `POST /simulations` | M3, M4 |
| AST-01, DGV-02 | M2 | `GET /reports/portfolio` | M6 |
| DGV-03 | M2 | `POST /rounds/{id}/open` | M5 |
| DGV-04, PRT-05 | M2 | `POST /matching/runs` dan hasilnya | M3 |
| PRT-02 | M2 | `GET /contracts/{id}` | M5 |
| PRT-04 | M2 | `POST /weight-sets` | M3 |

## 6. Strategi pengujian

Mengikuti Paket 4 bagian 04. Penyesuaian terhadap repository:

| Lapisan | Alat sekarang | Rencana |
|---|---|---|
| Unit | `node --test` dengan type stripping Node 24 | Dipertahankan. Modul domain murni tanpa impor alias agar bisa diuji langsung. Nilai pembanding dari Paket 4 bagian 05 (80,5 • 77,14 • 71,43 • 69,70 • NPV 11,91 • IRR 16,65%). |
| Integration | Belum ada | Database uji terpisah yang di-reset per berkas test. Fokus: constraint alokasi, rollback, impor ulang, PIC, grant, outbox. |
| Contract | Belum ada | Validasi request dan response terhadap `Brightspace_Paket_3_OpenAPI.yaml` per operasi yang dibangun. Hasil dicatat di API_CHECKS.csv. |
| E2E | Harness CDP `tests/peramban/` | Diperluas: sesi terpisah per aktor, reset fixture, jalur F01 sampai F05. Regresi marketplace existing tetap dijalankan. |
| Security dan privacy | Belum ada | Uji negatif lintas organisasi pada setiap slice yang menyentuh data privat. |
| Performance dan recovery | Belum ada | M6-5. Data sintetis setara 6.533 SPBU dan 33.979 unit. |
| UAT | Belum ada | U01 sampai U15 pada M6, dengan pemilik skenario. |

Status uji memakai nilai di EVIDENCE.md: Belum diuji, Lulus, Gagal, Terblokir. Test yang tidak bisa dijalankan dicatat Terblokir beserta penyebabnya.

## 7. Data dan fixture

- Potret hasil salin (14 November 2026) dipakai untuk halaman marketplace dan sebagai populasi nasional matching. Statusnya Unverified dan selalu berlabel sumber serta tanggal (usulan DEC-331).
- Semua objek BrightMatch (organisasi, brand, brief, mandat, offer, kontrak, fee) memakai fixture sintetis berlabel. SPBU fixture S1, S2 dan S3 adalah SPBU sintetis, terpisah dari potret.
- Master internal dan ekspor CSV tidak disalin ke repository ini.
- Email, nama orang dan dokumen fixture sintetis. Domain email `brightspace.test`.
- Kredensial dari `Archive.zip` tidak dipakai. Akun demo dibuat baru oleh skrip fixture.

## 8. Definition of Ready dan Done

Mengikuti Paket 4 bagian 09 (DEC-321, usulan). Ringkasnya, story Ready bila kebutuhan dan keputusan U terkait disepakati, ID dan aktor cocok, ada contoh sukses, penolakan dan nilai batas, serta fixture tersedia. Story Done bila build, type check, regresi, happy path dan kasus negatif lulus, akses langsung diperiksa, bukti dilampirkan dan RTM diperbarui.

Tambahan dari instruksi pengguna: setiap fitur memiliki validasi input, otorisasi server-side, loading state, empty state, error state, success state dan layout responsif.

## 9. Laporan akhir milestone

Setiap `milestones/Mx.md` ditutup dengan: Completed Requirements, Partially Completed Requirements, Pending Requirements, Test Results, Known Issues, Technical Decisions, Changed Files, Database Changes, Remaining Risks, Recommended Next Steps. RTM, EVIDENCE.md, CHANGELOG.md dan DEVELOPMENT_STATUS.md diperbarui bersamaan.

## 10. Persiapan pengembangan (hasil M0)

### 10.1 Development dependency map

Urutan teknis M1. Setiap baris bergantung pada baris di atasnya kecuali disebut lain.

| Urutan | Pekerjaan | Bergantung pada | Keputusan atau izin |
|---|---|---|---|
| 1 | Version control lokal, `.gitignore` untuk arsip dan data | — | Izin `git init` (G18, G15) |
| 2 | Konfigurasi lewat environment variable dengan validasi saat start | 1 | — |
| 3 | Database pengembangan dan uji, runner migrasi, perintah reset | 2 | DEC-330 |
| 4 | Kerangka integration test dengan database uji. Harness browser memakai instance dan database uji sendiri | 3 | — |
| 5 | Akun, sesi dan audit di database | 4 | — |
| 6 | Lima role, policy terpusat, shell workspace | 5 | DEC-328 |
| 7 | Katalog bahasa untuk workspace baru | 6 | DEC-335 |
| 8 | Registrasi, verifikasi, invitation, onboarding | 6 | DEC-329, DEC-333 |
| 9 | Recovery dan reset | 8 | — |
| 10 | Organisasi, PIC, transfer PIC | 8 | G01 |
| 11 | Referensi SPBU minimal (kode, nama, kota) dari potret untuk claim | 3 | DEC-331 |
| 12 | Claim, review, mandat | 10, 11 | G02 |

Dependency paket yang diusulkan (DEC-334). Tidak ada yang dipasang pada M0.

| Paket | Jenis | Guna | Mulai |
|---|---|---|---|
| `pg` dan `@types/pg` | runtime, dev | Driver PostgreSQL | M1-0 |
| Validator skema (kandidat `zod`) | runtime | Validasi input di batas masuk use case dan API | M1-1 |
| Parser YAML dan validator JSON Schema (kandidat `yaml`, `ajv`) | dev | Contract check terhadap OpenAPI | M1-0 |

Tidak diusulkan: ORM, pustaka i18n, pustaka autentikasi, test runner pihak ketiga. Layanan luar yang sudah menjadi dependency: PostgreSQL 17 lokal, Google Chrome untuk uji browser, tile OpenStreetMap, dan folder gambar `../out/gambar`.

### 10.2 Proposed folder structure

```text
src/
  app/                       route (existing)
    (situs)/                 marketplace dan dashboard (existing)
    (situs)/dashboard/       halaman workspace per role (baru)
    api/v1/                  Route Handler sesuai OpenAPI (baru)
    map/lahan/               peta jelajah (existing)
  components/                komponen existing, nama Indonesia dipertahankan
  components/workspace/      komponen workspace baru, nama English
  lib/                       helper existing, dipakai sampai modulnya dipindahkan
  modules/                   baru, satu folder per domain
    platform/                account, session, organization, membership, claim, mandate, admin
    inventory/  partner/  intelligence/  strategy/  pipeline/  transaction/  monitoring/
      domain/                aturan murni tanpa I/O, diuji unit
      application/           use case: validasi, policy, transaksi
      infrastructure/        repository SQL dan adapter
      index.ts               kontrak yang boleh dipakai modul lain
  shared/                    actor, policy, period, money, errors, audit, db, config, i18n
db/
  migrations/                0001_*.sql dan seterusnya, hanya maju
  seeds/                     fixture sintetis berlabel
scripts/                     db-migrate, db-reset, db-seed, dan skrip existing
tests/
  *.test.mjs                 unit test existing
  integration/  contract/    baru
  peramban/                  E2E existing
.env.example                 daftar variabel tanpa nilai
```

Aturan: `src/app` hanya memanggil `index.ts` modul. Modul tidak saling mengimpor isi `infrastructure`. `domain` tidak mengimpor Next.js maupun alias, supaya bisa diuji langsung oleh `node --test`.

### 10.3 Database migration strategy

1. Mesin: PostgreSQL 17 dengan dua database, `brightspace_dev` dan `brightspace_test`, serta role aplikasi berhak terbatas. Menunggu DEC-330.
2. Ekstensi dipasang saat dibutuhkan: `btree_gist` pada M2 (ledger alokasi), PostGIS pada M3.
3. Migrasi berupa berkas SQL bernomor, hanya maju, masing-masing dalam satu transaksi, dicatat di tabel `schema_migrations`. Migrasi destruktif memerlukan persetujuan.
4. Tabel dibuat per slice, bukan seluruh ERD sekaligus. M1: `account`, `session`, `auth_link`, `organization`, `membership`, `claim`, `mandate`, `station` (referensi minimal), `audit_event`, `outbox_event`.
5. Berkas `data/*.json` tidak pernah ditulis atau dihapus oleh migrasi. Impor bersifat menambah ke database dengan `source_batch` dan `source_row`.
6. Halaman marketplace tetap membaca JSON sampai adapter database lulus regresi pada M2. Perpindahan lewat flag `DATA_SOURCE`.
7. Akun, sesi dan password replika tidak dimigrasikan. Akun demo dibuat oleh seed.
8. Kontrol impor M2: jumlah baris sumber sama dengan tertaut ditambah duplikat ditambah karantina. Impor ulang tidak mengubah jumlah kanonis.

### 10.4 Authentication transition strategy

1. Pertahankan UX login, nama cookie, hash scrypt (`sandi.ts`) dan rancangan token sesi berbasis digest.
2. Buat modul `platform` dengan repository akun dan sesi di database. Penyimpanan JSON tetap tersedia lewat flag `ACCOUNT_STORE` selama satu slice sebagai jalur kembali, lalu dihapus setelah M1 diterima.
3. Sesi: tabel database, rotasi saat login, pencabutan saat logout, reset, penonaktifan dan transfer PIC. Rem percobaan login dipindah ke database.
4. Role menjadi `manager`, `officer`, `dealer`, `tenant`, `admin` (DEC-328). Guard `wajibPeran` digantikan policy `can(actor, action, object)` yang dipanggil Server Actions dan Route Handlers.
5. Registrasi, verifikasi, invitation dan reset memakai `auth_link` sekali pakai yang disimpan sebagai digest dengan masa berlaku. Link dikirim ke outbox lokal (DEC-333).
6. Kebijakan password menunggu DEC-329.
7. Server Actions tetap memakai pemeriksaan origin bawaan. API v1 memakai `X-CSRF-Token` sesuai kontrak.
8. Pustaka autentikasi pihak ketiga tidak diadopsi sekarang. Ditinjau ulang sebelum pilot bersama kebutuhan identitas korporat.
9. Aturan Cache Components tetap berlaku: pembacaan sesi di dalam `<Suspense>`, `io()` setelah `cookies()`, dan `loading.tsx` per halaman dashboard.

### 10.5 Synthetic test data strategy

- Dua batch terpisah: `brightspace-snapshot-2026-11-14` (potret, Unverified) dan `synthetic-fixture-v1` (fixture, berlabel).
- Fixture mengikuti Paket 4 bagian 05: S1, S2, S3, unit A, B, C, Brand Uji dengan Booth dan Café, akun M, O, D, T1, T2, A, dan satu penerus PIC. Rinciannya di milestones/M0.md bagian 4.
- ID fixture deterministik supaya test bisa merujuknya. Email di domain `brightspace.test`. Password dibuat saat seed dan ditulis ke berkas lokal yang tidak ikut git.
- Setiap baris fixture membawa penanda sintetis. UI menampilkan label "Data simulasi" pada objek fixture.
- Reset: satu perintah mengosongkan database uji, menjalankan migrasi dan seed. Setiap berkas integration test mulai dari keadaan itu.
- Waktu dapat disuntikkan pada use case yang bergantung tenggat (bid, hold, expiry) agar uji T−1, T dan T+1 detik dapat diulang.
- Tidak ada email nyata, nama orang nyata, dokumen nyata atau nilai kontrak nyata.

### 10.6 Regression testing baseline

Baseline RUN-20261222-02. Setiap slice ditutup dengan menjalankan ulang keempatnya. Jumlah lulus tidak boleh turun. Test hanya diubah bila perilakunya memang sengaja berubah, dan perubahan itu dicatat.

| Pemeriksaan | Perintah | Baseline |
|---|---|---|
| Type check | `npm run typecheck` | 0 error |
| Unit | `npm test` | 10 lulus, 0 gagal |
| Build | `npm run build` | berhasil, 14 route, 0 peringatan |
| E2E | `npm run uji-peramban` | 75 lulus, 0 gagal, tanpa error konsol |

Yang belum tercakup baseline: pembuatan akun yang berhasil, ganti password, penonaktifan akun, "Lokasi Saya", dan halaman Mitra selain lebar ponsel.

### 10.7 Environment variable inventory

| Variabel | Status | Guna | Rahasia |
|---|---|---|---|
| `NODE_ENV` | Ada | Flag Secure pada cookie | Tidak |
| `GAMBAR_DIR` | Ada | Folder gambar, bawaan `../out/gambar` | Tidak |
| `ASAL` | Ada (test) | Alamat target uji browser | Tidak |
| `DATABASE_URL` | Usulan M1-0 | Koneksi database pengembangan | Ya |
| `DATABASE_URL_TEST` | Usulan M1-0 | Koneksi database uji | Ya |
| `APP_BASE_URL` | Usulan M1 | Dasar link aktivasi dan reset | Tidak |
| `SESSION_TTL_HOURS` | Usulan M1 | Lama sesi, bawaan 12 | Tidak |
| `AUTH_LINK_TTL_MINUTES` | Usulan M1 | Masa berlaku link sekali pakai | Tidak |
| `ACCOUNT_STORE` | Usulan M1, sementara | `json` atau `db` selama transisi | Tidak |
| `MAIL_MODE` | Usulan M1 | `outbox` untuk pengembangan | Tidak |
| `DEFAULT_LOCALE` | Usulan M1 | `id` | Tidak |
| `DATA_SOURCE` | Usulan M2 | `json` atau `db` untuk marketplace | Tidak |
| `TILE_URL` | Usulan M3 | Penyedia tile peta | Tergantung penyedia |
| `FILE_STORAGE_DIR` | Usulan M4 | Folder file privat | Tidak |

Nilai disimpan di `.env.local` yang sudah dikecualikan `.gitignore`. `.env.example` memuat nama variabel tanpa nilai. Parameter bisnis (bobot, ambang kuadran, durasi hold) tidak disimpan di environment, melainkan sebagai konfigurasi berversi di database.

### 10.8 Rollback strategy

| Lapisan | Cara kembali | Syarat |
|---|---|---|
| Kode | Satu slice satu rangkaian commit. Kembali dengan revert. | Version control (G18). Tanpa ini rollback kode tidak tersedia. |
| Skema database | Migrasi hanya maju. Di pengembangan, kembali dengan reset, migrasi ulang dan seed. Sebelum migrasi pada lingkungan bersama, buat backup. | Database terpisah untuk dev dan test. |
| Penyimpanan akun | Flag `ACCOUNT_STORE=json` mengembalikan login ke berkas lama. | Berkas `data/akun.json` dan `data/sesi.json` tidak diubah oleh kode baru. |
| Sumber data marketplace | Flag `DATA_SOURCE=json`. | Berkas `data/*.json` tetap ada. |
| Data existing | Tidak ada jalur tulis ke `data/` dari kode baru. | Uji browser memakai instance dan database uji, bukan data pengembangan. |
| Dokumentasi | Status RTM dan milestone dikembalikan bersama kode. | — |

### 10.9 Implementation priority

1. Integritas dan akses lebih dulu (DEC-320): fondasi, akun, role, policy.
2. Workspace baru langsung dua bahasa agar tidak perlu dirombak ulang. Halaman existing diterjemahkan bertahap.
3. Fitur yang menunggu keputusan dikerjakan belakangan: registrasi (DEC-329), transfer PIC (G01), claim dan mandat (G02).
4. Fitur Should dikerjakan setelah seluruh Must pada milestone yang sama lulus.

### 10.10 Rekomendasi pekerjaan pertama pada M1

Slice M1-0 lalu M1-1. Keduanya tidak mengubah perilaku yang terlihat pengguna, sehingga penerimaannya adalah baseline regresi yang tetap lulus ditambah integration test baru untuk akun dan sesi.

Story RTM pertama yang dibawa ke Definition of Ready: CORE-01 (BR-001, AC-001, kembali ke hasil pencarian setelah login). Story ini berstatus K dan Must, tidak bergantung pada gap atau keputusan terbuka, dan kecil. Berikutnya bagian AUTH-03 yang sudah setengah ada (penonaktifan mengakhiri sesi), lalu ORG-01 dan ADM-01 pada slice M1-2.

## Riwayat dokumen

| Tanggal | Perubahan |
|---|---|
| 2026-12-22 | Dibuat. Slice M0 sampai M6 diturunkan dari RTM dan inspeksi repository. |
| 2026-12-22 | M0 selesai. Lingkup M0 disesuaikan dengan instruksi pengguna, slice M1-0 ditambahkan, bagian 10 (persiapan pengembangan) ditambahkan. |
| 2026-12-22 | M1 selesai. Status blok M1 dan tabel arsitektur diperbarui. Rencana M2 sampai M6 tidak diubah. |
| 2026-12-22 | M2: judul bagian M2 diberi status dan rujukan hasil. Rencana tidak diubah. |
| 2026-12-22 | M3: judul bagian M3 diberi status dan rujukan hasil. Baris Data dan Worker pada tabel arsitektur diperbarui. Rencana M4 sampai M6 tidak diubah. |
| 2026-12-23 | M5: baris Worker pada tabel arsitektur diperbarui (worker tidak dibangun pada M5). Hasil M5 ada di `milestones/M5.md` bagian 8. Rencana M6 tidak diubah. |
| 2026-12-23 | M6: judul bagian M6 diberi status dan rujukan hasil. Baris Worker pada tabel arsitektur diperbarui (worker dan penjadwal tidak dibangun pada M6). |
