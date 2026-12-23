# Metodologi kelayakan finansial BrightMatch

Status: berlaku untuk M4 (23 Desember 2026) • Versi rumus: `fin-v1` • Terakhir diperbarui: 23 Desember 2026

Dokumen ini memuat seluruh input, rumus, aturan dan keterbatasan Advanced Financial Feasibility (FIN-01 sampai FIN-04), serta aturan kerahasiaannya. Acuan bisnisnya adalah Paket 2 bagian 11.

Semua rumus ada di satu modul murni tanpa I/O, `src/modules/pipeline/domain/finance.ts`, dan diuji oleh `tests/unit/m4-domain.test.mjs` dengan contoh hitung Paket 2 sebagai oracle (bagian 9). Penyimpanan, izin dan riwayat akses ada di `src/modules/pipeline/application/simulations.ts`.

Simulasi ini alat bantu tenant. Hasilnya bukan data aktual, bukan penilaian NFR, bukan persetujuan dan bukan prediksi penjualan. Setiap layar dan ekspor yang memuat hasilnya memberi label **Simulasi**.

## 1. Prinsip

1. **Satu satuan waktu dan satu mata uang.** Semua jumlah dalam rupiah bulat per tahun. Semua tingkat dalam persen per tahun. Jangka investasi dalam tahun bulat. Tahun 0 memuat yang dibayar sebelum buka, tahun 1 sampai n memuat operasi.
2. **Input kosong bukan nol.** Kotak yang dikosongkan disimpan sebagai tidak diisi dan tidak pernah dibaca kembali sebagai 0. Lihat bagian 3.
3. **Tidak ada penghitungan ganda.** Sewa dan management fee diisi sekali, di kotaknya sendiri. Biaya operasi tidak memuat keduanya. Lihat bagian 4.
4. **Ukuran yang tidak terdefinisi tidak diberi angka.** Titik impas, payback dan IRR yang tidak dapat ditentukan dilaporkan sebagai tidak tersedia beserta alasannya. Lihat bagian 6.
5. **Hasil dapat dihitung ulang.** Simulasi tersimpan tidak diubah. Input, kriteria dan versi rumus disimpan bersama sidik hasilnya. Lihat bagian 8.
6. **Kelayakan mengikuti kriteria tenant sendiri.** Sistem tidak menetapkan ambang kelayakan resmi. Lihat bagian 7.
7. **Privat sejak awal.** Input tidak pernah dibagikan. Hasil dibagikan per metrik, kepada satu akun, sampai waktu tertentu. Lihat bagian 10.

## 2. Input

Formulir memakai pengungkapan bertahap: sepuluh angka dasar tampil lebih dulu, asumsi lanjutan, kriteria tenant dan isian arus kas langsung terlipat.

### 2.1 Angka dasar (wajib untuk menghitung)

| Kunci | Arti | Satuan | Batas |
|---|---|---|---|
| `initialInvestment` | Investasi awal | Rp, sekali di tahun 0 | 0 sampai 10 triliun, bulat |
| `dailyTransactions` | Transaksi per hari | transaksi | lebih dari 0 sampai 1 juta |
| `averageTransactionValue` | Nilai rata-rata per transaksi | Rp | lebih dari 0 sampai 10 miliar |
| `operatingDays` | Hari operasi per tahun | hari | 1 sampai 366, bulat |
| `cogsRate` | Harga pokok penjualan | % penjualan | 0 sampai 100 |
| `operatingExpenses` | Biaya operasi per tahun, tanpa sewa dan fee | Rp per tahun | 0 sampai 10 triliun, bulat |
| `rent` | Sewa per tahun | Rp per tahun | 0 sampai 10 triliun, bulat |
| `managementFee` | Management fee per tahun | Rp per tahun | 0 sampai 10 triliun, bulat |
| `horizonYears` | Jangka investasi | tahun | 1 sampai 20, bulat |
| `discountRate` | Tingkat diskonto | % per tahun | 0 sampai 100 |

Nilai di luar batas ditolak pada kotaknya. Nilai tidak dipotong diam-diam ke batas terdekat.

Transaksi per hari adalah perkiraan tenant. Sistem tidak mengisinya dari data penduduk, lalu lintas atau POI: penduduk bukan footfall.

