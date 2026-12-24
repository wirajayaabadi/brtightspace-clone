# Changelog • Brightspace / BrightMatch

Perubahan dicatat per tanggal, yang terbaru di atas. Setiap entri menyebut milestone, ID requirement bila ada, dan bukti di EVIDENCE.md. Perubahan yang belum diuji ditandai demikian.

## 2026-12-24 • Setelah M6 • Tanda "dicatat NFR" pada daftar brand (PRT-04)

Bukti RUN-20261224-01. Kelanjutan DEC-429, ditemukan saat memeriksa rekaman alur penuh. Diuji pada database lokal. Tanpa migrasi baru. Di-commit dan di-push bersama DEC-429 dalam `a197b4b` (RUN-20261224-02).

### Diubah

- Daftar brand (`src/components/workspace/BrandTree.tsx`) menulis "Versi n, dicatat NFR tanggal • belum dikonfirmasi perusahaan" untuk brief berlaku yang berdasar catatan NFR, dan kembali menulis "dikonfirmasi" setelah PIC perusahaan mengonfirmasinya. `FormatView.brief.basis` ditambahkan (`src/modules/partner/application/brands.ts`). Kunci kamus `briefs.recorded_tree_line` (id dan en).
- `tests/peramban/uji-prospek.mjs`: 40 pemeriksaan (dua baru untuk baris di atas).
- `TECHNICAL_DEBT.md`: TD-103 (batas hari memakai jam sesi database, layar memakai WIB).

## 2026-12-23 • Setelah M6 • Proposal untuk perusahaan tanpa akun (PRT-04, PRP-01, PRP-03)

Bukti RUN-20261223-12. Keputusan DEC-429. Dikerjakan atas instruksi pengguna. Diuji pada database lokal. **Migrasi 0025 belum dipasang pada database cloud**; kode ini tidak boleh di-push sebelum migrasi itu terpasang, karena halaman brief dan proposal membaca kolom barunya. Pada 24 Desember 2026, atas instruksi pengguna: di-commit (`a197b4b`), migrasi 0025 dipasang pada database cloud, lalu di-push, dalam urutan itu (RUN-20261224-02).

### Ditambahkan

- Migrasi `0025_on_behalf.sql`: `brief.basis` (`tenant` atau `recorded_by_nfr`), `recorded_by`, `recorded_at`, `evidence`; `proposal_item.response_basis` (`recipient` atau `recorded_by_nfr`), `response_conveyed_by`, `response_conveyed_on`, `response_channel`, `response_evidence`; dua constraint yang mewajibkan sumber pada catatan atas nama perusahaan. Baris lama mendapat nilai bawaan.
- `recordBrief` (`src/modules/partner/application/briefs.ts`): Officer memberlakukan draf brief perusahaan tanpa akun sebagai catatan NFR, dengan penyampai, tanggal dan dasar pencatatan. PIC perusahaan kemudian dapat mengonfirmasi versi yang sama sebagai pernyataannya sendiri.
- `recordProposalResponse` (`src/modules/pipeline/application/proposals.ts`): Officer mencatat jawaban perusahaan tanpa akun per lokasi, dengan penjawab, tanggal, saluran dan bukti. Akibatnya sama dengan jawaban perusahaan sendiri: membuka atau menutup pembahasan.
- Tindakan kebijakan `brief.record` dan `proposal.record_response`: hanya Officer, hanya selama organisasi tidak punya anggota aktif. Penolakannya tercatat di jejak audit.
- Layar: formulir pencatatan pada halaman brief dan halaman proposal; peringatan "belum memiliki akun" pada peluang dan proposal bagi NFR; tanda "Dicatat NFR" pada brief, jawaban proposal dan riwayat peluang; keterangan bagi penerima setelah berakun (tanpa catatan bukti NFR); tautan PDF berlabel "Unduh PDF" setelah versi dibekukan. 41 kunci kamus baru per bahasa.
- Uji: `tests/unit/on-behalf-policy.test.mjs` (2), `tests/integration/24-on-behalf.test.mjs` (7), `tests/peramban/uji-prospek.mjs` (38 pemeriksaan, `HANYA=prospek`).

### Diubah

- `confirmBrief` menerima konfirmasi PIC atas versi berlaku yang bertanda dicatat NFR (nomor versi tetap, tanda berganti menjadi pernyataan tenant). `reviseProposal` membawa sumber jawaban yang dipertahankan. `OpportunityView` memberi tahu pembaca NFR bila tenant belum berakun.
- `tests/peramban/jalankan.mjs` menjalankan `uji-prospek.mjs` sebagai berkas ketujuh.
- `DECISIONS.md` (DEC-429), `TECHNICAL_DEBT.md` (TD-101, TD-102), `KNOWN_LIMITATIONS.md`, `USER_GUIDE.md`, `DEVELOPMENT_STATUS.md` (keputusan nomor 46), `db/README.md`.

### Tidak berubah, dengan sengaja

- Persetujuan penawaran sewa, reservasi dan kontrak tetap memerlukan akun perusahaan; NFR tetap ditolak pada `offer.decide`.
- Tidak ada operasi API baru; pencatatan hanya lewat workspace. Aplikasi tidak mengirim email.

## 2026-12-23 • Setelah M6 • Berkas privat di bucket R2 privat (TD-66, TD-81)

Bukti RUN-20261223-11. Keputusan DEC-428. Dikerjakan atas instruksi pengguna. Diuji pada database lokal dengan tiruan bucket di mesin yang sama. **Belum dijalankan pada bucket R2 sungguhan dan belum dinyalakan pada deployment**: menunggu bucket privat dari pengguna. Tidak ada perubahan skema database. Di-commit sebagai `c24615c` dan di-push pada hari yang sama atas instruksi pengguna; deployment tetap memakai disk sampai variabelnya diisi.

