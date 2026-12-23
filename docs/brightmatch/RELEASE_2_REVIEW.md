# Release 2 Review • M5 sampai M6 • Integrated Commercial MVP

Tanggal: 23 Desember 2026 • Peninjau: developer (tinjauan mandiri, belum ditinjau pemilik produk) • Bukti: RUN-20261223-09 di EVIDENCE.md (M6) dan RUN-20261223-07 (M5)

Release 2 menurut Paket 4 bagian 03: "Empat role menyelesaikan dua jalur transaksi, kontrak, monitoring dan renewal." Batas klaim: "Kandidat Functional MVP setelah seluruh Must yang berlaku lulus."

Tinjauan ini menjawab empat hal: apakah lima flow berjalan dari ujung ke ujung, bagaimana status setiap requirement, apakah target mutu terpenuhi, dan apakah sistem siap disebut Functional MVP. Lingkungan: pengembangan lokal, akun dan fixture sintetis berlabel, database uji lokal. Tidak ada pengujian yang menulis ke database cloud.

Arti status pada dokumen ini:

- **Passed**: dijalankan dan hasilnya sesuai, dengan bukti.
- **Failed**: dijalankan dan hasilnya tidak sesuai.
- **Blocked**: tidak dapat dijalankan karena prasyarat di luar kode belum ada (keputusan, operasi yang tertahan, lingkungan).
- **Not Tested**: dapat dijalankan tetapi belum dijalankan.

## 1. Keputusan

### CONDITIONALLY READY

BrightMatch **siap bersyarat** sebagai Functional MVP. Fungsi komersial dari lead sampai gerai dibuka, perpanjangan dan pelaporannya lengkap dan lulus seluruh uji otomatis pada lingkungan lokal. Ia belum dapat dinyatakan READY FOR FUNCTIONAL MVP karena syarat pada batas klaim Release 2 belum seluruhnya terpenuhi dan karena belum ada pengujian bersama pengguna.

Alasan, dari bukti pengujian aktual:

| Yang mendukung kesiapan | Bukti |
|---|---|
| Tidak ada uji regresi yang gagal pada kode yang ditutup | Unit 182 dari 182, integrasi 186 dari 186, kontrak API 29 dari 29 (86 operasi), peramban 751 pemeriksaan dengan 0 gagal pada rangkaian penuh ketiga. Dua rangkaian sebelumnya tidak bersih karena tab uji tersembunyi dan satu harapan uji yang keliru; aplikasi tidak diubah (`TEST_REPORT.md` bagian 2) |
| Lima flow berjalan ujung ke ujung dan keadaan akhirnya konsisten | `22-release2.test.mjs` 7 dari 7: nol alokasi beririsan, lima gerai beroperasi, cohort berjumlah benar, nilai kontrak dan realisasi terpisah |
| Tidak ada defect S0 atau S1 yang terbuka | Tidak ada kebocoran finansial, akses tanpa mandat, alokasi ganda atau angka ganda pada uji; rincian bagian 6 |
| 83 dari 94 requirement Passed penuh, 11 Passed sebagian, 0 Failed | Bagian 4 |
| Target kinerja usulan terpenuhi pada lingkungan lokal | NFR-01: p95 tertinggi 0,03 detik, peta 0,54 detik. NFR-02: p95 0,55 detik (`PERFORMANCE_REPORT.md`) |
| Data dapat dipulihkan pada lingkungan uji | Latihan pemulihan: 8 dari 8 pemeriksaan, 291.309 baris dan 1.500 berkas identik |

