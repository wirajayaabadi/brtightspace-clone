# Metodologi skor BrightMatch

Status: berlaku untuk M3 (22 Desember 2026) • Terakhir diperbarui: 22 Desember 2026

Dokumen ini memuat seluruh rumus, parameter, sumber dan keterbatasan dari empat analisis: Enhanced Best Use, Commercial Matching, Portfolio Optimization dan Expansion Planning. Indikator lokasi yang menjadi masukannya (jarak, pita, penduduk, cakupan, persentil, archetype) dijelaskan di [GEOSPATIAL_METHODOLOGY.md](GEOSPATIAL_METHODOLOGY.md).

Semua rumus ada di modul murni tanpa I/O (`src/modules/intelligence/domain`, `src/modules/strategy/domain`) dan diuji oleh `tests/unit/m3-math.test.mjs` dengan contoh hitung Paket 2 dan Paket 4 sebagai oracle (bagian 8).

## 1. Prinsip yang berlaku di semua skor

1. **Data kosong bukan nol.** Nilai yang tidak diketahui tetap `null`. Skor yang butuh nilai itu ditahan, dan bobotnya tidak dipindahkan ke indikator lain.
2. **Dua skor tidak dicampur.** Matching Score menilai kecocokan satu unit dengan satu brief. Portfolio Optimization Score menilai partner pada dua sumbu AHP. Matching Score bukan masukan Portfolio Optimization.
3. **Parameter bukan kebijakan.** Bobot, ambang, rubric dan fee disimpan berversi, masing-masing dengan alasan, tanggal berlaku dan label `demo` atau `approved`. Seluruh versi yang aktif saat ini berlabel **demo**.
4. **Hasil menyimpan masukannya.** Setiap run dan assessment mencatat versi brief, bobot, parameter, rubric, enrichment dan katalog yang dipakai, sehingga dapat dihitung ulang dan ditelusuri.
5. **Perbandingan memakai angka tanpa pembulatan.** Pembulatan hanya dilakukan saat tampil.
6. **Skor bukan prediksi penjualan.** Tidak ada rumus di sini yang mengestimasi omzet, footfall atau peluang deal.

## 2. Enhanced Best Use

Dihitung per SPBU, per kategori usaha, pada radius analisis (`geo.analysisRadius`, demo 1 km). Radius lain dapat dipilih pada halaman.

### 2.1 Actual vs Expected dan Category Representation Gap

```
Actual   = jumlah pesaing langsung kategori itu di dalam radius
Expected = total tempat di radius SPBU × (Σ pesaing langsung kelompok pembanding ÷ Σ total tempat kelompok pembanding)
Gap (%)  = 100 × (Actual − Expected) ÷ Expected
```

- Gap negatif berarti kategori itu kurang terwakili dibanding bauran kelompok pembandingnya. Gap positif berarti lebih terwakili.
- Bila Expected ≤ 0, gap **tidak terdefinisi**. Layar menampilkan Actual dan keterangan "gap tidak terdefinisi", tanpa pembagian dengan nol (AC-040).
- Expected hanya dihitung bila kelompok pembanding punya sedikitnya `market.minGroup` SPBU dengan data tempat.

Oracle: Actual 12 dan Expected 28 menghasilkan −57,14%.

### 2.2 Demand Potential

```
Demand Potential = wP × persentil penduduk + wG × persentil demand generator kategori
```

`wP + wG = 1` (demo 0,5 dan 0,5, dari Paket 2 bagian 08). Bila salah satu persentil tidak diketahui, Demand Potential tidak diketahui. Demand generator berbeda per kategori (misalnya kampus dan kantor untuk makanan dan minuman).

Demand Potential adalah posisi relatif SPBU di kelompok pembandingnya menurut penduduk bermukim dan tempat di sekitarnya. Ini bukan jumlah pelanggan.

### 2.3 Supply Intensity

```
Supply Intensity = persentil jumlah pesaing langsung kategori itu di kelompok pembanding
```

### 2.4 Demand–Supply Opportunity Matrix

Ambang demo: `demandHigh` 50 dan `supplyHigh` 50 (Paket 2 bagian 08). "Tinggi" berarti ≥ ambang.