### Ditambahkan

- `src/shared/private-store.ts`: satu lapisan penyimpanan isi berkas privat dengan dua pilihan, `disk` (bawaan) dan `r2` (bucket Cloudflare R2 privat lewat S3 API dengan kredensial sisi server). Variabel: `FILE_STORAGE`, `R2_PRIVATE_BUCKET`, opsional `R2_PRIVATE_ACCESS_KEY_ID` dan `R2_PRIVATE_SECRET_ACCESS_KEY` (bila kosong dipakai kredensial bucket foto).
- Aturan pengaman: bucket privat tidak boleh sama dengan bucket foto; R2 yang diminta tetapi belum lengkap menolak unggah dan baca (503), tidak pindah diam-diam ke disk; bucket yang tidak menjawab dilaporkan sebagai layanan tidak tersedia, bukan berkas hilang; dengan database lokal berkas selalu di disk; nilai kredensial tidak pernah dicatat di log.
- `npm run files:r2 -- check | copy [--dry-run]` (`scripts/db/files-r2.mjs`): memeriksa bucket (tulis, baca, hapus satu objek uji; permintaan tanpa tanda tangan), menyebutkan letak isi setiap berkas siap, dan menyalin berkas lama dari folder ke bucket dengan pemeriksaan checksum sebelum dan sesudah. Tidak menghapus apa pun dari folder.
- Uji: 7 uji unit (`tests/unit/private-store.test.mjs`), 6 uji integrasi (`tests/integration/23-file-storage.test.mjs`), tiruan S3 `tests/helpers/s3-double.mjs`, dan pilihan `BERKAS_R2=1` pada penjalan uji peramban agar seluruh rangkaian API dan peramban berjalan dengan berkas di tiruan bucket.

### Diubah

- `src/modules/pipeline/application/files.ts` menulis, membaca dan menghapus isi lewat lapisan itu. Hak baca, pencatatan `file_access`, batas ukuran, pemeriksaan jenis isi dan checksum tidak berubah; alamat yang diberikan ke peramban tetap rute aplikasi (`/api/v1/files/{id}/content`), tanpa tautan publik maupun tautan bertanda tangan.
- Penjalan uji (`scripts/test-integration.mjs`, `tests/peramban/jalankan.mjs`, `scripts/start-lokal.mjs`) menyebut `FILE_STORAGE=disk` secara eksplisit.
- `.env.example`, `README.md`, `db/README.md` (urutan pemasangan bucket), `DECISIONS.md` (DEC-428), `TECHNICAL_DEBT.md` (TD-66 dan TD-81 menjadi sebagian, TD-77 diberi rujukan), `KNOWN_LIMITATIONS.md`, `DEVELOPMENT_STATUS.md`.

### Belum ada

- Jalur unggah untuk berkas di atas batas permintaan platform Vercel (sekitar 4,5 MB); batas aplikasi tetap 10 MB.
- Pemindaian malware dan pembersihan terjadwal untuk objek tanpa baris database.
- Pemulihan berkas yang sudah hilang dari disk deployment sebelum pengalihan: tidak mungkin; `files:r2 check` menyebutkannya.

## 2026-12-23 • M6 • Performance Monitoring, Business Intelligence & Stabilization (Release 2)

Bukti RUN-20261223-09. Laporan di `milestones/M6.md` bagian 8, tinjauan dan keputusan kesiapan di `RELEASE_2_REVIEW.md` (CONDITIONALLY READY). Dikerjakan dan diuji pada database lokal. Belum di-commit, belum dipasang pada database cloud dan belum di-push saat ditutup. Pada hari yang sama, atas instruksi pengguna: di-commit (`b6d40ad`), migrasi 0022 sampai 0024 dipasang pada database cloud, lalu di-push (RUN-20261223-10).

### Ditambahkan

- Outlet Performance Monitoring (BI-01, BI-05): onboarding gerai, tanggal buka aktual, status operasional, observasi manual, pemantauan kontrak, pengingat akhir kontrak, minat perpanjangan, retensi, riwayat ekspansi, isu komersial. Omzet tenant opsional dan privat.
- Economic Contribution (BI-03): hak Pertamina per kontrak, peristiwa ekonomi dengan referensi pembayaran, rekonsiliasi dua sumber, penahanan dan keputusan Manager. Empat jenis nilai terpisah: estimasi, simulasi, kontrak, realisasi. Sewa DODO tidak dihitung sebagai pendapatan Pertamina.
- Business Intelligence (BI-02, BI-06, G07): dashboard per peran (NFR Manager 10 bagian, NFR Officer 6, Dealer Owner 7, Corporate Tenant 9), laporan portofolio dengan penyebut, pengecualian, tanggal acuan dan rincian kota ke SPBU, laporan pipeline per cohort. Tanggal sebelum catatan pertama menjawab `history_unavailable`.
- Business Attribution (BI-04): Generated, Assisted, Organic, Unknown dari sumber lead dan jejak; ukuran bisnis dengan penyebut; kontribusi inkremental dinyatakan tidak dapat diestimasi.
- Modul `src/modules/monitoring`. Migrasi 0022 sampai 0024 (11 tabel). Enam operasi kontrak API; 86 dari 96 operasi tersedia.
- Halaman workspace Outlet & pemantauan (`/dashboard/outlets`) dan Laporan & BI (`/dashboard/reports`); bagian pemantauan dan kontribusi ekonomi pada halaman kontrak. Teks dua bahasa pada `id-m6.ts` dan `en-m6.ts`.
- Uji: 33 uji unit, 37 uji integrasi (termasuk lima flow F01 sampai F05 ujung ke ujung), satu uji API, uji peramban M6 (107 pemeriksaan).
- Alat ukur dan stabilisasi: `scripts/perf/` (HTTP, dashboard, matching, beban, peramban, data volume), `scripts/db/recovery-rehearsal.mjs`, `tests/peramban/tinjau-m6.mjs`, `scripts/docs/erd-m6.py`.
- Dokumen: `RELEASE_2_REVIEW.md`, `TEST_REPORT.md`, `PERFORMANCE_REPORT.md`, `KNOWN_LIMITATIONS.md`, `USER_GUIDE.md`, `API_M6.md`, `ERD_M6.md`.

