# Panduan demo Release 1 • BrightMatch

Terakhir diperbarui: 23 Desember 2026 • Berlaku untuk: M4 (Release 1) • Bukti uji: RUN-20261223-01

Panduan ini menuntun satu orang menjalankan alur demonstrasi Release 1 dari awal sampai akhir, dengan berpindah role lewat login manual. Seluruh data pada alur ini adalah data sintetis berlabel "simulasi". Tidak ada angka di sini yang berasal dari data Pertamina.

Alur ini adalah demonstrasi Release 1. Negosiasi, bidding, reservasi, kontrak dan laporan BI belum dibangun (M5 dan M6), jadi demo berhenti pada dibukanya percakapan komersial.

## 1. Persiapan

1. Jalankan aplikasi dari folder `brightspace-v2`:

   ```
   npm run db:migrate     # sekali, memasang tabel M4 pada database development
   npm run dev            # http://localhost:3220
   ```

2. Siapkan dua jendela peramban (satu biasa, satu privat) agar perpindahan role lebih cepat. Satu jendela pun cukup: keluar lalu masuk lagi.
3. Password akun sintetis ada di berkas lokal `var/akun-sintetis.txt`. Jangan menyalinnya ke dokumen, tangkapan layar atau obrolan.

| Peran pada demo | Email akun sintetis | Organisasi |
|---|---|---|
| NFR Officer | `officer.uji@brightspace.test` | NFR Pertamina (simulasi) |
| NFR Manager | `manager.uji@brightspace.test` | NFR Pertamina (simulasi) |
| Corporate Tenant (PIC) | `tenant01@brightspace.test` | PT Brand Uji Satu (simulasi) |
| Dealer Owner bermandat | `dealer01@brightspace.test` | Dealer Uji Satu (simulasi) |
| Dealer Owner tanpa mandat | `dealer02@brightspace.test` | Dealer Uji Dua (simulasi) |
| Technical Administrator | `admin.uji@brightspace.test` | — |

Catatan database development (DEC-406, sejak 23 Desember 2026): untuk uji coba mentor, organisasi `tenant01` dan `tenant02` bernama "Kopi Kenangan (simulasi uji coba)" dan "Tomoro Coffee (simulasi uji coba)", dan `dealer01` juga memegang mandat atas empat SPBU pilot. Brand Uji, SPBU Simulasi S1 dan unit FX-* tetap ada, jadi langkah di bawah tetap berlaku. Data ini dipasang dengan `npm run db:uji-coba`; database uji tidak memuatnya.

Data yang dipakai: merek Brand Uji dengan format Booth, SPBU Simulasi S1 (nomor 9900001) dan unit `FX-A` serta `FX-B`. `dealer01` memegang mandat atas SPBU Simulasi S1.

## 2. Alur dua belas langkah

Setiap langkah menyebut siapa yang masuk, halaman yang dibuka, tindakan, dan hasil yang seharusnya terlihat.