Management fee adalah asumsi tenant. Angka itu bukan tarif resmi dan tidak diambil dari skenario fee NFR.

### 2.2 Asumsi lanjutan (opsional)

| Kunci | Arti | Cara masuk ke arus kas |
|---|---|---|
| `workingCapital` | Modal kerja | Keluar di tahun 0, kembali di tahun terakhir |
| `salesGrowthRate` | Pertumbuhan penjualan per tahun (−50% sampai 100%) | Penjualan tahun t dikali (1 + g)^(t−1) |
| `costGrowthRate` | Kenaikan biaya operasi per tahun (−50% sampai 100%) | Biaya operasi tahun t dikali (1 + c)^(t−1). Sewa dan fee tidak ikut naik, karena mengikuti perjanjiannya |
| `taxRate` | Pajak (0 sampai 100%) | Dikenakan pada arus operasi tahun itu, hanya bila positif |
| `salvageValue` | Nilai sisa | Masuk di tahun terakhir |
| `additionalInvestment` dan `additionalInvestmentYear` | Investasi tambahan dan tahunnya | Keluar sekali pada tahun yang disebut. Keduanya harus diisi bersama, dan tahunnya tidak melewati jangka investasi |

### 2.3 Arus kas diisi langsung

Tenant yang sudah punya proyeksi sendiri dapat mengisi investasi awal, tingkat diskonto dan arus kas bersih per tahun. Mode ini dan mode komponen tidak dapat dicampur dalam satu simulasi: permintaan yang memuat keduanya ditolak. Pada mode ini penjualan, biaya dan titik impas tidak dihitung, dan dilaporkan dengan alasan `not_in_flows_mode`.

## 3. Input kosong

- **Angka dasar kosong.** Simulasi tetap tersimpan, tetapi tidak ada yang dihitung. Layar menyebut angka yang belum diisi. Setiap metrik dilaporkan tidak tersedia dengan alasan `missing_input`. Status kelayakan menjadi "belum dapat dinilai". Tidak ada angka 0 yang muncul.
- **Asumsi lanjutan kosong.** Butir itu tidak ikut dihitung dan disebut di hasil sebagai "tidak dimasukkan". Ini berbeda dari mengisi 0: tenant yang mengisi pajak 0% menyatakan pajaknya nol, sedangkan yang mengosongkan menyatakan pajak belum diperhitungkan.
- **Penyimpanan.** Kotak kosong disimpan sebagai tidak ada, bukan sebagai `null` yang dapat terbaca nol, dan bukan sebagai 0.
- **Teks bukan angka.** Ditolak pada kotaknya, tidak dianggap kosong.

## 4. Rumus mode komponen

Untuk tahun t = 1 sampai n (n = jangka investasi):

```
Penjualan(t)      = transaksi per hari × nilai per transaksi × hari operasi × (1 + g)^(t−1)
Harga pokok(t)    = Penjualan(t) × persentase harga pokok
Biaya operasi(t)  = biaya operasi × (1 + c)^(t−1)
Sebelum pajak(t)  = Penjualan(t) − Harga pokok(t) − Biaya operasi(t) − Sewa − Management fee
Pajak(t)          = Sebelum pajak(t) × tarif pajak     bila tarif diisi dan Sebelum pajak(t) > 0, selain itu 0
Modal(t)          = − investasi tambahan (pada tahunnya) + modal kerja kembali + nilai sisa (pada tahun n)
Arus kas(t)       = Sebelum pajak(t) − Pajak(t) + Modal(t)

Arus kas(0)       = − (investasi awal + modal kerja)
Kumulatif(t)      = Arus kas(0) + … + Arus kas(t)
```

g dan c bernilai 0 bila tidak diisi.

Sewa dan management fee muncul satu kali dalam rumus, masing-masing sebagai kolom tersendiri pada tabel proyeksi. Biaya operasi yang diisi tenant tidak boleh memuat keduanya, dan petunjuk di formulir menyebut hal itu.

Titik impas tahun pertama:

