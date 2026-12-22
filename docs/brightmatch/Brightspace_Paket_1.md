
# 01  /  EXECUTIVE BRIEF • Brightspace • Paket 1


>Product Consolidation   /   BrightMatch   /   22 Desember 2026


Tim NFR perlu memilih mitra yang layak didekati, menawarkan lokasi yang benar-benar dapat digunakan, dan membuktikan tambahan nilai bagi Pertamina. BrightMatch adalah inisiatif pengembangan Brightspace untuk mendukung keputusan tersebut di seluruh jaringan SPBU.


## Keputusan yang diminta dalam review


Setujui cakupan bisnis dan alur demonstrasi sebagai dasar Paket 2. Tiga usulan yang paling memengaruhi hasil produk ada di bawah. Seluruhnya masih terbuka untuk revisi.

| No. | Usulan tim produk | Konsekuensi |
|---|---|---|
| 01 | Pisahkan prospek dari kandidat matching. | NFR tetap dapat mendekati brand tanpa akun. Ranking personal menunggu kebutuhan eksplisit. |
| 02 | Ukur manfaat dealer dan Pertamina secara terpisah. | Rental bid tertinggi bisa menguntungkan dealer tanpa menaikkan management fee. |
| 03 | Gunakan data simulasi untuk demo dan uji keputusan secara terkontrol. | Manajemen dapat melihat seluruh proses tanpa menganggap hasil simulasi sebagai pendapatan aktual. |

## Cara menggunakan dokumen


BRD di bagian 02–04 menjelaskan masalah, bukti dan ukuran hasil. PRD serta MVP Scope di bagian 05–07 memetakan pengguna, alur dan batas rilis. Bagian 08–17 memuat Functional Requirements. Bagian 18–20 memuat Decision Log, risiko dan penutupan fase.


>Versi 0.9 • Draft untuk review. Materi berasal dari diskusi dan hasil assessment terdahulu. Persetujuan produk internal belum berarti persetujuan kebijakan Pertamina atau izin pilot.


# 02  /  BRD • Masalah bisnis dan prioritas


## Keputusan yang perlu diperbaiki


Dealer dapat menemukan tenant secara mandiri. Brand juga dapat mencari lokasi melalui tim NFR atau langsung ke pemilik SPBU. Tim NFR sulit membandingkan peluang lintas wilayah ketika ketersediaan ruang, kebutuhan brand dan manfaat bagi tiap pihak belum terdokumentasi secara konsisten.


## Tujuan bisnis

| ID | Hasil yang diharapkan | Bukti yang dicari |
|---|---|---|
| B1 | Memprioritaskan ekspansi yang menambah kontribusi Pertamina. | Outlet tambahan atau pembukaan lebih cepat dibandingkan proses biasa. |
| B2 | Mempercepat penawaran lokasi yang relevan bagi tenant. | Waktu dari brief lengkap ke penawaran dan minat yang terkonfirmasi. |
| B3 | Menjaga manfaat dealer dan kelayakan tenant. | Kesediaan dealer, hasil evaluasi yang diizinkan tenant dan kelangsungan outlet. |
| B4 | Meningkatkan keandalan keputusan portofolio. | Unit dengan status terkonfirmasi, konflik terselesaikan dan riwayat yang dapat ditelusuri. |

## Urutan penggunaan yang disepakati


1. NFR menyusun kemitraan strategis lintas SPBU.  2. Tenant mencari lokasi ekspansi.  3. Dealer menawarkan unit.  4. NFR dan dealer meninjau renewal atau penggunaan baru.  5. Pihak berwenang mengundang penawaran kompetitif.


## Hipotesis yang bisa gugur


Brand nasional diprioritaskan karena berpotensi membuka banyak outlet. Jika peluang lokal menghasilkan kontribusi bersih dan kelangsungan usaha lebih baik, klasifikasi nasional saja tidak cukup untuk memenangkan prioritas.


# 03  /  BRD • Batas bukti yang tersedia


>Baseline kerja menggunakan ekspor 14 November 2026 dan master 2 November 2026 sesuai assessment terdahulu. Perbedaan tanggal membatasi interpretasi konflik status.

| Temuan yang dilaporkan | Implikasi untuk keputusan |
|---|---|
| 33.979 ID lahan, 28.063 tersewa dan 5.916 tersedia. Okupansi berdasarkan record sekitar 82,59%. | Hitung berdasarkan unit dan periode yang sudah direkonsiliasi untuk pilot. Jangan mencampur angka awal 33.990 dan 5.917 dengan baseline ini. |
| 11.886 record tanpa tarif tahunan, termasuk 2.015 yang tersedia. | Pisahkan harga aktual, harga permintaan, dan estimasi pembanding. Tarif kosong tidak bernilai nol. |
| 4.969 record tersedia di kedua sumber. Dari 5.916, sebanyak 745 berbeda status dan 202 tidak ditemukan di master. | 4.969 merupakan kandidat pengecekan. Dealer tetap mengonfirmasi ketersediaan dan hak menawarkan. |
| Kode berulang dilaporkan 745 atau 746 menurut tahap pengolahan. Ada indikasi beberapa tenant pada periode yang sama. | Rekonsiliasi definisi populasi dan normalisasi kode. Periksa unit, alokasi dan periode sebelum menjumlahkan sewa. |
| Satu snapshot scrape. Ownership diturunkan dari nomor SPBU. Management fee aktual tidak tersedia. | Tren, kewenangan transaksi dan pendapatan aktual belum dapat disimpulkan dari ekspor. |

