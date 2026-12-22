
# 01  /  SYSTEM SPECIFICATION • Brightspace • Paket 2


>BrightMatch    /    Software Requirements Specification    /    v0.9    /    22 Desember 2026


Keputusan utama yang perlu didukung Brightspace adalah menentukan kapan NFR boleh merekomendasikan sebuah lokasi, siapa yang boleh menawarkannya dan bukti apa yang diperlukan sebelum ruang dialokasikan kepada tenant.


## Batas spesifikasi


Dokumen ini menerjemahkan 94 kelompok requirement Paket 1 ke dalam aturan, perpindahan status dan hasil yang bisa diuji. Skenario utama berupa ekspansi lintas SPBU dari satu perusahaan dengan dua format bisnis. Empat pengguna bisnis melakukan login terpisah. Admin teknis menangani akses.

| Bagian | Cara menggunakan dokumen |
|---|---|
| 02–03 | Tinjau hak masing-masing role dan target kualitas untuk lingkungan demonstrasi serta pilot. |
| 04–06 | Ikuti alur utama, cabang alternatif dan lifecycle opportunity. Gunakan user stories untuk memeriksa hasil tiap aktor. |
| 07–11 | Reproduksi contoh matching, Best Use, AHP dan simulasi finansial. Angka contoh memakai data sintetis. |
| 12–14 | Uji bidding, benturan reservasi, kontrak dan atribusi manfaat hingga renewal. |
| 15–23 | Telusuri setiap ID Paket 1 ke aturan BR dan hasil pemeriksaan. Kolom K atau U merujuk pada status arah requirement asal. |
| 24 | Review keputusan yang berubah, risiko tersisa dan syarat beralih ke desain teknis. |

## Status dokumen


K berarti arah produk telah dipilih dalam diskusi. U berarti usulan. Semua rincian baru termasuk ambang, formula, hak operasional dan transisi berstatus Proposed sampai disahkan. M dan S mengikuti prioritas Must dan Should sementara dari Paket 1. Contoh uji di sini menjadi dasar penyusunan test suite Paket 4.


# 02  /  AUTHORIZATION • Role & Permission Matrix


>Terapkan batas paling sempit dari role, organisasi, mandat lokasi, keterlibatan pada transaksi dan persetujuan pemilik data. Tolak tindakan jika bukti yang diperlukan belum tersedia.

| Tindakan | Manager | Officer | Dealer | Tenant | Admin |
|---|---|---|---|---|---|
| Akses marketplace dasar | Ya | Ya | Ya | Ya | Ya |
| Claim dan koreksi profil | Tinjau | Verifikasi | Sendiri | Sendiri | — |
| Usulkan partner strategis | Ya | Ya | — | — | — |
| Sahkan prioritas NFR | Ya | — | — | — | — |
| Konfirmasi brief | — | Draft | — | Sendiri | — |
| Ubah unit atau tarif | Tinjau | Usul | Mandat | — | — |
| Jalankan matching | Lingkup | Lingkup | Unit | Brand | — |
| Lihat input finansial | — | — | — | Sendiri | — |
| Lihat hasil simulasi | Izin | Izin | — | Sendiri | — |
| Kirim proposal | Mandat | Mandat | Mandat | — | — |
| Buka bidding | Mandat | Mandat | Mandat | — | — |
| Ajukan bid | — | — | — | Undangan | — |
| Pilih atau setujui pihak | Mandat | — | Mandat | Terima | — |
| Akses inbox dan kontrak | Peserta | Peserta | Peserta | Peserta | — |
| Kelola status akun | — | — | — | — | Ya |

## Cara membaca hak


Tanda — berarti tidak tersedia melalui fungsi tersebut. Mandat harus menyebut tindakan, objek dan masa berlaku. Peserta hanya melihat thread atau dokumen yang dibagikan. Officer dapat menyiapkan proses tanpa berhak memilih pemenang. Admin menggunakan akses teknis terpisah.


## Pengecualian yang diblokir


Klaim sendiri dialihkan ke reviewer berbeda. Transfer PIC memutus kewenangan lama. Satu orang dengan dua email yang mewakili kedua pihak harus dikeluarkan dari keputusan yang berkonflik. Jika identitas lintas akun belum dapat dipastikan, gunakan deklarasi dan review manual.


# 03  /  NON-FUNCTIONAL REQUIREMENTS • Target kualitas yang dapat diuji


>Angka berikut adalah target usulan untuk uji terkontrol. Belum ada hasil benchmark atau SLA resmi. Gunakan data sintetis setara 6.533 SPBU dan 33.979 unit, 20 pengguna bersamaan, 3 putaran setelah pemanasan.

| ID | Kondisi lulus | Cara memeriksa |
|---|---|---|
| NFR-01 | p95 pencarian dan filter ≤ 2 detik. Peta pertama dapat dipakai ≤ 5 detik. | Ukur dari tindakan hingga hasil terlihat pada 100 percobaan per jalur. Catat perangkat dan jaringan. |
| NFR-02 | Matching satu format terhadap seluruh unit selesai ≤ 60 detik pada p95. Status proses terlihat ≤ 2 detik. | Uji 30 brief. Catat waktu antre dan jumlah kandidat yang dilewati. |
| NFR-03 | Tidak ada akses berhasil pada objek organisasi lain tanpa izin. | Uji akses langsung, hasil pencarian, ekspor, file dan akun setelah pencabutan izin. |
| NFR-04 | Dua persetujuan yang berbenturan menghasilkan maksimal satu hold aktif. | Ulangi 50 pasang aksi serentak. Kirim ulang aksi setelah koneksi putus. |
| NFR-05 | Seluruh keputusan kritis mencatat aktor, objek, waktu, versi, hasil dan alasan tanpa input privat. | Telusuri setiap kasus demo dari proposal sampai pembatalan atau aktivasi. |
| NFR-06 | Pilot menargetkan 99,5% akses bulanan. RPO ≤ 24 jam dan RTO ≤ 4 jam. | Pantau menit tersedia per bulan. Uji pemulihan salinan dan rekonsiliasi transaksi terakhir. |
| NFR-07 | Alur utama bisa diselesaikan lewat keyboard pada dua bahasa dan layar 360 serta 1366 px. | Periksa fokus, label, tabel alternatif peta, tanggal, mata uang dan error. |
| NFR-08 | Gangguan sumber POI tidak mengubah nilai menjadi nol atau menghapus brief. | Putuskan sumber, periksa penanda usia data dan jalankan ulang setelah pulih. |
| NFR-09 | Semua keputusan sensitif menolak sesi kedaluwarsa. Link aktivasi dan reset hanya berlaku sekali. | Uji pemakaian ulang link, akun nonaktif dan sesi PIC lama. |
| NFR-10 | Sebelum pilot, setiap kategori data memiliki tujuan, pemilik, akses dan masa simpan yang disetujui. | Periksa daftar data, pembatasan ekspor, penghapusan uji serta bukti pemulihan. |