| Yang menahan keputusan READY | Bukti | Syarat untuk mengangkatnya |
|---|---|---|
| Enam requirement Must baru lulus sebagian | ORG-05, AST-02, DGV-04, PRT-04, OPP-03, PRP-01 (bagian 4.2). Batas klaim meminta seluruh Must lulus | Lengkapi bagian yang Not Tested; putuskan bagian yang Blocked |
| Belum ada UAT bersama pengguna | 15 dari 15 langkah UAT: Not Tested bersama pengguna. Uji otomatisnya Passed | Sesi UAT dengan NFR, satu dealer dan satu tenant |
| Seluruh parameter berlabel demo dan sebagian besar keputusan masih asumsi kerja | G25. Dari 104 keputusan pada `DECISIONS.md`, 8 berasal dari atau dikonfirmasi pengguna; 96 lainnya asumsi kerja atau usulan yang menunggu review, termasuk DEC-407 sampai DEC-427 | Review pemilik bisnis; penerbitan parameter berlabel approved |
| Occupancy belum dapat diukur pada data nyata | Seluruh unit impor belum diverifikasi; penyebut 0 (TD-97) | Verifikasi unit oleh pihak yang berwenang |
| Angka "gerai beroperasi" dapat memuat gerai tanpa kontrak berjalan | Status gerai hanya berubah lewat observasi orang; pada regresi penuh, gerai dari kontrak yang sudah diakhiri tetap terhitung beroperasi (TD-98) | Keputusan aturan, lalu penanda atau isu otomatis |
| M6 belum diuji pada database cloud dan deployment | Saat tinjauan ini ditulis migrasi 0022 sampai 0024 hanya lokal. Dipasang dan di-push setelahnya pada 23 Desember 2026 (RUN-20261223-10); alur M6 belum dicoba di sana | Coba alur M6 pada deployment dengan akun uji coba |
| Tiga target mutu belum terbukti | NFR-06 ketersediaan dan NFR-10 Blocked; NFR-07 Passed sebagian (bagian 5) | Lingkungan pilot; persetujuan kategori data; audit aksesibilitas oleh manusia |
| Prasyarat operasional belum ada | Berkas privat di disk server, tanpa penjadwal, tanpa email, tanpa backup terjadwal (TD-81, TD-45, TD-36, TD-96) | Diselesaikan sebelum pilot (Release 3) |

Mengapa bukan NOT READY: tidak ada uji regresi yang gagal, tidak ada fungsi inti yang hilang, dan tidak ada temuan kritis yang terbuka. Semua yang menahan adalah verifikasi yang belum dilakukan, keputusan yang belum diambil atau kesiapan operasional, bukan kerusakan.

Yang **tidak** diklaim: kesiapan pilot, kesiapan produksi, kebenaran parameter, dan kinerja pada database cloud. Pilot dan produksi tetap keputusan IT dan pemilik bisnis (Paket 4, Release 3).

## 2. Kriteria demonstrasi Release 2

| Kriteria | Hasil | Bukti |
|---|---|---|
| Empat role menyelesaikan jalur Direct Negotiation sampai kontrak | Passed | Integrasi 14, 17, 18 dan 22 (F01 sampai F04); API M5; peramban M5 |
| Empat role menyelesaikan jalur Invitation-Based Bidding sampai kontrak | Passed | Integrasi 15 dan 22 (F05); API M5; peramban M5 |
| Kontrak: draf, persetujuan tiga sisi, tanda tangan, aktivasi | Passed | Integrasi 18; API M5; peramban M5 |
| Monitoring: pembukaan, observasi, isu, pengingat | Passed | Integrasi 19; API M6; peramban M6 |
| Renewal | Passed | Integrasi 18 (AC-083) dan 22 (F04); peramban M5 dan M6 |
| Kontribusi ekonomi dan BI per peran | Passed | Integrasi 20 dan 21; API M6; peramban M6 |

## 3. Demonstrasi lima flow

Dijalankan oleh `tests/integration/22-release2.test.mjs` pada database uji yang dibangun ulang, lewat use case yang sama dengan aplikasi. Langkah layar per flow ada di `DEMO_GUIDE.md` bagian 9.

