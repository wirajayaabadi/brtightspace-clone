
# 01  /  TECHNICAL BLUEPRINT • Brightspace • Paket 3


>BrightMatch    /    Phase 8–10    /    v0.9 • 22 Desember 2026    /    Draft untuk review


Keputusan desain utama adalah mempertahankan marketplace brightspace-v2 dalam satu aplikasi Next.js. PostgreSQL dengan PostGIS menyimpan transaksi dan analisis spasial. Worker dari repository yang sama menangani impor, rekomendasi massal dan dokumen.


## Keputusan yang paling memengaruhi pilot

| Bidang | Rekomendasi | Bukti sebelum pilot |
|---|---|---|
| Mandat | Pisahkan kepemilikan, hak bertindak dan hak ekonomi. | Dealer dengan satu mandat tidak bisa mengesahkan transaksi SPBU lain. |
| Alokasi | Pecah area menjadi bagian fisik terkecil yang disepakati dan catat periode setiap komitmen. | Dua permintaan paralel pada area beririsan hanya menghasilkan satu hold. |
| Migrasi | Pertahankan baris asli dan tautkan dengan ID teknis. Rekonsiliasi kontrak secara terpisah. | Setiap baris memiliki hasil impor atau alasan karantina yang dapat diperiksa. |
| API | Gunakan satu lapisan kebijakan dan aturan transaksi untuk UI serta API. | Hasil uji akses sama melalui halaman, unduhan dan endpoint langsung. |

## Panduan pembaca


Bagian 02–06 membahas aplikasi existing, arsitektur, akses dan intelligence. Bagian 07–17 berisi ERD logis dan data dictionary. Bagian 18–20 membahas transaksi, migrasi dan deployment. Bagian 21–27 memuat kontrak API. Bagian 28–29 menghubungkan keputusan dengan Paket 1 dan 2.


>Semua pilihan teknis berikut merupakan usulan. Dokumen pendamping OpenAPI mendefinisikan kontrak, tanpa kode implementasi, DDL atau perubahan terhadap clone.


# 02  /  EXISTING SYSTEM ASSESSMENT • Apa yang bisa dipertahankan


>Assessment statis Archive(1).zip. Identitas package adalah brightspace-v2 versi 0.1.0. Versi berikut berasal dari manifest arsip. Build, browser test dan benchmark belum dijalankan.

| Bukti di repository | Temuan dan keputusan migrasi |
|---|---|
| package.json | Next.js 16.5.3, React 19.3.1, TypeScript, Tailwind 4.3.3 dan Leaflet. Pertahankan stack untuk mengurangi perubahan UI. Verifikasi lockfile saat implementasi. |
| src/app/(situs) dan src/components | Pertahankan homepage, pencarian, detail, dashboard, galeri dan komponen peta. Tambahkan navigasi workspace dan katalog terjemahan id/en. |
| src/lib/data.ts | Pembaca data lokal menyediakan bentuk SPBU, lahan dan area sekitar. Buat adapter baca dengan bentuk kompatibel agar halaman dapat berpindah sumber bertahap. |
| src/app/map/lahan/items/route.ts | Pertahankan jalur lama sebagai adapter. Batasi data publik melalui proyeksi yang sama dengan API v1 dan gunakan filter area tampilan. |
| src/lib/bestuse.ts | Replika memakai target 300 ruang, minimum 100 dan jarak maksimum 50 km. Simpan sebagai benchmark legacy, terpisah dari radius pasar baru. |
| src/lib/akun.ts dan sesi.ts | Pertahankan UX login. Pindahkan akun dan sesi dari file ke penyimpanan transaksional. Registrasi, PIC dan mandat perlu ditambahkan. |
| src/app/aksi-kontak.ts | Form clone memvalidasi masukan. Belum ada penyimpanan atau pengiriman. Hubungkan ke thread yang sah dan tampilkan berhasil setelah pesan tersimpan. |
| tests dan AGENTS.md | Pertahankan fixture pengujian yang aman. Ikuti instruksi proyek untuk membaca panduan Next.js terpasang sebelum coding. Dokumentasikan hasil regresi nanti. |

## Batas penggunaan arsip


Keluarkan file akun uji, akses awal dan sesi dari artefak deployment. Gunakan akun demo baru. schema.sql eksperimen menjadi referensi istilah dan sumber evaluasi, tanpa adopsi otomatis.


# 03  /  SYSTEM ARCHITECTURE • Modular monolith


>Gunakan satu repository, satu aplikasi web dan satu proses worker yang memakai aturan domain bersama. Pisahkan operasi berdasarkan tanggung jawab bisnis.


```mermaid
flowchart TD
  Marketplace --> Web
  Workspace --> Web
  Web --> Policy
  Policy --> PostGIS
  Policy --> Files
  PostGIS --> Worker
  Worker --> Files
  Worker --> Inbox
```


## Batas komponen

| Komponen | Tanggung jawab dan kegagalan |
|---|---|
| Next.js App Router | Render UI, baca sesi, validasi permintaan dan pilih proyeksi. Server Actions serta Route Handlers meneruskan tindakan ke use case yang sama. |
| Domain modules | Periksa izin, syarat perubahan status, versi dan aturan ekonomi. Mutasi lintas modul kritis menggunakan satu transaksi lokal. |
| PostgreSQL + PostGIS | Simpan data utama, constraint, geometri, versi analisis, antrean dan audit. Gunakan migrasi berversi dan akun runtime dengan hak terbatas. |
| Worker | Ambil job dengan lease. Proses batch kecil, simpan checkpoint dan ulangi kegagalan sementara. Pisahkan pekerjaan GIS dari respons interaktif. |
| Object storage privat | Simpan foto sumber, dokumen, bukti dan ekspor. Akses melalui pemeriksaan hak per objek. Buat salinan publik hanya untuk foto yang disetujui. |
| Email dan inbox | Setelah commit, outbox mengirim notifikasi. Kegagalan email tidak membatalkan persetujuan. Inbox memperlihatkan status pengiriman. |

## Trade-off


Satu database mempermudah konsistensi alokasi tetapi pekerjaan spasial dapat berebut sumber daya dengan transaksi. Batasi concurrency dan ukur antrean. Pertimbangkan layanan GIS atau broker khusus hanya bila target Paket 2 gagal setelah optimasi.