# 04  /  BUSINESS PROCESS FLOW • Ekspansi yang diprakarsai NFR


>F01 • Jalur utama. Setiap baris menunjukkan perpindahan tanggung jawab. Jika pemeriksaan gagal, ikuti cabang yang disebutkan sebelum melanjutkan.

| Langkah | Aktor dan tindakan | Hasil dan cabang |
|---|---|---|
| 01 | Officer mencari perusahaan dan memeriksa kandidat duplikat. | Identitas kanonis atau prospek. Jika ambigu, masuk antrean rekonsiliasi. |
| 02 | Manager menilai partner untuk pendekatan awal. | Jika disetujui, Officer meminta brief. Jika ditunda, simpan alasan dan tanggal review. |
| 03 | Tenant mengonfirmasi brand, format, syarat dan periode. | Tanpa brief eksplisit, tetap pada analisis kategori. Dengan brief, lanjut 04. |
| 04 | Officer meninjau screening, skor, peta dan overlap rencana. | Singkirkan Ineligible. Kirim kandidat tanpa bukti wajib ke jalur koreksi. |
| 05 | Dealer memeriksa alokasi dan hak menawarkan periode terkait. | Jika ditolak, kembali 04 untuk alternatif. Jika diterima, simpan konfirmasi. |
| 06 | Officer mempromosikan kandidat terpilih dan Manager meninjau prioritas internal. | Catat PIC, langkah berikut dan alasan. Jika sudah ada opportunity aktif, tautkan. |
| 07 | Officer meninjau versi penerima lalu mengirim proposal. | Tenant dapat menolak satu lokasi, meminta revisi atau menguji kelayakan secara privat. |
| 08 | Pemegang mandat memilih Direct Negotiation atau Invitation-Based Bidding. | Gunakan aturan bagian 12. Tanpa kesepakatan, tutup dengan alasan atau tinjau ulang. |
| 09 | Para pihak menyetujui versi yang sama dan mengonfirmasi alokasi. | Periksa konflik kembali. Hold yang sah dilanjutkan ke kontrak sesuai bagian 13. |
| 10 | Pemilik proses mencatat aktivasi dan pembukaan aktual. | Pantau hasil per outlet. Renewal kembali ke evaluasi periode baru. Penutupan memerlukan konfirmasi fisik. |

# 05  /  BUSINESS PROCESS FLOW • Jalur masuk dan user stories


## Empat jalur alternatif

| Flow | Urutan dan titik temu dengan F01 |
|---|---|
| F02 • Tenant | Tenant melengkapi brief, mencari unit dan menyimpan shortlist. Minat masuk ke konfirmasi dealer pada langkah 05. Penolakan mengembalikan tenant ke alternatif. |
| F03 • Dealer | Dealer memverifikasi unit dan menetapkan tarif. Best Use memberi kategori. NFR memilih prospek. Tanpa brief, kembali ke 03 sebelum ranking personal. |
| F04 • Renewal | Officer membuka kontrak mendekati akhir. Dealer memeriksa niat renewal. Jika dilanjutkan, evaluasi periode berikut. Jika dilepas, konfirmasi availability lalu kembali 04. |
| F05 • Bidding | Pemegang mandat memeriksa kesiapan unit dan mengundang tenant. Setelah tenggat, bandingkan bid valid. Pilih kandidat atau batalkan. Lanjut 09 setelah penerimaan. |

## User stories inti

| ID dan aktor | Kebutuhan dan manfaat | Bukti minimum |
|---|---|---|
| US-01 • Officer | Saya ingin memprioritaskan prospek agar pendekatan tetap berjalan sebelum registrasi. | Prospek tanpa brief tidak menerima skor personal. |
| US-02 • Tenant | Saya ingin membandingkan Booth dan Café agar kebutuhan keduanya tidak tercampur. | Satu unit bisa lolos Booth dan gagal Café. |
| US-03 • Dealer | Saya ingin mengatur alokasi agar area yang sama tidak dijanjikan dua kali. | Hold kedua yang beririsan tertahan. |
| US-04 • Manager | Saya ingin melihat manfaat Grup agar sewa tinggi tidak otomatis menentukan prioritas. | Dua bid sewa berbeda dapat mempunyai fee sama. |
| US-05 • Tenant | Saya ingin membatasi hasil simulasi yang dilihat NFR agar input tetap privat. | Setelah izin dicabut, hasil tidak muncul pada akses baru. |
| US-06 • Admin | Saya ingin memulihkan akses tanpa memperoleh kewenangan transaksi. | Reset berhasil dan persetujuan bisnis tetap ditolak. |

# 06  /  COMMERCIAL OPPORTUNITY • Lifecycle dan syarat transisi


>Objek opportunity menghubungkan perusahaan, brand, format, alokasi unit dan periode. Kandidat matching tetap terpisah sampai pengguna berwenang mencatat tindakan nyata.

| Dari → tujuan | Pemicu dan penjaga transisi | Jika syarat gagal |
|---|---|---|
| Candidate → Qualified | Officer atau pihak terverifikasi menyatakan minat, mencatat PIC, unit, periode dan langkah berikut. | Tahan saat mandat atau syarat wajib belum jelas. Arahkan duplikasi ke kasus aktif. |
| Qualified → Proposed | Penerima, cakupan data dan otorisasi penawaran telah ditinjau. Simpan versi terkirim. | Draft tetap dapat direvisi. Pengiriman gagal tidak dihitung sebagai penawaran. |
| Proposed → Negotiating | Tenant menerima pembahasan atau mengirim bid yang sah. | Penolakan satu unit hanya menutup bagian proposal terkait. |
| Negotiating → Selected | Pemegang mandat mencatat pilihan, alasan dan versi komersial. | Tanpa bid layak, batalkan atau buat putaran baru. |
| Selected → Reserved | Para pihak menyetujui versi yang sama. Sistem mengecek availability dan menetapkan batas hold. | Jika konflik, kembalikan ke review. Status Selected belum eksklusif. |
| Reserved → Won | Dokumen final disetujui dan alokasi kontraktual berhasil dicatat. | Jika hold habis, periksa ulang kelayakan alokasi sebelum tindakan baru. |
| Aktif → Lost atau Cancelled | Sebelum Won, catat penolakan pihak lain atau pembatalan proses beserta alasan. | Lepas hold terkait. Pertahankan proposal dan keputusan sebelumnya. |