| | Supply rendah | Supply tinggi |
|---|---|---|
| **Demand tinggi** | `white_space` | `competitive` |
| **Demand rendah** | `uncertain` | `saturation_risk` |

Klasifikasi ditahan sebagai `insufficient_data` bila:

- salah satu sumbu tidak diketahui (AC-041), atau
- SPBU berarchetype transit, tidak ada data mobilitas, dan Demand Potential-nya rendah. Penduduk yang sedikit tidak membuktikan permintaan rendah di jalur lintas (AC-043).

Alasannya dicantumkan sebagai kode: `comparison_group_too_small`, `population_not_covered`, `places_not_covered`, `not_computed`, `no_supply_evidence_for_category`, `transit_without_mobility_data`.

### 2.5 Rekomendasi kategori, format dan faktor

- **Recommended Business Category:** kategori berkuadran `white_space`, diurutkan dari Demand Potential tertinggi. Daftar bisa kosong.
- **Recommended Business Format:** indikasi dari ukuran unit kosong di SPBU itu terhadap pita ukuran (demo: booth ≤ 15 m² • kiosk 15–40 m² • small store 40–100 m² • large store > 100 m²). Unit yang luasnya tidak diketahui tidak dihitung. Pita ini parameter demo, bukan katalog format.
- **Supporting factors:** `demand_high`, `supply_low`, `under_represented` (gap < 0), `complementary_present`.
- **Limiting factors:** `demand_low`, `supply_high`, `over_represented` (gap > 0), `partial_coverage`, dan setiap alasan data tidak cukup.

### 2.6 Benchmark legacy

Blue Ocean dan Red Ocean yang sudah ada tetap dipertahankan tanpa perubahan pada halamannya sendiri. Metodenya berbeda (perbandingan kategori tenant existing antar-SPBU) dan diberi label "benchmark lama". Halaman analisis baru hanya menautkannya. Kedua hasil tidak digabung.

## 3. Commercial Matching

### 3.1 Masukan

- **Hanya requirement eksplisit** dari versi brief yang terkonfirmasi dan berlaku. Tanpa brief terkonfirmasi tidak ada ranking personal. Profil historis tenant tidak dipakai.
- **Bobot per kategori** brand, diterbitkan NFR. Brief tidak dapat mengubah bobot.
- **Kandidat:** unit berlabel tersedia, akan tersedia atau perlu konfirmasi. Unit simulasi tidak pernah menjadi kandidat brand nyata.

### 3.2 Urutan tahap

| No | Tahap | Yang diperiksa |
|---|---|---|
| 1 | Explicit business brief | Brief terkonfirmasi dan berlaku. Jika tidak, run ditolak |
| 2 | Mandatory requirements | Setiap syarat wajib diuji terhadap fakta unit |
| 3 | Data sufficiency | Fakta penentu yang kosong, unit dalam rekonsiliasi, ketersediaan belum dikonfirmasi |
| 4 | Physical suitability | Indikator Space |
| 5 | Commercial suitability | Indikator Commercial |
| 6 | Location suitability | Indikator Location |
| 7 | Competitive assessment | Indikator Competition, kedekatan outlet sendiri |
| 8 | Tenant preference alignment | Indikator Preference |

### 3.3 Status kelayakan

Syarat pertama yang terpenuhi menentukan status:

| Urutan | Kondisi | Status |
|---|---|---|
| 1 | Ada syarat wajib yang terbukti gagal | **Ineligible**, walaupun fakta lain masih kosong |
| 2 | Fakta penentu syarat wajib atau alternatif tidak diketahui, unit sedang direkonsiliasi, atau ketersediaan belum dikonfirmasi | **Insufficient Data** |
| 3 | Syarat yang punya alternatif yang diizinkan belum terpenuhi | **Conditionally Eligible** |
| 4 | Selain itu | **Eligible** |

**Hanya kandidat Eligible yang diberi skor.** Syarat wajib yang gagal tidak pernah dapat diloloskan oleh skor indikator lain, karena kandidat itu tidak masuk tahap skor (AC-047). Listrik tidak dapat dijadikan syarat wajib, sehingga data listrik yang kosong saja tidak menahan kandidat (aturan bisnis 12, AC-049).