# 04  /  MODULE ARCHITECTURE • Pemilik data dan dependensi

| Domain | Modul Paket 1 | Kontrak internal |
|---|---|---|
| Platform | CORE, AUTH, ORG, ADM | ResolveActor menghasilkan akun, role, organisasi dan lingkup aktif per permintaan. Mutasi PIC membatalkan sesi lama. |
| Inventory | MKT, AST | FindUnits membaca proyeksi publik. CheckAllocation memeriksa unit, sel, periode dan mandat. Semua penulis memakai aturan yang sama. |
| Partner dan kualitas | PRT, DGV | ConfirmBrief menerbitkan versi. Reconcile mempertahankan asal dan auditable change. Perubahan material menandai hasil lama. |
| Intelligence | GEO, MAT | BuildCatchment menghasilkan indikator berversi. EvaluateMatch menghasilkan status dan alasan untuk satu format serta unit. |
| Strategi | OPT, EXP | Assess memisahkan tiga target evaluasi. BuildPlan memeriksa kandidat alternatif dan konflik alokasi sebelum agregasi. |
| Pipeline | OPP, FIN, PRP | Promote menetapkan opportunity. ShareMetric memberi proyeksi sesuai izin. SendProposal menyimpan versi penerima. |
| Transaksi | MSG, NEG, CTR | SubmitBid mencatat waktu penerimaan. AcceptVersion memeriksa mandat. Reserve dan Contract mengubah ledger alokasi yang sama. |
| Monitoring | BI | ProjectOutcome membaca event yang sudah commit. Pembaruan laporan tidak boleh mengubah kontrak, opening atau bukti penerimaan sumber. |

## Konvensi implementasi yang diusulkan


Pertahankan src/app sebagai lapisan navigasi. Tempatkan aturan domain, use case dan adapter per modul dalam src/modules. Komponen lintas halaman memakai satu design system. Shared hanya memuat konsep lintas modul seperti actor, periode, uang dan error.


## Aturan dependensi


Modul membaca kontrak yang diterbitkan pemilik data. Laporan memakai view terbatas. Perubahan bisnis melalui use case terotorisasi. Integrasi lintas proses menggunakan event ber-ID unik setelah transaksi tersimpan.


# 05  /  ACCESS CONTROL • Identitas, mandat dan privasi


## Urutan pemeriksaan setiap permintaan


1. Verifikasi sesi aktif, role tunggal, status akun dan onboarding. Endpoint publik hanya memakai daftar atribut aman. Recovery tidak mengungkap apakah email sudah terdaftar.


2. Muat keanggotaan aktif, organisasi pemilik objek, lingkup SPBU, mandat tindakan dan waktu berlaku dari server. Jangan mempercayai role atau organization ID dari browser sebagai dasar akses.


3. Evaluasi izin tindakan dan kondisi objek. Periksa ulang saat commit termasuk perubahan PIC dan berakhirnya mandat. Tolak secara default jika bukti kurang.


4. Batasi kolom yang dikembalikan, peserta inbox dan file. Catat keputusan sensitif secara minimal. Cegah cache lintas pengguna untuk hasil privat.

| Kasus | Kontrol dan hasil |
|---|---|
| Registrasi | Dealer dan tenant memilih kapasitas. Akun internal melalui invitation atau admin. Gunakan layanan autentikasi teruji, email verification dan link satu kali dengan expiry serta pembatasan percobaan. |
| Sesi | Cookie Secure, HttpOnly, SameSite, rotasi saat login dan revoke pada logout, reset, penonaktifan atau pergantian PIC. Periksa origin dan token CSRF untuk mutasi bersesi. |
| Finansial | Tenant menguasai input. Akses NFR mensyaratkan grant per metrik, penerima, versi dan waktu. Hindari salinan nilai privat di log, email, indeks umum dan proposal. |
| Dokumen | Tandai unggahan pending, batasi format dan ukuran, validasi isi dan pindai sebelum tersedia. Periksa hak saat unduh. Untuk data sensitif gunakan streaming terotorisasi. |
| Bidding | Sebelum close, peserta hanya melihat versinya sendiri. Evaluator memperoleh akses setelah close dan sesuai mandat. Admin teknis tidak memperoleh hak bisnis. |

## Batas revocation


Hentikan akses baru setelah pencabutan. File yang sudah diunduh tidak dapat ditarik melalui perubahan sesi. Minimalkan ekspor dan tetapkan kebijakan retensi serta tanggung jawab penerima sebelum pilot.


# 06  /  INTELLIGENCE ENGINE • GIS, matching dan AHP

| Tahap | Pemrosesan dan output |
|---|---|
| 1 • Geography | Validasi koordinat WGS84, urutan longitude lalu latitude, serta jarak dalam meter. Gunakan indeks GiST dan prefilter spasial. Hitung luas irisan dalam sistem metrik yang sesuai wilayah. |
| 2 • Enrichment | Gabungkan Overture dan WorldPop melalui batch berversi. Hitung POI unik pada 500, 1.000, 3.000 dan 5.000 m. Estimasi penduduk dari proporsi luas sel. Simpan coverage, sumber dan tahun. |
| 3 • Best Use | Pisahkan benchmark legacy dari indikasi demand dan supply. Simpan kelompok pembanding dan radius. Jika Expected nol, gap tidak terdefinisi. Tahan kuadran bila cakupan tidak memadai. |
| 4 • Screening | Pastikan brief eksplisit, lalu uji mandatory, unknown dan alternatif sesuai Paket 2. Tanpa brief hanya analisis kategori. Jangan gunakan histori outlet untuk membentuk preferensi. |
| 5 • Ranking | NFR menerbitkan bobot kategori yang berjumlah 100%. Skor 0–100 hanya untuk Eligible dengan indikator lengkap. Ketiadaan angka memicu alasan tertunda. What-if dipisahkan dari official. |
| 6 • Optimization | Hitung sumbu X dan Y terpisah memakai rubric, pairwise matrix, CR dan sensitivity. Simpan faktor, alasan serta tahap Preliminary atau Validated. Target offer terikat versi aktual. |
| 7 • Refresh | Perubahan brief, lokasinya, tarif, mandat, POI atau bobot menandai hasil terkait. Pertahankan analisis lama dan minta review sebelum proposal baru. Jadwal pemrosesan mengikuti konfigurasi. |

