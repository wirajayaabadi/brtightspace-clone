# Panduan pengguna • BrightMatch

Terakhir diperbarui: 23 Desember 2026 • Berlaku untuk: M1 sampai M6 (Release 2) • Bukti uji: RUN-20261223-09 pada `EVIDENCE.md`

Panduan ini untuk orang yang memakai ruang kerja BrightMatch pada lingkungan uji coba: NFR Manager, NFR Officer, Dealer Owner dan Corporate Tenant. Technical Administrator hanya mengelola akun dan jejak audit, dan tidak membaca data komersial.

Tiga hal yang perlu diketahui sebelum mulai:

- Aplikasi ini replika prototipe. Jangan memakai password Pertamina di sini. Pakai akun uji yang dibagikan kepada Anda.
- Data bertanda "simulasi" adalah data sintetis. Angka bertanda "demo" memakai parameter yang belum disahkan, jadi bukan kebijakan resmi.
- Sebuah angka selalu disertai keterangannya. Nilai yang tidak diketahui tampil sebagai "tidak diketahui", tidak sebagai nol.

## 1. Masuk dan berpindah bahasa

1. Buka alamat aplikasi, pilih **Masuk**, lalu isi email dan password akun uji.
2. Setelah masuk Anda berada di **Ringkasan**. Menu di kiri hanya memuat halaman yang boleh Anda buka.
3. Tombol **ID / EN** di kanan atas mengganti bahasa. Bahasa hanya mengubah teks serta format angka dan tanggal, tidak mengubah nilai.
4. **Notifikasi** memuat hal yang menunggu tindakan Anda. **Inbox** memuat percakapan atas sebuah peluang. Pesan tidak pernah mengubah status.

Jika sebuah tindakan ditolak, pesan di layar menyebut sebabnya dan apa yang dapat dilakukan. Jika halaman sudah berubah oleh orang lain sejak Anda membukanya, muat ulang lalu ulangi.

## 2. Urutan kerja dari lead sampai pemantauan

Setiap tahap dicatat oleh orang yang berwenang. Tidak ada tahap yang berpindah sendiri.

| Tahap | Siapa | Di mana | Hasil |
|---|---|---|---|
| Kebutuhan brand | Tenant (PIC) | Brand & Kebutuhan | Brief terkonfirmasi per format usaha |
| Unit siap ditawarkan | Dealer, lalu NFR | SPBU dan mandat, Aset SPBU | Unit dengan tarif, ketersediaan dan status verifikasi |
| Pencocokan | Tenant atau NFR | Pencocokan | Peringkat lokasi dengan alasannya. Hasil pencocokan bukan peluang |
| Peluang | NFR atau Tenant | Pipeline komersial | Peluang Qualified setelah dipromosikan oleh orang |
| Konfirmasi unit | Dealer | Pipeline komersial | Unit terkonfirmasi untuk periode itu |
| Proposal | Officer, lalu Tenant | Proposal | Proposal terkirim dan jawaban per lokasi |
| Kelayakan | Tenant | Kelayakan Finansial | Simulasi privat. NFR hanya membaca metrik yang diizinkan |
| Negosiasi atau bidding | Dealer dan Tenant | Peluang, Bidding undangan | Satu versi penawaran disetujui kedua pihak |
| Reservasi | Dealer atau Tenant | Peluang | Ruang ditahan sampai batas waktu |
| Kontrak | Officer, tiga pihak, Manager | Kontrak | Disetujui, ditandatangani, lalu aktif |
| Pembukaan dan pemantauan | Tenant, Dealer atau NFR | Outlet & pemantauan | Outlet beroperasi, pengamatan, isu, niat renewal |
| Penerimaan dan laporan | NFR | Kontrak, Laporan & BI | Penerimaan terkonfirmasi, atribusi dan laporan |

Kontrak ditandatangani, kontrak aktif dan outlet dibuka adalah tiga fakta yang berbeda. Kontrak yang sudah ditandatangani belum dihitung sebagai outlet beroperasi sampai pembukaannya dicatat.

## 3. Corporate Tenant

**Ringkasan.** Menampilkan brand dan format, lokasi yang direkomendasikan, rencana ekspansi, skenario finansial, peluang aktif, proposal, bidding, outlet yang sudah ada dan pemantauan kontrak. Setiap bagian menaut ke halamannya.

**Menyiapkan kebutuhan.** Di **Brand & Kebutuhan**, pilih format usaha, isi kebutuhan (luas, sewa, posisi, daya dan lainnya), simpan sebagai draf, lalu konfirmasi. Hanya PIC organisasi yang dapat mengonfirmasi. Pencocokan memakai versi yang dikonfirmasi.

