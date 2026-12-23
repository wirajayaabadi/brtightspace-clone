# Release 1 Review • M3 sampai M4

Tanggal: 23 Desember 2026 • Peninjau: developer (tinjauan mandiri, belum ditinjau pemilik produk) • Bukti: RUN-20261223-01 di EVIDENCE.md

Release 1 menurut Paket 4 bagian 03: "NFR mengusulkan partner, memilih lokasi, memeriksa kelayakan dan mengirim proposal dengan data privat terlindungi." Batas klaim: "Preview untuk mentor. Gunakan data sintetis. Belum memenuhi Integrated MVP."

Tinjauan ini menjawab empat hal: apakah kriteria demonstrasi terpenuhi, apakah exit criteria M4 terpenuhi, apakah batas klaim dijaga, dan apa yang harus diputuskan sebelum M5. Lingkungan: pengembangan lokal, akun dan fixture sintetis berlabel, potret data 14 November 2026 berstatus Unverified, database development di Supabase cloud dan database uji lokal. Tidak ada deployment.

## 1. Kesimpulan

**Release 1 tercapai sebagai preview lokal dengan data sintetis, dengan catatan.** Keempat kriteria demonstrasi dan ketujuh exit criteria M4 dapat dijalankan dari antarmuka dan dibuktikan uji otomatis. Alur dua belas langkah berjalan dari ujung ke ujung dengan login manual per role.

**Release 1 bukan Integrated MVP.** Negosiasi, bidding, reservasi, kontrak dan pencatatan outlet (M5) serta laporan BI, UAT dan pengerasan (M6) belum dibangun. Peluang berhenti pada status Negotiating: tidak ada alokasi, hold maupun kontrak yang dapat dicatat.

Catatan yang menahan penerimaan penuh:

1. Tiga belas rancangan M4 (DEC-392 sampai DEC-404) berjalan sebagai asumsi kerja dan belum disahkan pemilik produk. Keputusan M1 sampai M3 yang menunggu juga belum berubah (bagian 6).
2. UAT U04 sampai U06, U09 dan U10 belum dijalankan bersama pengguna. NFR belum diukur secara formal.
3. Lima baris RTM M4 lulus sebagian: tiga karena uji peramban belum mencakup seluruh skenario, dua karena fungsinya baru sebagian (ADM-04, GEO-09).
4. Semua parameter (bobot, ambang, rubrik, skenario fee, kriteria kelayakan bawaan) berlabel demo. Semua angka adalah simulasi.
5. Alur demo diuji otomatis pada database uji lokal. Pada database development cloud migrasi M4 sudah terpasang, tetapi alurnya belum dijalankan ulang di sana.
6. Kerahasiaan diuji lewat uji negatif per role. Belum ada tinjauan keamanan independen.

## 2. Kriteria demonstrasi Release 1

| Kriteria | Hasil | Cara mendemonstrasikan | Bukti |
|---|---|---|---|
| NFR mengusulkan partner | Terpenuhi | Officer menemukan mitra di `/dashboard/partners`, Manager menilai mitra dan peluang di Portfolio Optimization | M3: integrasi 08-strategy, E2E M3. M4: E2E langkah 1 dan 6 |
| NFR memilih lokasi | Terpenuhi | Officer menjalankan pencocokan resmi sisi NFR, membaca peringkat dan alasannya, menyusun rencana kerja, lalu mempromosikan kandidat menjadi peluang | Integrasi 07, 08, 09. CT-041 sampai CT-047, CT-052 sampai CT-055. E2E langkah 4, 5 dan 7 |
| Memeriksa kelayakan | Terpenuhi | Tenant menjalankan simulasi finansial privat dan membagikan metrik pilihan. NFR menilai peluang dengan sewa dealer dan kontribusi Grup terpisah | Unit m4-domain (contoh Paket 2). Integrasi 10, 13. CT-056 sampai CT-059. E2E langkah 6 dan 10 |
| Mengirim proposal dengan data privat terlindungi | Terpenuhi | Officer menyusun proposal, memeriksa pratinjau penerima dan PDF, lalu mengirim. Tenant membaca versi terkirim dan menjawab per lokasi | Unit m4-proposal. Integrasi 11. CT-060 sampai CT-063, CT-082. E2E langkah 8, 9 dan 11 |