### Diubah

- Kinerja, atas temuan pengukuran: hanya keluarga kunci kamus untuk komponen klien yang dikirim ke peramban (836 dari 4.103 kunci; halaman workspace 77 sampai 93% lebih kecil pada bagian itu); daftar gerai, kontrak, isu, riwayat dan pipeline 50 baris per halaman; halaman pipeline memberi tahu bila lebih dari 200 peluang; kueri tarif dashboard dealer memakai indeks parsial (p50 421 ms menjadi 31 ms pada 500 kontrak); pengelompokan laporan menambah di tempat.
- Halaman `/dashboard` menampilkan dashboard menurut peran. Teks lingkup workspace diperbarui.
- `npm run db:expiries` dan tombol pemeriksaan berkala juga mengirim pengingat akhir kontrak, satu kali per ambang.
- Pencatatan pembukaan dari halaman kontrak membuat gerainya.
- Uji `15-bidding`: pernyataan yang tidak stabil diperbaiki (UUID dibuang sebelum mencari deret digit). Uji `20-economics` membaca parameter fee yang aktif.
- Penjalan uji peramban (`tests/peramban/cdp.mjs`): tab uji dijaga tetap terlihat, karena saat layar mesin tidur bagian halaman yang di-stream tidak ditampilkan dan uji gagal secara acak (TD-99). Satu pemeriksaan `uji-m6.mjs` yang memakai angka tetap kini membandingkan layar dengan catatan database.
- Register: enam baris BI pada RTM lulus; enam baris M1 dan M2 yang menunggu operasi milestone belakang diperiksa ulang dan lulus; CT-089 dan CT-092 sampai CT-096 lulus; NFR-01 sampai NFR-10 diisi hasil ukur; `UAT.csv` memuat pemetaan uji otomatis; G07 ditutup dengan asumsi kerja.
- `DECISIONS.md` DEC-418 sampai DEC-427; `TECHNICAL_DEBT.md` TD-88 sampai TD-100, TD-29 selesai, TD-76 sebagian; `DEMO_GUIDE.md` bagian 8 dan 9; `FINANCIAL_METHODOLOGY.md` bagian 12; README dan `db/README.md`.

### Tidak diubah

- Berkas OpenAPI 0.9.0. Penyimpangan M6 (butir 52 sampai 59) dicatat pada `API_M6.md`.
- Database cloud dan deployment.
- Parameter: seluruhnya tetap berlabel demo. Tidak ada keputusan yang diubah menjadi terkonfirmasi.

### Temuan terbuka

- Status gerai hanya berubah lewat observasi orang: gerai dari kontrak yang sudah berakhir atau diakhiri tetap terhitung beroperasi sampai dicatat tutup (TD-98, perlu keputusan).
- Tinjauan aksesibilitas: atribut `lang` tidak mengikuti bahasa (TD-43), heading dan ukuran target sentuh, jalur API tak dikenal menjawab HTML (TD-100).

## 2026-12-23 • M5 • Commercial Transactions

Bukti RUN-20261223-07. Laporan di `milestones/M5.md` bagian 8. Dikerjakan dan diuji pada database lokal. Pada hari yang sama, atas instruksi pengguna: di-commit (`0d383a2`), migrasi 0018 sampai 0021 dipasang pada database cloud, lalu di-push (RUN-20261223-08).

### Ditambahkan

- Direct Negotiation (NEG-01): penawaran awal, counter offer dan revisi sebagai versi, masa berlaku, persetujuan dan penolakan, penarikan, perbandingan versi, riwayat versi dan persetujuan. Persetujuan hanya atas versi yang berlaku, dijaga aplikasi dan trigger database.
- Invitation-Based Bidding (NEG-02 sampai NEG-05): putaran, undangan, bid tertutup atas tarif sewa, tenggat menurut jam server, evaluasi, rekomendasi, penetapan oleh pemegang mandat, penerimaan pemenang, pengunduran diri, bid tunggal, seri, tanpa bid sah, pembatalan. Open Bidding tidak dibangun.
- Commercial Offer Optimization (OPT-03): tingkat penawaran pada Portfolio Optimization, penilaian per versi penawaran, perbandingan dengan alasan rekomendasi. Sewa tertinggi tidak otomatis direkomendasikan.
- Reservation Management (AST-05, AST-06): penahanan dari kesepakatan lengkap, lama dari parameter `transaction`, kedaluwarsa, pelepasan, pemeriksaan bentrokan pada Physical Cell, idempotency, banyak unit semua atau tidak sama sekali.
- Contract Management (CTR-01 sampai CTR-04): templat, naskah PDF, versi dokumen, tiga persetujuan, tanda tangan yang mengubah penahanan menjadi alokasi kontrak dalam satu transaksi, aktivasi, kedaluwarsa, pengakhiran, renewal, riwayat, lima tonggak terpisah.
- Document Security: dokumen kontrak privat dengan hak baca per permintaan, validasi berkas, versi dan riwayat akses.
- Migrasi 0018 sampai 0021 (17 tabel). 21 operasi kontrak API dan empat operasi di luar kontrak; 80 dari 96 operasi tersedia.
- Halaman workspace Bidding undangan dan Kontrak, serta bagian negosiasi, reservasi dan perbandingan penawaran pada halaman peluang. Teks dua bahasa pada `id-m5.ts` dan `en-m5.ts`.
- Uji: 26 uji unit, 37 uji integrasi (termasuk 50 pasangan reservasi serentak), empat uji API, uji peramban M5.
- Dokumen: `API_M5.md`, `ERD_M5.md` (dibangkitkan `scripts/docs/erd-m5.py`), `Brightspace_Paket_3_OpenAPI_M5_addendum.yaml`.