| Flow | Jalur yang dijalankan | Yang dibuktikan | Hasil |
|---|---|---|---|
| F01 • NFR Strategic Partnership | Lead keluar NFR, proposal diterima tenant, penawaran disepakati, reservasi, kontrak, pembukaan, observasi, hak fee oleh Manager, fee dari Pertamina Retail lalu PPN, sewa | Fee dua sumber dihitung sekali; sewa ke pemegang mandat; atribusi Assisted | Passed |
| F02 • Tenant Expansion | Tenant mencatat minat sendiri, dealer mengonfirmasi, kontrak, pembukaan, observasi dengan omzet privat | Omzet tidak terlihat dealer; atribusi Generated; riwayat ekspansi terisi | Passed |
| F03 • Dealer Commercialization | Dealer menyiapkan unit dan tarif, NFR memverifikasi, occupancy berubah, lead rujukan dealer, kontrak, pembukaan | Penyebut occupancy bertambah satu; dealer lain ditolak; atribusi Organic; dealer membaca sewanya dan tidak membaca fee | Passed |
| F04 • Contract Renewal | Kontrak mendekati akhir, pengingat, minat kedua sisi, kontrak perpanjangan ditandatangani | Rp60 juta tetap pada kontrak lama dan Rp66 juta pada yang baru; akhir lama sama dengan awal baru; gerai sama; retensi terhitung | Passed |
| F05 • Competitive Commercial Offering | Putaran oleh dealer, dua tenant terverifikasi, bid tertutup Rp60 juta dan Rp72 juta, evaluasi, penetapan, penerimaan, reservasi, kontrak, pembukaan | Officer tidak dapat menetapkan; peserta kalah tidak dapat menahan ruang; kontrak Rp72 juta | Passed |
| Keadaan akhir | Pemeriksaan lintas modul setelah kelima flow | Nol alokasi aktif beririsan; lima gerai beroperasi; cohort 6 peluang, 5 Won, 5 dibuka; realisasi Pertamina bertambah Rp6 juta satu kali; lima kontrak berlaku senilai Rp296 juta per tahun, perpanjangan belum dihitung | Passed |
| Jejak audit (NFR-05) | Penelusuran lima kasus | Setiap keputusan orang memuat pelaku, peran, objek, waktu dan hasil; tidak ada nilai uang pada metadata | Passed |

Dua batas peragaan langsung: tahap setelah tenggat bidding dan kontrak yang mendekati akhir tidak dapat dibuat dan diselesaikan dalam satu sesi di layar. Uji memakai jam uji dan fixture untuk keduanya (`DEMO_GUIDE.md` bagian 9).

## 4. Status requirement

### 4.1 Ringkasan 94 baris RTM

| Milestone | Baris | Passed | Passed sebagian | Failed | Blocked seluruhnya | Not Tested seluruhnya |
|---|---|---|---|---|---|---|
| M1 | 12 | 11 | 1 | 0 | 0 | 0 |
| M2 | 21 | 17 | 4 | 0 | 0 | 0 |
| M3 | 26 | 25 | 1 | 0 | 0 | 0 |
| M4 | 17 | 12 | 5 | 0 | 0 | 0 |
| M5 | 12 | 12 | 0 | 0 | 0 | 0 |
| M6 | 6 | 6 | 0 | 0 | 0 | 0 |
| Jumlah | 94 | 83 | 11 | 0 | 0 | 0 |

Menurut prioritas: 77 dari 83 Must Passed dan 6 Passed sebagian; 6 dari 11 Should Passed dan 5 Passed sebagian.

Perubahan pada tinjauan ini: enam baris M6 dari Not Tested menjadi Passed. Enam baris yang menunggu operasi milestone belakang (DEC-332) diperiksa ulang dan menjadi Passed, karena operasi yang ditunggu kini ada dan ujinya lulus:

| Baris | Bagian yang dulu menunggu | Bukti sekarang |
|---|---|---|
| ADM-01 (AC-091) | Penetapan bid oleh admin (CT-076) | Uji unit policy: admin ditolak pada setiap tindakan bisnis termasuk `offer.award`; integrasi 15: admin tidak dapat menyiapkan, membaca, menilai atau membatalkan putaran; CT-084 admin 404; peramban M6: admin tanpa dashboard bisnis dan laporan |
| ADM-02 (AC-092) | Masukan simulasi (CT-059) | Integrasi 10 (AC-067): Officer, Manager, dealer, admin dan tenant lain tidak membaca daftar, rincian maupun metrik simulasi; CT-059 tanpa izin 404 |
| ORG-04 (AC-010) | Kontrak perusahaan (CT-084) | CT-084: tenant organisasi lain 404; integrasi 18 (hak baca dokumen kontrak per pihak) |
| AST-01 (AC-017) | Bagian BI (CT-095) | Integrasi 21: unit gabungan tidak dihitung di atas bagian-bagiannya; CT-095 |
| DGV-03 (AC-030) | Bidding (CT-070) | Integrasi 15: putaran hanya atas SPBU dengan mandat tercatat; CT-070 |
| PRT-02 (AC-024) | Penelusuran kontrak (CT-084) | CT-084; integrasi 19: tenant hanya melihat gerai dan kontraknya sendiri |