Kriteria yang dapat diuji: `size_m2`, `height_m`, `electricity_w`, `position`, `rent_period`, `city`, `annual_rent`, `own_outlet_distance_m`. Operator: min, max, between, equals, one_of. Brand yang belum mendeklarasikan outlet lolos aturan jarak outlet sendiri, karena tidak ada outlet yang lebih dekat dari batasnya.

Setiap hasil membawa kode alasan, tahap asalnya dan, bila ada, tindakan perbaikan (misalnya `mandatory_unknown` → `ask_dealer_tariff`, `alternative_open` → `agree_alternative`, `tariff_not_final` → `confirm_final_tariff`).

### 3.4 Lima indikator (skala 0 sampai 100)

**Space.** Seberapa pas luas unit terhadap kebutuhan. Batas minimum sudah menjadi gerbang dan tidak memberi bonus kedua. Dengan `rasio = luas unit ÷ luas minimum`:

```
rasio ≤ 1,5            → 100
1,5 < rasio < 4        → 100 − (rasio − 1,5) ÷ (4 − 1,5) × (100 − 40)
rasio ≥ 4              → 40
luas > batas maksimum  → 100 × batas ÷ luas
```

Parameter demo `matching_rubric`: `spaceFullFitRatio` 1,5 • `spaceFloorRatio` 4 • `spaceFloorScore` 40. Tidak diketahui bila brief tidak menyebut luas atau luas unit kosong.

**Commercial.**

```
Commercial = 100 − persentil tarif tahunan per m² unit di antara unit yang ditawarkan
```

Tarif yang dipakai adalah tarif yang **dipublikasikan** pada katalog. Plafon privat tenant tidak pernah menjadi masukan indikator, sehingga rincian skor tidak membocorkannya. Unit nyata dan unit simulasi dibandingkan dengan kelompoknya sendiri. Sebagian besar tarif impor bermode "listed" (angka sumber yang belum tentu final). Tarif seperti itu tetap dipakai untuk mengurutkan unit, dan hasilnya diberi alasan `commercial_from_listed_tariff` dengan tindakan `confirm_final_tariff`. Tidak diketahui bila tarif atau luas kosong, atau tarifnya "on request".

**Location.** `Location = Demand Potential` SPBU untuk kategori brand (bagian 2.2).

**Competition.** `Competition = 100 − Supply Intensity` (bagian 2.3).

**Preference.**

```
Preference = 100 × preferensi terpenuhi ÷ preferensi yang dapat diuji
```

Bila brief tidak menyatakan preferensi, nilainya 100 untuk semua unit. Bila ada preferensi tetapi tidak satu pun dapat diuji, nilainya tidak diketahui.

### 3.5 Matching Score

```
Matching Score = Σ (bobot_i × indikator_i) ÷ 100
```

- Bobot dalam persen, tidak negatif, dan totalnya harus tepat 100 (toleransi 1e-6). Bobot bertotal 95 ditolak saat penerbitan (AC-046).
- Bila indikator berbobot positif tidak diketahui, skor **ditahan**. Kandidat tetap Eligible tetapi tanpa peringkat, dengan alasan `indicator_missing`.
- Bobot demo untuk semua kategori (contoh Paket 2): Space 25 • Commercial 25 • Location 30 • Competition 10 • Preference 10.

Oracle: indikator 80, 70, 90, 60, 100 dengan bobot 25, 25, 30, 10, 10 menghasilkan 20 + 17,5 + 27 + 6 + 10 = **80,5**.

**Peringkat.** Urut skor menurun. Skor sama berbagi peringkat dan diurutkan menurut ID unit. Kandidat tanpa skor tidak berperingkat.

### 3.6 Eksekusi hibrida

| Pemicu | Cara |
|---|---|
| On-demand | Tombol pada halaman matching atau `POST /api/v1/matching/runs` |
| Perubahan material | Run resmi lama ditandai usang dengan alasannya: `brief_revoked`, `brief_superseded`, `weights_changed`, `data_changed` (katalog), `parameters_changed`, `enrichment_changed`. Evaluasi ulang membuat run baru |
| Terjadwal | `npm run matching:evaluate` (`scripts/db/evaluate.mjs`), untuk dijadwalkan lewat cron sampai ada worker. Brief yang masukannya tidak berubah tidak menghasilkan run atau notifikasi baru |