## Kekuatan bukti


Wawancara terbatas menunjukkan kesulitan mencari lokasi dan menentukan tenant yang sesuai. Besarnya permintaan yang hilang, penyebab utama kekosongan serta selisih terhadap target resmi masih belum terukur.


## Keputusan validasi


Mulai dari sampel lokasi yang dikonfirmasi dealer, sertakan kasus konflik sebagai pembanding. Telusuri status setiap unit hingga sumbernya. Nilai yang terduplikasi dalam mapping tidak dapat dinyatakan sebagai kerugian.


# 04  /  BRD • Mengukur nilai tambahan


## Metrik utama yang diusulkan


Gunakan tambahan kontribusi bersih Pertamina dalam periode yang sama. Hitung penerimaan yang dapat diatribusikan kepada Grup setelah menghapus transaksi internal ganda dan biaya tambahan, lalu kurangi estimasi hasil tanpa BrightMatch. Jika biaya atau pembanding belum ada, laporkan komponen yang tersedia secara terpisah.

| Ukuran pilot | Definisi operasional usulan | Pemilik usulan |
|---|---|---|
| Waktu penawaran | Median hari dari brief lengkap ke proposal pertama yang dikirim. Laporkan brief yang masih menunggu. | NFR Officer |
| Qualified interest | Pasangan format–unit yang menyatakan minat dan memenuhi syarat dibagi pasangan unik yang ditawari dalam periode yang sama. | NFR Officer |
| Realisasi | Outlet yang mulai beroperasi dibagi opportunity terpilih yang telah mencapai batas observasi. | NFR Manager |
| Manfaat dealer | Bandingkan sewa efektif dan hari kosong untuk unit serta periode sebanding. | Dealer |
| Kelayakan tenant | Proporsi hasil layak dari hasil yang diizinkan untuk dibagikan. Tampilkan cakupan persetujuan. | Tenant |

## Contoh ilustratif


Sepuluh outlet membayar Rp6 juta per tahun per outlet. Jika delapan tetap akan buka tanpa BrightMatch, selisih fee kotor setahun penuh hanya Rp12 juta sebelum biaya, dengan asumsi tarif dan waktu operasi sama. Rp60 juta adalah total skenario. Fee aktual mengikuti perjanjian.


## Rancangan pembuktian


Bandingkan kelompok lokasi sejenis berdasarkan wilayah, kategori, luas, tarif dan kesiapan dealer. Catat sumber lead sebelum penawaran. Pisahkan generated, assisted dan organic. Tetapkan durasi, target dan ambang penghentian bersama NFR sebelum pilot. Perbedaan hasil observasional belum membuktikan sebab-akibat.


# 05  /  PRD • Pengguna dan batas kewenangan


>Brightspace mempertahankan identitas visual dan fungsi marketplace brightspace-v2. Commercial Workspace menggunakan dashboard bersama dengan modul sesuai role. Bahasa Indonesia dan English tersedia melalui language switcher.

| Pengguna | Pekerjaan utama | Batas akses |
|---|---|---|
| NFR Manager | Memilih prioritas partner, meninjau analisis dan menyetujui keputusan internal. | Persetujuan internal tidak menggantikan persetujuan pihak yang menguasai ruang. |
| NFR Officer | Menyiapkan data, shortlist, proposal, verifikasi dan tindak lanjut. | Melihat hasil finansial sesuai izin. Eskalasi konflik sesuai mandat. |
| Corporate Tenant | Mengatur brand, format, kebutuhan, simulasi dan penawaran. | Satu perwakilan resmi per perusahaan. Akses finansial dibatasi ke perusahaan sendiri. |
| Dealer Owner | Memverifikasi unit, menentukan syarat, bernegosiasi dan memonitor kontrak. | Hak dibuktikan per SPBU. Satu klaim tidak memberi akses ke seluruh jaringan. |
| Technical Administrator | Mengelola akun, status dan pemulihan akses. | Di luar empat role bisnis. Administrasi teknis tidak memberikan hak persetujuan bisnis. |

## Prinsip akses


Informasi dasar tersedia untuk publik. Setelah verifikasi email, pengguna eksternal menyelesaikan Basic Business Profile sebelum memakai workspace. Progressive Verification berlaku sesuai risiko tindakan. Usulan untuk transaksi dengan kewenangan yang belum jelas adalah menahan persetujuan dan menampilkan jalur verifikasi.


## Perbedaan model SPBU


Untuk DODO, dealer atau Pertamina dapat memulai bidding dengan koordinasi dan persetujuan sesuai kewenangan. Mandat COCO dan CODO perlu dikonfirmasi per lokasi dan perjanjian. Tebakan dari digit nomor SPBU hanya digunakan dalam analisis berlabel.


# 06  /  PRD • Alur demonstrasi end-to-end


## Kasus utama • ekspansi satu brand dengan dua format


Gunakan brand simulasi dengan format Booth dan Café serta tiga SPBU contoh. Satu lokasi siap ditawarkan, satu belum memiliki tarif dan satu memiliki konflik kontrak. Empat akun login manual memperlihatkan perpindahan tanggung jawab.

