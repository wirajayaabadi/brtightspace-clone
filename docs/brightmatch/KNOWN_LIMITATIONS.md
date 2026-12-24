# Keterbatasan yang Diketahui • BrightMatch (Release 2)

Status: berlaku untuk keadaan kode pada penutupan M6 • Terakhir diperbarui: 23 Desember 2026

Dokumen ini merangkum hal yang **belum** dilakukan, **tidak** dijamin atau **sengaja dibatasi** pada Integrated Commercial MVP. Rinciannya ada di `TECHNICAL_DEBT.md` (TD), `GAPS.csv` (G) dan `DECISIONS.md` (DEC). Bila dokumen ini berbeda dari ketiganya, register itulah yang berlaku dan dokumen ini perlu diperbaiki.

Cara membaca kolom **Jenis**:

- **Data**: keterbatasan berasal dari data yang tersedia, bukan dari kode.
- **Kebijakan**: menunggu keputusan pemilik bisnis. Yang berjalan saat ini adalah asumsi kerja.
- **Fungsi**: perilaku yang belum dibangun atau dibatasi.
- **Operasional**: cara aplikasi dijalankan, dipasang dan dipulihkan.
- **Pengujian**: hal yang belum dibuktikan oleh uji.

## 1. Yang paling perlu diketahui sebelum memakai angka

| No | Keterbatasan | Jenis | Akibat bagi pembaca | Rujukan |
|---|---|---|---|---|
| 1 | Seluruh bobot, ambang, rubric, skenario fee dan parameter pemantauan berlabel **demo**. Belum ada satu pun versi yang disahkan NFR Manager sebagai kebijakan. | Kebijakan | Skor, kuadran, estimasi kontribusi dan tenggat pengingat adalah hasil hitung yang dapat direproduksi, bukan kebijakan resmi Pertamina. | G25; DEC-376 sampai DEC-385; DEC-418 |
| 2 | Seluruh unit hasil impor berstatus **belum diverifikasi**. Occupancy komersial hanya dihitung atas unit yang terverifikasi dan layak. | Data | Pada data nyata penyebut occupancy saat ini 0, sehingga laporan menampilkan "belum dapat diukur" sampai dealer dan NFR memverifikasi unit. Ini bukan occupancy 0%. | DEC-421; RUN-20261223-09 |
| 3 | Belum ada data historis dan data pembanding sebelum BrightMatch dipakai. | Data | Tidak ada tren. Incremental Economic Contribution **tidak diestimasi**. Laporan untuk tanggal sebelum catatan pertama menjawab "data belum tersedia" (422 `history_unavailable`), bukan angka nol. | DEC-424; AC-090 |
| 4 | Empat kelas nilai (estimasi, simulasi, kontrak, realisasi) ditampilkan berdampingan dan tidak pernah dijumlahkan. Realisasi hanya berasal dari peristiwa ekonomi yang dicatat orang dengan referensi pembayaran. | Fungsi | Nilai kontrak bukan penerimaan. Tidak ada integrasi dengan sistem pembayaran: referensi diketik oleh NFR. | DEC-422; DEC-423 |
| 5 | Sewa unit DODO adalah milik pemegang mandat (dealer). Yang dihitung sebagai milik Pertamina hanyalah hak yang dicatat sebagai *entitlement* pada kontrak oleh NFR Manager. | Kebijakan | Besaran management fee dan revenue sharing belum disahkan. Tanpa entitlement tercatat, kontribusi Pertamina atas kontrak itu ditampilkan kosong, bukan nol. | DEC-423; aturan bisnis 21 |
| 6 | Omzet tenant opsional dan hanya dapat diisi tenant. Tenant memilih apakah NFR boleh melihatnya. Dealer tidak pernah melihatnya. | Kebijakan | Kinerja gerai dibaca dari status operasional dan observasi manual. Kolom omzet yang kosong tidak dihitung sebagai penjualan nol. | DEC-419; AC-089 |
| 7 | Data lingkungan memakai Overture Maps (tempat) dan WorldPop (penduduk bermukim). Penduduk bukan footfall. Tidak ada data mobilitas. | Data | Lokasi transit tanpa data mobilitas tidak dibaca sebagai permintaan rendah, tetapi juga tidak dapat dinilai tinggi. | G12; GEOSPATIAL_METHODOLOGY.md |
| 8 | Aplikasi adalah **replika prototipe** dengan akun sintetis dan data uji coba berlabel. Tidak terhubung ke Brightspace asli, SSO, sistem kontrak atau sistem keuangan Pertamina. | Operasional | Tidak ada transaksi nyata. Jangan mengetik password Pertamina di replika. | DEC-329; DEC-406 |