### Diubah

- Menutup, membatalkan atau mengubah unit sebuah peluang kini juga mengakhiri penawaran, penahanan dan kontrak yang sedang disusun atasnya dalam commit yang sama. Peluang dengan kontrak bertanda tangan tidak dapat ditutup dari pipeline.
- Status Selected, Reserved dan Won kini dicapai lewat kesepakatan, reservasi dan tanda tangan, tidak lewat transisi manual.
- `npm run db:expiries` dan tombol pemeriksaan pada halaman kualitas data juga menjalankan pemeriksaan berkala transaksi (putaran, penahanan, kontrak).
- Halaman Portfolio Optimization: tingkat Commercial Offer aktif; dua teks yang masih menyebut tingkat itu menunggu data diperbarui.
- Batas ukuran permintaan server action 11 MB untuk unggahan dokumen. `SpecForm` mendukung isian berkas dan tanggal-waktu.
- Uji peramban M3 menyatakan prasyarat parameter pasarnya sendiri; uji peramban M4 menunggu fakta tersimpan sebelum membuka ulang halaman.

### Diperbaiki sebelum penutupan

- Revisi bid dengan id bid milik peserta lain kini dijawab 404. Sebelumnya permintaan itu jatuh ke bid si pemanggil sendiri.
- Halaman peluang tidak lagi melebar pada layar 375 px.

### Diketahui

- G05, G06 dan G08 ditutup dengan asumsi kerja DEC-407 sampai DEC-417 yang menunggu review. Parameter transaksi berlabel demo.
- Utang baru TD-78 sampai TD-87. Yang paling penting: dokumen kontrak pada disk lokal tidak bertahan pada deployment serverless (TD-81).
- Realisasi pendapatan dan pembukaan outlet lewat API menunggu M6.

## 2026-12-23 • Setelah M4 • Data uji coba untuk mentor (DEC-406)

Bukti RUN-20261223-06.

### Ditambahkan

- `scripts/db/uji-coba.mjs` (`npm run db:uji-coba`): menghubungkan akun sintetis ke empat SPBU pilot dan ke brand Kopi Kenangan dan Tomoro Coffee berlabel "(simulasi uji coba)", dengan tiga brief terkonfirmasi. Idempoten; berjalan dalam satu transaksi dan dibatalkan seluruhnya bila satu langkah gagal. Diterapkan pada database development cloud.
- Daftar akun dan data terkait untuk peserta, di luar repository: `out/akun_uji_coba/Akun Uji Coba BrightMatch.xlsx` (tanpa password).

### Diketahui

- Pada database development, organisasi tenant01 dan tenant02 kini bernama brand uji coba. Langkah `DEMO_GUIDE.md` tetap berlaku; nama organisasi di layar berbeda dari tabel akun di panduan itu.

## 2026-12-23 • Setelah M4 • Foto pada deployment

Pada deployment Vercel pengguna, foto SPBU, foto lahan dan logo tidak tampil: rute `/foto/<sha>` membaca folder `../out/gambar` yang hanya ada di mesin pengembang (7,4 GB, di luar repository). Bukti RUN-20261223-05. TD-77.

### Diubah

- `/foto/<sha>` membaca salinan lokal dulu, lalu bucket Cloudflare R2 yang sudah diisi `unggah_r2.py` untuk bright-match (93.180 dari 93.182 berkas tercatat terunggah), lalu gambar pengganti. Modul baru `src/shared/photo-store.ts`, dependensi baru `aws4fetch` 1.0.20 (penandatangan permintaan S3, tanpa dependensi lain, versi yang sama dengan bright-match).
- Gambar pengganti kini diarahkan (307 ke `/assets/placeholder.webp`), tidak dibaca dari `public/`, karena berkas `public/` tidak ikut ke fungsi server pada deployment.
- Variabel `GAMBAR_DIR` dan `R2_*` dicatat di `.env.example`. Uji unit baru `tests/unit/photo-store.test.mjs`.

### Diketahui belum ada

- Uji pada deployment Vercel itu sendiri. Pengambilan dari bucket R2 sungguhan sudah lulus di mesin pengembang.

## 2026-12-23 • Setelah M4 • Koneksi database untuk host tanpa berkas sertifikat

Pengguna memasang aplikasi di Vercel dan mendapat `ENOENT ... var/supabase-ca.crt`: `DATABASE_URL` menunjuk berkas sertifikat yang hanya ada di mesin pengembang. Bukti RUN-20261223-02. DEC-405.

### Ditambahkan

- `DATABASE_CA_CERT`: sertifikat CA sebagai teks PEM atau base64. Bila diisi, `sslrootcert` pada URL diabaikan dan sertifikat diberikan langsung ke driver. Verifikasi server tetap penuh.
- `DATABASE_POOL_MAX`: ukuran pool per proses (bawaan 10).
- Empat uji unit pada `tests/unit/db-connection.test.mjs`. Bagian baru pada `db/README.md` dan `.env.example`.

### Diperbaiki (lanjutan, RUN-20261223-03)