| Langkah | Tindakan dan hasil yang harus terlihat |
|---|---|
| 1   NFR Officer | Buka profil prospek, telusuri kemungkinan duplikasi, lalu ajukan sebagai partner strategis. Sebelum brief tersedia, tampilkan analisis kategori. |
| 2   Corporate Tenant | Klaim perusahaan dan konfirmasi kebutuhan masing-masing format. Isi batas luas serta preferensi lingkungan secara eksplisit. |
| 3   Dealer Owner | Konfirmasi kewenangan, alokasi, periode dan tarif satu unit. Tahan unit yang masih memiliki konflik penggunaan. |
| 4   NFR Officer | Bandingkan kandidat pada peta. Tunjukkan alasan satu format lolos dan alasan kandidat lain membutuhkan verifikasi. Simpan shortlist. |
| 5   NFR Manager | Bandingkan kontribusi dan viability. Pilih prioritas internal, tinjau skenario fee dan minta Officer mengirim proposal yang disetujui. |
| 6   Tenant dan dealer | Tenant menguji kelayakan secara privat. Kedua pihak bernegosiasi melalui inbox. Pada kasus terpisah, undang dua tenant untuk bidding rental rate. |
| 7   Para pihak | Rekam persetujuan, hasilkan draft kontrak, unggah bukti final dan aktifkan sesuai tanggal. Catat pembukaan, review kinerja dan tindak lanjut renewal. |

## Bukti yang membuat demo meyakinkan


Perlihatkan satu penolakan dealer, satu permintaan koreksi dan satu perubahan tarif. Hasil analisis lama tetap dapat dijelaskan. Tampilkan pengaruh perubahan terhadap ranking serta siapa yang boleh melihatnya.


# 07  /  MVP SCOPE • Batas rilis dan urutan kerja


>Integrated Commercial MVP mencakup seluruh alur sampai monitoring. Urutan di bawah adalah usulan pengembangan untuk satu developer. Setiap tahap menghasilkan bagian alur yang dapat diuji.

| Tahap | Kemampuan | Bukti selesai |
|---|---|---|
| A • Fondasi | Akses empat role, marketplace, klaim, unit, profil, verifikasi dan riwayat. | Dealer hanya mengubah aset yang diizinkan. Tenant mengelola dua format tanpa duplikasi identitas. |
| B • Seleksi | GIS, Best Use, matching, tiga level prioritas, shortlist, simulasi dan proposal. | NFR dapat menjelaskan alasan memilih dan menahan lokasi serta pengaruh asumsi. |
| C • Transaksi | Inbox, negosiasi langsung, invitation bidding, persetujuan dan kontrak. | Dua jalur transaksi dapat berakhir dengan kontrak atau pembatalan yang terlacak. |
| D • Monitoring | Aktivasi outlet, review portofolio, renewal dan evaluasi manfaat. | Dashboard membedakan estimasi, kontrak dan realisasi yang memiliki bukti. |

## Kriteria kesiapan yang diusulkan


Functional MVP menggunakan data contoh atau data yang diizinkan di lingkungan pribadi. Kemampuan inti harus berfungsi lintas akun. Semua fitur bertanda S tetap dalam cakupan dan dapat dikerjakan setelah jalur utama stabil.


Pilot Ready membutuhkan izin data dan lingkungan, verifikasi mandat, penanggung jawab koreksi, kandidat nyata, pembanding dan definisi keberhasilan yang disetujui.


Production Ready membutuhkan review tim IT Pertamina atas integrasi, operasi, akses, keamanan, dukungan dan migrasi. Keputusan deployment ditunda ke paket teknis.


## Di luar MVP


Open bidding, akun tim corporate, model prediktif dari performa outlet, travel-time analysis, penagihan otomatis dan integrasi production belum dialokasikan. Peran lain dari visi sepuluh role tetap masuk pengembangan lanjutan.


# 08  /  FUNCTIONAL REQUIREMENTS • Cara membaca katalog


Katalog P1 menyatukan kemampuan yang tumpang tindih. ID P1 bersifat lokal untuk review. Nomor ini tidak mengganti ID FR lama dan jumlah barisnya tidak setara dengan jumlah requirement atomik.


## Ruang lingkup dan jejak sumber

| Kelompok | Sumber diskusi | Tujuan |
|---|---|---|
| 09 • Platform | CORE 12, AUTH 32, ORG 35 | B4 • Identitas dan kewenangan |
| 10 • Inventory | MKT 48, AST 64 | B2, B3 • Ruang yang bisa ditawarkan |
| 11 • Data dan partner | PRT 62, DGV 60 | B4 • Identitas dan kualitas |
| 12 • Intelligence | GEO 85 | B2 • Karakteristik lokasi |
| 13 • Matching | MAT, DEC-300–304 | B2 • Kesesuaian format |
| 14 • Prioritas | OPT dan EXP | B1, B2 • Seleksi dan ekspansi |
| 15 • Pipeline | OPP, FIN dan PRP | B2, B3 • Kelayakan dan penawaran |
| 16 • Transaksi | MSG, NEG dan CTR | B1, B3 • Kesepakatan |
| 17 • Pengawasan | BI dan ADM | B1, B4 • Realisasi dan pengendalian |

## Status dan prioritas


K berarti arah produk sudah dipilih. U berarti usulan operasional yang memerlukan review. M dan S adalah rekomendasi Must dan Should untuk urutan delivery. Detail pada baris K tetap merupakan draft formulasi. Kewenangan organisasi belum ditetapkan oleh dokumen ini.


## Batas audit


Delapan kelompok pertama berjumlah 398 draft menurut rekap sesi. Teks lengkap per ID untuk seluruh kelompok awal tidak tersedia dalam bahan konsolidasi. Pemetaan dilakukan per modul. Kelengkapan satu per satu dan penghapusan duplikasi pada tingkat ID belum dapat disertifikasi.


