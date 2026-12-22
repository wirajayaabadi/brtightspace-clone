# Release 0 Review • M0 sampai M2

Tanggal: 22 Desember 2026 • Peninjau: developer (tinjauan mandiri, belum ditinjau pemilik produk) • Bukti: RUN-20261222-04 di EVIDENCE.md

Release 0 menurut Paket 4 bagian 03: "Pengguna mencari SPBU, mengklaim aset, melengkapi brief dan melihat kualitas data." Batas klaim: "Belum dapat menjanjikan ranking atau transaksi."

Tinjauan ini menjawab tiga hal: apakah kriteria demonstrasi terpenuhi, apakah batas klaim dijaga, dan apa yang harus diputuskan sebelum M3. Lingkungan: pengembangan lokal, akun dan fixture sintetis berlabel, potret data 14 November 2026 berstatus Unverified. Tidak ada deployment.

## 1. Kesimpulan

**Release 0 tercapai sebagai demo lokal, dengan catatan.** Keempat kriteria demonstrasi dapat dijalankan dari antarmuka dan dibuktikan uji otomatis. Batas klaim dijaga: tidak ada ranking, skor kecocokan, reservasi, bidding atau kontrak pada antarmuka maupun API.

Catatan yang menahan penerimaan penuh:

1. Sembilan rancangan berjalan dari usulan dan belum disahkan pemilik produk (bagian 5).
2. UAT U01 sampai U03 belum dijalankan bersama pengguna. NFR belum diukur secara formal.
3. Antrean rekonsiliasi berisi 1.152 isu nyata yang belum diselesaikan manusia. 2.423 unit berkode ganda tertahan.
4. Lima operasi API M2 tertahan layanan file.

Release 0 bukan Functional MVP dan tidak layak dipakai di luar demo lokal.

## 2. Kriteria demonstrasi

| Kriteria | Hasil | Cara mendemonstrasikan | Bukti |
|---|---|---|---|
| Pengguna mencari SPBU | Terpenuhi | Beranda (cari kota, cari kode, tiga jalur cari), `/list/lahan`, `/list/spbu`, `/map/lahan`, detail lahan dan SPBU. Saringan digabung dan dapat dilepas satu per satu. Data dibaca dari database | E2E beranda, daftar, detail, peta. CT-020 sampai CT-022. Regresi M1 158 pemeriksaan |
| Pengguna mengklaim aset | Terpenuhi | Dealer mencari SPBU di `/dashboard/stations`, mengajukan klaim mandat, NFR meninjau di `/dashboard/reviews`. Setelah mandat aktif dealer mengelola unit, tarif, ketersediaan dan okupansi di `/dashboard/stations/{id}` | Integrasi AC-009 dan 04-inventory. CT-013, CT-014, CT-024, CT-025. E2E klaim dan kelola aset |
| Pengguna melengkapi brief | Terpenuhi | Tenant mengelola brand dan format di `/dashboard/brands`, mengisi dan mengonfirmasi brief per format. Officer dapat menulis draf yang menunggu konfirmasi tenant | Integrasi AC-026 dan AC-027. CT-036, CT-037. E2E draf, penolakan rentang terbalik, konfirmasi |
| Pengguna melihat kualitas data | Terpenuhi | NFR membuka `/dashboard/data`: kelengkapan, sumber data, laporan migrasi dengan agregat sebelum dan sesudah, antrean isu sampai baris sumber. Di marketplace: label Verified atau belum, sumber, tanggal, "Belum tersedia", "data sedang diperiksa" | Integrasi 03-migration. CT-028. E2E kualitas data, laporan migrasi, rincian isu |

## 3. Batas klaim

