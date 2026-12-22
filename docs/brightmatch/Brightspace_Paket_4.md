
# 01  /  DEVELOPMENT READINESS • Brightspace • Paket 4


>BrightMatch    /    Phase 11–12    /    v0.9    /    22 Desember 2026


Keputusan yang perlu diambil sekarang adalah kesiapan memulai pekerjaan pertama. Rekomendasi saya adalah menyiapkan baseline regresi setelah scope terkait disepakati. Pilot dengan data aktual masih memerlukan mandat, izin data dan bukti pengujian.


## Isi paket

| Artefak | Kegunaan |
|---|---|
| Panduan ini | Menetapkan urutan rilis, cara menguji keputusan bisnis, syarat siap kerja dan bukti untuk review. |
| Backlog dan RTM | 94 baris yang menghubungkan epic, user story, tugas, ID Paket 1, BR Paket 2, API terkait dan acceptance criteria Given–When–Then. |
| Test register | 10 pemeriksaan kualitas, 96 pemeriksaan kontrak API, skenario lintas role dan register kesenjangan desain. Semua berstatus Belum diuji atau Terbuka. |
| Folder dokumentasi | Salinan referensi Paket 1–3, OpenAPI, panduan AI, master prompt, template bukti dan keputusan. Tempatkan di docs/brightmatch dalam salinan kerja yang disetujui. |

## Kesimpulan review


Empat role bisnis cukup untuk demonstrasi utama. Untuk menguji bidding tertutup, gunakan dua akun Corporate Tenant pada dua perusahaan berbeda. Akun admin teknis tetap terpisah. Uji transfer PIC memakai satu penerus tambahan tanpa dua PIC aktif bersamaan.


>Seluruh estimasi, urutan, prioritas dan release gate dalam Paket 4 adalah usulan. Pemetaan dokumen tidak membuktikan aplikasi berfungsi. Belum ada perubahan source, migrasi, build atau uji runtime.


# 02  /  PRODUCT BACKLOG • Urutan delivery untuk satu developer


>Usulan iterasi berdurasi satu minggu kerja efektif, dengan asumsi 25 jam fokus per minggu, satu developer dan bantuan AI. Setiap rentang mencakup review serta pengujian lapisan terkait. Kalibrasi ulang setelah dua iterasi.

| Milestone | Lingkup dan dependensi | Bukti keluar |
|---|---|---|
| M0 • 1 minggu | Setelah persetujuan scope awal, periksa instruksi repository, inventarisasi data dan baseline existing. | Build, typecheck dan regresi yang tersedia terdokumentasi. Fixture aman dapat direset. |
| M1 • 2–3 | M0 → akses, bilingual, akun, organisasi dan kewenangan. Siapkan audit minimum sejak awal. | Empat role dapat login. Uji negatif pada klaim, sesi lama dan akses lintas organisasi. |
| M2 • 2–4 | M1 → katalog, alokasi, rekonsiliasi dan brief. Kerjakan claim dengan master sintetis dahulu. | Satu unit aktif, satu tanpa tarif dan satu konflik. Impor ulang tidak menggandakan data. |
| M3 • 3–5 | M2 → GIS, matching, partner, opportunity assessment dan expansion plan. | Bandingkan dua format. Jelaskan kegagalan syarat, skor dan perubahan kuadran. |
| M4 • 2–3 | M3 → pipeline, simulasi, proposal dan inbox. Tinjau dampak perubahan unit pada proposal. | Dua unit dapat ditawari. Tenant menolak satu dan membatasi data finansial. |
| M5 • 3–5 | M4 → direct, bidding, offer assessment, hold, kontrak dan renewal. | Satu jalur berhasil. Jalur pesaing tertahan. Bid terlambat dan kontrak tidak valid ditolak. |
| M6 • 2–3 | M5 → opening, BI, atribusi, hardening, UAT dan rehearsal pemulihan. | Demo lengkap, bukti uji, daftar defect dan keputusan kesiapan pilot. |

## Estimasi perencanaan


Jumlah 15–24 minggu efektif atau 375–600 jam. Angka ini adalah alokasi awal per milestone, belum didukung velocity. Waktu tunggu persetujuan, akses sumber, pelaksanaan pilot dan production rollout dihitung terpisah.