### 4.2 Sebelas baris Passed sebagian

Pada semuanya aturan bisnis Passed di lapisan integrasi. Kolom kanan menyebut bagian yang belum, dengan statusnya.

| Baris | Prioritas | Yang Passed | Yang belum | Status bagian itu |
|---|---|---|---|---|
| ORG-05 (AC-011) | Must | Level 3 tidak pernah disimpan; profil Level 1 dan 2 divalidasi terpisah | Tampilan tujuan tiap masukan saat simulasi dimulai; isi field menunggu DEC-347 | Blocked (keputusan) |
| AST-02 (AC-018) | Must | Koreksi luas pada unit terikat masuk review dan angka lama dipertahankan | `PATCH /units/{id}` (CT-023) tertahan TD-42; skenario layar | Blocked (API); Not Tested (layar) |
| DGV-04 (AC-031) | Must | Tarif baru menandai shortlist dan proposal untuk ditinjau; tarif lama tetap tersimpan | Penandaan pada setiap analisis yang memakai nilai simulasi (DEC-369) | Not Tested |
| PRT-04 (AC-026) | Must | Kebutuhan eksplisit per format; brief tidak dapat mengubah bobot | Pemeriksaan gabungan: mengubah satu format lalu membandingkan format lain dan bobot | Not Tested |
| OPP-03 (AC-066) | Must | Penolakan dealer menghentikan unit terkait dan menyimpan alasan (integrasi, CT-055) | Penolakan lewat layar | Not Tested |
| PRP-01 (AC-071) | Must | Proposal dua lokasi membedakan tarif final dan indikatif (integrasi, CT-061) | Dua lokasi lewat layar (TD-74) | Not Tested |
| DGV-06 (AC-033) | Should | Pembatalan merge memulihkan persis relasi yang dipindah | Penggabungan lewat layar | Not Tested |
| GEO-06 (AC-039) | Should | Outlet yang dideklarasikan privat; arah tumpang tindih disebut | Impor berkas outlet dan CT-038 (TD-71) | Blocked |
| ADM-04 (AC-094) | Should | Unit dalam peninjauan menahan proposal; isu selesai menandai proposal | Tugas yang dibuat dan ditutup (TD-69); layar | Belum dibangun; Not Tested |
| GEO-09 (AC-042) | Should | Hanya lapisan yang diizinkan ikut pada proposal | Pemeriksaan ulang area tersimpan saat dibuka | Belum dibangun |
| PRP-03 (AC-073) | Should | Menolak satu lokasi mempertahankan jawaban lokasi lain (integrasi, CT-063) | Penolakan satu dari dua lokasi lewat layar | Not Tested |

Status per baris, dengan bukti, ada di `Brightspace_Paket_4_RTM.csv` (kolom Status uji dan Bukti).

### 4.3 Dua puluh empat business rule

Seluruh 24 business rule pada `IMPLEMENTATION_PLAN.md` bagian 3 kini memiliki implementasi dan uji. Tiga yang belum dapat diuji pada Release 1 (17, 18, 19) dan dua yang menunggu M6 (20, 21):

| No | Business rule | Hasil | Bukti |
|---|---|---|---|
| 17 | Bidding MVP berfokus pada rental rate | Passed | Integrasi 15 dan 16; hanya tarif sewa yang dikompetisikan |
| 18 | Direct Negotiation dan Invitation-Based Bidding sebagai mekanisme MVP | Passed | Integrasi 14 dan 15; Open Bidding tidak dibangun |
| 19 | Management fee mengikuti kesepakatan bisnis | Passed dengan catatan | Fee tidak dihitung otomatis: hanya dari hak yang dicatat Manager pada kontrak (integrasi 20). Besarannya belum disahkan |
| 20 | Nilai simulasi dibedakan dari nilai aktual | Passed | Integrasi 20 ("the four kinds of value…"); peramban M6 |
| 21 | Revenue dealer dan kontribusi Pertamina dipisahkan | Passed | Integrasi 13, 20 dan 22; peramban M6 |
| 24 | Persetujuan NFR tidak menggantikan kewenangan komersial pihak yang berhak | Passed | Integrasi 14, 15 (Officer dan Manager tidak menetapkan), 22 (F05) |