| Yang tidak boleh dijanjikan | Pemeriksaan | Hasil |
|---|---|---|
| Ranking dan skor kecocokan | Tidak ada halaman, menu atau operasi matching. Brief ditampilkan sebagai kebutuhan yang dinyatakan, tanpa hasil | Dijaga |
| Skor keyakinan data | Kualitas dinyatakan sebagai Verified atau Unverified, jenis nilai, sumber dan tanggal. Uji browser memeriksa tidak ada skor keyakinan pada halaman kualitas data | Dijaga |
| Transaksi (reservasi, bidding, kontrak) | Ledger alokasi hanya digerakkan fixture berlabel. Tidak ada tombol sewa, tawar atau pesan. Formulir Kontak SPBU existing tetap seperti semula | Dijaga |
| Harga final | Hanya tarif tetap yang ditampilkan sebagai harga. Mulai dari, rentang dan negotiable ditandai bukan harga final. On request dan tanpa tarif tidak menampilkan angka | Dijaga |
| Data resmi | Potret berlabel sumber dan tanggal, berstatus Unverified. Fixture berlabel "Data simulasi". Pita "Replika prototipe" tetap tampil | Dijaga |
| Preferensi dari riwayat | Brief hanya berasal dari pernyataan tenant. Nama outlet pada potret adalah teks listing, tidak dikaitkan ke brand dan tidak dijadikan preferensi | Dijaga |

## 4. Kelengkapan M0 sampai M2

| Milestone | Status | Baris RTM | Catatan |
|---|---|---|---|
| M0 | Selesai | di luar RTM | Assessment dan baseline |
| M1 | Selesai dengan catatan | 12: 8 lulus, 4 lulus sebagian | Empat rancangan menunggu pengesahan |
| M2 | Selesai dengan catatan | 21: 13 lulus, 2 lulus dengan uji browser belum lengkap, 6 lulus sebagian | Lima rancangan menunggu keputusan |

Dari 33 baris RTM Release 0: 21 lulus, 2 lulus dengan uji browser belum lengkap, 10 lulus sebagian karena AC-nya merujuk operasi M3 sampai M6. Tidak ada baris yang gagal. Tidak ada defect S0 atau S1 terbuka.

Hasil uji pada RUN-20261222-04: type check bersih, unit 38 dari 38, integrasi 53 dari 53, kontrak API 14 dari 14 (28 operasi), browser M1 dan regresi 158 dari 158, browser M2 103 dari 103, tanpa error console.

Business rule yang relevan untuk Release 0 dan letak pembuktiannya:

| Business rule | Bukti |
|---|---|
| 1 Satu akun satu role | Integrasi M1, policy |
| 2 Satu PIC resmi per corporate tenant | Integrasi transfer PIC |
| 3 dan 4 Satu perusahaan banyak brand, satu brand banyak format | Integrasi AC-024, E2E brand dan format |
| 5 Dealer hanya mengelola SPBU sesuai mandat | Unit policy M2, integrasi, API 403, E2E |
| 6 dan 7 Ownership bukan authority, inference nomor tidak memberi hak | Integrasi AC-030, unit inferOwnership |
| 8 Kebutuhan eksplisit | Brief hanya dari pernyataan tenant |
| 12 Listrik minimum bukan screening wajib | Unit dan API 422 |
| 13 Data kosong bukan nol | Unit, integrasi "missing data stays missing", E2E "Belum tersedia" |
| 14 Verified atau Unverified | Halaman kualitas data, lencana pada workspace dan marketplace |
| 15 Input finansial tenant privat | Integrasi AC-027, E2E nilai privat tidak tampil bagi Officer |
| 20 Nilai simulasi dibedakan dari nilai aktual | Jenis nilai Simulated pada fixture, label "Data simulasi", unit VALUE_KINDS |
| 22 Riwayat tidak menjadi preferensi | Tidak ada jalur dari kontrak atau outlet ke brief |
| 24 Persetujuan NFR tidak menggantikan kewenangan komersial | NFR tidak dapat menetapkan tarif (policy, API 403) |

Business rule 9 sampai 11, 16 sampai 19, 21 dan 23 menyangkut matching, portfolio optimization, simulasi keuangan, bidding dan opportunity. Belum ada implementasinya dan belum dapat diuji pada Release 0.

## 5. Keputusan yang menunggu pemilik produk

Semua berstatus usulan yang sudah berjalan. Tidak ada yang diubah menjadi Confirmed secara sepihak.