**Sidik masukan.** Setiap run punya sidik SHA-256 dari: brief dan versinya, mode dan sisi, aturan, versi bobot, versi parameter, versi enrichment, versi katalog, saringan unit, dan jarak outlet sendiri per SPBU. Dua permintaan dengan sidik sama adalah satu evaluasi: satu run dan satu notifikasi (AC-044).

**Sisi run dan privasi.** Run sisi tenant menerapkan plafon sewa privat dan hanya dapat dibaca organisasi tenant. Run yang diminta NFR tidak memakai syarat privat, menyatakannya (`privateRulesExcluded`), dan NFR tidak dapat membaca run sisi tenant (aturan bisnis 15 dan 16).

**What-if.** Menyalin aturan, mengubah salinannya dan menghitung ulang. Brief resmi tidak berubah (AC-050). Hasilnya berlabel simulasi. Hanya tenant yang boleh memvariasikan plafon privatnya.

**Riwayat dan feedback.** Semua run tersimpan. Feedback per hasil disimpan apa adanya dan tidak mengubah bobot, preferensi atau skor berikutnya (AC-051).

**Pencabutan brief (G03).** Lifecycle pencabutan sudah berjalan sejak M2 dari usulan GAPS.csv (DEC-361, menunggu pengesahan). Setelah konfirmasi dicabut, run baru ditolak dan run lama ditandai usang sampai brief dikonfirmasi ulang (AC-045).

## 4. Portfolio Optimization

### 4.1 Tingkat

| Tingkat | Objek | Status pada M3 |
|---|---|---|
| Strategic Partner | Brand atau partner | **Tersedia** |
| Commercial Opportunity | Peluang pada pipeline | Menunggu M4. Model data sudah menyediakan kolomnya dan aplikasi menolaknya dengan pesan jelas |
| Commercial Offer Optimization | Penawaran aktual | Menunggu M5 pada saat M3. **Tersedia sejak M5**: setiap versi penawaran dan bid dinilai dengan rubrik enam kriteria (`milestones/M5.md`, OPT-03) |

### 4.2 Dua sumbu yang tidak pernah dijumlahkan

- **X • Economic Contribution Assessment.** Kriteria demo: kontribusi bersih periode awal (wajib), nilai ekspansi di luar periode awal, penghematan terpisah.
- **Y • Partnership Viability Assessment.** Kriteria demo: kesiapan (wajib), ketahanan operasional, kesesuaian strategi.

Kriteria demo berasal dari Paket 2 bagian 09. Manager menerbitkan rubric sendiri sebelum pilot.

### 4.3 Nilai rubric (0 sampai 100)

```
X: pencapaian = min(100, max(0, 100 × nilai tercapai ÷ target))     tidak diketahui bila target ≤ 0 atau salah satu kosong
Y: tidak terpenuhi = 0 • sebagian = 50 • lengkap = 100               tidak diketahui tetap tidak diketahui
```

Setiap nilai faktor membawa jenisnya (`reported`, `derived`, `estimated`, `simulated`), bukti yang dirujuk, dan status tinjauan bukti.

### 4.4 AHP: bobot dari perbandingan berpasangan

Untuk matriks perbandingan A berukuran n × n (skala 1/9 sampai 9, diagonal 1, resiprokal dengan toleransi 1e-3):

```
bobot_i = rata-rata geometrik baris i ÷ Σ rata-rata geometrik semua baris
λmax    = rata-rata dari (A·w)_i ÷ w_i
CI      = (λmax − n) ÷ (n − 1)
CR      = CI ÷ RI(n)
```

Random Index: n=3: 0,58 • 4: 0,90 • 5: 1,12 • 6: 1,24 • 7: 1,32 • 8: 1,41 • 9: 1,45 • 10: 1,49. CR tidak dihitung untuk n < 3.

Bobot dan CR **dihitung oleh sistem dari matriks**, tidak pernah diketik. Matriks dengan CR ≥ batas (demo 0,10) disimpan sebagai versi `held` untuk ditinjau dan tidak dapat dipakai menilai. Versi aktif sebelumnya tetap berlaku (AC-058).