### 4.4 Contract check API (96)

| Status | Jumlah | Keterangan |
|---|---|---|
| Passed | 86 | 29 sesuai kontrak, 57 dengan penyimpangan tercatat (`API_M1.md` sampai `API_M6.md`, butir 1 sampai 59) |
| Blocked | 6 | Operasi yang mewajibkan UUID berkas dan belum dibangun di atas layanan berkas (TD-42, TD-71) |
| Not Tested | 4 | Operasi belum dibangun (TD-34) |
| Failed | 0 | |

### 4.5 UAT (15 langkah)

| Status | Jumlah | Keterangan |
|---|---|---|
| Passed pada uji otomatis | 15 | Setiap langkah dipetakan ke uji pada `UAT.csv` |
| Not Tested bersama pengguna | 15 | Belum ada sesi UAT. Reviewer belum ditetapkan |
| Failed | 0 | |

### 4.6 Gap (25)

G07 ditutup pada M6 dengan asumsi kerja. Yang masih terbuka dan relevan untuk pilot: G14 (email), G20 (penyimpanan berkas), G22 (penyelesaian 1.051 isu data), G23 (koreksi berkas OpenAPI), G24 (PostGIS pada lingkungan uji), G25 (parameter). Rincian pada `GAPS.csv`.

## 5. Target mutu (NFR)

Target masih usulan Paket 4 (DEC-305).

| ID | Target | Status | Hasil |
|---|---|---|---|
| NFR-01 | p95 pencarian ≤ 2 detik; peta ≤ 5 detik | Passed (lokal) | p95 tertinggi 0,03 detik; peta jelajah 0,47 detik; peta analisis 0,54 detik; 100 percobaan per jalur |
| NFR-02 | Matching ≤ 60 detik pada p95 | Passed (lokal) | 30 brief × 5.924 kandidat: p95 0,55 detik |
| NFR-03 | Tidak ada akses lintas organisasi | Passed | Uji negatif pada unit, integrasi, API dan peramban di setiap milestone; berkas dan ekspor termasuk |
| NFR-04 | Maksimal satu hold aktif | Passed | 50 dari 50 pasangan serentak; permintaan ulang tidak membuat hold kedua |
| NFR-05 | Jejak audit keputusan kritis | Passed | Lima kasus ditelusuri; metadata tanpa nilai privat |
| NFR-06 | 99,5%; RPO ≤ 24 jam; RTO ≤ 4 jam | Passed sebagian | Pemulihan dilatih: 3,7 detik pada volume uji. Ketersediaan: Blocked (tidak ada lingkungan pilot). RPO bergantung pada jadwal backup yang belum ada |
| NFR-07 | Keyboard, dua bahasa, 360 dan 1366 px | Passed sebagian | Tinjauan otomatis 100 pemuatan: tidak ada halaman melebar pada 360 dan 1366 px, tidak ada kunci kamus mentah pada dua bahasa, semua isian berlabel, fokus keyboard terlihat pada 50 penelusuran. Belum: `lang` tidak mengikuti bahasa (TD-43); heading dan ukuran target sentuh (TD-100). Pembaca layar dan kontras: Not Tested |
| NFR-08 | Gangguan sumber POI tidak menolkan nilai | Passed sebagian | Data lingkungan diproses dari berkas berversi; versi lama tetap utuh; kosong tidak menjadi nol (integrasi 06). Skenario "putuskan sumber" tidak berlaku karena tidak ada sumber daring; menjalankan ulang setelah pulih: Not Tested |
| NFR-09 | Sesi kedaluwarsa ditolak; link sekali pakai | Passed | Integrasi 01 dan 02; API M1 |
| NFR-10 | Tujuan, pemilik, akses dan masa simpan data disetujui | Blocked | Menunggu keputusan pemilik bisnis |

## 6. Temuan menurut severity