# 09  /  FR • CORE · AUTH · ORG • Platform dan onboarding


>Tujuan B4   /   Dependensi utama berupa akun, organisasi dan verifikasi sesuai tingkat risiko.

| ID P1 | Status | Perilaku yang dapat diamati |
|---|---|---|
| CORE-01 | K M | Pengunjung dapat berpindah antara pencarian SPBU dan lahan. Pengguna login dapat membuka workspace dan kembali ke marketplace. |
| CORE-02 | K M | Pengguna mengganti bahasa Indonesia atau English. Dashboard menyajikan menu dan widget berdasarkan role. |
| CORE-03 | U S | Saat pengguna berpindah dari detail ke workspace, sistem mempertahankan referensi unit dan filter yang masih diizinkan. |
| AUTH-01 | K M | Wizard memandu Corporate Tenant atau Dealer Owner memilih kapasitas, membuat password dan memverifikasi email. Akun internal memakai invitation atau admin. |
| AUTH-02 | K M | Penerima invitation mengaktifkan akun melalui activation link. Profil dasar yang belum selesai mengarahkan pengguna kembali ke onboarding. |
| AUTH-03 | U M | Pengguna meminta reset, mengubah password dan logout. Akun nonaktif kehilangan akses. Admin dapat mengirim ulang undangan yang sudah tidak berlaku. |
| ORG-01 | K M | Satu akun memegang satu role. Orang yang menjalankan dua role menggunakan email berbeda. Corporate Tenant menunjuk satu PIC resmi. |
| ORG-02 | K M | Perusahaan mengajukan transfer PIC. Setelah disahkan, PIC lama kehilangan kewenangan dan riwayat tetap melekat pada perusahaan. |
| ORG-03 | K M | Dealer mencari SPBU existing atau menerima invitation. Sistem mengelola klaim per SPBU dan menandai potensi duplikasi. |
| ORG-04 | K M | Perusahaan melihat kandidat identitas existing, mengajukan claim dan menjalani verification sebelum memperoleh akses atas data internal. |
| ORG-05 | K M | Profil dasar menyesuaikan tipe dan skala bisnis. Level 2 diminta untuk personalisasi dan Level 3 saat simulasi finansial. |

# 10  /  FR • MKT · AST • Marketplace dan commercial space


>Tujuan B2 dan B3   /   Hak atas unit mengikuti organisasi dan bukti kewenangan. Ketersediaan harus diperiksa untuk periode yang diminta.

| ID P1 | Status | Perilaku yang dapat diamati |
|---|---|---|
| MKT-01 | K M | Homepage mempertahankan identitas Brightspace dan menampilkan manfaat, lokasi, kota, mitra serta akses ke dua jalur pencarian. |
| MKT-02 | K M | Pencarian mendukung kota, kode SPBU, lokasi pengguna dan lingkungan. Filter lahan mencakup luas, tarif, periode, posisi dan status. |
| MKT-03 | K M | Pengunjung melihat informasi dasar. Informasi komersial lanjutan mengikuti registrasi, verifikasi dan hak pengguna. |
| MKT-04 | K M | Detail menampilkan peta, foto, fasilitas, dimensi, tarif, tenant mix dan analisis lokasi sesuai akses. Pengguna dapat membandingkan shortlist. |
| MKT-05 | U M | Tampilkan label tersedia, akan tersedia atau perlu konfirmasi. Batasi ruang strategis ke penerima yang diizinkan. Hindari publikasi data kontrak tenant. |
| AST-01 | K M | Kelola SPBU, area fisik dan unit yang dialokasikan menurut periode. Satu area dapat dibagi dan beberapa unit dapat membentuk satu penawaran. |
| AST-02 | U M | Dealer atau NFR mengusulkan tambahan atau koreksi. Periksa master, sumber dan kewenangan sebelum mengesahkan perubahan material. |
| AST-03 | K M | Dealer berwenang dapat mencantumkan tarif tetap, negotiable, mulai dari, rentang atau on request beserta periode dan satuannya. |
| AST-04 | U M | Simpan occupancy fisik, kontrak, renewal dan availability terpisah. Kontrak lewat waktu memicu pengecekan ketika unit masih ditempati. |
| AST-05 | U M | Izinkan beberapa minat dan survei. Setelah penawaran disetujui, tahan alokasi yang berbenturan hingga batas waktu. Lepaskan jika batal atau kedaluwarsa. |
| AST-06 | U M | Saat mengesahkan reservasi atau kontrak, periksa ulang alokasi fisik dan periode. Tahan keputusan kedua yang bertentangan dan jelaskan konfliknya. |

# 11  /  FR • PRT · DGV • Partner dan tata kelola data


>Tujuan B4   /   Pisahkan posisi strategis, hubungan komersial, akun pengguna dan status verifikasi.