## Kendali biaya


Untuk 6.533 SPBU terdapat maksimal 26.132 pasangan SPBU–radius per versi lengkap. Bagikan ringkasan lokasi bagi semua unit di SPBU tersebut. Hitung perbedaan format setelah screening. Jangan membangun semua kombinasi brand × format × unit di muka.


# 07  /  LOGICAL ERD • Hubungan inti lintas domain


```mermaid
flowchart TD
  Organization --> Brief
  Unit --> Match
  Brief --> Match
  Match --> Opportunity
  Opportunity --> Offer
  Offer --> Reservation
  Reservation --> Contract
  Contract --> Opening
  Contract --> Fee
```


## Cara membaca sepuluh diagram domain


Bagian 08–17 menyajikan model logis. Pada ERD domain, panah bergerak dari parent ke child. Label 1 : N berarti satu child menunjuk satu parent, sedangkan 0..1 : N mengizinkan parent kosong. Parent dapat belum memiliki child. Garis lintas domain tercantum sebagai referensi di data dictionary agar diagram tetap terbaca.

| Notasi | Konvensi desain |
|---|---|
| id | Setiap entitas memiliki primary key UUID internal, dibuat sekali. ID sumber tetap berupa teks di lapisan impor. ID tidak digunakan ulang saat merge. |
| field → parent | Foreign key ke id parent. Tanda ? mengizinkan kosong. Relasi ke versi lama dipertahankan untuk bukti keputusan. |
| Tanpa tipe | Teks atau kode dari daftar nilai terkontrol. Status diubah melalui transisi yang sah. Versi bisnis mempunyai nomor unik dalam parent. |
| money, dec, int | Rupiah utuh, angka desimal presisi tetap dan bilangan bulat. Nilai unknown tidak dikonversi menjadi nol. |
| date, ts, range | Tanggal lokal, timestamp dengan zona dan rentang tanggal [mulai, akhir). Simpan waktu peristiwa serta waktu pencatatan saat berbeda. |
| geo, polygon, json | Titik dan poligon SRID 4326 serta detail terstruktur yang divalidasi per versi. Tipe bool menyatakan benar atau salah. |

## Kolom umum


Tambahkan created_at, updated_at dan row_version pada data mutable. Waktu server menjadi acuan tenggat. Gunakan zona waktu SPBU untuk tanggal operasional. Terapkan foreign key, cek status, larangan nilai negatif pada tarif dan indeks untuk jalur akses utama.


# 08  /  DATABASE DESIGN • DOMAIN 01 • Identitas dan otorisasi


>Satu akun memiliki satu role. PIC aktif dibatasi satu per corporate tenant. Pisahkan keanggotaan dari mandat tindakan pada SPBU. Transfer PIC menutup periode lama, mencabut sesi lalu mengaktifkan PIC baru dalam satu transaksi.


```mermaid
erDiagram
  organization ||--o{ membership : organization
  account ||--o{ membership : account
  account ||--o{ session : account
  account ||--o{ auth_link : account
  account ||--o{ claim : account
  organization ||--o{ claim : organization
  station |o--o{ claim : station
  membership ||--o{ mandate : membership
  station ||--o{ mandate : station
```

| Entity | Atribut utama • id UUID berlaku untuk setiap baris |
|---|---|
| organization | name, kind, verification |
| account | email, role, state, auth_subject, locale |
| membership | organization → organization, account → account, is_pic · bool, starts · ts, ends · ts? |
| session | account → account, token_ref, expires · ts, revoked · ts? |
| auth_link | account → account, kind, digest, expires · ts, consumed · ts? |
| claim | account → account, organization → organization, station → station?, status, evidence_ref |
| mandate | membership → membership, station → station, action, evidence, starts · ts, ends · ts? |

# 09  /  DATABASE DESIGN • DOMAIN 02 • Sumber dan rekonsiliasi


>Unik per sumber, versi, jenis objek dan baris. Pertahankan raw_ref privat. canonical_ref mengacu ke registry objek dan jenis terdaftar. Penyelesaian konflik menyimpan alasan, reviewer dan nilai sebelum serta sesudah. Koreksi tidak menimpa raw.


```mermaid
erDiagram
  source_batch ||--o{ source_row : batch
  source_row ||--o{ entity_link : row
  entity_link ||--o{ evidence : link
  account |o--o{ evidence : reviewer
  source_row ||--o{ issue : row
  account |o--o{ issue : owner
  account |o--o{ audit_event : actor
  account |o--o{ job : owner
```

| Entity | Atribut utama • id UUID berlaku untuk setiap baris |
|---|---|
| source_batch | source, version_label, imported · ts |
| source_row | batch → source_batch, external_key, row_no · int, raw_ref |
| entity_link | row → source_row, canonical_ref, status |
| evidence | link → entity_link, field, verification, reviewer → account?, effective · ts |
| issue | row → source_row, owner → account?, status, reason |
| audit_event | actor → account?, object_ref, action, before_ref?, after_ref?, recorded · ts |
| outbox_event | event_key, object_ref, topic, status |
| job | request_key, owner → account?, kind, status, attempts · int |

# 10  /  DATABASE DESIGN • DOMAIN 03 • Jaringan dan alokasi


>station_code dan space_code adalah atribut bisnis. Unit A dan area gabungan A+B memakai sel fisik A yang sama. Setiap partisi unit menunjuk sel terverifikasi. Partisi baru wajib direkonsiliasi dengan komitmen aktif. ownership tidak memberikan mandat.


```mermaid
erDiagram
  station ||--o{ area : station
  area ||--o{ cell : area
  area ||--o{ unit : area
  unit ||--o{ unit_cell : unit
  cell ||--o{ unit_cell : cell
  unit ||--o{ tariff : unit
  station ||--o{ entitlement : station
  organization ||--o{ entitlement : beneficiary
  unit ||--o{ occupancy : unit
```