**Mencari lokasi.** **Peta & analisis lokasi** menampilkan SPBU, lingkungan sekitarnya dan Best Use per kategori. **Pencocokan** memberi peringkat unit terhadap brief Anda beserta alasannya. Simpan lokasi di **Lokasi Tersimpan** atau susun di **Rencana ekspansi**.

**Menyatakan minat.** Di **Pipeline komersial**, pilih unit dari kandidat hasil pencocokan dan promosikan. Minat belum menahan ruang dan belum menjadi transaksi.

**Menjawab proposal.** Buka **Proposal**, baca atau unduh PDF, lalu terima, tolak atau minta revisi per lokasi. Jawaban bukan reservasi dan bukan kontrak.

**Menghitung kelayakan.** **Kelayakan Finansial** milik Anda sendiri. NFR hanya membaca metrik yang Anda izinkan, dan izin itu dapat dicabut. Dealer tidak membacanya.

**Negosiasi dan bidding.** Pada halaman peluang, setujui penawaran dealer atau ajukan penawaran balik. Pada **Bidding undangan**, kirim bid sebelum batas waktu. Bid peserta lain tidak pernah terlihat oleh Anda.

**Reservasi dan kontrak.** Setelah satu versi disetujui kedua pihak, tahan ruang dari halaman peluang. Di **Kontrak**, setujui versi dokumen yang ditinjau.

**Outlet & pemantauan.**

1. Setelah kontrak ditandatangani, buka kontraknya dan **siapkan outlet** bila ingin mencatat langkah persiapan (serah terima, fit-out, perizinan).
2. Saat gerai dibuka untuk umum, catat **pembukaan** dengan tanggalnya. Tanggal tidak boleh di masa depan dan hanya dicatat sekali.
3. Catat **pengamatan** bila ada perubahan: beroperasi, berhenti sementara atau tutup. Status gerai hanya berubah lewat pengamatan: bila kontrak berakhir atau diakhiri dan gerai ditutup, catat pengamatan **tutup**, karena status gerai tidak ikut berubah sendiri.
4. **Omzet tidak wajib.** Formulir pengamatan lengkap tanpa omzet. Jika Anda mengisinya, angka itu milik organisasi Anda. NFR hanya membacanya bila Anda mencentang izin berbagi. Dealer tidak pernah membacanya.
5. Ajukan **isu komersial** bila ada masalah pembayaran, operasional, kondisi ruang atau kepatuhan. NFR menindaklanjuti dan mencatat penyelesaiannya.
6. Bila kontrak mendekati akhir, nyatakan **niat renewal**: lanjut, atau tidak lanjut dengan alasan. Niat tidak menahan ruang. Renewal terjadi ketika kontrak renewal ditandatangani.

**Bila NFR sudah bekerja untuk perusahaan Anda sebelum Anda mendaftar.** Kebutuhan yang dicatat NFR tampil pada **Brand & Kebutuhan** dengan tanda "dicatat NFR": periksa isinya, lalu pilih **Konfirmasi sebagai kebutuhan kami** atau cabut dan tulis yang baru. Proposal yang dikirim sebelum Anda berakun tampil pada **Proposal**; jawaban yang dicatat NFR atas nama perusahaan Anda diberi keterangan siapa yang menjawab, kapan dan lewat saluran apa. Persetujuan penawaran, reservasi dan kontrak hanya dapat Anda lakukan sendiri.

## 4. Dealer Owner

**Ringkasan.** Menampilkan SPBU yang dikelola, inventaris komersial, ketersediaan ruang, minat tenant, negosiasi, kinerja sewa dan status kontrak, untuk SPBU yang mandatnya Anda pegang saat ini.

**Menyiapkan unit.** Di **SPBU dan mandat**, buka SPBU Anda, tambahkan atau perbarui unit, tetapkan tarif dan ketersediaan, dan catat okupansi (terisi atau kosong). Unit yang belum diverifikasi orang berwenang tidak masuk penyebut okupansi pada laporan.

**Menanggapi minat.** Di **Pipeline komersial**, konfirmasi atau tolak unit untuk periode yang diminta. Proposal tidak dapat dikirim sebelum Anda mengonfirmasi.

**Negosiasi.** Pada halaman peluang, buka penawaran awal (sewa per unit, periode, jadwal bayar), lalu setujui atau revisi. Persetujuan hanya berlaku atas versi yang sedang berlaku.

**Bidding undangan.** Siapkan putaran, undang paling sedikit dua tenant terverifikasi yang memiliki peluang atas objek yang sama, lalu buka. Perbandingan bid baru terbuka setelah batas waktu. Rekomendasi sistem tidak mengikat: Anda yang menetapkan pemenang, dengan alasan.

**Kontrak.** Setujui versi dokumen yang ditinjau di **Kontrak**.