| ID P1 | Status | Perilaku yang dapat diamati |
|---|---|---|
| PRT-01 | K M | NFR mencatat atau mengimpor prospek tanpa akun. Tampilkan kemungkinan duplikasi sebelum membuat identitas baru. |
| PRT-02 | K M | Tampilkan profil perusahaan, brand, format, outlet, interaksi dan lifecycle dari prospek hingga ekspansi, renewal atau penghentian. |
| PRT-03 | K M | Officer merekomendasikan klasifikasi strategis. Manager menyetujui atau menolak dengan alasan yang dapat ditinjau. |
| PRT-04 | K M | Lengkapi profil secara progresif. Kelola persyaratan wajib, preferensi, alternatif dan toleransi per format. Simpan kebutuhan eksplisit tiap rencana. |
| PRT-05 | U M | Catat pihak yang menyampaikan brief, tanggal dan ruang lingkup. Informasi dari NFR menunggu konfirmasi tenant sebelum personalisasi. |
| DGV-01 | K M | Pertahankan sumber asli dan tanggal. Standarkan satuan dan identitas, periksa anomali, rekonsiliasi konflik dan tampilkan nilai acuan per atribut. |
| DGV-02 | K M | Tandai duplikasi, nilai ekstrem, kontrak tumpang tindih dan perbedaan status. Officer meninjau bukti sebelum menyatukan identitas atau memisahkan unit. |
| DGV-03 | K M | Gunakan Verified atau Unverified. Terapkan kebijakan per risiko untuk data kosong. Jangan memberi kewenangan transaksi dari hasil inference. |
| DGV-04 | U M | Tampilkan sumber, kelengkapan dan tanggal pembaruan per kelompok. Bedakan nilai dilaporkan, turunan, estimasi dan simulasi. Nilai kosong tetap dibedakan dari nol. |
| DGV-05 | K M | Pertahankan kondisi terbaru dan change history. Rekam pelaku, perubahan dan waktu. Periodic full snapshot di luar cakupan. |
| DGV-06 | U S | Simpan waktu berlaku dan waktu input. Sediakan antrean koreksi, bukti, prioritas risiko dan pemulihan merge yang keliru. |

# 12  /  FR • GEO • Location Intelligence dan Best Use


>Tujuan B2   /   Data lingkungan mendukung penilaian pasar. Footfall dan penjualan aktual memerlukan sumber tersendiri.

| ID P1 | Status | Perilaku yang dapat diamati |
|---|---|---|
| GEO-01 | K M | Sinkronkan peta, marker cluster dan daftar. Pengguna dapat memilih beberapa SPBU, memfilter wilayah serta melihat ringkasan lokasi. |
| GEO-02 | K M | Bandingkan radius 500 m, 1 km, 3 km dan 5 km. Tampilkan POI per kategori, jarak terdekat, estimasi populasi dan kepadatan. |
| GEO-03 | U M | Cegah penjumlahan ganda radius kumulatif. Bedakan cakupan kosong dari nilai nol. Tampilkan tahun, sumber dan keterbatasan grid WorldPop 1 km. |
| GEO-04 | K M | Bedakan daya tarik lokasi umum, potensi kategori, kesesuaian lingkungan untuk brand dan format, serta peluang ekspansi tenant. |
| GEO-05 | K M | Bandingkan kompetitor langsung, substitusi, bisnis pelengkap, outlet brand sendiri dan overlap kandidat. Terapkan batas jarak bila dinyatakan tenant. |
| GEO-06 | U S | Izinkan impor outlet eksternal milik tenant sesuai izin. Tampilkan risiko cannibalization dan cakupan outlet yang diketahui tanpa mengklaim kerugian penjualan. |
| GEO-07 | K M | Pertahankan Red dan Blue Ocean berikut Actual, Expected dan Gap. Tampilkan demand–supply matrix serta rekomendasi kategori dan format beserta alasan. |
| GEO-08 | U M | Petakan permintaan tinggi atau rendah terhadap pasokan tinggi atau rendah. Tampilkan peluang kosong, pasar kompetitif, pasar belum pasti atau risiko jenuh. Tahan kuadran jika bukti kurang. |
| GEO-09 | K S | Tampilkan layer POI, populasi, vacancy, tarif, masa kontrak, brand, tenant mix, peluang dan matching sesuai izin. Simpan area, perbandingan dan pilihan untuk proposal. |
| GEO-10 | U S | Tampilkan indikasi archetype seperti transit atau permukiman beserta sumber. Bila data lalu lintas tidak ada, tandai keterbatasan lokasi transit. |

# 13  /  FR • MAT • Matching berdasarkan brief tenant


>Tujuan B2   /   DEC-300–304 berlaku. Penggunaan data lokasi, kompetitor dan outlet saat ini tetap diperbolehkan. Sistem tidak mempelajari preferensi dari riwayat lokasi tenant.

| ID P1 | Status | Perilaku yang dapat diamati |
|---|---|---|
| MAT-01 | K M | Jalankan matching dari tenant, unit atau eksplorasi NFR. Pemicu mencakup permintaan pengguna, perubahan material dan evaluasi terjadwal. |
| MAT-02 | K M | Gunakan kebutuhan eksplisit tenant. Tanpa brief, tampilkan analisis kategori dan tindakan melengkapi profil. Jangan terbitkan ranking personal. |
| MAT-03 | K M | NFR menetapkan bobot per kategori. Tenant menetapkan kebutuhan, toleransi dan preferensi format. Perubahan preferensi tidak mengubah bobot kategori. |
| MAT-04 | K M | Periksa kesiapan data dan syarat wajib sebelum mengevaluasi ruang, kondisi komersial, lingkungan, kompetisi, risiko cannibalization dan preferensi. |
| MAT-05 | K M | Klasifikasikan Eligible, Conditionally Eligible, Ineligible atau Insufficient Data. Tampilkan alasan, indikator dan informasi yang harus dilengkapi. |
| MAT-06 | U M | Syarat wajib gagal menghalangi kelulusan. Data wajib kosong menahan keputusan. Gunakan status bersyarat hanya untuk alternatif yang diizinkan. Listrik dikecualikan dari syarat minimum awal. |
| MAT-07 | K M | Tampilkan ranking, score breakdown, peta, perbandingan dan tindakan lanjutan. Pengguna dapat mengubah input what-if tanpa menimpa brief resmi. |
| MAT-08 | K S | Simpan hasil, riwayat, kelompok geografis dan feedback. Beri notifikasi untuk kandidat baru yang memenuhi aturan pengguna. |
| MAT-09 | U M | Tandai hasil terdahulu ketika tarif, brief, unit atau bobot berubah. Tampilkan versi yang dipakai dalam proposal dan minta review sebelum dikirim ulang. |
| MAT-10 | K M | Pengguna dapat menyimpan shortlist, membentuk rencana ekspansi dan mengajukan kandidat ke pipeline melalui tindakan yang memenuhi kriteria. |