| Entity | Atribut utama • id UUID berlaku untuk setiap baris |
|---|---|
| station | station_code, name, city, address, point · geo?, ownership, verification |
| area | station → station, label |
| cell | area → area, size · dec |
| unit | area → area, size · dec, space_code, label, status |
| unit_cell | unit → unit, cell → cell |
| tariff | unit → unit, mode, amount · money?, upper · money?, period, effective · date |
| entitlement | station → station, beneficiary → organization, basis, starts · date, ends · date? |
| occupancy | unit → unit, observed · ts, state |

# 11  /  DATABASE DESIGN • DOMAIN 04 • Partner dan kebutuhan


>Prospek memakai organization tanpa akun. Kunci versi brief berlaku per format dan expansion plan. Hanya versi yang dikonfirmasi oleh PIC yang boleh menjadi sumber personalisasi. Riwayat outlet tidak mengisi preferensi.


```mermaid
erDiagram
  organization ||--o{ brand : organization
  brand ||--o{ format : brand
  organization ||--o{ plan : organization
  format ||--o{ brief : format
  plan |o--o{ brief : plan
  account |o--o{ brief : confirmed_by
  brief ||--o{ requirement : brief
  brand ||--o{ outlet : brand
  unit |o--o{ outlet : unit
  brand ||--o{ partner_review : brand
  account ||--o{ partner_review : reviewer
```

| Entity | Atribut utama • id UUID berlaku untuk setiap baris |
|---|---|
| brand | organization → organization, name, category |
| format | brand → brand, name |
| plan | organization → organization, name, region |
| brief | format → format, plan → plan?, version_no · int, confirmed_by → account?, confirmed · ts? |
| requirement | brief → brief, criterion, operator, value · json, mandatory · bool |
| outlet | brand → brand, unit → unit?, point · geo?, opened · date? |
| partner_review | brand → brand, reviewer → account, outcome, reason |

# 12  /  DATABASE DESIGN • DOMAIN 05 • GIS dan matching


>Indeks spasial pada station, POI, outlet dan grid. Ringkasan unik per SPBU, radius dan versi enrichment. Rekam run, bobot, waktu dan alasan. Cache skor menyertakan versi brief, data dan unit. Mode what-if tidak mengganti versi resmi.


```mermaid
erDiagram
  source_batch ||--o{ poi : batch
  brand |o--o{ poi : brand
  source_batch ||--o{ pop_cell : batch
  station ||--o{ catchment : station
  source_batch ||--o{ catchment : batch
  brief ||--o{ match_run : brief
  weight_set ||--o{ match_run : weights
  job ||--o{ match_run : job
  match_run ||--o{ match_result : run
  unit ||--o{ match_result : unit
  plan ||--o{ plan_item : plan
  match_result ||--o{ plan_item : result
```

| Entity | Atribut utama • id UUID berlaku untuk setiap baris |
|---|---|
| poi | batch → source_batch, point · geo, category, brand → brand? |
| pop_cell | batch → source_batch, boundary · polygon, population · dec |
| catchment | station → station, radius_m · int, batch → source_batch, metrics · json, coverage |
| weight_set | category, version_no · int, weights · json |
| match_run | brief → brief, weights → weight_set, job → job, data_version, mode |
| match_result | run → match_run, unit → unit, eligibility, score · dec?, reasons · json |
| plan_item | plan → plan, result → match_result, status |

# 13  /  DATABASE DESIGN • DOMAIN 06 • Portfolio dan peluang


>Satu assessment memiliki tepat satu target sesuai level. Bandingkan dalam horizon, versi rubric dan skenario sama. Opportunity mengikat format, periode dan satu atau beberapa unit. Aksi status disimpan secara append-only.


```mermaid
erDiagram
  brief ||--o{ opportunity : brief
  account ||--o{ opportunity : owner
  opportunity ||--o{ opportunity_unit : opportunity
  unit ||--o{ opportunity_unit : unit
  match_result |o--o{ opportunity_unit : result
  opportunity ||--o{ transition : opportunity
  account ||--o{ transition : actor
  account |o--o{ rubric : approved_by
  rubric ||--o{ assessment : rubric
  brand |o--o{ assessment : brand
  opportunity |o--o{ assessment : opportunity
  offer_version |o--o{ assessment : offer_version
  assessment ||--o{ axis_score : assessment
  assessment ||--o{ scenario : assessment
```

| Entity | Atribut utama • id UUID berlaku untuk setiap baris |
|---|---|
| opportunity | brief → brief, owner → account, starts · date, ends · date, status |
| opportunity_unit | opportunity → opportunity, unit → unit, result → match_result? |
| transition | opportunity → opportunity, actor → account, from_state, to_state, at · ts |
| rubric | version_no · int, level, matrix · json, approved_by → account? |
| assessment | rubric → rubric, brand → brand?, opportunity → opportunity?, offer_version → offer_version?, stage |
| axis_score | assessment → assessment, axis, score · dec?, cr · dec?, factors · json |
| scenario | assessment → assessment, assumptions · json, output · json |

# 14  /  DATABASE DESIGN • DOMAIN 07 • Simulasi dan komunikasi


>Input finansial hanya dapat diakses tenant pemilik. Penerima NFR memperoleh proyeksi dari grant aktif. Satu proposal dapat merangkum beberapa opportunity untuk organisasi penerima yang sama. Dokumen dan pesan menyimpan versi serta cakupan akses.


```mermaid
erDiagram
  organization ||--o{ simulation : organization
  brief ||--o{ simulation : brief
  simulation ||--o{ metric : simulation
  metric ||--o{ consent : metric
  account ||--o{ consent : recipient
  organization ||--o{ proposal : recipient
  proposal ||--o{ proposal_item : proposal
  opportunity ||--o{ proposal_item : opportunity
  opportunity ||--o{ thread : opportunity
  thread ||--o{ participant : thread
  account ||--o{ participant : account
  thread ||--o{ message : thread
  account ||--o{ message : author
```

| Entity | Atribut utama • id UUID berlaku untuk setiap baris |
|---|---|
| simulation | organization → organization, brief → brief, version_no · int, inputs · json |
| metric | simulation → simulation, name, value · dec?, reason? |
| consent | metric → metric, recipient → account, expires · ts, revoked · ts? |
| proposal | recipient → organization, version_no · int, status, sent · ts?, snapshot_ref |
| proposal_item | proposal → proposal, opportunity → opportunity, response |
| thread | opportunity → opportunity |
| participant | thread → thread, account → account |
| message | thread → thread, author → account, body, sent · ts |