| No | Role | Halaman | Tindakan | Yang terlihat |
|---|---|---|---|---|
| 1 | Officer | Mitra (`/dashboard/partners`) | Cari "Brand Uji Satu", buka profilnya. | Profil mitra dengan merek Brand Uji. NFR mengenali calon mitra. |
| 2 | Tenant | Merek → format Booth | Ubah judul kebutuhan, simpan draf, lalu konfirmasi. | Brief terkonfirmasi dengan nomor versi baru. Hanya PIC yang dapat mengonfirmasi. |
| 3 | Dealer 01 | Unit `FX-A` (`/dashboard/units/…`) | Isi catatan pemeriksaan lalu verifikasi unit. | Unit berstatus terverifikasi dan tersedia. |
| 4 | Officer | Pencocokan → format Booth | Tekan Jalankan pencocokan resmi. | Halaman run sisi NFR. Run sisi tenant tidak dipakai NFR. |
| 5 | Officer | Hasil run, lalu Pipeline (`/dashboard/pipeline`) | Lihat peringkat, lalu buka Pipeline. | Lokasi berperingkat dengan alasan. Di Pipeline, lokasi itu tampil sebagai kandidat. Belum ada peluang yang terbentuk sendiri. |
| 5b | Officer | Pipeline | Centang unit, isi periode, pemilik dan langkah berikutnya, lalu promosikan. | Peluang berstatus Qualified. Unit menunggu konfirmasi dealer dan proposal masih ditahan. Kandidat yang sama tidak ditawarkan lagi. |
| 6 | Manager | Peluang (`/dashboard/pipeline/…`) | Isi enam faktor penilaian lalu simpan. Ulangi sekali dengan nilai berbeda. | Sewa dealer dan estimasi kontribusi Grup tampil sebagai dua baris terpisah, yang kedua berlabel simulasi. Riwayat memuat dua penilaian. Portfolio Optimization menautkan penilaian terbaru. |
| 7 | Officer | Rencana Ekspansi (`/dashboard/plans`) | Buat rencana kerja untuk Brand Uji, lalu tambahkan lokasi dari hasil run. | Rencana kerja NFR berisi lokasi tersebut. Tenant tidak melihat rencana ini. |
| 7b | Dealer 01 | Pipeline → peluang | Konfirmasi unit untuk periode peluang. | Unit terkonfirmasi. Dealer tidak melihat nama tenant, proposal, simulasi maupun penilaian NFR. |
| 8 | Officer | Peluang → Buat proposal | Lengkapi isi komersial dan catatan internal, buka pratinjau penerima dan pratinjau PDF, lalu kirim. | Pratinjau dan PDF tidak memuat catatan internal. Setelah dikirim, isi dibekukan sebagai versi 1 dan peluang berstatus Proposed. |
| 9 | Tenant | Notifikasi, lalu Proposal (`/dashboard/proposals`) | Buka proposal dan unduh PDF. | Proposal versi terkirim, dengan jenis sewa (final atau indikatif) dan tanda data simulasi. Tanpa catatan internal. |
| 10 | Tenant | Kelayakan Finansial (`/dashboard/finance`) | Isi sepuluh angka dasar (lihat bagian 3 panduan ini) lalu hitung. | Proyeksi, arus kas, titik impas, payback, NPV, IRR, tiga skenario dan sensitivitas. Bagian lanjutan terlipat sampai dibuka. |
| 10b | Tenant | Simulasi | Beri izin metrik Status kelayakan dan NPV kepada Officer, lalu cabut izin NPV. | Officer hanya membaca metrik yang masih diizinkan. Riwayat akses mencatat siapa membuka apa. |
| 11 | Tenant | Proposal | Terima lokasi untuk dibahas (atau tolak atau minta revisi dengan alasan). | Jawaban tersimpan per lokasi. Peluang berstatus Negotiating. Jawaban bukan reservasi dan bukan kontrak. |
| 12 | Tenant, lalu Officer | Peluang → Percakapan, lalu Inbox (`/dashboard/inbox`) | Tenant membuka percakapan dan menulis pesan. Officer membalas. | Percakapan hanya terlihat oleh pesertanya, dengan tanda belum dibaca. Pesan tidak mengubah status apa pun. |

Langkah 5b, 7b dan 10b bukan bagian dari dua belas langkah pada instruksi, tetapi diperlukan agar alurnya sah: peluang hanya lahir lewat promosi oleh orang, proposal tidak dapat dikirim sebelum dealer mengonfirmasi unitnya, dan NFR tidak membaca hasil finansial tanpa izin.

## 3. Angka contoh untuk langkah 10

Angka ini adalah contoh hitung Paket 2 bagian 11. Hasil di layar harus sama dengan tabel kanan, karena perhitungannya dapat direproduksi.

| Masukan | Nilai | | Hasil | Nilai |
|---|---|---|---|---|
| Investasi awal | Rp100.000.000 | | Omzet per tahun | Rp600.000.000 |
| Transaksi per hari | 100 | | Arus kas per tahun | Rp45.000.000 |
| Nilai rata-rata transaksi | Rp20.000 | | NPV | Rp11.908.340 |
| Hari operasi per tahun | 300 | | IRR | 16,65% |
| HPP | 55% | | Payback | 2,22 tahun |
| Biaya operasi per tahun | Rp159.000.000 | | Omzet titik impas | Rp500.000.000 |
| Sewa per tahun | Rp60.000.000 | | Status | Memenuhi kriteria (NPV ≥ 0, kriteria bawaan) |
| Management fee per tahun | Rp6.000.000 | | | |
| Horizon | 3 tahun | | | |
| Tingkat diskonto | 10% | | | |