## Pemisahan status


Won berarti kesepakatan kontraktual tercatat. Tanggal efektif kontrak, pembukaan outlet dan penerimaan fee adalah tiga peristiwa terpisah. Setelah Won, kegagalan pembukaan dikelola pada onboarding atau kontrak. Opportunity lama tetap tercatat untuk analisis conversion.


## Perubahan material


Perubahan tarif, format, alokasi, periode atau syarat wajib menandai evaluasi terdampak sebagai perlu review. Persetujuan versi lama tidak berpindah ke versi baru. Simpan versi lama untuk audit.


# 07  /  MATCHING RULES • Dari brief ke ranking


>DEC-300–304 • NFR mengelola bobot kategori. Tenant menentukan batas wajib, alternatif dan preferensi eksplisit per format. Riwayat lokasi tidak dipakai untuk menebak kebutuhan.


## Urutan keputusan yang diusulkan

| Urutan | Kondisi pertama yang terpenuhi | Hasil |
|---|---|---|
| 1 | Tidak ada brief terkonfirmasi. | Belum dievaluasi. Tampilkan Best Use dan permintaan konfirmasi. |
| 2 | Ada syarat wajib yang terbukti gagal tanpa alternatif yang disetujui. | Ineligible. Tampilkan kegagalan meskipun syarat lain masih kosong. |
| 3 | Syarat wajib atau bukti alternatif yang menentukan belum tersedia. | Insufficient Data. Minta bukti dan tahan ranking. |
| 4 | Ada alternatif yang diizinkan tetapi masih memerlukan tindakan yang telah ditentukan. | Conditionally Eligible. Sajikan terpisah dan tahan promosi hingga syarat ditutup. |
| 5 | Seluruh syarat wajib lolos. | Eligible. Hitung ranking bila setiap indikator berbobot positif tersedia. |

## Contoh kategori F&B • angka sintetis


Setelah syarat wajib lolos, gunakan nilai indikator 0–100 dari rubric kategori. Kesesuaian ruang 80 × 25%, komersial 70 × 25%, lingkungan 90 × 30%, kompetisi 60 × 10% dan preferensi 100 × 10% menghasilkan 80,5. Bobot harus berjumlah 100%. Syarat minimum yang sudah menjadi gate tidak menerima bonus kedua.


Jika skor lingkungan hilang, tampilkan Eligible dengan ranking tertunda. Data kosong tidak diberi nol dan bobot tidak dipindahkan secara otomatis. Tampilkan hasil seri sebagai setara lalu gunakan ID unit untuk urutan tampilan yang stabil.


## Pemicu dan hasil


Jalankan manual, saat perubahan material, dan melalui evaluasi terjadwal. Usulan awal berupa pemeriksaan harian atas kasus yang berubah atau mendekati expiry. Satukan notifikasi untuk kombinasi brief, unit dan versi yang sama. What-if tidak mengubah brief hingga dikonfirmasi.


# 08  /  MARKET INTELLIGENCE • Best Use dan risiko lokasi


## Prosedur evaluasi


Gunakan koordinat SPBU sebagai pusat. Hitung objek unik pada radius 500 m, 1 km, 3 km dan 5 km. Masukkan objek tepat pada batas ke lingkaran tersebut. Untuk distance band berikutnya, keluarkan batas bawah. Jika 20 objek berada dalam 500 m dan 65 dalam 1 km, pita kedua memiliki 45 objek.

| Indikator | Aturan usulan dan batas interpretasi |
|---|---|
| Population | Jumlahkan populasi sel dikali proporsi luas sel dalam radius. Tampilkan asumsi sebaran merata dan keterbatasan grid 1 km untuk radius 500 m. |
| Supply | Pisahkan kompetitor langsung, substitusi, pelengkap serta outlet brand sendiri. Hitung kepadatan per luas cakupan. Tandai jika cakupan POI tidak memadai. |
| Demand | Gunakan percentile populasi dan POI relevan dalam kelompok wilayah sebanding. Contoh bobot uji 50% per indikator. Tahan skor lokasi transit bila indikator mobilitas yang relevan tidak tersedia. |
| Category Gap | Hitung 100 × (Actual − Expected) / Expected. Contoh 12 vs 28 menghasilkan −57,14%. Jika Expected nol, tampilkan tidak terdefinisi. |
| Overlap | Bagi luas irisan dengan luas catchment kandidat. Tampilkan arah pembanding. Gunakan sebagai indikasi risiko, tanpa mengestimasi kehilangan penjualan. |

## Matriks usulan • gunakan setelah kecukupan bukti dinilai


Gunakan kategori dan radius yang sama dalam satu kelompok pembanding. Untuk demo, gunakan percentile kepadatan kompetitor sebagai Supply dan batas tinggi ≥ 50 untuk kedua sumbu. Simpan kelompok referensi, versi dan cakupan. Jika pembanding tidak memadai, tampilkan Insufficient Data.

| Demand | Supply rendah | Supply tinggi |
|---|---|---|
| Tinggi | White Space • validasi permintaan | Competitive • telaah diferensiasi |
| Rendah | Uncertain • survei tambahan | Saturation Risk • tunda atau tinjau ulang |

# 09  /  PORTFOLIO OPTIMIZATION • Tiga tingkat keputusan NFR


>Gunakan dua sumbu terpisah. X mengukur kontribusi ekonomi Pertamina dan Y mengukur kelayakan kemitraan. Jangan membandingkan brand dan bid dalam satu ranking.

| Objek | X • sumber manfaat | Y • bukti kelayakan |
|---|---|---|
| Partner | Ekspansi potensial yang dapat direalisasikan pada unit unik, skenario fee dan biaya dukungan. | Minat ekspansi, kemampuan menjalankan format, kesesuaian strategis dan kesiapan koordinasi. |
| Opportunity | Hak ekonomi per unit dan periode setelah biaya serta pembanding organik. | Kesiapan unit dan dealer, hasil screening dan kelayakan yang diizinkan. |
| Offer | Perubahan nilai bagi Grup berdasarkan ketentuan yang disetujui. Sewa dealer ditampilkan terpisah. | Kesiapan eksekusi, ketahanan persyaratan dan bukti komitmen. |

## Tahapan evaluasi


1. Periksa kewenangan, kelayakan objek dan bukti sesuai tahap. Prospek bisa dievaluasi pada tingkat partner sebelum brief. Offer membutuhkan unit, periode, versi dan peserta yang valid.