Setelah variabel diisi, deployment pengguna masih gagal dengan `self-signed certificate in certificate chain`. Pesan yang sama muncul pada dua keadaan: `DATABASE_CA_CERT` tidak terbaca oleh deployment, atau isinya rusak saat ditempel (baris baru hilang atau menjadi spasi, atau ada tanda kutip). TLS mengabaikan sertifikat yang rusak tanpa pesan.

- `DATABASE_CA_CERT` kini dibangun ulang dari isi base64-nya dan diurai saat dibaca. Nilai yang rusak bentuknya diperbaiki; nilai yang tidak dapat dibaca ditolak dengan pesan yang jelas.
- Sertifikat server yang tidak dipercaya kini dilaporkan bersama asal sertifikat CA (variabel kosong, berkas `sslrootcert`, atau variabel yang isinya bukan CA server itu, dengan awal sidik jari SHA-256). Pesan tidak memuat URL maupun isi sertifikat.

### Diperbaiki (lanjutan, RUN-20261223-04)

Setelah TLS tersambung, deployment pengguna gagal dengan `relation "catalog_state" does not exist`. Keadaan yang sama direproduksi dengan `DATABASE_URL` tanpa parameter `search_path`: aplikasi mencari tabel di skema bawaan.

- Tabel yang tidak ditemukan pada database jauh yang URL-nya tidak memuat `search_path` kini dilaporkan bersama petunjuk untuk menambahkan parameter itu. Pesan asli server dipertahankan.

### Diketahui belum ada

- Penyimpanan berkas privat yang bertahan, aktivasi akun baru dan uji otomatis pada deployment (TD-77).

## 2026-12-23 • M4 • Commercial pipeline dan financial feasibility (Release 1)

Bukti RUN-20261223-01. M4 selesai dengan catatan. Release 1 ditinjau di `RELEASE_1_REVIEW.md`. Integrated MVP belum selesai: M5 dan M6 belum dimulai.

### Ditambahkan

- Modul `src/modules/pipeline`: peluang komersial dari kandidat lewat promosi oleh orang, pemilik, sumber lead, tindak lanjut, survei lokasi, linimasa, transisi beralasan, pencegahan duplikat, konfirmasi unit oleh dealer (MAT-10, OPP-01 sampai OPP-03).
- Simulasi finansial privat dengan rumus `fin-v1`: proyeksi, arus kas, titik impas, payback, NPV, IRR, skenario, sensitivitas, ringkasan kelayakan. Izin per metrik, pencabutan, riwayat akses, ekspor CSV (FIN-01 sampai FIN-04, G04).
- Proposal satu atau beberapa lokasi: pratinjau penerima, riwayat versi, PDF, pengiriman, jawaban per lokasi, revisi, penanda tinjau ulang (PRP-01 sampai PRP-03, MAT-09, sebagian ADM-04 dan GEO-09).
- Layanan berkas privat tanpa tautan pembawa hak (G08) dan penulis PDF internal `src/shared/pdf.ts`.
- Inbox dan percakapan per peluang dengan status baca dan lampiran (MSG-01, MSG-02).
- Penilaian Portfolio Optimization tingkat peluang dengan sewa dealer dan estimasi kontribusi Grup terpisah (OPT-02).
- Rencana kerja NFR untuk mitra aktif, terpisah dari rencana privat tenant (`plan.kept_by`, DEC-404).
- Halaman workspace Pipeline (daftar dan Kanban), Kelayakan Finansial, Proposal dan Inbox, dalam dua bahasa.
- 18 operasi kontrak `/api/v1` dan empat rute di luar kontrak (`API_M4.md`). 59 dari 96 operasi tersedia.
- Migrasi 0012 sampai 0017.
- Dokumen `FINANCIAL_METHODOLOGY.md`, `DEMO_GUIDE.md`, `RELEASE_1_REVIEW.md`, `API_M4.md`.
- Uji: unit `m4-domain` dan `m4-proposal`, integrasi 09 sampai 13, lima uji kontrak M4, uji peramban dua belas langkah `uji-m4.mjs`.

### Diubah

- `policy.ts`: tindakan pipeline, simulasi, proposal dan berkas; aturan pengelola rencana.
- `plans.ts`, halaman rencana dan teksnya: Officer menyusun rencana kerja NFR untuk mitra mana pun yang aktif.
- Portfolio Optimization: tingkat Commercial Opportunity aktif dan penilaian terbaru tiap peluang ditautkan.
- Navigasi workspace: menu Pipeline, Proposal, Kelayakan Finansial dan Inbox menurut role.

### Diperbaiki

- Kandidat dan promosi NFR tidak lagi membaca run sisi tenant; hanya hasil berperingkat yang menjadi kandidat (DEC-403).
- Halaman simulasi dan inbox tidak lagi melebar pada layar 375 px.
- Teks bantuan finansial disamakan dengan rumus; isian tahun investasi tambahan ditambahkan.
- Peringatan build tentang penelusuran berkas dinamis pada layanan berkas.

### Diketahui belum ada

- Email, gambar peta pada PDF, status Selected, Reserved dan Won, tugas tinjau ulang proposal, operasi yang dulu tertahan layanan berkas (TD-66 sampai TD-76).

## 2026-12-22 • Setelah M3 • Persiapan pindah database ke Supabase cloud

Atas instruksi pengguna (DEC-391). Data sudah disalin ke proyek Supabase pengguna dan terverifikasi identik, PostGIS 3.3.7 aktif di sana. Pengguna memutuskan tetap di region Tokyo; `switch` dijalankan dan aplikasi memakai database cloud. Tabel `poi` disusun ulang menurut indeks spasial di cloud (TD-65). Dampak kinerja tercatat di TD-64. Bukti di RUN-20261222-06.