# 15  /  DATABASE DESIGN • DOMAIN 08 • Penawaran kompetitif


>Satu round dapat mencakup beberapa opportunity melalui undangan. Periksa kesamaan unit dan periode dengan round_unit. Direct memiliki round kosong. Counter offer menunjuk versi induk. Keputusan merujuk versi penawaran dan bukti mandat pada waktu aksi.


```mermaid
erDiagram
  station ||--o{ bid_round : station
  account ||--o{ bid_round : owner
  bid_round ||--o{ round_unit : round
  unit ||--o{ round_unit : unit
  bid_round ||--o{ invitation : round
  opportunity ||--o{ invitation : opportunity
  organization ||--o{ invitation : tenant
  opportunity ||--o{ offer : opportunity
  bid_round |o--o{ offer : round
  offer |o--o{ offer : parent
  account ||--o{ offer : author
  offer ||--o{ offer_version : offer
  offer_version ||--o{ award : version
  account ||--o{ award : actor
  mandate ||--o{ award : mandate
  offer_version ||--o{ approval : version
  account ||--o{ approval : actor
  mandate |o--o{ approval : mandate
```

| Entity | Atribut utama • id UUID berlaku untuk setiap baris |
|---|---|
| bid_round | station → station, owner → account, starts · date, ends · date, deadline · ts, status |
| round_unit | round → bid_round, unit → unit |
| invitation | round → bid_round, opportunity → opportunity, tenant → organization, state |
| offer | opportunity → opportunity, round → bid_round?, parent → offer?, author → account |
| offer_version | offer → offer, version_no · int, rent · money, period, received · ts, state |
| award | version → offer_version, actor → account, mandate → mandate, reason, status |
| approval | version → offer_version, actor → account, mandate → mandate?, decision, at · ts |

# 16  /  DATABASE DESIGN • DOMAIN 09 • Reservasi dan kontrak


>allocation menjadi satu-satunya sumber pemblokiran sel untuk hold dan kontrak. Span setengah terbuka. Dokumentasi baru dan renewal mempertahankan versi asal. Keunikan mutasi berdasarkan aktor, operasi dan idempotency key.


```mermaid
erDiagram
  offer_version ||--o{ reservation : version
  reservation ||--o{ contract : reservation
  contract |o--o{ contract : predecessor
  reservation ||--o{ allocation : reservation
  cell ||--o{ allocation : cell
  contract ||--o{ document : contract
  contract ||--o{ contract_event : contract
  account ||--o{ contract_event : actor
  document |o--o{ contract_event : document
  contract ||--o{ opening : contract
  outlet ||--o{ opening : outlet
  account ||--o{ request_receipt : actor
```

| Entity | Atribut utama • id UUID berlaku untuk setiap baris |
|---|---|
| reservation | version → offer_version, expires · ts, status |
| contract | reservation → reservation, predecessor → contract?, status, effective · date |
| allocation | reservation → reservation, cell → cell, span · range, kind, active · bool |
| document | contract → contract, template_version, file_ref, version_no · int, state |
| contract_event | contract → contract, actor → account, document → document?, action, at · ts |
| opening | contract → contract, outlet → outlet, opened · date |
| request_receipt | actor → account, operation, key_hash, payload_hash, result_ref |

# 17  /  DATABASE DESIGN • DOMAIN 10 • Monitoring dan atribusi


>Simpan peristiwa ekonomi unik per sumber dan referensi. Bedakan kewajiban kontrak, pembayaran serta pelaporan intra-Grup. Referensi tanpa bukti masuk exception. Pembaruan proyeksi tidak mengubah fakta kas.


```mermaid
erDiagram
  contract ||--o{ economic_event : contract
  entitlement |o--o{ economic_event : entitlement
  economic_event ||--o{ payment_ref : event
  opening ||--o{ attribution : opening
  account ||--o{ attribution : reviewer
  outlet ||--o{ observation : outlet
  cohort ||--o{ cohort_item : cohort
  opportunity ||--o{ cohort_item : opportunity
```

| Entity | Atribut utama • id UUID berlaku untuk setiap baris |
|---|---|
| economic_event | contract → contract, entitlement → entitlement?, kind, amount · money, booked · date |
| payment_ref | event → economic_event, source, external_reference |
| attribution | opening → opening, channel, reason, reviewer → account |
| observation | outlet → outlet, observed · date, status, note? |
| cohort | name, window · range, basis |
| cohort_item | cohort → cohort, opportunity → opportunity, group_name |

# 18  /  DATA INTEGRITY • Konsistensi saat transaksi bersamaan


## Reservasi harus berhasil untuk semua sel atau tidak sama sekali


1. Baca offer_version yang telah disetujui. Periksa para pihak, mandat, expiry, periode dan versi. Ambil daftar cell unik semua unit, urutkan secara konsisten lalu kunci dalam transaksi.


2. Periksa ulang komposisi unit dan komitmen aktif. Tutup hold kedaluwarsa dengan waktu server dan jejak audit. Tolak bila ada irisan pada sel yang sama. Terapkan exclusion constraint GiST atas kesamaan cell dan overlap span untuk baris active, dengan dukungan indeks kesamaan UUID.


3. Simpan reservation, seluruh allocation, transition, audit dan outbox dalam commit yang sama. Jika terjadi benturan, rollback semua bagian dan kirim 409 ALLOCATION_CONFLICT tanpa identitas pesaing.


4. Saat penandatanganan, periksa versi dan bukti lagi. Ubah jenis alokasi menjadi kontraktual tanpa celah pelepasan, meskipun tanggal operasi belum tiba. Job expiry hanya menutup hold yang masih memenuhi syarat.


## Constraint dan indeks tambahan