2. Tandai Preliminary untuk skenario. Gunakan label Validated hanya setelah pihak berwenang meninjau bukti ekonomi dan kelayakan. Simulasi tenant tidak berubah menjadi pendapatan terealisasi.


3. Untuk contoh AHP gunakan tiga kriteria X berupa kontribusi bersih periode awal, nilai ekspansi di luar periode awal dan penghematan terpisah. Keluarkan manfaat yang sudah masuk kontribusi. Kriteria Y berupa kesiapan, ketahanan operasional serta kesesuaian strategi. Definisikan bukti per tingkat sebelum penilaian.


4. Jika manfaat sulit dipisahkan, gunakan satu ukuran ekonomi dan tampilkan sisanya sebagai konteks. Jangan menambahkan skor matching di atas komponennya. Jika kriteria penting hilang, tunda kuadran dan tampilkan kesenjangan bukti.


## Batas alokasi


Dua format alternatif pada unit yang sama tidak boleh menambah total portofolio secara bersamaan. Tampilkan kombinasi terpilih dan alternatif yang dikeluarkan. Manager mencatat alasan bila memilih urutan berbeda.


# 10  /  AHP • CONTOH REPRODUKSI • Bobot, konsistensi dan sensitivitas


>Seluruh angka di halaman ini adalah parameter demo. Manager perlu menyetujui rubric dan pembanding untuk masing-masing sumbu serta level sebelum digunakan dalam pilot.


## Perbandingan berpasangan


Pakai skala 1–9 dan rasio kebalikannya. Diagonal bernilai 1. Dalam contoh ini, matriks yang sama dipakai dua kali agar perhitungan X dan Y mudah diperiksa. Di luar contoh, simpan matriks setiap sumbu secara terpisah.

| Kriteria | 1 | 2 | 3 | Bobot |
|---|---|---|---|---|
| 1 | 1 | 2 | 4 | 4/7 |
| 2 | 1/2 | 1 | 2 | 2/7 |
| 3 | 1/4 | 1/2 | 1 | 1/7 |

Hitung geometric mean tiap baris lalu bagi dengan jumlah ketiganya. Perkirakan λ dengan rata-rata (Aw)ᵢ / wᵢ. CI = (λ − n) / (n − 1). Untuk n = 3 gunakan RI 0,58 dan CR = CI / RI. Contoh memberi λ = 3, CI = 0 dan CR = 0. Usulan untuk CR ≥ 0,10 adalah mengembalikan matriks untuk review. Jangan hitung CR untuk n < 3.


## Scoring rubric dan kuadran


Contoh X menggunakan pencapaian target positif per kriteria, dibatasi 0–100. Y memakai 0 jika terbukti tidak memenuhi, 50 jika sebagian dan 100 jika lengkap. Bukti tidak tersedia diperlakukan sebagai unknown. Kalikan nilai dengan bobot dan jumlahkan per sumbu. Bandingkan sebelum pembulatan.


X = (4 × 80 + 2 × 65 + 90) / 7 = 77,14. Y = (4 × 100 + 2 × 50 + 0) / 7 = 71,43. Ambang tinggi demo ≥ 70. Nilai nol pada Y di sini adalah faktor nonwajib.

| Posisi | Y tinggi | Y rendah |
|---|---|---|
| X tinggi | Prioritaskan dan verifikasi | Selesaikan hambatan |
| X rendah | Tinjau nilai strategis | Tunda |

Jika bobot pertama Y turun relatif 10%, normalisasi ulang menjadi 3,6 : 2 : 1. Y turun ke 69,70. Tandai perubahan kuadran dan minta review Manager sebelum keputusan.


# 11  /  FINANCIAL FEASIBILITY • Simulasi privat untuk tenant


>Semua angka dalam juta rupiah, sebelum pajak, tanpa utang atau nilai sisa. Contoh menyederhanakan arus kas akhir tahun dan tidak menetapkan tarif atau kebijakan resmi.


## Input dan hasil yang dapat direproduksi

| Komponen | Rumus atau asumsi | Hasil |
|---|---|---|
| Penjualan tahunan | 100 transaksi per hari × Rp20.000 × 300 hari | 600 |
| Biaya variabel | 55% × penjualan | 330 |
| Biaya tetap | Operasi 159 + sewa 60 + fee asumsi 6 | 225 |
| Arus kas tahunan | 600 − 330 − 225 | 45 |
| Break-even sales | 225 / (1 − 0,55) | 500 per tahun |
| Simple payback | Investasi 100 / arus kas 45, jika merata | 2,22 tahun |
| NPV | −100 + Σ 45 / (1 + 10%)ᵗ untuk t = 1, 2, 3 | 11,91 |
| IRR | Tingkat diskonto yang membuat NPV nol untuk arus −100, 45, 45, 45 | Sekitar 16,65% |
| Downside | Penjualan turun 10% menjadi 540. Biaya variabel 297. Biaya tetap 225. | Kas 18 per tahun. NPV −55,24. |

## Aturan perhitungan


Samakan periode dan mata uang. Catat waktu pembayaran sewa dan fee satu kali. Mode lanjutan memakai arus per periode, perubahan modal kerja, investasi tambahan, pajak dan nilai sisa jika diisi. Untuk arus tidak merata, gunakan akumulasi hingga investasi tertutup. Jika margin kontribusi ≤ 0, break-even penjualan tidak tersedia.


Jika arus tidak berubah tanda atau memiliki beberapa solusi, tandai IRR tidak tersedia atau ambigu. Tampilkan NPV dan asumsi. Keputusan tenant mengikuti kriteria yang ditentukan sendiri.


## Izin hasil


Tenant memilih metrik, skenario, penerima dan masa akses. Default privat. Cabut izin untuk akses berikutnya termasuk ekspor baru. File yang sudah diunduh memerlukan penanganan terpisah. Penolakan berbagi tidak otomatis menghasilkan status tidak layak.


# 12  /  COMMERCIAL OFFER • Direct Negotiation dan bidding


>Objek kompetisi MVP adalah rental rate. Tetapkan luas, periode, basis tarif, pajak, layanan yang termasuk dan jadwal pembayaran yang sama sebelum membandingkan penawaran.


## Direct Negotiation


Pengusul mencatat syarat, masa berlaku dan pihak penerima. Penerima memilih terima, tolak atau counter offer. Counter offer membuat versi baru. Persetujuan lama tidak berlaku atas perubahan. Pesan biasa tidak menyatakan penerimaan formal. Kedua pihak meninjau versi final sebelum proses reservasi.


## Invitation-Based Bidding • aturan usulan