```
Margin kontribusi           = 1 − persentase harga pokok
Biaya tetap                 = biaya operasi + sewa + management fee
Titik impas penjualan       = Biaya tetap ÷ Margin kontribusi
Titik impas transaksi/hari  = Titik impas penjualan ÷ (nilai per transaksi × hari operasi)
```

## 5. Ukuran atas arus kas

Berlaku untuk kedua mode, atas deret Arus kas(0), Arus kas(1), …, Arus kas(n).

```
NPV      = Σ Arus kas(t) ÷ (1 + tingkat diskonto)^t        untuk t = 0 sampai n
IRR      = tingkat r yang membuat Σ Arus kas(t) ÷ (1 + r)^t = 0
Payback  = (t − 1) + (sisa yang belum kembali di awal tahun t ÷ Arus kas(t))
           dengan t tahun pertama saat Kumulatif(t) ≥ 0
```

- IRR dicari dengan bagi dua pada rentang −99% sampai 1.000% sampai selisih batasnya di bawah 10⁻¹⁰.
- Payback memakai arus kas tanpa diskonto. Pecahan tahun dihitung proporsional, dengan anggapan arus dalam tahun itu merata. Untuk arus yang sama tiap tahun hasilnya sama dengan investasi dibagi arus kas tahunan.

## 6. Ukuran yang tidak terdefinisi

| Ukuran | Keadaan | Yang ditampilkan | Kode alasan |
|---|---|---|---|
| IRR | Arus kas tidak pernah berbalik tanda | Tidak terdefinisi | `no_sign_change` |
| IRR | Arus kas berbalik tanda lebih dari sekali, sehingga bisa ada beberapa jawaban | Tidak terdefinisi. Sistem tidak memilih salah satu | `multiple_sign_changes` |
| IRR | Tidak ada jawaban pada rentang pencarian | Tidak terdefinisi | `out_of_range` |
| Payback | Investasi tidak kembali dalam jangka investasi | Belum kembali dalam jangka | `not_recovered_in_horizon` |
| Payback | Tahun 0 tidak negatif | Tidak ada yang perlu dikembalikan | `nothing_to_recover` |
| Titik impas | Margin kontribusi ≤ 0 | Tidak ada titik impas | `margin_not_positive` |
| Semua | Angka dasar belum lengkap | Input belum lengkap | `missing_input` |
| Penjualan, biaya, titik impas | Mode arus kas langsung | Tidak dihitung pada mode ini | `not_in_flows_mode` |

Pada semua baris di atas NPV tetap ditampilkan bila dapat dihitung, bersama asumsinya.

## 7. Status kelayakan

Tenant dapat menetapkan sampai tiga kriteria sendiri: NPV minimum, payback paling lama, IRR minimum.

- Semua kriteria terpenuhi: **memenuhi kriteria**.
- Ada yang tidak terpenuhi: **tidak memenuhi kriteria**.
- Ada kriteria yang ukurannya tidak terdefinisi (misalnya IRR minimum saat IRR tidak terdefinisi): **belum dapat dinilai**. Pengecualian: batas payback dianggap tidak terpenuhi bila investasi tidak kembali dalam jangka investasi.
- Tanpa satu pun kriteria: sistem memeriksa satu hal saja, NPV tidak negatif pada tingkat diskonto tenant, dan menandainya **kriteria bawaan, bukan pilihan Anda**.

Status ini membandingkan hasil simulasi dengan batas tenant sendiri. Status ini bukan keputusan NFR atau dealer, dan penolakan tenant untuk berbagi hasil tidak menjadikan statusnya tidak layak.

## 8. Skenario, sensitivitas dan reproduksi

**Perbandingan skenario.** Dari input yang sama sistem menghitung tiga kasus: transaksi per hari 10% lebih rendah, sama, dan 10% lebih tinggi. Karena penjualan sebanding dengan transaksi, ini sama dengan penjualan ±10% (Paket 2 memakai −10% sebagai downside). Tenant juga dapat menyimpan simulasi tersendiri berjenis Dasar, Pesimis, Optimis atau Lainnya untuk brief yang sama.