| Objek | Aturan |
|---|---|
| Akun dan PIC | Email ternormalisasi unik. Unik parsial PIC aktif per organisasi corporate. Role tunggal. Indeks mandat pada membership, station, action dan akhir berlaku. |
| Peluang | Kunci gabungan brief, format, himpunan unit terurut dan periode untuk kasus aktif. Periksa ulang saat versi brief berubah agar tidak terjadi duplikasi lintas versi. |
| Versi bid | Unik offer dan version_no. Verifikasi waktu masuk sebelum deadline, status round dan undangan dalam transaksi yang sama. Revisi setelah closed ditolak. |
| Lookup dan analisis | Indeks unit pada area dan status, catchment pada station, batch dan radius. Hasil matching unik per run dan unit. Indeks audit pada objek dan waktu. |
| Retry | Kunci request unik per aktor, operasi, objek dan idempotency key. Payload berbeda pada kunci lama menghasilkan 409. Replay tetap memeriksa hak pengguna saat ini. |

# 19  /  MIGRATION STRATEGY • Rekonsiliasi sebelum cutover


>Hitungan langsung pada Archive(1).zip dan Archive.zip. Clone dan ekspor eksperimen mewakili populasi berbeda. Angka di bawah menjadi kontrol impor untuk kedua versi tersebut.

| Objek | Hasil pemeriksaan | Perlakuan |
|---|---|---|
| SPBU | 6.627 ID unik clone. Semua 6.533 ID ekspor ditemukan. Selisih 94. | Pertahankan 94 sebagai source-only. Jangan tetapkan status jaringan aktif otomatis. |
| Lahan | 33.990 baris clone, 33.986 ID unik, 4 baris tambahan identik. Seluruh 33.979 lahan_id CSV cocok. Selisih 7 ID. | Simpan semua raw. Tautkan empat salinan. Tujuh ID tambahan masuk review. Kode sama pada 33.979 pasangan cocok. |
| Kontrak | 746 nilai kode muncul berulang di CSV. Master lama memakai kode bisnis. | Tinjau nomor SPBU, kode, periode, pihak dan area. Larang join satu kontrak ke semua baris berkode sama tanpa bukti. |
| Lingkungan | 6.495 baris spbu_lingkungan dan 32.500 baris poi_sekitar. hak_spbu hanya 1 baris. | Periksa cakupan per ID. Daftar POI terdekat tidak cukup untuk agregat radius baru. Jangan menerbitkan mandat otomatis. |

## Urutan dan rollback


A. Buat manifest sumber, waktu, jumlah, versi dan hak penggunaan. Impor ke staging terisolasi. Karantina baris rusak. Jangan impor password, akun uji atau sesi.


B. Bangun crosswalk ID, konflik dan unit. Nama tenant memerlukan konfirmasi. Bandingkan total per status, unit, periode dan nilai sewa yang memiliki bukti. Pastikan setiap baris berstatus tertaut, duplikat atau karantina.


C. Jalankan ulang batch yang sama. Jumlah kanonis harus stabil. Bandingkan halaman lama dan baru secara read-only. Alihkan baca melalui feature flag setelah review. Bekukan penulisan lama sebelum mengaktifkan transaksi.


D. Jika terjadi selisih kritis, hentikan penulisan. Kembalikan katalog baca lama hanya untuk data publik. Pertahankan semua transaksi baru, rekonsiliasi delta dan minta persetujuan sebelum membuka kembali.


# 20  /  DEPLOYMENT • Dari demo ke pilot

| Lingkungan | Komponen dan data | Syarat keluar |
|---|---|---|
| Pribadi • demo | Web, worker dan PostgreSQL/PostGIS lokal atau terkelola. File privat, email sandbox dan data sintetis. Empat akun bisnis baru. | Demo dua format, proposal, direct negotiation, bidding, hold, kontrak dan renewal lintas role. |
| Pilot terbatas | Pisahkan database, bucket, akun dan secret dari demo. Batasi akses ke peserta terverifikasi. Gunakan sumber berizin dan alur penghapusan yang disetujui. | Uji beban, audit akses, pemulihan, validasi data, mandat per SPBU dan konfirmasi pemilik operasi. |
| Production | Tim IT menentukan hosting, identitas internal, integrasi resmi master, retensi, observability dan DR. Pisahkan runtime, migrasi dan operator. | Review kapasitas, kontrol akses, runbook insiden dan persetujuan perubahan dari pemilik sistem. |

## Observability dan kondisi gagal


Lacak request ID, waktu p95, antrean tertua, retry, ekspor gagal, konflik hold, akses ditolak, sumber tertinggal dan hasil stale. Hindari isi bid, token, pesan serta proyeksi privat dalam telemetry. Jika sumber POI gagal, tampilkan versi terakhir dan tanggal atau label data kurang.


## Target uji Paket 2 • belum diukur


Beban awal 20 pengguna. Search p95 ≤ 2 detik, peta ≤ 5 detik, matching nasional satu format p95 ≤ 60 detik dengan status proses ≤ 2 detik. Uji 50 pasangan reservasi serentak. Gunakan keyboard, dua bahasa dan lebar 360 serta 1366 px.


## Pemulihan


Target pilot 99,5% availability, RPO ≤ 24 jam dan RTO ≤ 4 jam masih usulan. Kehilangan satu hari transaksi bisa berdampak besar pada bidding. Nilai kebutuhan point-in-time recovery sebelum aktivitas nyata. Uji restore database beserta referensi file, periksa offer dan alokasi terakhir, lalu replay outbox yang belum terkirim.


# 21  /  API SPECIFICATION • Kontrak HTTP v1


>Gunakan berkas OpenAPI pendamping sebagai kamus request dan response. Semua path pada katalog memakai awalan /api/v1. Endpoint merupakan rancangan dan belum tersedia pada clone.


## Cara membaca katalog


P publik, L sesi login, O NFR Officer, M NFR Manager, D Dealer Owner, T Corporate Tenant dan A Technical Administrator. Huruf hanya menandai calon pemanggil. Keanggotaan, grant, kepesertaan dan mandat tetap diperiksa. Untuk GET publik, respons menggunakan proyeksi aman.