## 2. Pemantauan gerai dan kontrak (M6.1)

| Keterbatasan | Jenis | Rujukan |
|---|---|---|
| Satu rantai kontrak (kontrak dan perpanjangannya) memiliki satu gerai. Kontrak yang mencakup unit di lebih dari satu SPBU belum dapat disusun. | Fungsi | DEC-418; TD-80 |
| Tanggal buka dicatat satu kali dan tidak dapat diubah lewat layar. Koreksi memerlukan keputusan tentang jalur koreksi beraudit. | Fungsi | DEC-418; TD-88 |
| Pengingat akhir kontrak (180, 90 dan 30 hari, parameter demo) dibuat saat pemeriksaan harian dijalankan. **Belum ada penjadwal**: pemeriksaan dijalankan NFR Officer dari halaman kualitas data atau lewat `npm run db:expiries`. | Operasional | TD-45; DEC-420 |
| Pengingat hanya berupa notifikasi di dalam aplikasi. Tidak ada email. | Operasional | TD-36; TD-67 |
| Pergantian hari memakai tanggal database (UTC), sehingga "hari ini" berganti pukul 07.00 WIB. | Fungsi | TD-79 |
| Minat perpanjangan tidak menahan ruang dan tidak memberi prioritas. Perpanjangan baru dihitung ketika kontrak perpanjangan ditandatangani. | Kebijakan | DEC-420; TD-86; DEC-310 |
| Isu komersial yang dibuka sistem (misalnya penerimaan yang belum terekonsiliasi) berjudul bahasa Indonesia saja. | Fungsi | TD-91 |
| **Status gerai hanya berubah lewat observasi orang.** Bila kontrak berakhir atau diakhiri tanpa perpanjangan, gerai tetap berstatus terakhir yang diamati. Kartu "gerai beroperasi" dapat memuat gerai tanpa kontrak berjalan sampai seseorang mencatat observasi "tutup". Belum ada penanda atau isu otomatis untuk keadaan itu. | Fungsi • perlu keputusan | DEC-418; TD-98 |

## 3. Kontribusi ekonomi (M6.2)

| Keterbatasan | Jenis | Rujukan |
|---|---|---|
| Deduplikasi penerimaan memakai kontrak, jenis nilai dan tanggal pembukuan. Dua laporan dengan nilai sama untuk kunci yang sama dianggap satu penerimaan. Dua pembayaran nyata yang kebetulan sama pada hari yang sama harus dipisahkan oleh NFR Manager. | Kebijakan | DEC-422 |
| Nilai yang berbeda antara dua sumber menahan peristiwa itu dari semua total dan membuka isu rekonsiliasi. Hanya NFR Manager yang memutuskan. Selama ditahan, total realisasi lebih rendah dari uang yang mungkin sudah diterima. | Fungsi | DEC-422; U08 |
| Revenue sharing hanya dicatat bila ada angka. Tidak ada perhitungan otomatis dari omzet. | Kebijakan | DEC-423 |
| Manfaat ekonomi dealer dihitung dari sewa pada kontrak dan penerimaan sewa yang dicatat. Biaya dealer tidak dimodelkan. | Fungsi | DEC-423 |
| Laporan ekonomi belum dapat diekspor ke berkas. | Fungsi | TD-92 |

## 4. Business intelligence dan atribusi (M6.3 dan M6.4)

| Keterbatasan | Jenis | Rujukan |
|---|---|---|
| Definisi G07 (penyebut, pengecualian, tanggal acuan, cohort) adalah asumsi kerja yang belum disahkan. | Kebijakan | G07; DEC-421; DEC-425 |
| Laporan untuk tanggal acuan lampau membaca kontrak dan alokasi pada tanggal itu, tetapi **penahanan sementara dan status siklus hidup unit dibaca menurut keadaan hari ini**. | Fungsi | TD-89 |
| Atribusi (Generated, Assisted, Organic, Unknown) diturunkan dari sumber lead dan jejak di sistem. Peluang tanpa jejak diklasifikasikan Unknown, tidak ditebak. Keputusan manual oleh NFR tercatat beserta alasannya. | Kebijakan | DEC-424; AC-088 |
| Time to Offer, Qualified Tenant Interest, konversi dan retensi dihitung hanya dari peristiwa yang tercatat sejak sistem dipakai. Pada data yang sedikit, angka ditampilkan bersama penyebutnya. | Data | DEC-424 |
| Dashboard tidak memiliki grafik tren. Semua tampilan berupa angka, tabel dan matriks pada satu tanggal acuan. | Fungsi | DEC-425 |
| Dashboard NFR Manager dan laporan nasional dihitung ulang pada setiap permintaan (tanpa cache). Satu pengguna: p95 0,2 sampai 0,4 detik. Dua puluh pengguna serentak pada laptop uji: p95 1,5 sampai 1,9 detik. | Operasional | TD-90; PERFORMANCE_REPORT.md |
| Rincian laporan per kota dikirim utuh (438 kota) agar jumlahnya dapat ditelusuri ke angka nasional. | Fungsi | PERFORMANCE_REPORT.md bagian 5 |