## 3. Exit criteria M4

| Kriteria | Hasil | Bukti |
|---|---|---|
| Seluruh alur demonstrasi R1 dapat dijalankan | Terpenuhi pada database uji lokal | `tests/peramban/uji-m4.mjs`: 124 dari 124 pemeriksaan |
| Pengguna dapat berpindah role melalui login manual | Terpenuhi | Enam belas login lewat formulir masuk, enam akun sintetis |
| Informasi tersimpan secara persisten | Terpenuhi | Pemeriksaan persistensi pada akhir uji peramban dan pembacaan ulang pada uji integrasi |
| Perhitungan finansial dapat direproduksi | Terpenuhi | Contoh Paket 2 bagian 11 menghasilkan NPV Rp11.908.340, IRR 16,65% dan payback 2,22 tahun pada uji unit, uji integrasi dan layar. Sidik SHA-256 diperiksa setiap kali simulasi dibaca |
| Confidentiality telah diuji | Terpenuhi lewat uji negatif | Bagian 4 |
| Proposal dapat dihasilkan dan ditinjau | Terpenuhi | Pratinjau penerima, PDF, kirim, baca sisi penerima |
| Existing functionality tetap berjalan | Terpenuhi | Regresi peramban M1 158, M2 103, M3 152; seluruh uji unit, integrasi dan kontrak lama lulus |

## 4. Kerahasiaan

| Aturan | Pemeriksaan | Hasil |
|---|---|---|
| Tenant membaca data finansialnya sendiri | Organisasi pemilik membaca masukan, proyeksi dan semua metrik | Lulus |
| NFR hanya melihat hasil yang diizinkan | Izin status kelayakan saja tidak membuka NPV, omzet, biaya atau masukan. Izin berlaku untuk satu akun: Manager tanpa izin menerima 404 | Lulus |
| Izin dapat berakhir | Setelah dicabut atau kedaluwarsa, pembacaan dan ekspor berikutnya tidak memuat nilai | Lulus |
| Dealer dan Technical Administrator tidak mendapat akses | Tidak ada menu, halaman menjawab tidak ditemukan, API menjawab 403 atau 404 | Lulus |
| Riwayat akses | Setiap pembacaan dan percobaan dari luar organisasi tercatat dan dapat dilihat tenant | Lulus |
| Penilaian internal dan fee tidak ikut terkirim | Tampilan penerima dan PDF dibentuk oleh satu fungsi yang tidak menerima field internal. Uji mencari tiga teks rahasia pada halaman penerima dan pada isi PDF | Lulus |
| Syarat privat tenant tidak bocor lewat kandidat | Setiap sisi hanya membaca evaluasinya sendiri. Skor sisi NFR tidak tampil bagi tenant | Lulus setelah perbaikan (temuan 1) |
| Rencana tenant tertutup bagi NFR, rencana kerja NFR tertutup bagi tenant | Uji unit policy dan integrasi 08 | Lulus |
| Berkas privat tanpa tautan lepas | Alamat unduh tanpa sesi 401, pihak lain 404, versi yang ditarik tertutup. Setiap keputusan tercatat | Lulus |
| Percakapan hanya bagi peserta | Bukan peserta menerima 404, termasuk akun NFR dan admin | Lulus |
| Log dan audit tanpa nilai privat | Metadata audit simulasi hanya memuat ID dan nama metrik | Lulus pada uji integrasi |

Batas pemeriksaan: uji di atas adalah uji fungsional negatif. Belum ada uji penetrasi, tinjauan kode oleh pihak kedua, maupun pemeriksaan cadangan dan log database.

## 5. Batas klaim