# 03  /  DEPENDENCY ANALYSIS • Rilis dan jalur kritis


## Delivery bertahap

| Rilis | Kriteria demonstrasi | Batas klaim |
|---|---|---|
| R0 • M0–M2 | Pengguna mencari SPBU, mengklaim aset, melengkapi brief dan melihat kualitas data. | Belum dapat menjanjikan ranking atau transaksi. |
| R1 • M3–M4 | NFR mengusulkan partner, memilih lokasi, memeriksa kelayakan dan mengirim proposal dengan data privat terlindungi. | Preview untuk mentor. Gunakan data sintetis. Belum memenuhi Integrated MVP. |
| R2 • M5–M6 | Empat role menyelesaikan dua jalur transaksi, kontrak, monitoring dan renewal. | Kandidat Functional MVP setelah seluruh Must yang berlaku lulus. |
| R3 • Pilot | Validasi ulang otorisasi, data, target kualitas, pembanding bisnis, pemulihan dan penanggung jawab. | Pilot terbatas sesuai izin. Production tetap menjadi keputusan IT dan pemilik bisnis. |

## Dependensi yang mudah terlewat


1. Kerjakan ledger sel fisik dan uji konflik pada M2 memakai fixture persetujuan. Ulangi dengan transaksi nyata di lingkungan uji pada M5. Jangan menunggu halaman bidding selesai untuk menguji integritas.


2. Jadikan bobot, brief, rubric dan catchment berversi sebelum menyimpan ranking. Simpan ID evaluasi pada proposal. Perubahan tarif harus menandai keputusan yang perlu ditinjau.


3. Kontrak, pembukaan dan fee memakai peristiwa terpisah. Tentukan ID peristiwa serta kunci deduplikasi sejak M2 agar dashboard M6 dapat ditelusuri.


4. Gunakan data sintetis ketika sumber eksternal belum tersedia. Pertahankan status belum diverifikasi pada hasil yang memerlukan bukti nyata.


## Jika waktu demo dipercepat


Demonstrasikan R1 dengan penjelasan batas kemampuan. Dahulukan satu brand, dua format dan tiga SPBU. Tunda fitur Should yang terdokumentasi. Pertahankan pengujian privasi, keputusan wajib dan integritas transaksi pada setiap rilis.


# 04  /  TEST STRATEGY • Lapisan pengujian dan bukti

| Lapisan | Fokus | Bukti minimum |
|---|---|---|
| Unit | Mandatory screening, normalisasi sewa, AHP, NPV, interval dan status. | Fixture kecil, hasil presisi penuh, nilai batas dan alasan kegagalan. |
| Integration | Constraint alokasi, rollback, impor ulang, keanggotaan, persetujuan, pencabutan grant dan outbox. | Perbandingan keadaan sebelum dan sesudah. Simpan request ID dan jumlah objek terkait. |
| Contract | 96 operasi OpenAPI. Validasi request, response, status, error, parameter dan scope per objek. | Hasil schema check dan contoh tersamarkan. Tandai jika schema terlalu longgar untuk business rule. |
| E2E | Lima jalur F01–F05. Mulai ulang sesi per aktor. Uji perpindahan bahasa, URL langsung dan perubahan hak. | Rekaman atau screenshot tersamarkan per checkpoint. Periksa data akhir lintas modul. |
| Security dan privacy | Isolasi organisasi, version check, reset, unduhan, grant, sealed bid dan akses admin. | Akun uji sendiri pada lingkungan berizin. Pastikan tidak ada isi privat dalam respons, log atau file. |
| Performance dan recovery | Uji NFR-01–10, beban GIS dan proses antrean. Pulihkan database beserta referensi file. | Distribusi waktu, konfigurasi beban, error, waktu pemulihan dan selisih peristiwa. |
| UAT | Officer, Manager, dealer dan tenant menilai manfaat hasil serta kewenangan. | Pemilik skenario mencatat diterima, ditolak atau perlu revisi beserta alasan. |

## Frekuensi yang diusulkan