**Sensitivitas.** Satu input diubah −20%, −10%, +10% dan +20%, yang lain tetap, lalu NPV dihitung ulang. Tujuh input diperiksa: transaksi per hari, nilai per transaksi, harga pokok, biaya operasi, sewa, investasi awal dan tingkat diskonto. Baris diurutkan menurut rentang NPV (selisih hasil tertinggi dan terendah), sehingga asumsi yang paling berpengaruh ada di atas. Nilai yang diubah tetap dijaga di dalam batas inputnya.

**Reproduksi.** Saat disimpan, sistem membuat sidik SHA-256 dari teks kanonik {versi rumus, mode, input, kriteria}. Saat simulasi dibuka, hasil dihitung ulang dari input tersimpan dan dibandingkan dengan sidik serta metrik tersimpan. Bila tidak cocok, layar menampilkan peringatan dan tidak menyembunyikannya. Simulasi tersimpan tidak dapat diubah: perubahan asumsi dicatat sebagai simulasi baru, sehingga hasil lama tetap dapat dijelaskan.

**Pembulatan.** Perhitungan memakai angka tanpa pembulatan. Metrik yang disimpan dan ditampilkan dibulatkan: rupiah ke bilangan bulat, persen dan tahun ke dua desimal.

## 9. Contoh hitung (oracle)

Dari Paket 2 bagian 11. Investasi 100 juta, 100 transaksi per hari, Rp20.000 per transaksi, 300 hari, harga pokok 55%, biaya operasi 159 juta, sewa 60 juta, management fee asumsi 6 juta, tiga tahun, diskonto 10%.

| Ukuran | Perhitungan | Hasil |
|---|---|---|
| Penjualan tahun 1 | 100 × 20.000 × 300 | Rp600.000.000 |
| Harga pokok | 55% × 600 juta | Rp330.000.000 |
| Biaya tetap | 159 + 60 + 6 juta | Rp225.000.000 |
| Arus kas per tahun | 600 − 330 − 225 juta | Rp45.000.000 |
| Titik impas penjualan | 225 juta ÷ (1 − 0,55) | Rp500.000.000 per tahun |
| Payback | 100 ÷ 45 | 2,22 tahun |
| NPV | −100 + 45/1,1 + 45/1,1² + 45/1,1³ juta | Rp11.908.340 |
| IRR | arus −100, 45, 45, 45 | 16,65% |
| Pesimis, transaksi −10% | penjualan 540, harga pokok 297, biaya tetap 225 | arus kas Rp18.000.000, NPV −55,24 juta, payback tidak tercapai dalam 3 tahun |

Angka yang sama diperiksa di tiga lapis: uji unit (`m4-domain.test.mjs`, AC-068), uji integrasi lewat database (`tests/integration/10-finance.test.mjs`) dan uji peramban (`tests/peramban/uji-m4.mjs`), yang membaca 11.908.340, 16,65, 2,22 dan 500.000.000 dari layar setelah tenant mengisi formulir.

## 10. Kerahasiaan

| Pembaca | Input dan proyeksi | Metrik hasil |
|---|---|---|
| Anggota organisasi tenant pemilik | Ya | Semua |
| PIC organisasi tenant pemilik | Ya, dan dapat membagikan serta mencabut izin | Semua |
| Akun NFR yang diberi izin | Tidak pernah | Hanya metrik yang diizinkan, selama izin belum dicabut dan belum lewat waktu |
| Akun NFR lain, termasuk Manager | Tidak | Tidak |
| Dealer | Tidak | Tidak |
| Technical Administrator | Tidak | Tidak |
| Tenant organisasi lain | Tidak | Tidak |