| Aspek | Aturan lintas endpoint |
|---|---|
| Format | JSON, UUID internal, uang rupiah utuh, tanggal YYYY-MM-DD dan timestamp ber-offset. Cursor terikat filter dan lingkup, limit 25 secara default dan maksimum 100. |
| Mutasi | Kirim X-CSRF-Token dan Idempotency-Key pada mutasi bersesi. Untuk path dengan {id}, sertakan If-Match versi target. Ambil dari ETag atau GET /versions/{id} setelah pemeriksaan akses. |
| Pekerjaan async | 202 mengembalikan job kecuali respons generik recovery. Poll GET /jobs/{id} hanya untuk pemilik atau scope yang diizinkan. Tampilkan queued, running, succeeded atau failed. |
| Error | Gunakan code, message, requestId dan fields opsional. 400 format, 401 sesi, 403 izin, 404 resource tersembunyi, 409 konflik bisnis, 412 versi, 422 isi, 429 batas dan 503 layanan sementara. |
| Retry | Untuk 412, muat versi terbaru dan minta review. Untuk 409 jangan retry membabi buta. Setelah timeout gunakan kunci yang sama. Batasi retry untuk 429 dan 503. |

## Contoh terintegrasi


POST /matching/runs menerima brief dan mode official. Respons 202 memberi run dan job. Setelah sukses, baca results. POST /opportunities menerima unit Eligible, periode, PIC dan action. Jika alokasi sudah diambil saat POST /reservations, kembalikan 409 dengan alasan aman dan arahkan ke shortlist.


# 22  /  API CATALOG • 17 OPERASI • Akun dan organisasi


>Scope merupakan filter role awal. Syarat bisnis dan izin atas objek tetap berlaku. Lihat OpenAPI untuk field wajib, response dan error.

| Method dan path | Scope | Sukses |
|---|---|---|
| POST /registrations | P | 201 |
| POST /invitations | A | 201 |
| POST /auth/activate | P | 200 |
| POST /auth/login | P | 200 |
| POST /auth/logout | L | 200 |
| POST /auth/recovery | P | 202 |
| POST /auth/reset | P | 200 |
| GET /me | L | 200 |
| GET /versions/{id} | L | 200 |
| PATCH /me/profile | L | 200 |
| GET /organizations | L | 200 |
| POST /claims | DT | 201 |
| POST /claims/{id}/review | OM | 200 |
| POST /organizations | DT | 201 |
| POST /organizations/{id}/pic-transfers | T | 201 |
| POST /pic-transfers/{id}/approve | M | 200 |
| POST /accounts/{id}/status | A | 200 |

# 23  /  API CATALOG • 14 OPERASI • Jaringan dan tata kelola


>Scope merupakan filter role awal. Syarat bisnis dan izin atas objek tetap berlaku. Lihat OpenAPI untuk field wajib, response dan error.

| Method dan path | Scope | Sukses |
|---|---|---|
| GET /stations | P | 200 |
| GET /stations/{id} | P | 200 |
| GET /units | P | 200 |
| GET /units/{id} | P | 200 |
| POST /stations | O | 201 |
| POST /stations/{id}/units | DO | 201 |
| PATCH /units/{id} | DO | 200 |
| POST /units/{id}/tariffs | D | 201 |
| POST /units/{id}/availability | DO | 200 |
| POST /mandates | M | 201 |
| GET /issues | OM | 200 |
| POST /issues/{id}/resolve | O | 200 |
| GET /audit-events | OM | 200 |
| POST /imports | O | 202 |

# 24  /  API CATALOG • 16 OPERASI • Partner, GIS dan matching


>Scope merupakan filter role awal. Syarat bisnis dan izin atas objek tetap berlaku. Lihat OpenAPI untuk field wajib, response dan error.

| Method dan path | Scope | Sukses |
|---|---|---|
| POST /partners | O | 201 |
| POST /partners/{id}/brands | OT | 201 |
| POST /brands/{id}/formats | OT | 201 |
| POST /brands/{id}/reviews | OM | 201 |
| POST /formats/{id}/briefs | OT | 201 |
| POST /briefs/{id}/confirm | T | 200 |
| POST /brands/{id}/outlets | T | 202 |
| GET /stations/{id}/catchment | OMDT | 200 |
| GET /stations/{id}/best-use | OMDT | 200 |
| POST /matching/runs | OMDT | 202 |
| GET /jobs/{id} | L | 200 |
| GET /matching/runs/{id}/results | OMDT | 200 |
| POST /matches/{id}/feedback | OMDT | 201 |
| POST /plans | OT | 201 |
| POST /plans/{id}/items | OT | 201 |
| GET /plans/{id} | OT | 200 |

# 25  /  API CATALOG • 16 OPERASI • Prioritas dan pipeline


>Scope merupakan filter role awal. Syarat bisnis dan izin atas objek tetap berlaku. Lihat OpenAPI untuk field wajib, response dan error.

| Method dan path | Scope | Sukses |
|---|---|---|
| POST /weight-sets | M | 201 |
| POST /rubrics | M | 201 |
| POST /assessments | OM | 201 |
| GET /assessments/{id} | OM | 200 |
| POST /opportunities | OMDT | 201 |
| GET /opportunities | OMDT | 200 |
| GET /opportunities/{id} | OMDT | 200 |
| POST /opportunities/{id}/transitions | OMDT | 200 |
| POST /simulations | T | 201 |
| POST /simulations/{id}/consents | T | 200 |
| POST /consents/{id}/revoke | T | 200 |
| GET /simulations/{id}/metrics | TOM | 200 |
| GET /proposals/{id} | OMDT | 200 |
| POST /proposals | OMD | 201 |
| POST /proposals/{id}/send | OMD | 200 |
| POST /proposals/{id}/responses | T | 200 |

# 26  /  API CATALOG • 16 OPERASI • Komunikasi, bidding dan persetujuan


>Scope merupakan filter role awal. Syarat bisnis dan izin atas objek tetap berlaku. Lihat OpenAPI untuk field wajib, response dan error.

| Method dan path | Scope | Sukses |
|---|---|---|
| POST /threads | OMDT | 201 |
| GET /threads/{id}/messages | OMDT | 200 |
| POST /threads/{id}/messages | OMDT | 201 |
| GET /rounds/{id} | OMDT | 200 |
| POST /rounds | OMD | 201 |
| POST /rounds/{id}/invitations | OMD | 201 |
| POST /rounds/{id}/open | OMD | 200 |
| POST /rounds/{id}/close | OMD | 200 |
| GET /rounds/{id}/offers | OMD | 200 |
| POST /offers | OMDT | 201 |
| POST /offers/{id}/revisions | OMDT | 201 |
| POST /offer-versions/{id}/withdraw | OMDT | 200 |
| POST /offer-versions/{id}/award | MD | 201 |
| POST /offer-versions/{id}/approvals | MDT | 200 |
| POST /reservations | OMD | 201 |
| POST /reservations/{id}/release | OMD | 200 |