Setiap perubahan menjalankan unit test dan regresi modul terkait. Sebelum merge, tambahkan integration dan contract test untuk operasi terdampak. Sebelum rilis, ulangi semua jalur kritis pada data yang direset, lalu jalankan uji beban di lingkungan terpisah.


# 05  /  TEST DATA STRATEGY • Fixture dan nilai pembanding


>Gunakan nama, lokasi, dokumen dan angka sintetis. Semua fixture dapat dikembalikan ke kondisi awal. Dilarang memakai kredensial dari arsip clone atau mengirim email ke peserta nyata saat demo.

| Fixture | Isi dan hasil pembanding |
|---|---|
| S1 • siap | A 40 m² dan B 60 m², C gabungan A+B. A Rp60 juta per tahun, B Rp5 juta per bulan. A dan B setara setelah normalisasi. Periode Januari–Desember 2027. |
| S2 • perlu bukti | Luas 90 m² dan tarif kosong. Jika tarif wajib, tampilkan Insufficient Data. Setelah tarif Rp60 juta dikonfirmasi, evaluasi ulang. |
| S3 • konflik | Kontrak lewat waktu, ruang masih ditempati. Tidak dapat ditawarkan sampai rekonsiliasi. Tambahkan dua baris berkode sama untuk uji mapping. |
| Brand Uji | Booth minimal 6 m² dan Café minimal 80 m². Plafon Rp60 juta per tahun. A lolos luas Booth dan gagal Café. Daya listrik tidak menjadi minimum. |
| GIS dan matching | 20 POI dalam 500 m dan 65 dalam 1 km memberi 45 pada pita kedua. Skor 80, 70, 90, 60, 100 dengan bobot 25, 25, 30, 10, 10 persen memberi 80,5. |
| AHP | Rasio 4, 2, 1 memberi CR nol. X = 77,14 dan Y = 71,43. Turunkan bobot pertama Y menjadi 3,6 lalu normalisasi. Y = 69,70. Ambang demo 70. |
| Finansial | Arus −100, 45, 45, 45 juta pada 10% memberi NPV Rp11,91 juta dan IRR sekitar 16,65%. Arus tahunan 18 juta memberi NPV −Rp55,24 juta. |
| Nilai Grup | Bid A Rp60 juta dan B Rp66 juta dengan fee tetap Rp6 juta. Selisih fee nol. Dua referensi pelaporan pembayaran yang sama hanya dihitung sekali. |

## Toleransi


Bandingkan nilai sebelum pembulatan untuk gate. Toleransi tampilan dua desimal maksimal 0,01 satuan yang ditampilkan. Jumlah unit, status, otorisasi dan nilai transaksi rupiah utuh harus tepat.


# 06  /  UAT • F01 • Demo utama lintas role


>Mulai dari keadaan bersih. Gunakan sesi terpisah M, O, D, T1 dan T2. Admin A hanya menyiapkan akun. Catat ID opportunity, versi proposal, offer dan kontrak pada setiap langkah.

| ID • aktor | Langkah | Hasil yang harus terlihat |
|---|---|---|
| U01 • O dan M | Officer mengusulkan Brand Uji tanpa akun. Manager meninjau status strategis. | Brand bisa dinilai awal. Ranking personal masih tertahan. |
| U02 • T1 | Klaim perusahaan, konfirmasi brief Booth dan Café. Pilih bahasa EN lalu ID. | Dua versi kebutuhan dapat dibedakan. Nominal dan kepemilikan konsisten. |
| U03 • D | Konfirmasi S1 dan bukti tarif. Tinjau S2 dan S3. | S1 siap. S2 perlu konfirmasi tarif. S3 belum bisa ditawarkan. |
| U04 • O dan M | Jalankan matching, bandingkan hasil, simpan plan dan uji perubahan bobot Y. | A gagal untuk Café. Perubahan kuadran dapat ditelusuri. Shortlist belum membuka opportunity. |
| U05 • O | Promosikan A dan B sebagai dua item terpisah. Pratinjau lalu kirim proposal ke T1. | Satu proposal dan dua lokasi. Catatan internal dan input keuangan tidak ikut terkirim. |
| U06 • T1 | Simulasikan dua skenario. Bagikan status saja ke O. Tolak B dan lanjutkan A. | O hanya melihat status. M tidak melihat grant O. B ditutup terpisah. |
| U07 • D dan T1 | Negosiasikan A, sepakati versi final, buat hold, hasilkan draft dan catat bukti final. | A dan C tertahan. B bebas. Won tidak menaikkan outlet operasional. |
| U08 • O dan M | Catat pembukaan lalu masukkan dua referensi atas satu fee. Buka BI per tanggal. | Satu outlet dan satu fee. Jika referensi ambigu, tahan agregasi dan tampilkan issue. |