| Tahap | Ketentuan dan penanganan pengecualian |
|---|---|
| Draft | Periksa mandat, unit dan periode. Pada DODO, dealer atau Pertamina dapat memulai sesuai persetujuan. Pada COCO dan CODO, tahan publikasi bila mandat belum tercatat. |
| Invited | Kirim syarat yang sama ke daftar peserta terverifikasi. Nyatakan zona waktu, tenggat, cara revisi, kriteria seleksi dan kemungkinan tidak ada pemenang. |
| Open | Usulan sealed bid. Peserta dapat mengganti atau menarik bid sebelum tenggat. Versi sah terakhir yang tidak ditarik dinilai. Penerimaan tepat pada tenggat dianggap terlambat. |
| Closed | Buka perbandingan hanya untuk evaluator berwenang. Perubahan syarat material memerlukan putaran baru untuk semua peserta terdampak. |
| Evaluated | Tanpa bid valid, tutup tanpa pemenang. Satu bid valid memerlukan review untuk negosiasi langsung. Jika seri, gunakan kriteria yang diumumkan atau putaran tambahan. |
| Selected | Catat alasan dan persetujuan. Sampaikan hasil per peserta tanpa angka pesaing. Jika pemenang mundur, tinjau mandat dan validitas bid lain sebelum memilih kembali. |

## Contoh DODO


Bid A sebesar Rp60 juta dan B sebesar Rp66 juta per tahun dengan fee Grup tetap Rp6 juta memberi selisih Rp6 juta bagi dealer dan selisih fee nol. Evaluator meninjau readiness dan kelayakan. Jika ketentuan mewajibkan harga tertinggi di antara peserta lolos, ikuti ketentuan tersebut.


# 13  /  CONTRACT MANAGEMENT • Reservasi, kontrak dan renewal


## Aturan alokasi usulan


Periksa area fisik, unit anak dan periode. Gunakan interval mulai inklusif dan akhir eksklusif. Untuk kontrak sampai 31 Desember, batas akhir eksklusif adalah 1 Januari berikutnya. Dua interval berbenturan jika awal A lebih kecil dari akhir B dan awal B lebih kecil dari akhir A pada ruang yang bertumpang tindih.

| Status | Masuk dan keluar |
|---|---|
| Available | Minat, shortlist, survei dan negosiasi boleh berjalan paralel. Tampilkan jumlah peminat hanya sesuai kebijakan akses. |
| Reserved | Persetujuan atas versi final membuat hold jika seluruh unit bebas. Usulan demo 72 jam sejak persetujuan terakhir. Beri waktu kedaluwarsa yang terlihat dan catat perpanjangan berwenang. |
| Released | Batal atau hold habis melepaskan semua alokasi terkait yang belum dikontrak. Tinjau ulang ketersediaan sebelum menjanjikan ruang. |
| Contracted | Draft dari template → review para pihak → persetujuan versi → bukti tanda tangan → pencatatan alokasi. Jangan lepaskan hold sebelum alokasi kontrak terjamin. |
| Active | Saat tanggal efektif tiba, periksa dokumen dan syarat aktivasi. Catat tanggal operasi secara terpisah. Jika pembukaan tertunda, buat tugas tindak lanjut. |
| Expiring | Usulan pengingat 90, 60 dan 30 hari. Renewal membuat periode terkait tanpa menghapus riwayat. Eskalasi jika keputusan belum tersedia. |
| Ended | Catat terminasi atau akhir periode. Jika tenant masih menempati ruang, tandai perlu rekonsiliasi dan tahan penawaran yang berbenturan. |

## Uji konflik alokasi


Booth A dan B merupakan dua unit terpisah di dalam area Café C. Hold A menahan C pada periode yang sama namun membiarkan B tersedia bila batas fisiknya terverifikasi. Jika proposal mengikat A dan B sebagai satu paket, kegagalan A menggagalkan seluruh paket. Untuk proposal independen, lanjutkan B dengan persetujuan terpisah.


# 14  /  MONITORING • Atribusi nilai dan rekonsiliasi


>Gunakan tanggal acuan, periode, mata uang dan definisi unit yang sama. Simpan asal bukti untuk setiap transaksi. Rekonsiliasi sebelum agregasi lintas organisasi.

| Ukuran | Aturan yang diusulkan |
|---|---|
| Physical occupancy | Unit aktif yang ditempati dibagi seluruh unit layak terverifikasi pada tanggal acuan. Keluarkan area induk jika unit anak sudah dihitung. Tampilkan jumlah konflik di luar denominator. |
| Contract coverage | Unit dengan kontrak efektif dibagi unit layak pada tanggal acuan. Tampilkan penyimpangan dari kondisi fisik sebagai antrean tindak lanjut. |
| Time to offer | Median selisih waktu brief terkonfirmasi hingga proposal pertama berhasil dikirim. Tampilkan brief yang belum ditawari secara terpisah. |
| Conversion | Outlet operasional unik per opportunity terpilih yang cukup umur observasi. Untuk paket multi-unit, gunakan satu baris per rencana outlet agar pembilang dan penyebut setara. |
| Renewal | Periode sewa yang diperpanjang dibagi periode yang berakhir dan layak renewal dalam cohort. Tampilkan keputusan tertunda. |
| Nilai Grup | Jumlah hak ekonomi Grup yang didukung bukti, dikurangi biaya terkait. Hilangkan pencatatan ganda antarentitas dan pisahkan pendapatan dealer. |
| Dampak tambahan | Selisih kontribusi bersih aktual terhadap estimasi kontribusi tanpa program pada horizon yang sama. Tanpa pembanding, beri label belum dapat diestimasi. |

## Klasifikasi asal peluang


Generated jika lead pertama tercatat melalui Brightspace. Assisted jika peluang sudah ada dan platform membantu langkah material. Organic jika transaksi berlangsung mandiri. Gunakan Unknown jika jejak kurang. Satu outlet dan periode memiliki satu klasifikasi serta alasan. Klasifikasi tersebut belum membuktikan dampak kausal.


## Pemeriksaan dashboard


Dua catatan tentang pembayaran fee yang sama kepada Pertamina Retail dan pelaporan ke PPN tidak boleh menambah total dua kali. Jika ada perbedaan nilai atau referensi pembayaran tidak jelas, tahan agregasi bagian tersebut dan tampilkan jumlah yang belum direkonsiliasi.


# 15  /  BUSINESS RULES • TRACEABILITY • Akses dan organisasi


>Setiap BR mengusulkan satu pemeriksaan terhadap ID Paket 1 di sebelahnya. K/U dan M/S mengikuti sumber. Kolom hasil digunakan sebagai dasar acceptance criteria.