| Severity | Jumlah terbuka | Keterangan |
|---|---|---|
| S0 • Kritis | 0 | Tidak ada kebocoran finansial, akses tanpa mandat, alokasi ganda atau kerusakan data pada uji. Risiko kehilangan dokumen pada deployment serverless tetap tercatat (TD-81) dan menahan pemakaian nyata di sana |
| S1 • Tinggi | 0 | Tidak ada penawaran salah versi, angka ganda atau kegagalan alur utama |
| S2 • Sedang | 3 | Occupancy pada data nyata belum terukur karena unit belum diverifikasi (TD-97); gerai tanpa kontrak berjalan tetap terhitung beroperasi (TD-98); atribut `lang` halaman tidak mengikuti bahasa (TD-43) |
| S3 • Rendah | 5 | Laporan nasional lambat pada 20 pengguna serentak (TD-90); laporan tanggal lampau membaca hold menurut hari ini (TD-89); tanggal buka tidak dapat dikoreksi lewat layar (TD-88); judul isu buatan sistem hanya bahasa Indonesia (TD-91); temuan tinjauan aksesibilitas dan galat (TD-100) |

Temuan yang ditutup selama M6 ada di `milestones/M6.md` bagian 8 dan `TEST_REPORT.md` bagian 8.

## 7. Batas klaim

| Klaim | Keadaan | Dijaga |
|---|---|---|
| Angka adalah kebijakan resmi | Setiap parameter dan layar yang memakainya berlabel demo | Ya |
| Nilai kontrak atau simulasi adalah pendapatan | Empat jenis nilai terpisah, tanpa total gabungan | Ya |
| Seluruh sewa adalah pendapatan Pertamina | Sewa milik pemegang mandat kecuali ada hak tercatat | Ya |
| Ada tren atau dampak inkremental | Layar menyatakan tidak tersedia; tidak ada grafik tren | Ya |
| Occupancy nasional tersedia | Layar menyatakan belum dapat diukur sampai unit diverifikasi | Ya |
| Sistem siap pilot atau produksi | Dokumen ini menyatakan siap bersyarat sebagai Functional MVP saja | Ya |
| Sistem terhubung ke Brightspace asli | Replika prototipe dengan pita penanda; tidak ada koneksi | Ya |

## 8. Keputusan yang menunggu

| No | Keputusan | Pemilik | Rujukan |
|---|---|---|---|
| 1 | Commit M6, pemasangan migrasi 0022 sampai 0024 pada database cloud, lalu push. Selesai 23 Desember 2026 (RUN-20261223-10) | Pengguna | `db/README.md` |
| 2 | Pengesahan parameter analisis, transaksi dan pemantauan | NFR Manager | G25; DEC-420 |
| 3 | Aturan hak Pertamina, fee dan identitas penerimaan | Pemilik bisnis | DEC-422; DEC-423 |
| 4 | Definisi BI dan atribusi | Pemilik bisnis | DEC-421; DEC-424; DEC-425 |
| 5 | Siapa memverifikasi unit dan dengan bukti apa | Pemilik data | TD-97; G22 |
| 6 | Keputusan M5 yang masih menunggu: penetapan pemenang, perpanjangan penahanan, kontrak lintas SPBU | Pemilik bisnis | TD-82; TD-86; TD-80 |
| 7 | Jadwal dan peserta UAT | Pemilik produk | `UAT.csv` |
| 8 | Lingkungan pilot: penyimpanan berkas, penjadwal, email, backup | IT dan pemilik produk | TD-81; TD-45; TD-36; TD-96 |
| 9 | Kategori data, pemilik dan masa simpan | Pemilik bisnis | NFR-10 |

## 9. Rekomendasi

1. Terima Release 2 sebagai **kandidat Functional MVP bersyarat** dan pakai untuk UAT, bukan untuk transaksi nyata.
2. Jalankan UAT U01 sampai U15 dengan panduan `USER_GUIDE.md` dan `DEMO_GUIDE.md`; catat hasil per langkah pada `UAT.csv`.
3. Tutup enam baris Must yang Passed sebagian: empat dengan skenario uji tambahan (DGV-04, PRT-04, OPP-03, PRP-01), dua dengan keputusan (ORG-05, AST-02).
4. Sahkan atau ubah asumsi kerja sebelum angka apa pun dipakai di luar tim.
5. Setelah butir 1 sampai 4: tinjau ulang keputusan ini. Kesiapan pilot ditinjau terpisah (Release 3).

## Riwayat dokumen

| Tanggal | Perubahan |
|---|---|
| 2026-12-23 | Dibuat pada penutupan M6 (RUN-20261223-09). |