## 5. Daftar panjang

| Keterbatasan | Jenis | Rujukan |
|---|---|---|
| Daftar gerai, kontrak, isu dan riwayat ditampilkan 50 baris per halaman. Pembagian halaman dilakukan setelah seluruh baris dalam lingkup pembaca diambil dari database. | Fungsi | TD-76; TD-93 |
| Halaman pipeline memuat paling banyak 200 peluang terbaru dan memberi tahu bila ada yang tidak dimuat. Papan Kanban menampilkan peluang yang dimuat saja. | Fungsi | TD-76 |
| Daftar kandidat matching di workspace masih dibatasi 300 baris. | Fungsi | TD-76 |

## 6. Operasional dan pemasangan

| Keterbatasan | Jenis | Rujukan |
|---|---|---|
| Perusahaan tanpa akun hanya dapat dilayani sampai pembahasan: Officer mencatat kebutuhan dan jawaban proposalnya dengan sumber dan bukti berupa teks. Persetujuan sewa, reservasi dan kontrak memerlukan akun perusahaan. Proposalnya disampaikan sebagai PDF di luar aplikasi; aplikasi tidak mengirim email. | Fungsional | DEC-429; TD-101 |
| Berkas privat (PDF proposal, dokumen kontrak, salinan bertanda tangan, lampiran) disimpan di disk server selama `FILE_STORAGE=r2` belum dipasang; pada pemasangan Vercel berkas di disk tidak bertahan. Penyimpanan di bucket R2 privat sudah ada di kode dan lulus uji terhadap tiruan bucket, belum dijalankan pada bucket sungguhan. Pada Vercel, berkas di atas sekitar 4,5 MB ditolak platform walau batas aplikasi 10 MB. Belum ada pemindaian malware. | Operasional | DEC-428; TD-66; TD-77; TD-81 |
| Tidak ada worker dan penjadwal. Matching berjalan di dalam permintaan (p95 0,55 detik untuk 5.924 kandidat), dan tugas berkala dijalankan orang. | Operasional | TD-45; TD-51 |
| Tidak ada pengiriman email nyata. Aktivasi, reset dan undangan memakai outbox sandbox. | Operasional | G14; TD-36 |
| Latihan backup dan pemulihan dilakukan pada database **uji lokal**. Backup terjadwal, penyimpanan di luar mesin dan pemulihan pada database cloud belum diatur. RPO sama dengan jarak antarbackup. | Operasional | NFR-06; TEST_REPORT.md bagian 7 |
| Ketersediaan 99,5% (NFR-06) tidak dapat diukur tanpa pemantauan pada lingkungan pilot. | Pengujian | NFR-06 |
| Pengukuran kinerja dilakukan pada laptop (loopback, database lokal). Database cloud menambah sekitar 93 ms per kueri, sehingga halaman dengan banyak kueri berurutan lebih lambat di sana. | Pengujian | TD-64; TD-75 |
| PostGIS tidak ada pada cluster lokal. Analisis spasial memakai mesin pengganti yang dijaga uji oracle. | Operasional | G24; TD-50; TD-62 |
| Peta memakai tile publik OpenStreetMap. | Operasional | TD-18 |
| Katalog publik dibaca dari memori per proses dan dimuat ulang sekitar 0,6 detik setelah ada perubahan katalog. | Operasional | TD-40; TD-58 |
| Masa simpan, pemilik dan tujuan tiap kategori data (NFR-10) belum disetujui. | Kebijakan | NFR-10 |

## 7. Bahasa, tampilan dan aksesibilitas