# 27  /  API CATALOG • 17 OPERASI • Kontrak, dokumen dan BI


>Scope merupakan filter role awal. Syarat bisnis dan izin atas objek tetap berlaku. Lihat OpenAPI untuk field wajib, response dan error.

| Method dan path | Scope | Sukses |
|---|---|---|
| POST /files | OMDT | 201 |
| POST /files/{id}/complete | OMDT | 200 |
| GET /files/{id}/access | OMDT | 200 |
| GET /templates | OMD | 200 |
| GET /contracts/{id} | OMDT | 200 |
| POST /contracts | OMD | 201 |
| POST /contracts/{id}/documents | OMDT | 201 |
| POST /contracts/{id}/approvals | MDT | 200 |
| POST /contracts/{id}/activate | MD | 200 |
| POST /contracts/{id}/openings | DTO | 201 |
| POST /contracts/{id}/renewals | OMDT | 201 |
| POST /contracts/{id}/end | MD | 200 |
| POST /contracts/{id}/economic-events | OM | 201 |
| POST /openings/{id}/attribution | OM | 200 |
| POST /outlets/{id}/observations | DTO | 201 |
| GET /reports/portfolio | OM | 200 |
| GET /reports/pipeline | OM | 200 |

# 28  /  TRACEABILITY • Cakupan antarpaket


>Setiap baris menghubungkan kelompok pemeriksaan Paket 2 dengan keputusan desain. Cakupan ini adalah peta implementasi. Pengujian nyata dan test case terperinci masuk Paket 4.

| Paket 1 dan 2 | Domain dan API | Contoh bukti yang diperlukan |
|---|---|---|
| CORE, AUTH, ORG • BR-001–011 | ERD 08 • API 22 | Setelah transfer, sesi PIC lama kehilangan akses. Peran internal tidak dapat dibuat dari registrasi publik. |
| MKT, AST • BR-012–022 | ERD 10 dan 16 • API 23, 26 | Filter publik tetap kompatibel. Alokasi A memblokir A+B pada periode sama. |
| PRT, DGV • BR-023–033 | ERD 09 dan 11 • API 23–24 | Replay batch tidak menambah data. Prospek belum memiliki hak personalisasi. |
| GEO • BR-034–043 | ERD 12 • API 24 | POI pada batas hanya masuk sekali per pita. Data kosong tidak menjadi nol. |
| MAT • BR-044–053 | ERD 12 • API 24 | What-if mempertahankan brief. Ulangi skor contoh 80,5 dan periksa alasan. |
| OPT, EXP • BR-054–063 | ERD 12–13 • API 24–25 | Ulangi sensitivitas Y 71,43 ke 69,70. Kandidat yang saling eksklusif tidak dijumlahkan. |
| OPP, FIN, PRP • BR-064–073 | ERD 13–14 • API 25 | Cabut grant dan uji ekspor. Pastikan NPV skenario awal sekitar Rp11,91 juta. |
| MSG, NEG, CTR • BR-074–084 | ERD 14–16 • API 26–27 | Bid pada tenggat ditolak. Menang belum berarti beroperasi. Hold tidak lepas saat konversi kontrak. |
| BI, ADM • BR-085–094 | ERD 08, 09, 17 • API 22, 27 | Satu fee dengan dua pelaporan hanya masuk sekali. Admin tidak berhak menyetujui transaksi. |

## Pekerjaan yang masih terbuka


Kontrak v1 memprioritaskan operasi utama. Detail filter peta lanjutan, konfigurasi template, pengelolaan batch koreksi, notifikasi dan seluruh variasi akses per field perlu diselesaikan per backlog. Katalog belum menyatakan paritas endpoint untuk setiap variasi UI.


# 29  /  DECISION LOG • Penutupan Phase 8–10


## Keputusan desain untuk review

| ID usulan | Arah keputusan | Kapan ditinjau ulang |
|---|---|---|
| DEC-312 | Modular monolith dengan worker terpisah dari request web. | Jika profiling menunjukkan kebutuhan scaling independen. |
| DEC-313 | PostgreSQL/PostGIS, file privat dan transactional outbox. | Saat IT menetapkan layanan dan kebijakan hosting. |
| DEC-314 | Pisahkan ownership, mandate dan entitlement. | Jika naskah mandat resmi menuntut aturan tambahan. |
| DEC-315 | Ledger sel fisik bersama untuk hold dan kontrak. | Jika pembagian fisik belum bisa diverifikasi, tahan kombinasi unit. |
| DEC-316 | Crosswalk berbasis ID sumber, karantina join kontrak ambigu. | Setelah audit master dan validasi dealer. |
| DEC-317 | API v1 dengan versi, idempotency dan policy terpusat. | Ketika integrasi internal atau kebutuhan klien baru ditetapkan. |
| DEC-318 | GIS berversi, scoring eksplisit dan job async. | Sesudah benchmark serta kalibrasi rubric. |

## Ringkasan fase


Phase 8 menghasilkan batas modul dan deployment. Stack clone dipertahankan. Kapasitas worker dan akses hosting belum dibuktikan. Ukur target Paket 2 pada data sintetis.


Phase 9 memisahkan sumber, unit, mandat, kontrak dan kontribusi. Partisi fisik serta master resmi masih perlu dikonfirmasi. Uji split, merge, renewal dan benturan sebelum cutover.


Phase 10 menghasilkan katalog HTTP dan skema OpenAPI awal. Pemetaan ke identitas korporat, batas retensi dan otorisasi production menunggu pemilik sistem. Lakukan contract test dan review lintas role di Paket 4.


## Status akhir


Seluruh DEC-312–318 berstatus Proposed. DEC-305–311 dari Paket 2 tetap terbuka. Belum ada persetujuan production, build aplikasi, migrasi database atau transaksi nyata. Berikutnya susun acceptance criteria, backlog, dependency dan roadmap.