# 14  /  FR • OPT · EXP • Prioritas dan rencana ekspansi


>Tujuan B1 dan B2   /   Unit keputusan berbeda pada setiap level. Bandingkan objek sejenis dalam satu horizon waktu dan skenario ekonomi yang sama.

| ID P1 | Status | Perilaku yang dapat diamati |
|---|---|---|
| OPT-01 | K M | Strategic Partner membandingkan prospek atau brand untuk menentukan prioritas pendekatan. Tampilkan potensi ekspansi, risiko dan bukti kesiapan. |
| OPT-02 | K M | Commercial Opportunity membandingkan peluang format–unit–periode yang lolos screening. Tampilkan manfaat Pertamina dan dealer secara terpisah. |
| OPT-03 | K M | Commercial Offer membandingkan penawaran aktual untuk objek yang sama. Perbarui evaluasi saat terdapat counter offer atau ketentuan baru. |
| OPT-04 | K M | Tampilkan Economic Contribution dan Partnership Viability pada dua sumbu. Pisahkan preliminary assessment dari hasil yang telah divalidasi. |
| OPT-05 | K M | Dukung AHP melalui pairwise comparison, bobot, consistency ratio, scoring rubric dan sensitivity analysis. Tampilkan alasan peringkat dan faktor dominan. |
| OPT-06 | U M | Gunakan empat tindakan sesuai kombinasi tinggi atau rendah kedua sumbu. Prioritaskan, selesaikan hambatan, tinjau nilai strategis, atau tunda. Kekurangan data menahan klasifikasi. |
| OPT-07 | U M | Cegah perhitungan ganda atas indikator yang sama atau unit alternatif. Tandai estimasi fee dan blokir label kontribusi tervalidasi jika bukti belum tersedia. |
| EXP-01 | K M | Susun expansion plan berdasarkan brand, format, wilayah dan shortlist. Bandingkan kandidat, tarif dan kelayakan serta kelompokkan lokasi untuk penawaran. |
| EXP-02 | U M | Tandai kandidat yang berbagi area, memiliki overlap pasar atau menargetkan unit yang sama. Agregasi hanya menghitung kombinasi yang dapat dijalankan bersama. |
| EXP-03 | U S | Simpan beberapa skenario ekspansi. Tampilkan lokasi yang masuk atau keluar saat asumsi berubah dan teruskan pilihan ke proposal. |

# 15  /  FR • OPP · FIN · PRP • Dari kandidat ke penawaran


>Tujuan B2 dan B3   /   Promosi menjadi opportunity mencatat komitmen tindak lanjut. Status tersebut belum memberikan hak eksklusif atas lahan.

| ID P1 | Status | Perilaku yang dapat diamati |
|---|---|---|
| OPP-01 | K M | Terima kandidat dari NFR, dealer, tenant atau sistem. Stakeholder berwenang mempromosikan kandidat ke opportunity secara eksplisit. |
| OPP-02 | U M | Sebelum promosi, cek identitas, format, unit, periode, PIC dan tindakan nyata. Arahkan pengajuan berulang ke opportunity aktif yang sesuai. |
| OPP-03 | U M | Catat sumber lead, survei, tindak lanjut, tahapan, waktu dan alasan kalah atau batal. Catat penolakan dealer tanpa menghapus jejak kandidat. |
| FIN-01 | K M | Tenant menjalankan simulasi privat secara bertahap. Perlihatkan input dasar sebelum asumsi lanjutan dan perbandingan skenario. |
| FIN-02 | U M | Gunakan horizon, investasi, transaksi, nilai belanja, biaya, tarif sewa dan fee untuk menampilkan arus kas, break-even, payback, NPV dan IRR bila terdefinisi. |
| FIN-03 | K M | Corporate Tenant melihat seluruh input sendiri. NFR hanya menerima hasil yang diizinkan. Dealer dan penerima proposal tidak mendapat input privat secara otomatis. |
| FIN-04 | U M | Tandai asumsi dan periode. Tampilkan alasan jika hasil tidak dapat dihitung. Simpan cakupan izin dan hentikan akses berikutnya jika izin dicabut. |
| PRP-01 | K M | Hasilkan proposal satu atau beberapa lokasi dari shortlist. Sertakan peta, alasan, syarat lahan, tarif dan bagian yang perlu konfirmasi. |
| PRP-02 | U M | Tinjau tampilan penerima, keluarkan skor internal dan angka privat, simpan versi serta penerima. Catat waktu pengiriman dan respons per lokasi. |
| PRP-03 | U S | Jika sebagian lokasi ditolak, pertahankan status masing-masing. Susun revisi hanya untuk lokasi yang masih dipertimbangkan. |