| Rule | ID Paket 1 | Asal | Perilaku dan hasil yang diperiksa |
|---|---|---|---|
| BR-001 | CORE-01 | K M | Pengunjung kembali dari halaman login ke hasil pencarian yang dapat diakses. |
| BR-002 | CORE-02 | K M | Perubahan bahasa mempertahankan role, nilai nominal dan referensi unit. |
| BR-003 | CORE-03 | U S | Unit yang kehilangan izin saat perpindahan layar menghasilkan pemberitahuan tanpa detail privat. |
| BR-004 | AUTH-01 | K M | Registrasi eksternal untuk role internal ditolak. Invitation yang terikat email berbeda tidak dapat diklaim. |
| BR-005 | AUTH-02 | K M | Pengguna terverifikasi dengan profil belum lengkap kembali ke langkah terakhir onboarding. |
| BR-006 | AUTH-03 | U M | Setelah reset berhasil, link lama ditolak. Penonaktifan mengakhiri sesi aktif. |
| BR-007 | ORG-01 | K M | Email kedua membuat akun terpisah tanpa mewarisi kewenangan akun pertama. |
| BR-008 | ORG-02 | K M | Setelah transfer disetujui, hanya PIC baru dapat bertindak. Aksi lama tetap bernama PIC terdahulu. |
| BR-009 | ORG-03 | K M | Dua klaim SPBU dengan nomor sama menghasilkan satu objek dan dua permohonan untuk direview. |
| BR-010 | ORG-04 | K M | Kemiripan nama tidak membuka kontrak perusahaan. Hak diberikan setelah claim sah. |
| BR-011 | ORG-05 | K M | Lewati Level 3 saat matching. Saat simulasi dimulai, tampilkan tujuan tiap input. |

# 16  /  BUSINESS RULES • TRACEABILITY • Marketplace dan alokasi


>Setiap BR mengusulkan satu pemeriksaan terhadap ID Paket 1 di sebelahnya. K/U dan M/S mengikuti sumber. Kolom hasil digunakan sebagai dasar acceptance criteria.

| Rule | ID Paket 1 | Asal | Perilaku dan hasil yang diperiksa |
|---|---|---|---|
| BR-012 | MKT-01 | K M | Kedua pintu pencarian tersedia sebelum login dan dapat dipakai tanpa mengisi profil. |
| BR-013 | MKT-02 | K M | Gabungkan filter yang dipilih. Jika hasil kosong, tawarkan penghapusan filter tanpa mengubah data. |
| BR-014 | MKT-03 | K M | Tautan langsung ke detail terbatas mengikuti pemeriksaan yang sama dengan menu. |
| BR-015 | MKT-04 | K M | Bandingkan tarif pada satuan dan periode setara. Labeli on request tanpa menggantinya dengan nol. |
| BR-016 | MKT-05 | U M | Unit upcoming hanya menampilkan periode indikatif selama pelepasan belum diverifikasi. |
| BR-017 | AST-01 | K M | Pemecahan area menyimpan hubungan induk dan anak serta tanggal berlaku. Jangan hitung keduanya. |
| BR-018 | AST-02 | U M | Koreksi luas yang memengaruhi kontrak aktif masuk review dan mempertahankan angka lama sampai keputusan. |
| BR-019 | AST-03 | K M | Rentang harga terbalik ditolak. Tarif mulai dari diberi label dan tidak dianggap nilai final. |
| BR-020 | AST-04 | U M | Kontrak expired dan kondisi occupied menghasilkan tugas verifikasi tanpa membuka availability. |
| BR-021 | AST-05 | U M | Dua survei aktif dapat berdampingan. Hanya persetujuan sah yang dapat memicu hold. |
| BR-022 | AST-06 | U M | Saat dua pengguna menyetujui unit yang sama, satu alokasi berhasil dan satu menerima hasil konflik. |

# 17  /  BUSINESS RULES • TRACEABILITY • Profil dan kualitas data


>Setiap BR mengusulkan satu pemeriksaan terhadap ID Paket 1 di sebelahnya. K/U dan M/S mengikuti sumber. Kolom hasil digunakan sebagai dasar acceptance criteria.

| Rule | ID Paket 1 | Asal | Perilaku dan hasil yang diperiksa |
|---|---|---|---|
| BR-023 | PRT-01 | K M | Impor ulang sumber yang sama menampilkan kandidat existing sebelum membuat prospek. |
| BR-024 | PRT-02 | K M | Satu perusahaan dengan dua brand dapat difilter per format tanpa menampilkan kontrak perusahaan lain. |
| BR-025 | PRT-03 | K M | Penolakan klasifikasi strategis menyimpan alasan dan tidak menghapus hubungan bisnis. |
| BR-026 | PRT-04 | K M | Perubahan preferensi satu format tidak mengubah format lain atau bobot kategori NFR. |
| BR-027 | PRT-05 | U M | Brief hasil input Officer diberi status draft. Konfirmasi tenant menyimpan versi yang digunakan. |
| BR-028 | DGV-01 | K M | Jika sumber berbeda, tampilkan nilai asli, tanggal dan sumber pilihan beserta alasan per atribut. |
| BR-029 | DGV-02 | K M | Kode identik dengan dua kontrak paralel diarahkan ke pemeriksaan alokasi sebelum agregasi. |
| BR-030 | DGV-03 | K M | Ownership hasil inference tetap Unverified dan tidak dapat membuka hak publikasi. |
| BR-031 | DGV-04 | U M | Nilai simulasi yang diganti nilai terverifikasi memicu review analisis terkait tanpa menghapus skenario. |
| BR-032 | DGV-05 | K M | Perubahan status mencatat nilai lama dan baru. Koreksi retrospektif tetap dapat ditelusuri. |
| BR-033 | DGV-06 | U S | Pembatalan merge memulihkan relasi sumber setelah reviewer memeriksa dampak kontrak. |

# 18  /  BUSINESS RULES • TRACEABILITY • Geospatial Intelligence


>Setiap BR mengusulkan satu pemeriksaan terhadap ID Paket 1 di sebelahnya. K/U dan M/S mengikuti sumber. Kolom hasil digunakan sebagai dasar acceptance criteria.