**Outlet & pemantauan.** Anda dapat mencatat pembukaan dan pengamatan untuk outlet di SPBU Anda, mengajukan isu, dan menyatakan niat renewal. Anda membaca sewa kontrak dan penerimaan sewa yang sudah dikonfirmasi NFR untuk ruang Anda. Anda tidak membaca omzet tenant, fee Pertamina maupun hak komersial Pertamina.

## 5. NFR Officer

**Ringkasan.** Menampilkan pipeline peluang, tindak lanjut (terlambat, jatuh tempo minggu ini, tanpa tanggal), mitra, verifikasi yang menunggu, hasil rekomendasi 30 hari terakhir dan kontrak yang akan berakhir.

**Pekerjaan harian.**

- **Tinjauan**: klaim organisasi dan mandat yang menunggu keputusan.
- **Aset SPBU** dan **Kualitas Data**: verifikasi unit, selesaikan isu data, jalankan pemeriksaan berkala (masa berlaku, penahanan, kontrak, pengingat).
- **Mitra**: profil mitra, brand dan usulan status strategis.
- **Pencocokan**, lalu **Pipeline komersial**: jalankan pencocokan resmi, promosikan kandidat menjadi peluang, isi sumber lead dengan benar karena atribusi dibaca dari sana.
- **Proposal**: susun, pratinjau dan kirim. Catatan internal tidak pernah ikut terkirim.
- **Kontrak**: susun dari templat, ajukan untuk ditinjau, catat tanda tangan dengan salinan bertanda tangan, aktifkan setelah tanggal efektif.

**Perusahaan yang belum memiliki akun.** NFR dapat mendekati sebuah brand sebelum ada orang perusahaan itu yang masuk ke aplikasi.

1. Pada **Mitra**, catat perusahaannya sebagai prospek, lalu brand dan format usahanya.
2. Pada halaman brief format itu, tulis draf kebutuhan dari yang disampaikan perusahaan. Karena tidak ada yang dapat mengonfirmasinya, pilih **Berlakukan sebagai catatan NFR** dan isi siapa yang menyampaikan, kapan, dan dasar pencatatannya (misalnya email atau notula). Versi itu bertanda "dicatat NFR".
3. Jalankan pencocokan, promosikan kandidat menjadi peluang dengan sumber lead yang benar, minta konfirmasi dealer, lalu susun dan kirim proposal seperti biasa.
4. Halaman proposal memberi tahu bahwa penerima belum memiliki akun. Unduh PDF versi terkirim dan sampaikan di luar aplikasi.
5. Setelah perusahaan menjawab, pilih **Catat jawaban perusahaan** per lokasi: jawabannya, siapa yang menjawab, tanggal, saluran dan buktinya. Jawaban itu bertanda "dicatat NFR" dan hanya membuka atau menutup pembahasan.
6. Untuk melangkah ke penawaran sewa, reservasi dan kontrak, perusahaan harus mendaftar dan mengajukan keanggotaan organisasinya; terima klaimnya pada **Tinjauan**. Sejak itu hanya PIC perusahaan yang mengonfirmasi kebutuhan dan menjawab proposal, dan Anda tidak lagi dapat mencatat atas namanya.

**Outlet & pemantauan.** Daftar outlet, kontrak yang akan berakhir beserta pengingat yang sudah terkirim (180, 90 dan 30 hari sebelum akhir, sekali per ambang), retensi tenant, riwayat ekspansi dan isu komersial. Ambil isu terbuka, lalu catat penyelesaiannya.

**Kontribusi ekonomi pada halaman kontrak.**

1. Catat **hak komersial Pertamina** (management fee atau revenue sharing) bila ada dasarnya, dengan bukti. Tanpa hak yang tercatat, sewa seluruhnya milik pemegang ruang.
2. Catat **penerimaan** dengan sumber (Pertamina Retail, PPN, dealer, tenant, bank) dan nomor rujukannya.
3. Penerimaan yang sama yang dilaporkan dua sumber dengan nilai sama dihitung **satu kali** dengan dua rujukan.
4. Bila dua sumber menyebut nilai berbeda, penerimaan **ditahan**: tidak masuk total mana pun, dan sebuah isu rekonsiliasi dibuka untuk Manager.

**Atribusi.** Pada halaman outlet yang sudah dibuka, sistem menampilkan bukti (sumber lead, proposal, penetapan bidding) dan klasifikasi yang didukung bukti itu. Anda hanya dapat memilih klasifikasi yang didukung, dengan alasan. Tanpa bukti yang cukup, pilihannya hanya "unknown".

**Laporan & BI.** Lihat bagian 7.

## 6. NFR Manager

Manager melakukan semua yang dilakukan Officer, ditambah keputusan berikut:

- Menyetujui dokumen kontrak sebagai pihak NFR dan mengakhiri kontrak dengan alasan.
- Memutuskan penerimaan yang ditahan: pembayaran yang sama, dua pembayaran terpisah, atau batal. Keputusan menyertakan alasan dan tercatat pada jejak audit.
- Menilai status strategis mitra dan faktor Portfolio Optimization.
- Menerbitkan parameter pada **Konfigurasi analisis** (bobot, ambang, skenario fee, parameter transaksi dan pemantauan) dengan alasan. Versi lama tidak ditimpa.

**Ringkasan** Manager menampilkan portofolio nasional, kemitraan strategis, kontribusi ekonomi, matriks Portfolio Optimization, okupansi komersial, tenant mix, kinerja ekspansi, eksposur kontrak, konversi peluang dan kualitas data.

## 7. Membaca Laporan & BI (NFR)

**Okupansi.** Okupansi fisik adalah unit terisi dibagi unit terverifikasi yang layak dihitung pada tanggal acuan. Di samping angka itu tampil yang berada di luar penyebut: unit berkonflik, unit belum diverifikasi, dan unit gabungan yang bagiannya sudah dihitung. Tanggal acuan dan dasar hitung selalu menyertai angka.

**Rincian.** Tabel rincian memecah angka per kota. Klik sebuah kota untuk melihatnya per SPBU. Jumlah baris rincian selalu sama dengan angka di atasnya.

**Empat jenis nilai.** Nilai ekonomi ditampilkan dalam empat kelompok yang tidak pernah dijumlahkan:

| Jenis | Artinya |
|---|---|
| Estimasi | Perkiraan dari penilaian peluang. Bukan komitmen |
| Simulasi | Hitungan dengan skenario fee berlabel demo |
| Kontrak | Nilai pada kontrak yang berlaku |
| Realisasi | Penerimaan yang sudah dikonfirmasi dengan rujukan pembayaran |

Sewa pada SPBU DODO adalah pendapatan pemegang ruang. Sewa itu tidak dihitung sebagai pendapatan Pertamina. Realisasi Pertamina hanya memuat fee atau bagi hasil yang penerimaannya sudah dikonfirmasi.

**Pipeline per kohort.** Kohort adalah peluang yang dipromosikan dalam rentang tanggal yang dipilih: berapa yang mendapat proposal, yang kontraknya ditandatangani, dan yang outletnya dibuka. Tanda tangan tidak pernah dihitung sebagai pembukaan.

**Atribusi.** BrightMatch Generated, BrightMatch Assisted, Organic dan Unknown. Outlet yang belum diklasifikasikan dilaporkan bersama Unknown.

**Keterbatasan yang tampil di layar.**

- Tanggal sebelum catatan pertama menghasilkan keterangan "data belum tersedia", bukan angka nol.
- Kontribusi ekonomi inkremental tidak dapat diperkirakan karena belum ada data pembanding. Layar menyatakannya.
- Tidak ada grafik tren. Riwayat baru dimulai sejak pencatatan di aplikasi ini.
- Untuk tanggal acuan yang sudah lewat, status konflik dan siklus hidup unit dibaca menurut keadaan hari ini.

## 8. Daftar panjang

Daftar outlet, kontrak, isu, riwayat ekspansi dan peluang ditampilkan 50 baris per halaman, dengan tautan **Sebelumnya** dan **Berikutnya**. Jumlah pada judul kartu selalu jumlah seluruh daftar. Halaman Pipeline memuat 200 peluang yang terakhir berubah dan menyatakannya bila ada yang lebih lama.

## 9. Jika menemui masalah

| Yang terlihat | Arti dan tindakan |
|---|---|
| "Tidak memiliki akses" | Halaman itu bukan untuk role Anda, atau objeknya bukan milik organisasi atau mandat Anda |
| "Data sudah berubah" | Orang lain mengubah objek itu. Muat ulang, periksa, lalu ulangi |
| "Data belum tersedia" pada laporan | Tanggal yang diminta mendahului catatan pertama |
| Tombol tidak ada | Tindakan itu bukan wewenang role Anda pada tahap ini |
| Sesi berakhir | Masuk kembali. Isian yang belum disimpan perlu diulang |

Laporkan masalah lain kepada tim pengembang dengan menyebut halaman, role dan waktu kejadian. Jangan menyertakan password.

## Riwayat dokumen

| Tanggal | Perubahan |
|---|---|
| 2026-12-23 | Dibuat pada M6 untuk Release 2. |
| 2026-12-23 | Ditambahkan: status gerai tidak berubah sendiri ketika kontrak berakhir (TD-98). |
| 2026-12-23 | Ditambahkan: cara melayani perusahaan yang belum memiliki akun (Officer) dan yang dilihat perusahaan setelah mendaftar (DEC-429). |