# 16  /  FR • MSG · NEG · CTR • Negosiasi, bidding dan kontrak


>Tujuan B1 dan B3   /   Direct Negotiation dan Invitation-Based Bidding memakai objek ruang serta periode yang jelas. Open Bidding dikecualikan.

| ID P1 | Status | Perilaku yang dapat diamati |
|---|---|---|
| MSG-01 | K M | Sediakan inbox untuk komunikasi langsung dealer dan tenant. Kaitkan percakapan dengan opportunity dan tampilkan riwayat kepada pihak berwenang. |
| MSG-02 | U M | Pisahkan pesan, penawaran formal dan persetujuan. Tampilkan peserta percakapan dan batasi keterlibatan NFR sesuai mandat. |
| NEG-01 | K M | Catat offer, counter offer, penerimaan, penolakan dan riwayat perubahan tanpa menimpa versi sebelumnya. |
| NEG-02 | K M | Undang tenant terpilih untuk bersaing pada rental rate. Pada DODO, dealer atau Pertamina dapat menginisiasi sesuai persetujuan yang berlaku. |
| NEG-03 | U M | Tetapkan unit, periode, komponen harga, tenggat dan pihak pemilih sebelum undangan. Rahasiakan proposal antarpeserta dan tandai penawaran terlambat. |
| NEG-04 | K M | Bandingkan rental rate, kelayakan dan kontribusi bagi tiap pihak. Tampilkan rekomendasi beserta alasan. Catat keputusan pemegang kewenangan. |
| NEG-05 | U M | Pisahkan bid sewa dari fee hasil negosiasi pusat. Saat pemenang mundur, lepaskan hold sesuai aturan dan minta keputusan baru sebelum memilih alternatif. |
| CTR-01 | K M | Hasilkan draft kontrak dari template dan penawaran yang disetujui. Simpan unit, pihak, nilai, tanggal, dokumen dan riwayat persetujuan. |
| CTR-02 | U M | Bedakan draft, disetujui, ditandatangani dan aktif. Minta dokumen final dan periksa benturan periode sebelum aktivasi. |
| CTR-03 | K M | Kelola onboarding outlet, monitoring, expiry dan renewal. Pertahankan kontrak sebelumnya ketika perpanjangan dicatat. |
| CTR-04 | U S | Tampilkan pengingat berakhir, keputusan perpanjangan atau penghentian dan hasil konfirmasi pengosongan sebelum unit ditawarkan lagi. |

# 17  /  FR • BI · ADM • Monitoring dan kontrol operasional


>Tujuan B1 dan B4   /   Setiap agregat harus memiliki tanggal acuan, satuan hitung dan cakupan data yang dapat dijelaskan kepada manajemen.

| ID P1 | Status | Perilaku yang dapat diamati |
|---|---|---|
| BI-01 | K M | Pantau commercial occupancy, status kontrak, pembukaan outlet, renewal dan perkembangan ekspansi berdasarkan hak akses. |
| BI-02 | U M | Pisahkan jumlah record dari unit tervalidasi. Tampilkan denominator dan jumlah unit yang dikecualikan karena konflik. |
| BI-03 | U M | Pisahkan potensi skenario, nilai kontrak dan penerimaan terkonfirmasi. Pisahkan sewa dealer, hak Grup dan management fee. Cegah duplikasi di tingkat Grup. |
| BI-04 | U M | Catat status generated, assisted atau organic beserta bukti dan tanggal. Tampilkan waktu penawaran dan conversion berdasarkan cohort yang sebanding. |
| BI-05 | U M | Rekam monitoring manual yang diizinkan. Tampilkan cakupan data, periode observasi dan status belum diketahui. Jangan meminta penjualan aktual tenant sebagai syarat. |
| BI-06 | U S | Telusuri ringkasan wilayah, SPBU, brand dan kategori sampai ke unit sumber sesuai izin. Tampilkan kondisi historis hanya sejak data mencukupi. |
| ADM-01 | K M | Technical Administrator dapat membuat, mengaktifkan dan menonaktifkan akun serta memfasilitasi pemulihan akses tanpa persetujuan komersial. |
| ADM-02 | U M | Tampilkan perubahan akun, klaim, transfer PIC dan persetujuan sensitif kepada reviewer berwenang. Pisahkan akses teknis dari akses finansial tenant. |
| ADM-03 | U M | NFR mengelola kategori, bobot, rubric dan template sesuai mandat. Catat versi, alasan perubahan dan tanggal berlaku agar hasil lama tetap dapat ditelusuri. |
| ADM-04 | U S | Tampilkan daftar masalah operasional, pihak penanggung jawab, umur masalah dan dampaknya pada proposal atau kontrak yang tertahan. |

# 18  /  DECISION LOG • Keputusan yang berlaku


>Ringkasan per tema. P1-D adalah referensi konsolidasi untuk keputusan tanpa nomor lama yang dapat dipastikan. Rentang DEC mengikuti rekap yang tersedia.