| Rule | ID Paket 1 | Asal | Perilaku dan hasil yang diperiksa |
|---|---|---|---|
| BR-034 | GEO-01 | K M | Memilih marker menyorot unit terkait pada daftar. Filter baru menyelaraskan jumlah hasil. |
| BR-035 | GEO-02 | K M | Objek pada jarak 500 m termasuk radius pertama dan dikecualikan dari pita 500 m hingga 1 km. |
| BR-036 | GEO-03 | U M | Cakupan tidak diketahui menghasilkan label data kurang. Nol hanya tampil bila cakupan diketahui. |
| BR-037 | GEO-04 | K M | Tanpa brief, tampilkan gambaran umum dan kategori. Tahan hasil personal untuk format terkait. |
| BR-038 | GEO-05 | K M | Outlet brand sendiri ditandai terpisah dari kompetitor langsung. Batas jarak mengikuti brief. |
| BR-039 | GEO-06 | U S | Outlet impor privat tidak muncul pada peta tenant lain. Overlap menyebut arah pembanding. |
| BR-040 | GEO-07 | K M | Jika Expected nol, tampilkan nilai Actual dan keterangan gap tidak terdefinisi. |
| BR-041 | GEO-08 | U M | Matriks tidak mengklasifikasikan pasar bila salah satu sumbu tidak didukung bukti. |
| BR-042 | GEO-09 | K S | Area tersimpan diperiksa kembali saat dibuka. Proposal hanya membawa layer yang diizinkan. |
| BR-043 | GEO-10 | U S | Lokasi jalur transit tanpa bukti mobilitas tidak otomatis masuk kategori permintaan rendah. |

# 19  /  BUSINESS RULES • TRACEABILITY • Matching dan explainability


>Setiap BR mengusulkan satu pemeriksaan terhadap ID Paket 1 di sebelahnya. K/U dan M/S mengikuti sumber. Kolom hasil digunakan sebagai dasar acceptance criteria.

| Rule | ID Paket 1 | Asal | Perilaku dan hasil yang diperiksa |
|---|---|---|---|
| BR-044 | MAT-01 | K M | Permintaan manual dan terjadwal untuk input identik tidak membuat dua notifikasi kandidat baru. |
| BR-045 | MAT-02 | K M | Hapus konfirmasi brief dan periksa bahwa ranking personal berikutnya ditahan sampai konfirmasi ulang. |
| BR-046 | MAT-03 | K M | Bobot kategori yang totalnya 95% tidak dapat dipublikasikan. Preferensi tenant tetap tersimpan. |
| BR-047 | MAT-04 | K M | Jika luas gagal tanpa alternatif, skor lokasi tinggi tidak dapat meloloskan kandidat. |
| BR-048 | MAT-05 | K M | Setiap kandidat menunjukkan status dan syarat yang menentukan, termasuk tindakan koreksi bila tersedia. |
| BR-049 | MAT-06 | U M | Tarif wajib belum diketahui menahan screening. Ketiadaan data listrik saja tidak menggugurkan. |
| BR-050 | MAT-07 | K M | What-if dengan plafon tarif baru menunjukkan perubahan kandidat tanpa mengubah versi resmi. |
| BR-051 | MAT-08 | K S | Feedback negatif disimpan per hasil dan tidak mengubah bobot atau preferensi secara otomatis. |
| BR-052 | MAT-09 | U M | Perubahan unit menandai proposal lama untuk review. Versi asal tetap dapat dijelaskan. |
| BR-053 | MAT-10 | K M | Menyimpan shortlist tidak membuat opportunity. Promosi membutuhkan tindakan berbeda yang tercatat. |

# 20  /  BUSINESS RULES • TRACEABILITY • Portfolio dan expansion


>Setiap BR mengusulkan satu pemeriksaan terhadap ID Paket 1 di sebelahnya. K/U dan M/S mengikuti sumber. Kolom hasil digunakan sebagai dasar acceptance criteria.

| Rule | ID Paket 1 | Asal | Perilaku dan hasil yang diperiksa |
|---|---|---|---|
| BR-054 | OPT-01 | K M | Brand tanpa akun tetap dapat dinilai secara preliminary dengan bukti kesiapan yang tersedia. |
| BR-055 | OPT-02 | K M | Dua lokasi untuk format sama menampilkan sewa dealer terpisah dari estimasi kontribusi Grup. |
| BR-056 | OPT-03 | K M | Saat counter offer diterima, evaluasi merujuk versi terbaru dan tetap menampilkan pembanding lama. |
| BR-057 | OPT-04 | K M | Perubahan skenario simulasi tidak menaikkan status Preliminary menjadi Validated. |
| BR-058 | OPT-05 | K M | Matriks dengan rasio inkonsisten ditahan untuk review. Pergeseran kuadran tercatat pada sensitivity analysis. |
| BR-059 | OPT-06 | U M | Jika komponen wajib Y tidak tersedia, tampilkan kekurangan bukti dan tahan kuadran. |
| BR-060 | OPT-07 | U M | Dua proyeksi fee untuk satu outlet dan periode hanya masuk sekali pada total skenario. |
| BR-061 | EXP-01 | K M | Tenant dapat memindahkan satu lokasi dari shortlist ke rencana tanpa mengubah rencana brand lain. |
| BR-062 | EXP-02 | U M | Kandidat yang memakai area induk dan anak pada periode sama diberi penanda saling eksklusif. |
| BR-063 | EXP-03 | U S | Perubahan plafon ekspansi menampilkan selisih kandidat antarskenario serta versi terpilih. |

# 21  /  BUSINESS RULES • TRACEABILITY • Opportunity, simulasi dan proposal


>Setiap BR mengusulkan satu pemeriksaan terhadap ID Paket 1 di sebelahnya. K/U dan M/S mengikuti sumber. Kolom hasil digunakan sebagai dasar acceptance criteria.

| Rule | ID Paket 1 | Asal | Perilaku dan hasil yang diperiksa |
|---|---|---|---|
| BR-064 | OPP-01 | K M | Kandidat dari sistem tetap berstatus kandidat sampai stakeholder memenuhi syarat promosi. |
| BR-065 | OPP-02 | U M | Pengajuan kedua untuk kombinasi aktif yang sama membuka kasus existing dan mencatat minat baru. |
| BR-066 | OPP-03 | U M | Penolakan dealer menghentikan tindak lanjut pada unit terkait dan menyimpan alasan sesuai hak akses. |
| BR-067 | FIN-01 | K M | Tenant dapat membuat dua skenario privat tanpa memublikasikan hasil ke NFR. |
| BR-068 | FIN-02 | U M | Gunakan arus kas bagian 11 untuk menguji nilai dasar dan downside dalam satuan identik. |
| BR-069 | FIN-03 | K M | Izin atas status kelayakan saja tidak membuka NPV, omzet, biaya atau input investasi. |
| BR-070 | FIN-04 | U M | Jika izin dicabut, unduhan baru oleh NFR tidak lagi menyertakan nilai yang dicabut. |
| BR-071 | PRP-01 | K M | Proposal dua lokasi menunjukkan tarif indikatif dan tarif final secara berbeda. |
| BR-072 | PRP-02 | U M | Pratinjau penerima tidak menampilkan catatan internal. Pengiriman ulang versi sama tidak menggandakan lead. |
| BR-073 | PRP-03 | U S | Penolakan satu lokasi mempertahankan respons dan riwayat lokasi kedua saat revisi. |