| Yang tidak boleh dijanjikan | Pemeriksaan | Hasil |
|---|---|---|
| Integrated MVP selesai | Dokumen, antarmuka dan laporan menyebut Release 1 sebagai preview. M5 dan M6 berstatus belum dimulai | Dijaga |
| Reservasi, hold, bidding, kontrak | Target Selected, Reserved dan Won menjawab 503. Jawaban tenant atas proposal ditandai bukan reservasi dan bukan kontrak. PDF diberi tanda bukan kontrak | Dijaga |
| Hasil matching sebagai peluang | Kandidat adalah daftar baca. Jumlah peluang tidak berubah sampai seseorang mempromosikan | Dijaga |
| Angka finansial sebagai proyeksi resmi | Semua hasil berlabel simulasi. Kriteria bawaan ditandai bukan pilihan tenant | Dijaga |
| Kontribusi Grup sebagai nilai aktual | Ditampilkan terpisah dari sewa dealer dengan nama skenario fee | Dijaga |
| Penduduk sebagai jumlah pengunjung | Catatan pada proposal dan PDF menyebut penduduk adalah perkiraan, bukan pengunjung | Dijaga |
| Data resmi | Fixture berlabel simulasi. Potret berstatus Unverified. Pita "Replika prototipe" tetap tampil | Dijaga |
| Pesan sebagai persetujuan | Pesan berisi kata setuju tidak mengubah status dan tidak membuat hold | Dijaga |

## 6. Kelengkapan M3 sampai M4

| Milestone | Status | Baris RTM | Catatan |
|---|---|---|---|
| M3 | Selesai dengan catatan | 26: 24 lulus, 1 lulus dengan rancangan G03 menunggu pengesahan, 1 lulus sebagian | PostGIS belum dipakai (mesin pengganti), parameter demo |
| M4 | Selesai dengan catatan | 17: 12 lulus, 3 lulus dengan uji peramban belum lengkap, 2 lulus sebagian | Tiga belas rancangan menunggu review |

Dari 43 baris RTM Release 1 tidak ada yang gagal. Tidak ada defect S0 atau S1 terbuka. Satu cacat kerahasiaan ditemukan dan diperbaiki sebelum penutupan (temuan 1).

Hasil uji pada RUN-20261223-01: type check bersih, unit 112 dari 112, integrasi 112 dari 112, kontrak API 24 dari 24 (59 operasi), peramban M1 158, M2 103, M3 152 dan M4 124, semuanya lulus, tanpa error console.

Business rule yang pertama kali dibuktikan pada Release 1:

| Business rule | Bukti |
|---|---|
| 8 Matching memakai explicit requirements | Integrasi 07, unit m3-math |
| 9 Category-based weight | Integrasi 07, CT-048 |
| 10 Portfolio Optimization memakai AHP | Unit m3-math, integrasi 08 |
| 11 Matching Score dan Portfolio Optimization Score terpisah | Skor matching bukan masukan assessment (API, integrasi 08 dan 13) |
| 12 Listrik minimum bukan screening wajib | Unit dan integrasi matching |
| 15 Financial input tenant privat | Integrasi 10, CT-056 sampai CT-059, E2E M4 |
| 16 NFR hanya mengakses hasil yang diizinkan | Integrasi 10 AC-069 dan AC-070, E2E M4 |
| 20 Nilai simulasi dibedakan dari nilai aktual | Label simulasi pada simulasi finansial, kontribusi Grup dan proposal |
| 21 Revenue dealer dan kontribusi Pertamina dipisahkan | Integrasi 13 AC-055, E2E langkah 6 |
| 22 Riwayat tidak menjadi preferensi | Matching hanya membaca brief terkonfirmasi |
| 23 Commercial Opportunity lewat tindakan stakeholder | Integrasi 09 AC-053 dan AC-064, E2E langkah 5 |

Business rule 17, 18 dan 19 menyangkut bidding, negosiasi dan management fee hasil kesepakatan. Belum ada implementasinya dan belum dapat diuji pada Release 1. Business rule 24 baru terbukti sebagian: dealer yang memutuskan unitnya, bukan NFR; keputusan komersial final menunggu M5.

## 7. Keputusan yang menunggu pemilik produk

Semua berstatus asumsi kerja yang sudah berjalan. Tidak ada yang diubah menjadi Confirmed secara sepihak.