## Bukti akhir


NFR Manager memeriksa jejak dari ringkasan ke sumber. Dealer memeriksa alokasi. Tenant memeriksa isi yang dibagikan. Catat hasil per langkah dan ulangi pemeriksaan terdampak setelah koreksi.


# 07  /  UAT • F02–F05 • Jalur alternatif dan konflik

| ID • pemilik | Prosedur setelah reset | Kriteria penerimaan |
|---|---|---|
| U09 • F02 Tenant | T1 memilih S2 setelah tarif dikonfirmasi, lalu D menolak lokasi. | Tidak ada reservasi. Tenant dapat kembali ke alternatif. Alasan tersimpan sesuai izin. |
| U10 • F03 Dealer | D menawarkan A lalu mencoba mengelola SPBU di luar mandat. O meninjau Best Use. | A dapat diproses. Perubahan lintas mandat ditolak. Prospek tanpa brief hanya mendapat analisis kategori. |
| U11 • F04 Renewal | O meninjau kontrak 2027. D dan T1 memilih renewal 2028 pada Rp66 juta. | Akhir eksklusif 1 Januari 2028 tidak berbenturan dengan periode baru. Tarif 2027 masih Rp60 juta. |
| U12 • F05 Dealer | D memiliki mandat terverifikasi. Buat round untuk A. Undang T1 dan T2 sebelum dibuka. Keduanya mengirim bid sendiri. | Kedua penawaran sah. Sebelum close, peserta tidak bisa membaca harga lain. Setelah close hanya evaluator berwenang yang dapat membandingkan. |
| U13 • F05 Tenant | Ulangi dengan waktu server T−1 detik, T dan T+1 detik. T adalah deadline yang sama untuk semua peserta. | Hanya versi valid sebelum T yang dinilai. Revisi terlambat tidak menghapus versi sah sebelumnya. |
| U14 • F05 Pemilih | Uji tanpa bid valid, satu bid valid dan dua bid seri. Ulangi saat pemenang mundur. | Tidak ada pemilihan otomatis. Catat pembatalan, review atau aturan seri yang diumumkan. Evaluasi ulang mandat sebelum memilih pengganti. |
| U15 • F05 Dealer | Kirim permintaan reservasi A dan C bersamaan dalam 50 putaran yang direset. Ulangi request pemenang dengan kunci sama. | Tepat satu sukses per pasangan valid, satu konflik 409. Replay tidak membuat hold baru. Tidak ada alokasi parsial. |

## Catatan batas uji


Jika tidak ada mandat yang sah, hentikan alur sebelum undangan. Untuk demo gunakan bukti sintetis yang jelas diberi label. Ketentuan tenggat dan hold tetap mengikuti keputusan yang disetujui untuk rilis.


# 08  /  DESIGN REVIEW • Kesenjangan sebelum implementasi


>Temuan lintas Paket 1–3 berikut memerlukan keputusan desain. Referensi endpoint terkait dalam RTM tidak menjamin seluruh kebutuhan sudah terwakili pada OpenAPI.