Untuk menunjukkan bahwa masukan kosong tidak dianggap nol, kosongkan Sewa per tahun lalu hitung: hasil tidak dihitung dan layar menyebut angka yang kurang. Rumus lengkap ada di `FINANCIAL_METHODOLOGY.md`.

## 4. Pemeriksaan kerahasiaan yang dapat diperagakan

| Peragaan | Cara | Hasil yang benar |
|---|---|---|
| NFR tidak membaca masukan finansial | Masuk sebagai Officer, buka Kelayakan Finansial. | Hanya metrik yang diizinkan tenant yang tampil. Tidak ada masukan. |
| Izin per orang | Masuk sebagai Manager, buka alamat simulasi yang sama. | Halaman tidak ditemukan: izin diberikan kepada Officer, bukan kepada Manager. |
| Pencabutan berlaku seketika | Tenant mencabut izin NPV, Officer memuat ulang. | NPV hilang, Status kelayakan tetap ada. |
| Dealer dan admin tidak punya jalur | Masuk sebagai dealer atau admin, buka alamat simulasi atau proposal. | Halaman tidak ditemukan, dan menu Proposal serta Kelayakan Finansial tidak ada. |
| Catatan internal tidak terkirim | Bandingkan halaman proposal sisi Officer dan sisi tenant. | Catatan internal, penilaian NFR dan skenario fee hanya ada di sisi Officer. |
| Skor NFR tidak tampil ke tenant | Tenant membuka halaman peluang. | Status memenuhi tampil, skor sisi NFR tidak. |
| Dealer lain tertutup | Masuk sebagai `dealer02`, buka alamat peluang. | Halaman tidak ditemukan. |
| Berkas tanpa tautan lepas | Salin alamat unduh PDF, buka tanpa sesi. | Ditolak. Alamat hanya bekerja untuk pihak yang berhak pada saat itu. |

## 5. Mengulang demo

- Demo dapat diulang dengan unit lain (`FX-B`) atau periode lain. Kombinasi format, periode dan unit yang sama membuka peluang yang sudah ada, tidak membuat yang kedua.
- Untuk mengosongkan seluruh data development dan mulai dari fixture: `npm run db:reset`. Perintah ini menghapus semua data pada skema aplikasi di database development, jadi jalankan hanya bila memang ingin mulai dari awal.
- Uji otomatis alur ini: `npm run uji-peramban` (seluruh rangkaian) atau `HANYA=m4 npm run uji-peramban`. Uji memakai database uji lokal, bukan database development.

## 6. Batasan yang perlu disampaikan saat demo

- Semua angka adalah simulasi. Bobot, ambang, skenario fee dan kriteria kelayakan bawaan berlabel demo dan belum disahkan sebagai kebijakan.
- Proposal dikirim sebagai notifikasi di dalam aplikasi. Belum ada email.
- PDF proposal belum memuat gambar peta.
- Status Selected, Reserved dan Won belum dapat dicatat. Negosiasi formal, bidding, reservasi dan kontrak adalah cakupan M5. Sejak M5 keempatnya tersedia pada lingkungan lokal (bagian 7); deployment Release 1 belum memuatnya.
- Alur ini diuji otomatis pada database uji lokal (RUN-20261223-01). Pada database development, alur dijalankan dengan mengikuti tabel di atas secara manual.

## 7. Lanjutan M5 • transaksi komersial (lingkungan lokal)

Sejak 23 Desember 2026 M5 juga terpasang pada database cloud dan deployment, tetapi di sana belum ada data transaksi M5 dan dokumen kontrak tidak bertahan (TD-81), sehingga demo M5 tetap dianjurkan pada lingkungan lokal. Untuk itu jalankan aplikasi pada database uji lokal: `npm run uji-peramban` (membangun database uji dan menjalankan seluruh skenario), lalu `npm run start:lokal` dan buka `http://localhost:3223`. Akun sama dengan bagian 1; password ada di `var/akun-sintetis.txt`. Setelah rangkaian uji, database itu sudah berisi satu negosiasi yang disepakati, satu putaran bidding yang selesai, satu kontrak yang diakhiri dan satu renewal, sehingga setiap halaman dapat dibuka tanpa mengulang langkahnya.

Negosiasi sampai kontrak, melanjutkan langkah 12 (peluang berstatus Negotiating):