| Referensi | Keputusan terkonfirmasi | Dampak |
|---|---|---|
| P1-D01 | Brightspace adalah platform. BrightMatch adalah inisiatif pengembangan berbasis brightspace-v2. | Pertahankan marketplace dan evaluasi ulang eksperimen. |
| P1-D02 | Strategic Portfolio Optimization menjadi masalah inti. Kemitraan nasional menjadi prioritas awal. | Nilai strategis diperiksa di tingkat partner, opportunity dan offer. |
| P1-D03 | Empat role bisnis, admin teknis, single role per akun, satu PIC resmi Corporate Tenant. | Demo dengan empat login terpisah. Transfer PIC harus terlacak. |
| P1-D04 | Controlled Marketplace, mandatory onboarding, progressive verification dan bilingual workspace. | Akses informasi dan kewenangan transaksi dibedakan. |
| P1-D05 | Flexible Space Allocation dan hybrid inventory. | Identitas teknis dan kode bisnis perlu dipisahkan dari objek kontrak. |
| P1-D06 | AHP untuk prioritas, simulasi privat, negosiasi langsung dan invitation bidding tarif sewa. | Hasil matching, nilai Pertamina dan manfaat dealer ditampilkan terpisah. |
| DEC-256–267 | Prospek tanpa akun, lifecycle, approval partner strategis, profil progresif, multi-brand dan format. | Persyaratan format tetap eksplisit. |
| DEC-273–280 | Sumber acuan per atribut, verifikasi biner, kebijakan risiko, multi-layer governance, current state dan change history. | Tanpa numerical confidence maupun periodic full snapshot untuk MVP. |
| DEC-286–293 | Empat radius standar, GIS terpadu, empat level pasar, competitive intelligence dan Best Use terpadu. | Pertahankan Blue dan Red Ocean serta demand–supply matrix. |

# 19  /  DECISION LOG • Perubahan dan konflik terbuka

| Referensi | Pilihan terakhir | Konsekuensi |
|---|---|---|
| DEC-300 | Hybrid Matching Execution | Permintaan manual, perubahan material dan evaluasi berkala. Frekuensi belum dipilih. |
| DEC-301 | Multi-Stage Hybrid Matching | Screening, penilaian kesesuaian dan penjelasan dipisahkan. |
| DEC-302 | Category-Based Weight | NFR mengatur bobot kategori. Usulan hierarki bobot brand, format dan rencana tidak diadopsi. |
| DEC-303 | Explicit Requirements Only | Menggantikan historical profile matching. Histori mendukung analisis portofolio tanpa membentuk preferensi personal. |
| DEC-304 | Integrated Matching Workspace | Satu alur dari hasil, what-if, shortlist dan feedback ke proposal serta opportunity. |

## Usulan terdahulu yang belum disahkan


DEC-268–272 mencakup pemisahan identitas, status dan inheritance profil. DEC-281–285 mencakup cakupan verifikasi, waktu efektif, asal nilai dan status ruang terpisah. DEC-294–299 mencakup distance band, archetype, outlet eksternal, risiko cannibalization, kecukupan bukti dan pemisahan skor.


## Konflik yang perlu dijaga selama review


1. Prospek tanpa brief tetap terlihat di Strategic Partner. Rekomendasi personal menunggu kebutuhan tenant. NFR dapat menyiapkan draft untuk dikonfirmasi.


2. AHP mengukur prioritas. Matching memakai bobot kategori. Jika satu indikator dipakai di keduanya, tentukan satu jalur kontribusi dalam agregasi akhir.


3. Risiko data tidak dinilai dengan skor numerik. Verified menunjukkan lingkup yang diperiksa. Tarif yang hilang tetap dapat menahan screening.


4. Bidding berkompetisi pada tarif sewa. Kelayakan dan kewenangan tetap diperiksa. Perubahan management fee mengikuti kesepakatan terpisah.


# 20  /  REVIEW GATE • Penutupan Paket 1


## Ringkasan fase dan langkah lanjutan

| Fase dan hasil | Asumsi atau hal terbuka | Langkah berikutnya |
|---|---|---|
| 1 • Visi platform terpadu dan ekspansi nasional. | Nilai tambahan bagi Grup belum terbukti. | Bandingkan dengan pertumbuhan organik. |
| 2 • Kualitas data membatasi keputusan. | Target resmi, histori dan status riil unit belum tersedia lengkap. | Validasi sampel dengan sumber berwenang. |
| 3 • Role fungsional dan akses progresif. | Mandat persetujuan per model SPBU belum resmi. | Susun matriks kewenangan bersama NFR. |
| 4 • MVP empat role sampai monitoring. | Kapasitas satu developer dan biaya operasi belum diuji. | Uji alur A–D sebelum memperluas pilot. |
| 5 • Katalog terpadu 19 modul. | Prioritas, aturan usulan dan audit per ID masih terbuka. | Review ruang lingkup lalu turunkan ke Paket 2. |

## Risiko yang paling berpengaruh

| Risiko | Pemilik usulan dan bukti penyelesaian |
|---|---|
| Unit ganda atau kontrak berkonflik | Officer dan dealer mendokumentasikan alokasi, periode dan hasil rekonsiliasi. |
| Ranking meyakinkan dengan bukti lemah | Manager meninjau sensitivity analysis, sumber dan contoh rekomendasi yang ditahan. |
| Data privat atau persetujuan salah pihak | Pemilik data dan NFR meninjau tampilan penerima, mandat dan uji akses lintas akun sebelum pilot. |
| Scope terlalu luas untuk satu developer | Product owner meninjau demonstrasi per tahap dan mencatat fitur yang ditunda beserta dampaknya. |

## Status persetujuan


Draft terbuka untuk review. Paket 2 merinci aturan reservasi, otorisasi, scoring, consent, SLA, user flow dan acceptance criteria. Dokumen ini belum memberikan izin implementasi atau penggunaan data riil dalam pilot.