| Gap | Dampak | Usulan penyelesaian |
|---|---|---|
| G01 • PIC | Penerus memakai email baru. Jalur aktivasi penerus dan pemutusan sesi lama belum lengkap. | Undangan transfer satu kali, bukti penerimaan dan pergantian atomik sebelum akses aktif. |
| G02 • Mandat | Data ownership tidak membuktikan pihak yang berwenang. Jalur pencabutan mandat belum eksplisit. | Definisikan pencabutan, expiry dan pemeriksaan ulang saat commit. |
| G03 • Brief | Konfirmasi tersedia. Pencabutan dan penandaan hasil terkait masih belum eksplisit. | Tambahkan lifecycle versi dan transisi revoke. Uji perubahan pada ranking serta proposal lama. |
| G04 • Keuangan | Endpoint simulasi menerima arus kas. Komponen omzet, biaya dan pajak belum terwakili sebagai input tersimpan. | Tentukan perhitungan di sisi tenant atau perluas kontrak server privat. Tetapkan cara reproduksi hasil. |
| G05 • Bidding | Kebijakan akses harga, pembatalan round dan mundur setelah award perlu dipertegas. | Pisahkan status award dan withdraw bid. Tetapkan release, audit dan review pengganti. |
| G06 • Kontrak | Won saat pencatatan, Active saat tanggal efektif. Jalur pengesahan dan pengalihan hold belum terperinci. | Pastikan satu commit untuk alokasi kontrak dan Won. Tambahkan bukti persetujuan sebelum aktivasi. |
| G07 • BI | Laporan agregat belum menyediakan seluruh komponen cohort, waktu penawaran dan renewal. | Definisikan denominator per outlet dan tanggal observasi. Tambahkan drill-down sesuai scope. |
| G08 • File | Tautan download memiliki expiry sementara izin dapat dicabut lebih awal. | Akses file sensitif melalui pemeriksaan grant per permintaan. Uji URL lama setelah pencabutan. |

## Prioritas


Tutup gap yang memengaruhi story sebelum status Ready. Jika suatu gap belum terjawab, pekerjaan lain yang independen tetap dapat berjalan setelah persetujuan scope masing-masing.


# 09  /  QUALITY GATES • Kapan pekerjaan siap dan selesai


## Definition of Ready • per story


1. Pemilik produk menyepakati kebutuhan, status keputusan U yang terkait, prioritas dan batas perubahan. Tidak ada pertanyaan terbuka yang mengubah hasil penerimaan untuk story ini.


2. ID requirement, BR, user story, dependensi, aktor dan objek akses cocok. Ada contoh sukses, penolakan dan nilai batas. Tentukan bukti yang akan disimpan.


3. Pastikan fixture tersedia, versi API dan jalur UI jelas, serta keputusan data privat, audit dan rollback telah ditinjau. Pecah story jika terlalu besar untuk satu iterasi.


## Definition of Done • per story


Perubahan ditinjau terhadap scope. Build, pemeriksaan tipe, regresi terkait, happy path serta kasus negatif lulus pada environment uji. Periksa akses langsung, pesan kesalahan dua bahasa, riwayat dan pemulihan bila relevan. Lampirkan bukti dengan versi dan pemilik review. Perbarui dokumentasi serta status RTM. Story yang belum diuji tetap terbuka.

| Severity | Contoh | Keputusan rilis usulan |
|---|---|---|
| S0 • Kritis | Kebocoran informasi finansial, akses tanpa mandat, alokasi ganda, kerusakan data. | Hentikan rilis, isolasi dampak, pulihkan keadaan dan uji ulang seluruh jalur terdampak. |
| S1 • Tinggi | Penawaran salah versi, angka ganda, kegagalan alur utama tanpa alternatif aman. | Tahan rilis terkait sampai diperbaiki dan hasil regresi tersedia. |
| S2 • Sedang | Fungsi sekunder gagal dengan alternatif aman. | Catat dampak, pemilik, jadwal dan keputusan penerimaan risiko. |
| S3 • Rendah | Ketidakkonsistenan visual tanpa dampak keputusan. | Masuk backlog perbaikan dengan bukti. |

## Keputusan rilis


Usulan Go untuk R2 mensyaratkan seluruh Must dalam scope lulus, nol S0/S1 terbuka, alur UAT utama diterima serta setiap penundaan tercatat. R3 menambah izin data, mandat, target kualitas, restore dan pemilik operasional.


# 10  /  FIRST ITERATION • Rencana M0 dan pedoman AI


>Dokumentasi repository dirancang untuk ditempatkan di docs/brightmatch. Folder paket tidak menimpa AGENTS.md dan tidak membawa credential, sesi atau ekspor data aktual.