Oracle: matriks [[1, 2, 4], [1/2, 1, 2], [1/4, 1/2, 1]] menghasilkan bobot 4/7, 2/7, 1/7 (0,5714 • 0,2857 • 0,1429), λmax = 3, CI = 0, CR = 0.

### 4.5 Skor sumbu

```
Skor sumbu = Σ bobot_i × nilai_i
```

Bila ada faktor yang tidak diketahui, skor sumbu tidak diberikan. Sistem menghitung rentangnya: batas bawah (faktor kosong dianggap 0) dan batas atas (dianggap 100).

Oracle: X dengan nilai 80, 65, 90 → (4×80 + 2×65 + 1×90) ÷ 7 = **77,14**. Y dengan nilai 100, 50, 0 → (4×100 + 2×50 + 0) ÷ 7 = **71,43**.

### 4.6 Kuadran

Ambang demo 70 pada kedua sumbu. "Tinggi" berarti ≥ ambang.

| | Y tinggi | Y rendah |
|---|---|---|
| **X tinggi** | `prioritize` | `resolve_barriers` |
| **X rendah** | `review_strategic_value` | `defer` |

Kuadran **ditahan** (`withheld`) bila faktor wajib pada salah satu sumbu kosong (AC-059), atau bila faktor opsional yang kosong dapat memindahkan sumbu melewati ambang (batas bawah dan batas atas berada di sisi yang berbeda). Alasannya dicatat: `x_mandatory_evidence_missing`, `y_mandatory_evidence_missing`, `x_unknown_evidence_decides`, `y_unknown_evidence_decides`.

### 4.7 Analisis sensitivitas

Satu bobot diubah sebesar ± perubahan relatif (demo 10%), lalu semua bobot dinormalkan kembali ke total 1, dan kuadran dihitung ulang. Ini dilakukan untuk setiap kriteria di kedua sumbu. Setiap baris mencatat skor baru dan apakah kuadran bergeser.

Oracle: bobot pertama Y turun 10% → rasio 3,6 : 2 : 1 → Y = (3,6×100 + 2×50 + 0) ÷ 6,6 = **69,70**. Y turun di bawah 70, sehingga kuadran bergeser dari `prioritize` ke `resolve_barriers`.

### 4.8 Preliminary dan Validated

Assessment dimulai sebagai **Preliminary**. Brand tanpa akun pun dapat dinilai (AC-054). Menjadi **Validated** hanya bila:

1. setiap faktor punya nilai (`evidence_missing` bila tidak),
2. tidak ada nilai yang berasal dari skenario atau estimasi (`value_from_scenario`),
3. setiap bukti sudah ditinjau (`evidence_not_reviewed`), dan
4. seorang Manager **selain penyusunnya** mengonfirmasi.

Mengubah faktor mengembalikan assessment ke Preliminary. Menambah atau mengubah skenario tidak pernah menaikkan tahap (AC-057).

### 4.9 Skenario ekonomi: dua baris uang yang terpisah

```
Pendapatan sewa dealer   = Σ tarif tahunan × tahun            (yang dibayar tenant kepada dealer)
Kontribusi Pertamina     = Σ fee simulasi                     (menurut skenario fee bernama)

fee tetap per unit per tahun : fee = nilai × tahun
bagian dari sewa             : fee = porsi × tarif tahunan × tahun     tidak diketahui bila tarif kosong
```

- Kedua baris **tidak pernah dijumlahkan** (aturan bisnis 21).
- Management fee yang sebenarnya belum diketahui. Setiap fee berasal dari skenario berlabel simulasi (aturan bisnis 19 dan 20). Skenario demo: "Simulasi A • fee tetap Rp6 juta per unit per tahun", angka contoh Paket 4 bagian 05. Ini bukan tarif resmi.
- **Tahun** dihitung menurut kalender: bulan penuh ÷ 12 ditambah sisa hari ÷ 365. Jadi 36 bulan tepat 3 tahun, dengan atau tanpa tanggal kabisat.
- Jumlah memisahkan yang diketahui dari yang tidak: `known` (jumlah nilai yang ada) dan `unknown` (banyaknya butir tanpa nilai). Butir tanpa nilai tidak dianggap nol.