| Keterbatasan | Jenis | Rujukan |
|---|---|---|
| Workspace tersedia dalam dua bahasa (4.103 kunci per bahasa). Teks bahasa Inggris M3 sampai M6 belum ditinjau penutur atau pemilik istilah. | Pengujian | TD-61; TD-73; TD-94 |
| Isi halaman marketplace publik (beranda, daftar, detail) masih bahasa Indonesia saja dan atribut `lang` tidak mengikuti pilihan bahasa. | Fungsi | TD-28; TD-43; G16 |
| Aksesibilitas diperiksa otomatis pada 100 pemuatan (label, nama tombol, urutan heading, jangkauan keyboard, lebar 360 dan 1366 px). Belum ada uji dengan pembaca layar, kontras warna, dan audit WCAG oleh manusia. | Pengujian | NFR-07; TEST_REPORT.md bagian 5 |
| Temuan tinjauan itu yang belum dikerjakan: tingkat heading melompat pada beranda dan daftar lahan; peta jelajah tanpa h1 pada ponsel; tautan teks pada ponsel setinggi 19 sampai 21 px (di bawah 24 px); jalur API yang tidak dikenal menjawab halaman HTML. | Fungsi | TD-100 |
| Uji peramban memakai Chrome headless saja. Safari, Firefox dan perangkat fisik belum diuji. | Pengujian | TEST_REPORT.md |

## 8. Pengujian

| Keterbatasan | Jenis | Rujukan |
|---|---|---|
| Lima belas skenario UAT dijalankan sebagai uji otomatis. **Belum ada sesi UAT bersama pengguna** NFR, dealer dan tenant. | Pengujian | UAT.csv |
| Uji beban hanya 20 klien serentak pada satu mesin, dengan klien dan server di mesin yang sama. | Pengujian | PERFORMANCE_REPORT.md bagian 6 |
| Uji API dan uji peramban berjalan berurutan pada satu database dan saling mewariskan keadaan. | Pengujian | TD-48; TD-59; TD-74 |
| Beberapa cabang M5 hanya diuji pada lapisan integrasi dan API, tidak lewat layar. | Pengujian | TD-87 |
| Tidak ada CI. Seluruh uji dijalankan manual di mesin pengembang. | Operasional | TD-09 |
| Uji peramban memerlukan tab yang dianggap terlihat. Penjalan memaksakannya; tanpa itu bagian halaman yang di-stream tidak tampil ketika layar mesin uji tidur. Di peramban pengguna, tab latar belakang menampilkan bagian itu begitu tab dibuka. | Pengujian | TD-99 |

## 9. Keputusan bisnis yang masih menunggu

Hal berikut berjalan dengan asumsi kerja. Tidak ada yang diubah menjadi *Confirmed* tanpa keputusan pemilik bisnis.

| Hal | Rujukan |
|---|---|
| Pengesahan parameter analisis dan skenario fee | G25 |
| Definisi BI: penyebut occupancy, cohort, tanggal acuan | G07; DEC-421; DEC-425 |
| Aturan pengakuan penerimaan, entitlement Pertamina dan deduplikasi | DEC-422; DEC-423 |
| Aturan atribusi dan jendela pengamatan | DEC-424 |
| Ambang pengingat dan jendela perpanjangan | DEC-420 |
| Status gerai ketika kontraknya berakhir tanpa penerus | TD-98 |
| Keputusan M5: bidding, penahanan, kontrak (DEC-407 sampai DEC-417) | RELEASE_1_REVIEW.md; milestones/M5.md |
| Siapa yang menetapkan pemenang bidding (dealer atau NFR Manager) | TD-82 |
| Perpanjangan penahanan dan prioritas renewal | TD-86; DEC-310 |
| Kontrak lintas SPBU | TD-80 |
| Pemilik data dan aturan penyelesaian 1.051 isu impor | G22 |
| Layanan email, penyimpanan berkas dan lingkungan pilot | G14; G20; TD-77 |
| Target mutu (NFR-01 sampai NFR-10) masih usulan Paket 4 | DEC-305 |

## Riwayat dokumen

| Tanggal | Perubahan |
|---|---|
| 2026-12-23 | Dibuat pada penutupan M6 (RUN-20261223-09). |
| 2026-12-23 | Ditambahkan dari regresi penuh: status gerai setelah kontrak berakhir (TD-98) dan syarat tab terlihat pada uji peramban (TD-99). |
| 2026-12-23 | Temuan tinjauan aksesibilitas, responsif dan galat ditambahkan (TD-100). |
| 2026-12-23 | Setelah M6: baris berkas privat diperbarui (penyimpanan R2 privat tersedia di kode, belum dinyalakan; DEC-428). |
| 2026-12-23 | Setelah M6: batas proposal untuk perusahaan tanpa akun ditambahkan (DEC-429). |