### Ditambahkan

- `src/shared/db-connection.ts`: aturan koneksi. Host jauh wajib TLS terverifikasi, transaction pooler ditolak, parameter `search_path` pada URL dipasang pada setiap koneksi. URL lokal tidak berubah.
- `scripts/db/cloud.mjs` dan `npm run db:cloud`: `check`, `prepare`, `copy` (satu transaksi), `verify` (sidik isi per tabel), `switch`.
- `tests/unit/db-connection.test.mjs`: 9 uji aturan koneksi.
- `scripts/db/postgis.sh`: build PostGIS 3.6.4 dari sumber untuk klaster lokal. Hanya `fetch` yang teruji; `build` dan `install` belum pernah dijalankan.

### Diubah

- `src/shared/db.ts` dan `scripts/db/db.mjs` membuka koneksi lewat pembantu baru. `db:status` menyebut skema, lokal atau jauh, dan membedakan PostGIS tersedia dari PostGIS aktif.

### Tidak berubah

- Database uji, `db:reset` dan seluruh rangkaian uji tetap hanya berjalan pada klaster lokal.

## 2026-12-22 • M3 • Commercial intelligence dan portfolio optimization

Perubahan source, database dan dokumentasi atas instruksi pengguna (DEC-371). Halaman marketplace publik, Blue Ocean dan Red Ocean lama serta seluruh URL lama dipertahankan dan lulus regresi. Laporan lengkap di `milestones/M3.md` bagian 8, bukti di RUN-20261222-05.

### Ditambahkan

- Modul `intelligence`: geodesi WGS84, radius kumulatif dan pita jarak, agregasi tempat, estimasi penduduk, cakupan, enrichment berversi, profil lokasi, archetype, pembacaan pasar (GEO-01 sampai GEO-08, GEO-10).
- Workspace peta `/dashboard/geo` dengan delapan lapisan, cluster, pemuatan menurut kotak pandang, perbandingan lokasi dan shortlist geografis.
- Analisis lokasi dan Enhanced Best Use per SPBU: Actual vs Expected, Category Representation Gap, Demand Potential, Supply Intensity, matriks, kategori dan format yang direkomendasikan, faktor pendukung dan pembatas.
- Matching: screening delapan tahap, empat status kelayakan, lima indikator, bobot per kategori, sidik masukan, run sisi tenant dan sisi NFR, what-if, riwayat, feedback (MAT-01 sampai MAT-08).
- Modul `strategy`: rubrik AHP berversi, assessment tingkat Strategic Partner, kuadran, sensitivitas, Preliminary dan Validated, skenario ekonomi dengan dua baris uang terpisah (OPT-01, OPT-04 sampai OPT-07, ADM-03).
- Rencana ekspansi per brand dengan kandidat saling eksklusif, total tanpa hitung ganda, skenario dan selisihnya (EXP-01 sampai EXP-03). Outlet brand yang dideklarasikan, kanibalisasi dan gap ekspansi (GEO-05, GEO-06 sebagian).
- Konfigurasi analisis `/dashboard/analysis`: parameter, bobot dan rubrik berversi dengan alasan dan label demo atau approved.
- 13 operasi `/api/v1` (CT-039 sampai CT-051) dan rute `/api/v1/geo/map`.
- Migrasi 0009 sampai 0011 (21 tabel). Skrip `scripts/geo/*`, `scripts/db/evaluate.mjs`, `scripts/perf/m3.mjs`.
- Uji: 43 uji matematika, 29 uji integrasi, 5 uji kontrak, uji browser M3.
- Dokumen: SCORING_METHODOLOGY.md, GEOSPATIAL_METHODOLOGY.md, API_M3.md. DEC-371 sampai DEC-390, TD-50 sampai TD-61, G24 dan G25.

### Diubah

- `policy.ts` dan `navigation.ts`: hak dan menu M3. Admin tetap tanpa hak bisnis.
- Kriteria brief baru `own_outlet_distance_m`.
- Penjaga skema kolom skor memakai daftar izin eksplisit (DEC-374).
- `npm run db:reset` kini juga menulis konfigurasi demo.

### Diperbaiki

- Sebelas cacat yang ditemukan selama M3, antara lain kandidat nyata tanpa skor karena tarif listed, subtotal rencana yang menghitung ganda, dan lama periode 36 bulan yang terhitung 3,0027 tahun. Daftar di `milestones/M3.md` bagian 8.

### Belum diuji atau tertahan

- PostGIS: terblokir menunggu izin pemasangan (DEC-372).
- CT-038 `POST /brands/{id}/outlets`: tertahan layanan file.
- UAT U01, U04, U10 dan pengukuran NFR formal: belum dijalankan.
- Tingkat Commercial Opportunity dan Commercial Offer pada Portfolio Optimization: M4 dan M5.

## 2026-12-22 • M2 • Commercial master data dan data governance

Perubahan source, database dan dokumentasi. Identitas visual marketplace dan seluruh URL lama dipertahankan dan lulus regresi. Laporan lengkap di `milestones/M2.md` bagian 8, tinjauan rilis di `RELEASE_0_REVIEW.md`, bukti di RUN-20261222-04.

### Ditambahkan