## 5. Expansion Planning dan pencegahan penghitungan ganda

Rencana ekspansi dimiliki satu brand dan hanya dapat dibaca serta diubah oleh organisasinya (AC-061). Kandidat berasal dari hasil matching yang layak atau dari shortlist.

**Saling eksklusif.** Dua kandidat saling eksklusif bila memakai lantai fisik yang sama pada periode yang beririsan:

```
eksklusif(a, b) = periode beririsan  DAN  (unit sama  ATAU  ada sel fisik yang sama)
periode beririsan: a.mulai < b.selesai DAN b.mulai < a.selesai      (selang setengah terbuka)
```

Alasannya dicatat: `same_unit` atau `shared_cell` (unit gabungan dan salah satu bagiannya, AC-062).

**Himpunan yang dihitung.** Total hanya menghitung kandidat yang dapat berjalan bersamaan. Aturannya serakah dan deterministik: kandidat yang dipilih eksplisit lebih dulu, lalu nilai terbesar, lalu ID. Kandidat yang dieksklusikan oleh kandidat terpilih dikeluarkan dan penyebabnya dicatat. Contoh fixture: unit A (40 m²) dan B (60 m²) membentuk C (100 m²). Totalnya menghitung A dan B, atau C, tidak pernah ketiganya. Subtotal per kota mengikuti himpunan yang sama.

Dua format yang diproyeksikan pada satu outlet dan periode hanya masuk sekali pada total fee skenario (AC-060).

**Skenario.** Setiap skenario menyimpan asumsi dan anggotanya. Perbandingan dua skenario menampilkan anggota yang masuk, keluar dan tetap (AC-063).

**Pengelompokan geografis.** Kandidat dikelompokkan per kota dengan jumlah kandidat, jumlah yang dihitung dan subtotal sewa.

## 6. Parameter dan statusnya

| Kunci | Parameter | Nilai demo | Asal | Status |
|---|---|---|---|---|
| market | `demandWeights` | 0,5 penduduk • 0,5 generator | Paket 2 bagian 08 | Proposed |
| market | `demandHigh`, `supplyHigh` | 50 • 50 | Paket 2 bagian 08 | Proposed |
| market | `minGroup` | 20 | Usulan kerja | Proposed |
| matching_rubric | `spaceFullFitRatio`, `spaceFloorRatio`, `spaceFloorScore` | 1,5 • 4 • 40 | Usulan kerja | Proposed |
| weight_set (per kategori) | Space, Commercial, Location, Competition, Preference | 25 • 25 • 30 • 10 • 10 | Contoh Paket 2 | Proposed |
| format_bands | booth, kiosk, small store, large store | ≤15 • 15–40 • 40–100 • >100 m² | Usulan kerja | Proposed |
| rubric (partner) | Kriteria X dan Y, matriks berpasangan | Contoh Paket 2 bagian 09 dan 10 | Contoh dokumen | Proposed |
| rubric | `crLimit`, `threshold`, `sensitivityChange` | 0,10 • 70 • 0,10 | Paket 2 bagian 10 | Proposed |
| fee_scenarios | Fee tetap per unit per tahun | Rp6.000.000 | Contoh Paket 4 bagian 05 | Simulasi, bukan tarif |

Aturan penerbitan: hanya NFR Manager yang menerbitkan. Setiap versi wajib punya alasan minimal 10 karakter. Label `approved` dipilih sadar oleh Manager saat menerbitkan, dan default-nya `demo`. Versi lama tidak pernah diubah, sehingga hasil lama tetap merujuk angka asalnya (AC-093). Tidak ada bobot, ambang atau fee resmi yang ditanam di kode: nilai demo hanya ditulis sekali sebagai versi 1 berlabel demo bila belum ada versi.

## 7. Keterbatasan