| Hari usulan | Tugas M0 | Output untuk review |
|---|---|---|
| 1 | Baca instruksi lokal, baseline produk, versi runtime dan manifest. Periksa perbedaan checkout dengan archive. | Daftar asumsi dan batas penggunaan data. |
| 2 | Petakan jalur homepage, pencarian, detail, peta, login dan kontak. Periksa suite existing setelah diizinkan. | Laporan baseline dengan hasil dan kendala aktual. |
| 3 | Siapkan spesifikasi data sintetis, alokasi A/B/C, empat role dan dua perusahaan tenant. | Fixture manifest dan prosedur reset yang dapat diperiksa. |
| 4 | Telusuri satu story akses dari Paket 1 ke BR, API, UI serta bukti yang diperlukan. Review G01 dan G02. | Story pertama yang memenuhi DoR atau daftar blocker yang spesifik. |
| 5 | Review temuan, estimasi ulang M1, tetapkan scope pertama dan risiko. | Keputusan Ready atau Hold beserta pemilik penyelesaian. |

## Aturan kolaborasi


Gunakan satu story atau perubahan kecil per tugas. Sebutkan keputusan eksplisit yang berlaku dan asumsi yang masih terbuka. Pertahankan perubahan milik pengguna. Jangan memodifikasi artefak sumber agar pengujian tampak lulus. Saat terdapat konflik antara proposal teknis dan kebutuhan bisnis, catat konflik dan ikuti keputusan pengguna terbaru.


## Master prompt dan handoff


Gunakan MASTER_PROMPT.md untuk sesi perencanaan atau implementasi yang telah disetujui. Lampirkan ID ticket, batas izin, daftar hasil uji aktual dan perubahan dokumentasi. Gunakan EVIDENCE.md untuk mencatat hal yang belum diperiksa.


# 11  /  DECISION LOG • Penutupan Phase 11 dan 12


## Phase 11 • Acceptance Criteria & Testing


Cakupan desain menghubungkan 94 kelompok requirement dengan 94 skenario awal, 10 target kualitas, 15 langkah UAT dan 96 pemeriksaan kontrak. Satu skenario per kelompok memberi titik awal. Validasi seluruh cabang, kasus negatif dan setiap field tambahan tetap diperlukan saat story dirinci.


Empat role bisnis dan admin terpisah mengikuti keputusan terdahulu. Pengujian dua perusahaan, data uji dan ambang rilis adalah rekomendasi. Identitas reviewer, lingkungan uji, spesifikasi mandat dan persetujuan angka target perlu dipastikan sebelum pilot.


## Phase 12 • Development Roadmap


Urutan M0–M6 menjaga alur NFR sebagai prioritas. Estimasi mengasumsikan developer tunggal dengan bantuan AI. Kapasitas kerja nyata, waktu review, akses enrichment dan jadwal demo belum dikunci. Evaluasi ulang proyeksi setelah dua iterasi memakai jumlah story diterima, waktu pengerjaan dan jam koreksi.

| ID usulan | Keputusan untuk review | Pemilik usulan |
|---|---|---|
| DEC-319 | Gunakan alur UAT terpisah untuk demo utama dan kompetisi dua tenant. | Product owner dan NFR |
| DEC-320 | Pakai M0–M6 dan R0–R3 dengan prioritas integritas serta akses. | Product owner |
| DEC-321 | Gunakan DoR, DoD dan severity sebagai gate. Simpan bukti per versi. | Developer dan reviewer |
| DEC-322 | Jadikan G01–G08 sebagai dependensi lokal. Jangan menyatakan semua story Ready sebelum review. | Pemilik modul |
| DEC-323 | Kalibrasi ulang estimasi usai dua iterasi dan pisahkan waktu tunggu eksternal. | Product owner |

## Status akhir


Dokumentasi empat paket tersedia untuk review. DEC-305–318 tetap usulan, begitu pula DEC-319–323. Tahap berikutnya adalah review scope M0 dan G01–G02 sebelum perubahan aplikasi. Tidak ada bukti runtime yang diklaim lulus.