# 22  /  BUSINESS RULES • TRACEABILITY • Komunikasi dan transaksi


>Setiap BR mengusulkan satu pemeriksaan terhadap ID Paket 1 di sebelahnya. K/U dan M/S mengikuti sumber. Kolom hasil digunakan sebagai dasar acceptance criteria.

| Rule | ID Paket 1 | Asal | Perilaku dan hasil yang diperiksa |
|---|---|---|---|
| BR-074 | MSG-01 | K M | Thread yang dibuka dari opportunity hanya muncul bagi peserta yang berwenang. |
| BR-075 | MSG-02 | U M | Pesan berisi kata setuju tidak memindahkan status kontrak atau membuat hold. |
| BR-076 | NEG-01 | K M | Counter offer baru mengganti versi yang sedang dipertimbangkan. Terima versi lama ditolak. |
| BR-077 | NEG-02 | K M | Tenant tanpa undangan tidak dapat mengirim bid meskipun memiliki tautan lokasi. |
| BR-078 | NEG-03 | U M | Bid diterima tepat pada tenggat ditolak dan dicatat. Peserta tidak melihat nominal pesaing. |
| BR-079 | NEG-04 | K M | Pemilihan menyimpan versi bid, dasar keputusan dan pemegang mandat. Ranking tidak otomatis mengikat. |
| BR-080 | NEG-05 | U M | Pengunduran diri pemenang tidak memindahkan hold langsung ke peserta berikut. |
| BR-081 | CTR-01 | K M | Template memakai nilai versi final. Dokumen yang berubah kembali ke review pihak terkait. |
| BR-082 | CTR-02 | U M | Tanda tangan tanpa alokasi valid menahan aktivasi dan memicu eskalasi. |
| BR-083 | CTR-03 | K M | Renewal membuat periode terkait. Riwayat tarif kontrak pertama tetap utuh. |
| BR-084 | CTR-04 | U S | Kontrak berakhir tanpa konfirmasi pengosongan tidak mengubah unit menjadi tersedia. |

# 23  /  BUSINESS RULES • TRACEABILITY • Monitoring dan administrasi


>Setiap BR mengusulkan satu pemeriksaan terhadap ID Paket 1 di sebelahnya. K/U dan M/S mengikuti sumber. Kolom hasil digunakan sebagai dasar acceptance criteria.

| Rule | ID Paket 1 | Asal | Perilaku dan hasil yang diperiksa |
|---|---|---|---|
| BR-085 | BI-01 | K M | Outlet ditandatangani tetapi belum buka masuk kontrak dan belum masuk jumlah outlet operasional. |
| BR-086 | BI-02 | U M | Tampilkan jumlah area konflik yang dikecualikan dan tanggal acuan di dekat occupancy. |
| BR-087 | BI-03 | U M | Satu fee dengan dua referensi internal tidak boleh menggandakan penerimaan Grup. |
| BR-088 | BI-04 | U M | Opportunity existing yang dibantu proposal masuk assisted jika buktinya lengkap. Tanpa bukti gunakan unknown. |
| BR-089 | BI-05 | U M | Form monitoring dapat disimpan tanpa omzet tenant. Kolom kosong tidak dihitung sebagai penjualan nol. |
| BR-090 | BI-06 | U S | Tanggal sebelum awal riwayat menghasilkan keterangan data belum tersedia. |
| BR-091 | ADM-01 | K M | Admin yang mengaktifkan akun tidak memperoleh hak atas objek pengguna tersebut. |
| BR-092 | ADM-02 | U M | Reviewer transfer PIC melihat bukti kewenangan sesuai lingkup tanpa data finansial tenant. |
| BR-093 | ADM-03 | U M | Perubahan rubric menyimpan alasan dan versi. Evaluasi lama tetap merujuk versi asal. |
| BR-094 | ADM-04 | U S | Penyelesaian konflik unit menutup tugas terkait dan meminta review ulang proposal terdampak. |

# 24  /  DECISION LOG • REVIEW • Penutupan Phase 6 dan 7


## Phase 6 • Non-Functional Requirements


Sepuluh target uji mencakup respons, isolasi akses, integritas transaksi, audit, pemulihan, aksesibilitas dan data. Empat role dan admin teknis mengikuti Paket 1. Angka beban dan toleransi gangguan masih berupa asumsi. NFR dan IT perlu menyepakati beban pilot, periode retensi, pemilik pemulihan dan penggunaan lingkungan sebelum data nyata diaktifkan.


## Phase 7 • Business Rules & User Flow


Lima jalur masuk memakai lifecycle yang sama. Brief eksplisit, bobot kategori dan otorisasi lokasi berlaku lintas jalur. Sebanyak 94 pemeriksaan menghubungkan aturan dengan 94 kelompok Paket 1. Cakupan ini belum merupakan uji aplikasi atau audit seluruh 398 draft awal.

| Log usulan | Keputusan yang memerlukan pengesahan | Pemilik review |
|---|---|---|
| DEC-305 | Beban uji, p95, RPO dan RTO pada bagian 03. | IT dan NFR |
| DEC-306 | Urutan screening, ranking tertunda dan rubric bobot kategori. | NFR dan tenant |
| DEC-307 | Benchmark pasar, kecukupan bukti, AHP, CR dan ambang kuadran. | NFR Manager |
| DEC-308 | Mandat tiap SPBU, PIC pengganti dan penanganan konflik lintas akun. | NFR dan pemilik mandat |
| DEC-309 | Sealed bid, tenggat, bid tunggal, tie-break dan pembatalan. | Penyelenggara berwenang |
| DEC-310 | Hold 72 jam, prioritas renewal dan pelepasan alokasi. | Dealer dan NFR |
| DEC-311 | Batas izin simulasi, atribusi nilai dan rekonsiliasi fee. | Tenant dan NFR |

## Rekomendasi ke Paket 3


Gunakan model status dan hak akses sebagai masukan desain. Pertahankan parameter usulan terpisah dari keputusan tetap. Prioritaskan simulasi konflik unit, scope akses dan pemulihan sebelum merancang integrasi produksi. Seluruh keputusan baru masih menunggu review.