1. **Semua parameter masih demo.** Peringkat dan kuadran berubah bila NFR mengesahkan angka lain. Hasil saat ini belum layak menjadi dasar keputusan komersial.
2. **Location dan Competition mewarisi keterbatasan sumber geospasial:** penduduk bukan footfall, tidak ada data mobilitas, kelengkapan Overture tidak diukur.
3. **Commercial memakai tarif "listed".** Dari 22.323 tarif nyata pada katalog, semuanya bermode listed (20.048 tahunan dan 2.275 bulanan). Indikator ini mengurutkan menurut angka yang dipublikasikan, yang belum tentu harga akhir.
4. **Persentil bersifat relatif.** Skor 80 berarti lebih baik dari sebagian besar pembanding, bukan baik secara mutlak.
5. **Conditionally Eligible tidak diberi skor.** Kandidat itu tampil dengan alternatif yang perlu disepakati, tanpa peringkat.
6. **Lima kategori usaha tidak punya bukti supply.** Untuk kategori itu Location dan Competition tidak diketahui, sehingga skor ditahan.
7. **AHP hanya sebaik rubric dan buktinya.** Nilai faktor diisi Officer dari bukti. Sistem menjaga konsistensi matriks dan kelengkapan bukti, tidak menilai kebenaran bukti.
8. **Fee adalah simulasi.** Kontribusi Pertamina pada skenario bukan proyeksi pendapatan.
9. **Tingkat Commercial Opportunity dan Commercial Offer belum tersedia** (M4 dan M5). Catatan 23 Desember 2026: keduanya sudah tersedia, masing-masing sejak M4 dan M5. Sejak M6, matriks optimasi portofolio pada dashboard NFR Manager membaca penilaian yang sama dan tidak menambah rumus baru.
10. **Himpunan yang dihitung memakai aturan serakah.** Hasilnya deterministik tetapi belum tentu kombinasi bernilai terbesar. Manager dapat memilih kombinasi lain secara eksplisit.

## 8. Validasi matematis

`npm test` menjalankan `tests/unit/m3-math.test.mjs`. Setiap baris berikut adalah satu uji yang menghitung ulang angkanya dari rumus, bukan membandingkan teks.

| Yang diverifikasi | Nilai yang diharapkan | Sumber oracle |
|---|---|---|
| Matching Score | 80,5 | Paket 2 bagian 07 |
| Pita jarak | 20 dan 65 → 45 di pita 2. Tepat 500 m masuk pita 1 | Paket 2, AC-035 |
| Category gap | 12 vs 28 → −57,14%. Expected 0 → tidak terdefinisi | Paket 2 bagian 08, AC-040 |
| Normalisasi AHP | 4/7, 2/7, 1/7 | Paket 2 bagian 10 |
| Consistency ratio | λmax 3, CI 0, CR 0. Matriks inkonsisten CR ≥ 0,10 ditahan | Paket 2 bagian 10, AC-058 |
| Economic score | 77,14 | Paket 2 bagian 10 |
| Viability score | 71,43 | Paket 2 bagian 10 |
| Sensitivitas | 3,6 : 2 : 1 → 69,70 | Paket 2 bagian 10 |
| Transisi kuadran | `prioritize` → `resolve_barriers` | Paket 2 bagian 10 |
| Data kosong | Indikator kosong menahan skor, bobot tidak dipindah. Faktor wajib kosong menahan kuadran | AC-041, AC-049, AC-059 |
| Validasi bobot | Total 95 ditolak, negatif ditolak, tepat 100 diterima | AC-046 |
| Penghitungan ganda | A dan B, atau C. Dua format satu outlet masuk fee sekali | AC-060, AC-062, Paket 4 bagian 05 |
| Tahun kalender | 36 bulan = 3 tahun | Temuan M3 |

Angka yang sama diperiksa ulang dari ujung ke ujung: uji integrasi (`tests/integration/07-matching.test.mjs`, `08-strategy.test.mjs`) menghitungnya lewat database, dan uji peramban (`tests/peramban/uji-m3.mjs`) membaca 77,14, 71,43 dan 69,70 dari layar setelah Officer memasukkan nilai contoh. Hasil uji terakhir ada di EVIDENCE.md.

## Riwayat dokumen

| Tanggal | Perubahan |
|---|---|
| 2026-12-22 | Dibuat pada M3. |
| 2026-12-23 | M6: status tingkat Commercial Opportunity dan Commercial Offer diperbarui (tersedia sejak M4 dan M5). Tidak ada rumus skor baru pada M6; nilai ekonomi dijelaskan di `FINANCIAL_METHODOLOGY.md` bagian 12. |