- **Izin per metrik.** Sembilan metrik dapat dibagikan satu per satu: status kelayakan, NPV, IRR, payback, titik impas penjualan, penjualan tahun pertama, biaya tahun pertama, arus kas tahun pertama dan investasi awal. Membagikan status kelayakan tidak membuka metrik lain.
- **Per penerima.** Izin diberikan kepada satu akun NFR, bukan kepada peran atau organisasi. Rekan penerima tidak ikut mendapat akses.
- **Masa berlaku.** Wajib diisi, paling lama 365 hari. Izin berakhir sendiri saat waktunya lewat.
- **Pencabutan.** PIC dapat mencabut kapan saja dengan alasan. Izin diperiksa pada setiap permintaan, sehingga halaman, API dan ekspor berikutnya tidak lagi memuat metrik itu. File yang sudah telanjur diunduh berada di luar kendali sistem (Paket 2 bagian 11) dan dicatat sebagai keterbatasan.
- **Riwayat akses.** Setiap permintaan dari luar organisasi dicatat: akun, peran, cara akses (halaman, API, ekspor), hasilnya (diizinkan atau ditolak) dan kunci metrik yang diberikan. Nilainya tidak dicatat. Tenant melihat riwayat ini di halaman simulasinya.
- **Jawaban tanpa izin.** Pembaca dari luar organisasi yang tidak punya izin aktif menerima "tidak ditemukan", sehingga keberadaan simulasi tidak terkonfirmasi.
- **Audit dan notifikasi.** Jejak audit dan notifikasi hanya memuat bahwa sesuatu terjadi (simulasi dibuat, izin diberikan, izin dicabut). Input dan hasil tidak ditulis ke sana, juga tidak ke log aplikasi.
- **Proposal.** Hasil simulasi tenant tidak pernah disalin ke proposal NFR.

## 11. Keterbatasan

- Model satu outlet, tahunan. Tidak ada musiman, arus bulanan, ramp-up bulan pertama atau beberapa outlet dalam satu simulasi.
- Tanpa utang, bunga, depresiasi dan pajak penghasilan badan yang sebenarnya. Kotak pajak adalah persentase sederhana atas arus operasi positif.
- Sewa dan management fee tetap per tahun selama jangka investasi. Eskalasi sewa, bagi hasil dan sewa berbasis omzet belum dimodelkan.
- Satu investasi tambahan saja.
- Skenario otomatis hanya mengubah jumlah transaksi. Skenario lain dibuat tenant sebagai simulasi tersendiri.
- Tingkat diskonto dan seluruh asumsi berasal dari tenant. Sistem tidak menyarankan angka.
- Rumus `fin-v1` belum ditinjau fungsi keuangan Pertamina. Perubahan rumus akan memakai versi baru. Simulasi lama tetap menyimpan hasil dan versi rumusnya, tetapi pemeriksaan ulang otomatis hanya berlaku untuk versi rumus yang sedang aktif: simulasi berversi lama akan ditandai tidak dapat diperiksa ulang sampai kode versi lamanya dipertahankan berdampingan (belum dibangun).
- File ekspor yang sudah diunduh tidak dapat ditarik kembali.

## 12. Nilai ekonomi kontrak dan kontribusi (sejak M6)

Bagian 1 sampai 11 membahas simulasi privat tenant. Bagian ini membahas nilai ekonomi kontrak yang dibaca NFR pada laporan dan dashboard. Rumusnya ada di `src/modules/monitoring/domain/economics.ts` dan diuji oleh `tests/unit/m6-economics.test.mjs` serta `tests/integration/20-economics.test.mjs`. Keputusannya adalah asumsi kerja (DEC-422, DEC-423).

### 12.1 Empat jenis nilai

Keempatnya ditampilkan berdampingan dengan labelnya. Tidak ada rumus yang menjumlahkan satu jenis dengan jenis lain.

| Jenis | Yang dihitung | Sumber | Yang bukan |
|---|---|---|---|
| Estimasi (*estimated*) | Sewa per tahun dari peluang yang masih terbuka pada tanggal acuan: nilai penawaran yang sedang berlaku, atau bila belum ada, tarif saat peluang dipromosikan. Peluang yang memiliki unit tanpa angka dihitung sebagai "tanpa angka", tidak dihargai nol | Peluang, penawaran, tarif | Bukan komitmen |
| Simulasi (*simulated*) | Fee per tahun menurut skenario fee berlabel pertama, hanya untuk kontrak berlaku yang belum memiliki hak fee tercatat. Dasar tetap per unit: nilai × jumlah unit. Dasar bagian sewa: sewa × bagian | Parameter `fee_scenarios` (berlabel demo) | Bukan proyeksi pendapatan dan bukan kebijakan fee |
| Kontrak (*contracted*) | Sewa per tahun kontrak yang sudah ditandatangani dan berlaku pada tanggal acuan, dibagi menurut hak yang tercatat (12.2) | Kontrak dan `contract_entitlement` | Bukan uang yang sudah diterima |
| Realisasi (*realized*) | Jumlah peristiwa ekonomi terkonfirmasi yang dibukukan sampai tanggal acuan, per penerima | `economic_event` dan `payment_ref` | Peristiwa yang ditahan tidak masuk total mana pun |