- Tiga migrasi (0006 sampai 0008) dengan 27 tabel: sumber data dan crosswalk, isu dan riwayat perubahan, area, sel, unit, alokasi, tarif, okupansi, hak komersial, brand, format, brief.
- Modul `governance`: pipeline impor non-destruktif (manifest, staging, standardisasi, duplikat, crosswalk, rekonsiliasi, karantina, laporan, impor ulang idempoten, rollback), antrean isu, bukti per atribut, riwayat dengan tanggal berlaku dan tanggal dicatat (DGV-01, DGV-02, DGV-05).
- Modul `inventory`: SPBU, area, sel, unit, Flexible Space Allocation, lima cara tarif, empat fakta status terpisah, verifikasi, hak komersial, ledger alokasi atomik, pemeriksaan kontrak berakhir, katalog publik, shortlist dan perbandingan (AST-01 sampai AST-04, MKT-03 sampai MKT-05).
- Modul `partner`: prospek tanpa akun, kandidat mirip, impor massal, siklus hidup, penggabungan dan pembatalannya, brand, format, klasifikasi strategis, brief berversi dengan kriteria privat (PRT-01 sampai PRT-05, DGV-06).
- Workspace: aset, SPBU, unit, kualitas data, isu, laporan migrasi, mitra, brand, brief, lokasi tersimpan. 22 aksi policy baru.
- Marketplace: jalur cari dan ringkasan data di beranda, label status, cara tarif, "Belum tersedia", chip saringan, inventori per status, asal data, simpan lokasi (MKT-01, MKT-02).
- API v1: 12 operasi (`API_M2.md`).
- Perintah `npm run db:import` dan `npm run db:expiries`. Fixture M2 pada seed.
- Pengujian: `tests/integration/03-migration`, `04-inventory`, `05-partner`, `tests/unit/m2-domain`, empat uji kontrak M2, `tests/peramban/uji-m2.mjs`.
- `API_M2.md`, `RELEASE_0_REVIEW.md`.

### Diubah

- Halaman marketplace, peta dan Best Use membaca katalog dari database, bukan dari berkas JSON. Berkas `data/*.json` menjadi sumber impor.
- Saringan status menerima nilai 3 (Akan Tersedia) dan 4 (Perlu Konfirmasi).
- Halaman SPBU dan mandat menaut ke pengelolaan aset. Ringkasan workspace memuat kartu pekerjaan per role.
- Kerangka API dan Server Action menyegarkan katalog setelah setiap penulisan.
- `Brightspace_Paket_4_RTM.csv` (21 baris M2), `API_CHECKS.csv` (17 baris), `GAPS.csv` (G03, G08, G13, G16, G17, G19, G20, G21, ditambah G22 dan G23), `UAT.csv`, `NFR.csv`, `DECISIONS.md` (DEC-352 sampai DEC-370), `TECHNICAL_DEBT.md` (TD-40 sampai TD-49), `EVIDENCE.md`, `DEVELOPMENT_STATUS.md`, `IMPLEMENTATION_PLAN.md`, `milestones/M2.md`, README proyek dan `db/README.md`.

### Diperbaiki

- Katalog di memori dapat usang sampai satu detik setelah penulisan pada proses yang sama.
- Pemeriksaan kontrak berakhir belum terhubung ke aplikasi.
- Uji AC-003 bergantung pada urutan berkas uji.

### Belum diuji atau tertahan

- Lima operasi API M2 tertahan layanan file (TD-42).
- UAT U01 sampai U03 dan pengukuran NFR formal belum dijalankan.
- Uji browser untuk koreksi luas, keputusan klasifikasi strategis dan penggabungan mitra belum ada.

## 2026-12-22 • M1 • Platform foundation

Perubahan source, database baru dan dokumentasi. Marketplace existing dipertahankan dan lulus regresi. Laporan lengkap di `milestones/M1.md` bagian 8. Revisi git lokal `c5dd7a3` (baseline) sampai `657ac1c`.

### Ditambahkan

- Database PostgreSQL pengembangan dan uji pada cluster proyek, lima migrasi berversi, seed fixture sintetis (DEC-338).
- Modul `platform`: lima role, policy terpusat, akun, sesi, link sekali pakai, organisasi, keanggotaan, PIC tunggal, claim, mandat, transfer PIC, notifikasi, audit.
- Autentikasi: registrasi mandiri tenant dan dealer, verifikasi email, undangan akun internal, aktivasi, lupa dan ganti password, daftar dan pencabutan sesi, aktivasi dan penonaktifan akun (AUTH-01, AUTH-02, AUTH-03).
- Onboarding tiga langkah dengan simpan dan lanjut, Basic Business Profile Level 1 dan Level 2 (ORG-05).
- Workspace per role: ringkasan, organisasi, SPBU dan mandat, tinjauan, jejak audit, kelola akun, notifikasi, profil akun, keamanan (ORG-01 sampai ORG-04, ADM-01, ADM-02).
- Dua bahasa: kamus `id` dan `en`, pemilih bahasa, format mata uang, tanggal dan angka (CORE-02).
- API v1: 16 operasi dengan CSRF, Idempotency-Key, If-Match dan schema Error (`API_M1.md`).
- Kotak surat sandbox `/dev/mailbox`, hanya di luar mode produksi (DEC-333).
- Pengujian: integration test, contract test dengan validasi schema OpenAPI, suite browser pada instans uji tersendiri.
- Repository git lokal, `.env.example`, `db/README.md`.
- `API_M1.md`: operasi yang tersedia dan penyimpangan dari kontrak.

### Diubah

- Login mengembalikan pengguna ke halaman asal (CORE-01). Modal login existing dipertahankan.
- Dashboard lama diganti workspace baru di route group `(workspace)`.
- Best Use, Kontak SPBU dan navbar membaca akun dari sesi database.
- Harga sewa di detail lahan mengikuti bahasa.
- README proyek: cara menjalankan, akun, susunan kode.
- `Brightspace_Paket_4_RTM.csv`: status 12 baris M1. `API_CHECKS.csv`: status CT-001 sampai CT-018.
- `DECISIONS.md` (DEC-338 sampai DEC-351), `TECHNICAL_DEBT.md` (TD-27 sampai TD-39, tujuh butir selesai), `GAPS.csv`, `EVIDENCE.md` (RUN-20261222-03), `DEVELOPMENT_STATUS.md`, `IMPLEMENTATION_PLAN.md`, `milestones/M1.md`.