| No. | Keputusan | Asal | Dampak bila direvisi |
|---|---|---|---|
| 1 | Rumus simulasi `fin-v1`, daftar masukan, dan kriteria kelayakan bawaan NPV ≥ 0 | DEC-395, G04 | Angka simulasi, metrik yang dapat dibagikan |
| 2 | Izin per metrik per akun, paling lama 365 hari, 404 tanpa izin | DEC-396, DEC-311 | Cara NFR membaca hasil finansial |
| 3 | Dealer mengonfirmasi unit dan tidak membuat peluang | DEC-393 | Alur F01, kontrak API |
| 4 | Setiap sisi hanya membaca evaluasinya sendiri; tenant tidak melihat skor sisi NFR | DEC-403 | Daftar kandidat, isi halaman peluang |
| 5 | Rencana kerja NFR untuk mitra aktif, tertutup bagi tenant | DEC-404 (merevisi sebagian DEC-386) | Hak baca rencana ekspansi |
| 6 | Berkas privat lewat rute aplikasi, disimpan di disk lokal | DEC-397, G08 | Infrastruktur penyimpanan |
| 7 | Isi proposal, lapisan yang boleh dikirim, pengiriman hanya di dalam aplikasi | DEC-398 | Dokumen yang diterima tenant |
| 8 | Penanda yang menahan dan tidak menahan proposal | DEC-399 | Kapan proposal dapat dikirim dan dijawab |
| 9 | `If-Match` hanya pada dua operasi | DEC-402 | Kontrak API |
| 10 | Keputusan M1 sampai M3 yang masih menunggu | DEC-339, 340, 341, 347, 356, 359, 361, 362, 365, 376, 382, 384 | Lihat `RELEASE_0_REVIEW.md` dan `milestones/M3.md` |

## 8. Temuan tinjauan

| No. | Temuan | Tingkat | Tindak lanjut |
|---|---|---|---|
| 1 | Daftar kandidat dan promosi NFR membaca run sisi tenant, yang menerapkan syarat privat tenant. Kandidat tanpa peringkat ikut tampil | S1 kerahasiaan, diperbaiki | Setiap sisi membaca run miliknya; hanya hasil berperingkat yang menjadi kandidat (DEC-403). Uji integrasi dan peramban ditambah |
| 2 | Aturan M3 melarang Officer membuat rencana untuk tenant aktif, bertentangan dengan langkah 7 skenario | Konflik requirement, diselesaikan | Rencana kerja NFR terpisah (DEC-404, migrasi 0017) |
| 3 | Halaman simulasi dan inbox melebar pada layar 375 px | Diperbaiki | Tabel dibungkus area gulir, daftar inbox diperbaiki |
| 4 | Kamus teks menyebut hal yang berbeda dari rumus (pertumbuhan biaya, investasi tambahan) | Diperbaiki | Teks disamakan dengan rumus; isian tahun investasi tambahan ditambahkan |
| 5 | Peringatan build: akses berkas dinamis membuat seluruh proyek ditelusuri | Diperbaiki | Jalur penyimpanan ditandai agar tidak ditelusuri |
| 6 | UI dan uji peramban dikerjakan setelah semua slice selesai di lapisan use case | Penyimpangan proses | Dicatat pada `milestones/M4.md`. Pada M5 setiap slice ditutup sampai antarmuka |
| 7 | Uji peramban M4 hanya memakai satu lokasi dan jalur terima | Terbuka | TD-74 |
| 8 | Penanda tinjau ulang proposal tidak menghasilkan tugas atau notifikasi | Terbuka | TD-69 |
| 9 | Operasi yang dulu tertahan layanan berkas belum dibangun | Terbuka | TD-71 |
| 10 | Kinerja halaman M4 pada database cloud belum diukur | Terbuka | TD-75 |

## 9. Rekomendasi

1. Terima Release 1 sebagai preview untuk mentor, dengan data sintetis dan penjelasan batas pada bagian 5.
2. Tinjau sembilan keputusan M4 pada bagian 7, terutama rumus finansial dan aturan izin, sebelum angka apa pun ditunjukkan sebagai acuan.
3. Jalankan demo mengikuti `DEMO_GUIDE.md` pada server dev, lalu UAT U04 sampai U06 dan U09.
4. Sebelum M5: putuskan TD-62 (PostGIS untuk database uji), ukur kinerja pada database cloud, dan tetapkan kebijakan email.
5. M5 tidak dimulai sebelum ada instruksi.

## Riwayat dokumen

| Tanggal | Perubahan |
|---|---|
| 2026-12-23 | Dibuat pada akhir M4. |