| No | Role | Halaman | Tindakan | Yang terlihat |
|---|---|---|---|---|
| 13 | Dealer 01 | Peluang, bagian Negosiasi | Buka penawaran awal: sewa per unit, periode, jadwal bayar. | Versi 1 berlaku dengan masa berlakunya. Persetujuan dealer tercatat, persetujuan tenant ditunggu. |
| 14 | Tenant | Peluang | Ajukan penawaran balik dengan sewa lain. | Versi 2 berlaku, versi 1 berstatus digantikan, perubahan sewa disebut pada riwayat. |
| 15 | Dealer 01 | Peluang | Setujui versi yang berlaku. Coba juga menyetujui versi 1 dari halaman yang belum dimuat ulang. | Persetujuan atas versi lama ditolak. Setelah kedua pihak menyetujui versi yang sama, peluang menjadi Selected. |
| 16 | Dealer 01 atau Tenant | Peluang, bagian Reservasi | Tahan ruang. | Peluang menjadi Reserved dengan batas waktu dari parameter transaksi (demo: 72 jam). |
| 17 | Officer | Peluang, bagian Perbandingan penawaran | Nilai versi yang disepakati dengan enam kriteria. | Sewa tertinggi dan rekomendasi ditandai terpisah, dengan alasannya. Kontribusi Pertamina berlabel simulasi. |
| 18 | Officer | Peluang, lalu Kontrak (`/dashboard/contracts`) | Susun kontrak dari templat, lalu ajukan untuk ditinjau. | Kontrak draf dengan dokumen PDF versi 1 dan syarat dari versi yang disepakati. Officer tidak memiliki tombol persetujuan. |
| 19 | Tenant, Dealer 01, Manager | Kontrak | Masing-masing menyetujui versi dokumen yang ditinjau. | Tiga persetujuan atas versi yang sama: kontrak disetujui. Ruang masih berupa reservasi. |
| 20 | Manager | Kontrak | Catat tanda tangan: tanggal dan salinan PDF bertanda tangan. | Kontrak Signed, peluang Won, reservasi berubah menjadi alokasi kontrak. Tonggak Won dan Signed tercapai, Active belum. |
| 21 | Manager | Kontrak | Aktifkan (hanya setelah tanggal efektif tiba), catat pembukaan outlet. | Kontrak Active. Outlet Operational tercatat tersendiri, Revenue Realized tetap belum dicatat. |
| 22 | Manager | Kontrak | Susun renewal untuk periode berikutnya, atau akhiri kontrak dengan alasan. | Renewal adalah kontrak baru yang menunjuk kontrak asal. Pengakhiran memendekkan alokasi sampai tanggal berakhir. |

Bidding undangan:

| No | Role | Halaman | Tindakan | Yang terlihat |
|---|---|---|---|---|
| B1 | Dealer 01 | Peluang tanpa penawaran berjalan | Siapkan putaran: ketentuan, sewa minimum, batas waktu. | Putaran berstatus persiapan, bid tertutup, hanya tarif sewa yang dikompetisikan. |
| B2 | Dealer 01 | Bidding undangan (`/dashboard/bidding`) | Undang dua organisasi tenant yang memiliki peluang atas objek yang sama, lalu buka putaran. | Putaran tidak dapat dibuka dengan satu peserta. Setelah dibuka penyelenggara hanya melihat jumlah bid. |
| B3 | Tenant peserta | Bidding undangan | Kirim bid. | Bid sendiri tampil sebagai versi 1. Nama dan nilai peserta lain tidak tampil. |
| B4 | Dealer 01 | Putaran, setelah batas waktu | Evaluasi, lalu tetapkan pemenang dengan alasan. | Perbandingan terbuka setelah batas waktu. Rekomendasi tidak mengikat siapa pun. |
| B5 | Tenant pemenang | Putaran | Terima penetapan (atau mengundurkan diri dengan alasan). | Bid menjadi kesepakatan pada peluang pemenang (Selected). Peserta lain diberi tahu tanpa nama dan nilai pemenang. |

Yang perlu diketahui saat memeragakan:

- Bidding memerlukan dua organisasi tenant terverifikasi, masing-masing dengan peluang atas unit dan periode yang sama. Fixture dasar hanya menyiapkan satu; uji peramban membuat organisasi kedua berlabel simulasi.
- Batas waktu putaran harus paling sedikit sejauh parameter transaksi (demo: 24 jam), sehingga B4 tidak dapat diperagakan pada hari yang sama kecuali Manager menerbitkan parameter transaksi dengan waktu minimum yang lebih pendek pada halaman Pengaturan analisis.
- Aktivasi kontrak ditolak sebelum tanggal efektif tiba. Itu perilaku yang dimaksud.
- Semua angka dan nama pada lingkungan ini sintetis. Parameter transaksi berlabel demo.

## 8. Lanjutan M6 • pemantauan, kontribusi ekonomi dan BI (lingkungan lokal)

M6 belum terpasang pada database cloud dan deployment sampai pengguna memutuskan migrasi `0022` sampai `0024`. Peragakan pada lingkungan lokal seperti bagian 7. Melanjutkan langkah 21 (kontrak Active):

| No | Role | Halaman | Tindakan | Yang terlihat |
|---|---|---|---|---|
| 23 | Tenant | Kontrak, bagian Pemantauan | Mulai persiapan gerai, catat satu langkah persiapan. | Gerai berstatus persiapan. Kontrak aktif belum berarti gerai beroperasi. |
| 24 | Tenant | Outlet & pemantauan, halaman gerai | Catat pembukaan aktual. | Pembukaan tercatat satu kali dan formulirnya hilang. Gerai menjadi beroperasi. |
| 25 | Tenant | Halaman gerai | Catat pengamatan tanpa omzet, lalu satu pengamatan dengan omzet yang tidak dibagikan. | Pengamatan tersimpan. Omzet kosong tampil "tidak diisi", bukan 0. Omzet yang diisi berlabel hanya untuk organisasi tenant. |
| 26 | Dealer 01 | Halaman gerai yang sama | Buka pengamatan, catat pengamatan dari sisi pemegang mandat. | Dealer melihat status dan catatan, tidak melihat omzet maupun kolomnya. Status operasional mengikuti pengamatan terbaru. |
| 27 | Officer | Kontrak, bagian Kontribusi ekonomi | Baca nilai kontrak. | Sewa terkontrak seluruhnya untuk pemegang mandat. Kontribusi Pertamina kosong karena belum ada hak tercatat. |
| 28 | Manager | Kontrak | Catat hak Pertamina: management fee Rp6 juta per tahun, dengan bukti. | Hak menjadi nilai terkontrak Pertamina. Sewa tetap milik pemegang mandat. |
| 29 | Officer | Kontrak | Catat penerimaan fee Rp6 juta dari Pertamina Retail, lalu laporan yang sama dari PPN. | Satu peristiwa dengan dua rujukan. Total Pertamina tetap Rp6 juta. |
| 30 | Officer | Kontrak | Catat laporan ketiga dengan nilai berbeda. | Peristiwa ditahan, keluar dari semua total, dan isu rekonsiliasi terbuka. Officer tidak dapat memutuskannya. |
| 31 | Manager | Kontrak | Putuskan rekonsiliasi dengan alasan. | Peristiwa masuk total satu kali. |
| 32 | Officer | Outlet & pemantauan, bagian Atribusi | Klasifikasikan pembukaan. Coba klasifikasi yang tidak didukung jejak. | Klasifikasi yang tidak didukung ditolak dengan sebabnya. Yang didukung tersimpan dengan alasan. |
| 33 | Officer | Kualitas data | Jalankan pemeriksaan berkala dua kali. | Pengingat kontrak dikirim sekali per ambang. Pengulangan tidak mengirim lagi. |
| 34 | Tenant, Dealer 01 | Outlet & pemantauan, pemantauan kontrak | Nyatakan rencana memperpanjang. | Rencana tercatat. Tidak ada kontrak baru dan tidak ada ruang yang ditahan. |
| 35 | Manager | Dashboard, lalu Laporan & BI | Baca sepuluh bagian dashboard, buka laporan, turun dari kota ke SPBU, minta tanggal sebelum catatan pertama. | Empat jenis nilai berdampingan tanpa total gabungan. Occupancy bersama penyebut, pengecualian dan tanggal acuan. Tanggal terlalu awal dijawab "data belum tersedia". |
| 36 | Tenant, Dealer 01, Admin | `/dashboard/reports` | Coba buka laporan. | Ditolak. Admin tidak memiliki dashboard bisnis. |

Yang perlu disampaikan:

- Pada data nyata seluruh unit belum diverifikasi, sehingga occupancy tampil "belum dapat diukur". Pada fixture uji beberapa unit sudah diverifikasi agar angkanya dapat diperagakan.
- Tidak ada grafik tren dan tidak ada estimasi inkremen. Layar menyebut alasannya.
- Ambang pengingat dan jendela perpanjangan berlabel demo.

## 9. Demonstrasi end-to-end lima flow (Release 2)

Kelima flow dijalankan utuh oleh `tests/integration/22-release2.test.mjs` (7 test, RUN-20261223-09), dari lead sampai gerai dibuka, lalu keadaan akhirnya diperiksa lintas modul. Layar yang dipakai tiap flow diuji oleh uji peramban M4 sampai M6. Untuk memeragakannya di layar, gunakan langkah bagian 2, 7 dan 8 dengan urutan berikut.

| Flow | Pemicu | Langkah di layar | Hasil yang diperiksa uji |
|---|---|---|---|
| F01 • NFR Strategic Partnership | Officer mempromosikan kandidat sebagai lead keluar NFR | 1 sampai 12, 13 sampai 21, 23 sampai 32 | Satu fee dari dua sumber dihitung sekali. Sewa ke pemegang mandat. Atribusi Assisted karena proposal diterima lewat platform. |
| F02 • Tenant Expansion | Tenant mencatat minatnya sendiri atas unit rekomendasi | Tenant mencatat minatnya atas unit dari halaman rekomendasinya, dealer mengonfirmasi, lalu 13 sampai 21 dan 23 sampai 25 | Omzet tenant tetap privat dan tidak terlihat dealer. Atribusi Generated. Riwayat ekspansi memuat kontrak dan pembukaannya. |
| F03 • Dealer Commercialization | Dealer menyiapkan unit, NFR memverifikasinya, lead rujukan dealer | Dealer: kelola aset dan tarif. Officer: verifikasi unit. Lalu 13 sampai 21 dan 23 sampai 24 | Occupancy berubah bersama penyebutnya. Dealer lain ditolak. Atribusi Organic karena platform tidak mengambil langkah material. |
| F04 • Contract Renewal | Kontrak mendekati akhir | 33, 34, lalu 22 (renewal) dan 19 sampai 20 untuk kontrak perpanjangan | Akhir kontrak lama sama dengan awal kontrak baru, tanpa irisan. Sewa lama tidak berubah. Gerai yang sama. Retensi dihitung saat perpanjangan ditandatangani. |
| F05 • Competitive Commercial Offering | Dealer membuka bidding undangan | B1 sampai B5, lalu 16 sampai 21 dan 23 sampai 24 | Bid tertutup sampai tenggat. Pemegang mandat memilih, Officer tidak. Pemenang menahan ruang, peserta lain tidak dapat menahan. |

Keadaan akhir yang diperiksa setelah kelima flow: tidak ada dua alokasi aktif pada sel dan periode yang sama, lima gerai beroperasi, cohort berjumlah benar, nilai kontrak dan realisasi tidak tercampur, dan setiap keputusan orang tercatat pada jejak audit dengan pelakunya.

Batas peragaan langsung:

- F04 memerlukan kontrak yang berakhir dalam jendela pengingat. Pada demo sehari, kontrak seperti itu disiapkan oleh fixture uji; ia tidak dapat dibuat dan dijalankan sampai akhir masanya dalam satu sesi.
- F05 memerlukan tenggat minimum putaran (demo: 24 jam). Uji memakai jam uji; pada layar, tahap setelah tenggat diperagakan pada putaran yang disiapkan sehari sebelumnya atau setelah Manager menerbitkan parameter transaksi yang lebih pendek.
- Aktivasi kontrak hanya dapat dilakukan setelah tanggal efektif tiba.

## Riwayat dokumen

| Tanggal | Perubahan |
|---|---|
| 2026-12-23 | Dibuat pada M4. |
| 2026-12-23 | M5: bagian 7 ditambahkan (transaksi komersial pada lingkungan lokal). |
| 2026-12-23 | Bagian 7: catatan bahwa M5 kini terpasang di cloud dan deployment; demo tetap dianjurkan lokal. |
| 2026-12-23 | M6: bagian 8 (pemantauan, ekonomi dan BI) dan bagian 9 (lima flow end-to-end untuk Release 2) ditambahkan. |