### Dihapus

- Penyimpanan akun dan sesi di berkas JSON beserta skrip `npm run akun-uji`. Berkas datanya sendiri dibiarkan di disk (TD-30).
- Role `spbu` dan ikatan `spbuId`. Diganti role `dealer` dengan mandat lewat claim.

### Diperbaiki

- Halaman workspace melebar pada layar 375 px.
- Harness browser: port tetap dan proses Chrome tersisa (TD-20).
- `favicon.ico` 404.
- Tiga ketidaksesuaian response API terhadap kontrak (logout, `fields`, `profile`).

### Belum selesai

- Empat AC lulus sebagian karena merujuk operasi M3 sampai M5 (DEC-332).
- Isi halaman marketplace existing belum dua bahasa (TD-28).
- PostGIS belum terpasang.
- Empat keputusan menunggu pengguna: DEC-339, DEC-340, DEC-341, DEC-347.

### Bukti

- RUN-20261222-03: type check bersih, 22 dari 22 unit test, 19 dari 19 integration test, 10 dari 10 contract test, 158 dari 158 pemeriksaan browser tanpa error console.

## 2026-12-22 • M0 • Existing system assessment dan development preparation

Tidak ada perubahan source aplikasi, data atau database. Hanya dokumentasi. Rekomendasi akhir: CONDITIONALLY READY FOR M1 (lihat `milestones/M0.md`).

### Ditambahkan

- `EXISTING_SYSTEM_ASSESSMENT.md`: arsitektur, autentikasi, akses data, pengujian, kesesuaian blueprint, klasifikasi komponen.
- `FEATURE_INVENTORY.md`: 13 fitur existing dengan status, sumber data dan cakupan uji.
- `DATA_ASSESSMENT.md`: struktur, identifier, duplikat, nilai kosong dan nol, geospasial, kesiapan migrasi.

### Diubah

- `milestones/M0.md`: ditulis ulang sebagai laporan akhir M0 sesuai lingkup instruksi (DEC-336).
- `IMPLEMENTATION_PLAN.md`: blok M0 diganti hasil aktual, slice M1-0 ditambahkan, bagian 10 persiapan pengembangan.
- `DEVELOPMENT_STATUS.md`: status M0, hasil baseline, koreksi angka nilai kosong dan nol.
- `TECHNICAL_DEBT.md`: TD-20 sampai TD-26, koreksi TD-16, target slice dipindah ke M1-0.
- `DECISIONS.md`: DEC-335 sampai DEC-337.
- `GAPS.csv`: G19 sampai G21, isi G12 diperbarui.
- `EVIDENCE.md`: blok RUN-20261222-02.
- `milestones/M1.md` dan `milestones/M2.md`: prasyarat dan slice fondasi disesuaikan.

### Dikoreksi

- "912 baris tanpa luas" dan "10.755 baris tanpa daya listrik" pada dokumen awal kurang tepat. Yang benar: luas bernilai 0 pada 912 baris, daya kosong pada 6.221 baris dan bernilai 0 pada 4.534 baris.

### Bukti

- RUN-20261222-02: type check bersih, 10 dari 10 unit test lulus, build produksi berhasil tanpa peringatan, 75 dari 75 pemeriksaan browser lulus pada percobaan kedua (percobaan pertama gagal karena masalah environment), source dan data tidak berubah.

## 2026-12-22 • Persiapan dokumentasi (sebelum M0)

Tidak ada perubahan source aplikasi, data atau database.

### Ditambahkan

- `DEVELOPMENT_STATUS.md`: potret kondisi proyek, klasifikasi requirement, ketidaksesuaian dokumentasi dan repository.
- `IMPLEMENTATION_PLAN.md`: vertical slice M0 sampai M6, pemetaan 24 business rule, strategi pengujian.
- `TECHNICAL_DEBT.md`: TD-01 sampai TD-19.
- `CHANGELOG.md`: berkas ini.
- `milestones/M0.md` sampai `milestones/M6.md`: rencana dan kerangka laporan per milestone.

### Diubah

- `DECISIONS.md`: DEC-324 sampai DEC-334 ditambahkan. Isi awal dipertahankan.
- `GAPS.csv`: G09 sampai G18 ditambahkan. G01 sampai G08 tidak diubah.
- `EVIDENCE.md`: blok RUN-20261222-01 (inspeksi baseline) ditambahkan di bawah template.

### Tidak diubah

- Paket 1 sampai 4, OpenAPI, RTM, API_CHECKS.csv, NFR.csv, UAT.csv, MASTER_PROMPT.md, README.md.

### Bukti

- RUN-20261222-01: 10 unit test lulus, type check bersih, halaman publik menjawab 200. Build dan suite browser belum dijalankan pada sesi ini.

## 2026-12-22 • Paket dokumentasi diterima

- Paket dokumentasi v0.9 (14 berkas) ditempatkan pengguna di `docs/brightmatch`.

## Sebelum 2026-12-22 • Baseline brightspace-v2 0.1.0

Riwayat ini dirangkum dari README proyek, bukan dari version control.

- Replika marketplace Brightspace: beranda, pencarian SPBU dan lahan, detail, mitra, about.
- Login replika dengan tiga role, dashboard ringkas, kelola akun untuk admin.
- Peta jelajah lahan `/map/lahan`.
- Setelah login: sapaan di navbar, formulir Kontak SPBU (hanya validasi), Best Use Recommendation di detail SPBU.