| No. | Keputusan | Asal | Dampak bila direvisi |
|---|---|---|---|
| 1 | Kebijakan password pilihan pengguna di lingkungan lokal | DEC-339, M1 | Formulir registrasi, aktivasi dan reset |
| 2 | Rancangan transfer PIC | DEC-340, G01, M1 | Alur transfer dan persetujuan Manager |
| 3 | Rancangan mandat dan pencabutannya | DEC-341, G02, M1 | Otorisasi seluruh pengelolaan aset |
| 4 | Isi Basic Business Profile | DEC-347, M1 | Formulir onboarding dan profil |
| 5 | Nilai 0 pada sumber diperlakukan sebagai tidak diisi | DEC-356, G19, M2 | Impor ulang dari baris sumber, angka kelengkapan |
| 6 | Data dari dealer bermandat berstatus Verified | DEC-359, M2 | Lencana verifikasi, kelak penyaringan matching |
| 7 | Siklus brief dan aturan kriteria privat, termasuk apakah NFR boleh mengetahui bahwa batas sewa dinyatakan | DEC-361, G03, M2 | Tampilan brief bagi NFR |
| 8 | Tujuh kriteria brief dan jenisnya | DEC-362, M2 | Formulir brief, masukan matching M3 |
| 9 | Ambang kesegaran data | DEC-365, M2 | Penanda mungkin usang |

Izin yang dibutuhkan sebelum M3: pemasangan PostGIS pada cluster proyek dan pengosongan ruang disk. Izin yang tidak mendesak: menghapus `Archive.zip` dan berkas akun lama (G15).

## 6. Kualitas data pada Release 0

| Ukuran | Nilai pada `brightspace_dev` |
|---|---|
| SPBU | 6.630 (6.627 dari potret, 3 simulasi) |
| Unit komersial | 33.995 (33.986 dari potret, 9 simulasi) |
| Unit dengan tarif berlaku | 22.328 |
| Unit terverifikasi | 0. Seluruh potret berstatus Unverified |
| Unit ditahan untuk pemeriksaan | 2.425 (2.423 berkode ganda dari potret, 2 simulasi) |
| Isu terbuka | 1.153: 747 kode ganda, 251 nilai ekstrem, 101 hanya ada di potret, 33 koordinat kosong, 13 koordinat dipakai bersama, 5 nomor SPBU ganda, 3 koordinat di luar Indonesia |
| Baris sumber tanpa hasil | 0 dari 84.415 |

Angka ini menggambarkan potret hasil salin, bukan master resmi. Master internal dan kolom tenant serta kontrak tidak diimpor.

## 7. Temuan tinjauan

| No. | Temuan | Tingkat | Tindak lanjut |
|---|---|---|---|
| 1 | Pemeriksaan kontrak berakhir tidak terhubung ke aplikasi saat tinjauan dimulai | Diperbaiki | Aksi Officer dan perintah CLI ditambahkan dan diuji |
| 2 | Katalog di memori dapat usang sampai satu detik setelah penulisan | Diperbaiki | Disegarkan setelah setiap mutasi |
| 3 | Lama muat katalog 83 detik pada satu eksekusi, tidak terulang | Terbuka, sebab belum diketahui | TD-46 |
| 4 | Uji browser belum mencakup koreksi luas, keputusan Manager atas klasifikasi strategis dan penggabungan mitra | Terbuka, tercakup integrasi | Tambah pada M3 |
| 5 | Teks marketplace belum dua bahasa, atribut `lang` tetap `id` | Terbuka | TD-43 |
| 6 | Bukti pada klaim, verifikasi dan penyelesaian isu berupa catatan teks | Terbuka | Layanan file pada M4 |
| 7 | Ruang disk 99% terpakai | Terbuka, risiko lingkungan | Kosongkan sebelum M3 |

## 8. Rekomendasi

1. Terima Release 0 sebagai demo lokal setelah sembilan keputusan pada bagian 5 ditinjau.
2. Jalankan UAT U01, U02 dan U03 pada server dev (`npm run dev`, akun di `var/akun-sintetis.txt`).
3. Sebelum M3: kosongkan ruang disk, pasang PostGIS, tunjuk pemilik data untuk antrean rekonsiliasi.
4. M3 tidak dimulai sebelum ada instruksi.

## Riwayat dokumen

| Tanggal | Perubahan |
|---|---|
| 2026-12-22 | Dibuat pada akhir M2. |