### 12.2 Pembagian nilai kontrak

Untuk satu kontrak dengan sewa per tahun `R` dan hak tercatat yang berlaku:

- Nilai hak per tahun: nilai tetap per tahun apa adanya; persen sewa = `R × persen / 100` dibulatkan ke rupiah; persen omzet **tidak memiliki nilai kontrak** karena omzet tidak wajib dilaporkan, dan dihitung sebagai "nilai belum diketahui".
- Hak atas sewa memindahkan bagian sewa itu ke Pertamina, paling banyak sebesar `R`.
- Fee dan bagi hasil adalah kewajiban pemegang mandat dari sewanya.

```
sewa pemegang mandat        = R − bagian sewa milik Pertamina
hak Pertamina               = bagian sewa milik Pertamina + fee dan bagi hasil yang bernilai
sewa bersih pemegang mandat = sewa pemegang mandat − fee dan bagi hasil yang bernilai
```

Tanpa hak tercatat, seluruh `R` adalah milik pemegang mandat dan hak Pertamina atas kontrak itu kosong. Contoh: `R` = Rp60.000.000 dengan hak management fee tetap Rp6.000.000 per tahun menghasilkan sewa pemegang mandat Rp60.000.000, hak Pertamina Rp6.000.000 dan sewa bersih pemegang mandat Rp54.000.000.

Nilai selama masa kontrak = nilai per tahun × lama periode dalam tahun. Lama periode dihitung dalam bulan penuh bila kedua ujung jatuh pada tanggal yang sama, selain itu hari dibagi 365.

### 12.3 Penerimaan dan rekonsiliasi

- Penerima sebuah penerimaan: fee dan bagi hasil selalu Pertamina. Sewa adalah milik pemegang mandat, kecuali ada hak atas sewa yang tercatat pada kontrak itu.
- Identitas peristiwa: kontrak, jenis dan tanggal pembukuan. Laporan dari sumber lain dengan nilai yang sama melekat pada peristiwa yang sama. Contoh: fee Rp6.000.000 dilaporkan Pertamina Retail lalu PPN menghasilkan satu peristiwa dengan dua rujukan dan total Rp6.000.000.
- Nilai berbeda antarsumber, atau rujukan kedua dari sumber yang sama, menahan peristiwa. Peristiwa yang ditahan ditampilkan di samping total dengan rentang bacaannya (terendah sampai jumlah semua rujukan) dan tidak masuk total.
- NFR Manager memutuskan: pembayaran yang sama (dengan nilai yang benar, yang harus salah satu nilai rujukan), dua pembayaran terpisah (hanya bila semua rujukan dari satu sumber), atau batal.

### 12.4 Keterbatasan

1. Tidak ada integrasi dengan sistem pembayaran atau akuntansi. Semua penerimaan diketik NFR dari bukti di luar sistem.
2. Besaran fee, dasar bagi hasil dan penerima yang sah belum disahkan. Skenario fee berlabel demo.
3. Dua pembayaran nyata dengan nilai sama, jenis sama dan tanggal pembukuan sama pada satu kontrak dibaca sebagai satu pembayaran sampai Manager memisahkannya.
4. Biaya dealer tidak dimodelkan: "sewa bersih" hanya mengurangi fee yang tercatat.
5. Tidak ada periode pembanding, sehingga kontribusi inkremental tidak diestimasi (DEC-424).

## Riwayat dokumen

| Tanggal | Perubahan |
|---|---|
| 2026-12-23 | Dibuat pada M4. |
| 2026-12-23 | Angka contoh diverifikasi pada RUN-20261223-01 (uji unit, integrasi dan peramban). Keputusan terkait: DEC-395 dan DEC-396. |
| 2026-12-23 | M6: bagian 12 ditambahkan (empat jenis nilai, pembagian nilai kontrak, penerimaan dan rekonsiliasi). Bagian 1 sampai 11 tidak diubah. |
