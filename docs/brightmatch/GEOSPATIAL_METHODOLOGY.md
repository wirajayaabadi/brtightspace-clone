# Metodologi geospasial BrightMatch

Status: berlaku untuk M3 (22 Desember 2026) • Terakhir diperbarui: 22 Desember 2026

Dokumen ini menjelaskan cara Brightspace menghitung indikator lokasi di sekitar SPBU: sumber, rumus, parameter, aturan cakupan dan keterbatasannya. Rumus skor (matching, Best Use, Portfolio Optimization) ada di [SCORING_METHODOLOGY.md](SCORING_METHODOLOGY.md).

Setiap angka pada dokumen ini berasal dari kode dan dari database development pada tanggal di atas. Parameter berlabel **demo** adalah usulan kerja, bukan kebijakan NFR (lihat bagian 9).

## 1. Ringkasan

| Hal | Yang berlaku pada M3 |
|---|---|
| Radius | 500 m, 1 km, 3 km, 5 km (tetap) |
| Jarak | Ellipsoid WGS84, rumus invers Vincenty |
| Tempat (POI) | Overture Maps, tema places, rilis 2026-10-21.0 |
| Penduduk | WorldPop 2026, produk R2025A, grid 30 detik busur (sekitar 1 km) |
| Mesin spasial | PostgreSQL 17 dengan indeks GiST bawaan pada tipe `point` dan `box`. **PostGIS belum terpasang** (bagian 10) |
| Versi enrichment aktif | `39d2802a-4e26-42f0-859f-4c6cc409c12d` • "Overture 2026-10-21.0 + WorldPop 2026 (R2025A)" |
| SPBU yang dihitung | 6.591 dari 6.627 SPBU nyata. 33 tanpa koordinat dan 3 dengan koordinat yang ditandai tidak layak tidak dihitung dan tampil sebagai "tidak diketahui" |
| Isi versi aktif | 1.251.367 tempat dalam 21 kelompok, 300.912 sel penduduk (250.327 berpenghuni menurut sumber), 26.364 catchment |

## 2. Sumber data

| Sumber | Dipakai untuk | Asal berkas | Lisensi dan atribusi | Catatan |
|---|---|---|---|---|
| Koordinat SPBU | Titik pusat setiap analisis | Katalog M2 (potret data Brightspace) | Data internal | Hanya koordinat berstatus `ok`. Koordinat tidak diubah |
| Overture Maps • places | Jumlah tempat, kelompok kategori, kompetitor, demand generator | Ekstrak lokal di luar repository (16 berkas parquet, 3.161.185 baris untuk Indonesia) | CDLA Permissive 2.0. Sebagian data dari OpenStreetMap (ODbL). Atribusi: © OpenStreetMap contributors, Overture Maps Foundation | Rilis 2026-10-21.0 |
| WorldPop | Estimasi penduduk bermukim | `idn_pop_2026_CN_1km_R2025A_UA_v1.tif`, berkas lokal di luar repository | CC BY 4.0. Atribusi: WorldPop (www.worldpop.org), University of Southampton | Total nasional pada berkas: 286.820.254 jiwa |
| Tenant existing | Sebaran tenant dan kategori yang sudah ada di SPBU | Katalog M2 | Data internal | Dipakai sebagai fakta hunian. Tidak dibaca sebagai preferensi tenant (aturan bisnis 22) |
| Outlet brand | Penetrasi brand, risiko kanibalisasi | Dideklarasikan pemilik brand di aplikasi | Privat milik organisasi brand | Impor berkas menunggu layanan berkas (G08) |

Tidak ada data yang diunduh oleh aplikasi atau skrip. Sumber yang tidak diberikan dicatat sebagai tidak ada, dan indikatornya menjadi "tidak diketahui" untuk semua SPBU, bukan nol. Berkas sumber hanya dibaca. Setiap versi enrichment menyimpan nama sumber, rilis, lisensi, atribusi dan sidik SHA-256 berkasnya.

Sumber yang disebut pada instruksi M3 tetapi belum tersedia: data mobilitas atau lalu lintas, dan footfall. Keduanya tidak dikarang. Akibatnya dijelaskan pada bagian 8.

## 3. Jarak, radius dan pita jarak

**Jarak.** Jarak antara dua koordinat dihitung pada ellipsoid WGS84 dengan rumus invers Vincenty (`src/modules/intelligence/domain/geodesy.ts`). Jika iterasi tidak konvergen (titik hampir antipodal), dipakai jarak lingkaran besar.

**Radius kumulatif.** Sebuah tempat masuk radius R bila jaraknya ≤ R. Radius 1 km memuat semua isi radius 500 m.

**Pita jarak (distance band).** Pita pertama memuat batas bawah, pita berikutnya tidak:

| Pita | Rentang |
|---|---|
| 1 | 0 ≤ d ≤ 500 m |
| 2 | 500 m < d ≤ 1.000 m |
| 3 | 1.000 m < d ≤ 3.000 m |
| 4 | 3.000 m < d ≤ 5.000 m |

Tempat yang berjarak tepat 500 m masuk pita 1 dan tidak masuk pita 2 (AC-035). Hubungannya: jumlah kumulatif pada radius ke-n = jumlah pita 1 sampai n.

Contoh uji (Paket 2): 20 tempat dalam 500 m dan 65 tempat dalam 1 km berarti 65 − 20 = 45 tempat di pita 2.

## 4. Agregasi tempat (POI)

### 4.1 Penyaringan

1. `scripts/geo/prepare-places.py` memotong ekstrak Overture menjadi tempat di dekat SPBU dengan saringan kasar grid 0,05° (sel SPBU dan delapan tetangganya, minimal 5,5 km). Hasil: 1.307.498 baris.
2. Baris dengan `confidence` di bawah ambang (`geo.minConfidence`, demo 0,5) dibuang: 1.021.391 baris dari seluruh ekstrak. 32 baris berstatus tutup permanen dibuang.
3. `scripts/geo/enrich.mjs` menguji jarak tepat tiap tempat terhadap SPBU di sel grid yang sama dan delapan sel sekitarnya. Hanya tempat dalam 5 km dari setidaknya satu SPBU yang disimpan.

`confidence` adalah atribut sumber Overture (keyakinan bahwa tempat itu ada). Brightspace hanya memakainya sebagai saringan masuk. Nilai itu bukan Data Confidence Score dan tidak pernah ditampilkan sebagai skor kualitas data.

### 4.2 Kelompok kategori

Kategori Overture dipetakan ke 21 kelompok (taksonomi `poi-groups-v1`, `src/modules/intelligence/domain/categories.ts`).

| Jenis | Kelompok |
|---|---|
| Supply (usaha sejenis) | fnb, cstore, auto, bank, courier, pharmacy, laundry, beauty, fuel, ev |
| Demand generator | campus, school, office, shopping, tourism, industry, health, transit, worship, leisure |
| Lainnya | other (dihitung dalam total, tidak dipakai sebagai supply atau generator) |

Tiap kategori usaha Brightspace punya empat daftar kelompok: pesaing langsung (direct), pengganti (substitute), pelengkap (complementary) dan demand generator. Enam kategori yang punya bukti supply dianalisis: food_beverage, convenience_store, auto_care, financial_service, ebt_facility, other_service. Lima kategori lain (advertising, activation, office, pertamina_product, umkm) tidak punya padanan supply pada sumber, sehingga hasilnya "data tidak cukup" dengan alasan `no_supply_evidence_for_category`.

### 4.3 Yang disimpan per SPBU dan radius

Tabel `catchment` menyimpan, untuk tiap SPBU dan tiap radius: jumlah tempat kumulatif, jumlah pada pita, jumlah per kelompok (kumulatif dan pita), status cakupan dan porsi cakupan. Indikator ini dihitung sekali saat build (precomputed), tidak saat halaman dibuka.

## 5. Estimasi penduduk

Untuk lingkaran beradius R di sekitar SPBU:

```
penduduk(R) = Σ sel  penduduk_sel × (luas bagian sel di dalam lingkaran ÷ luas sel)
```

- Luas irisan lingkaran dan persegi panjang sel dihitung secara analitik (`circleRectangleArea`), pada bidang lokal dengan skala meter per derajat di lintang SPBU.
- Asumsi: penduduk tersebar merata di dalam satu sel. Karena sel berukuran sekitar 1 km, estimasi pada radius 500 m banyak ditentukan satu atau dua sel. Catchment seperti itu diberi tanda `gridLimited` dan halaman menampilkan keterangannya.
- Sel yang oleh sumber dibiarkan kosong (perairan, lahan tak berpenghuni pada produk constrained) disimpan sebagai `null`, bukan nol. `settledShare` menyatakan porsi lingkaran yang selnya berpenghuni menurut sumber.
- Pita penduduk = penduduk radius ini − penduduk radius sebelumnya.

Angka ini adalah **estimasi penduduk yang bermukim**. Ini bukan jumlah pengunjung, bukan lalu lintas dan bukan footfall. Setiap pembacaan lokasi membawa keterbatasan `population_is_residents_not_footfall`, dan label pada layar memakai kata "penduduk", bukan "pengunjung".

## 6. Cakupan (coverage)

Cakupan dicatat terpisah dari jumlah, untuk tempat dan untuk penduduk, pada setiap radius.

```
porsi = luas bagian lingkaran yang berada di dalam extent sumber ÷ luas lingkaran
```

| Status | Syarat | Arti pada layar |
|---|---|---|
| `covered` | porsi ≥ 0,999 | Jumlah dapat dibaca. Nol berarti sumber mencakup area itu dan tidak menemukan apa pun |
| `partial` | 0 < porsi < 0,999 | Jumlah ditampilkan dengan keterangan cakupan sebagian |
| `unknown` | porsi = 0, sumber tidak ada, atau SPBU tanpa koordinat | "Tidak diketahui". Tidak pernah ditampilkan sebagai nol |

Extent adalah kotak batas yang dinyatakan saat build: kotak ekstrak Overture (95,04° sampai 141,10° BT, −10,97° sampai 6,20° LU) dan kotak raster WorldPop. Pada versi aktif, 6.591 SPBU berstatus `covered` untuk tempat dan penduduk di keempat radius.

**Batas penting.** Cakupan mengukur apakah sumber *menjangkau* area, bukan apakah sumber *lengkap* di area itu. Kelengkapan Overture di tiap kota tidak diukur. Karena itu setiap pembacaan membawa keterbatasan `source_completeness_not_measured`.

## 7. Versi enrichment

- Satu build menghasilkan satu baris `enrichment_version` berisi label, cakupan (network untuk SPBU nyata, fixture untuk SPBU simulasi), sumber, extent, metode, statistik dan waktu.
- Status: `building` → `ready` → `active` → `retired` (atau `failed`). Hanya satu versi aktif per cakupan. Versi lama tidak diubah.
- Hasil matching dan profil lokasi menyimpan versi enrichment dan versi parameter yang dipakainya, sehingga hasil lama tetap dapat ditelusuri ke sumbernya.
- Mengaktifkan versi lain atau menerbitkan parameter market, archetype atau geo menghitung ulang profil lokasi dalam transaksi yang sama, dan menandai run matching lama sebagai usang (`enrichment_changed`, `parameters_changed`).
- SPBU simulasi memakai versi fixture berlabel "Fixture simulasi • tempat dan penduduk rekaan" dan tidak pernah bercampur dengan versi network.

Perintah:

```
node --env-file=.env.local scripts/geo/enrich.mjs stations
python3 scripts/geo/prepare-places.py --source <dir> --stations var/geo/stations.csv --out var/geo/places.csv --release 2026-10-21.0
node --env-file=.env.local scripts/geo/enrich.mjs build --places var/geo/places.csv --population <worldpop.tif> --label "<label>" --activate
node --env-file=.env.local scripts/geo/enrich.mjs status
```

Waktu build versi aktif di komputer development: 36,46 detik (tempat 30,7 • penduduk 0,72 • simpan 3,5 • profil 1,47).

## 8. Pembacaan lokasi (Location Intelligence)

### 8.1 Kelompok pembanding

Persentil selalu relatif terhadap kelompok pembanding:

1. Kota SPBU, bila kota itu memiliki sedikitnya `market.minGroup` SPBU (demo 20).
2. Jika tidak, seluruh jaringan pada versi yang sama.

Pada versi aktif: 4.019 SPBU dibandingkan dengan kotanya dan 2.572 dengan seluruh jaringan. Bila kelompok pembanding tetap lebih kecil dari `minGroup`, persentil tidak dihitung dan hasilnya "data tidak cukup" (`comparison_group_too_small`).

### 8.2 Persentil

Peringkat tengah (mid-rank) dalam kelompok pembanding:

```
persentil(v) = 100 × (jumlah nilai < v + 0,5 × jumlah nilai = v) ÷ n
```

Nilai yang tidak diketahui tidak ikut dalam n dan tidak mendapat persentil.

### 8.3 Archetype lokasi

Archetype adalah **indikasi** dari bukti yang ada, pada radius `geo.archetypeRadius` (demo 1 km). Aturannya (`classifyArchetype`, parameter demo: `minPlaces` 5, `minShare` 0,35, `residentialPercentile` 50, `transitMinPlaces` 3):

Aturan diperiksa berurutan dan yang pertama terpenuhi dipakai:

| Urutan | Archetype | Bukti |
|---|---|---|
| 1 | transit | Nama atau alamat SPBU memuat kata jalur lintas (rest area, tol, "km" diikuti angka, jalan atau jalur lintas, pantura, bypass, ring road, lingkar luar), atau tempat transit (stasiun, bandara, dermaga) ≥ `transitMinPlaces` |
| 2 | office, education, commercial, tourism, industrial, health | Kelompok generator terkait berjumlah ≥ `minPlaces` dan porsinya ≥ `minShare` dari seluruh generator. Yang terbanyak menjadi archetype, yang kedua menjadi archetype sekunder |
| 3 | residential | Tidak ada generator dominan dan persentil penduduk ≥ `residentialPercentile` |
| 4 | unclassified | Bukti tidak cukup untuk salah satu di atas |

Setiap pembacaan menyimpan buktinya (misalnya `dominant_generator:office:12`) dan keterbatasannya.

Hasil pada versi aktif: unclassified 2.491 • residential 1.467 • transit 835 • education 667 • office 535 • commercial 362 • tourism 214 • industrial 19 • health 1. Angka unclassified yang besar adalah hasil yang jujur dari aturan ini, bukan kesalahan: aturan tidak memaksa setiap SPBU masuk satu kelas.

Tidak ada data mobilitas. Karena itu lokasi transit dengan penduduk sedikit **tidak** dibaca sebagai permintaan rendah: klasifikasinya ditahan sebagai "data tidak cukup" dengan alasan `transit_without_mobility_data` (AC-043). Bila permintaannya tinggi, kuadran tetap diberikan dan alasan yang sama dicantumkan sebagai keterbatasan.

### 8.4 Persaingan

Untuk satu kategori dan satu radius:

- **Pesaing langsung:** tempat pada kelompok direct kategori itu.
- **Pesaing tidak langsung:** tempat pada kelompok substitute.
- **Usaha pelengkap:** tempat pada kelompok complementary.
- **Intensitas persaingan (Supply Intensity):** persentil jumlah pesaing langsung dalam kelompok pembanding.
- **Brand pada pesaing langsung:** nama brand dari sumber dan jumlah tempatnya. Sumber tidak selalu mengisi brand, sehingga daftar ini bukan pangsa pasar.

Outlet milik brand sendiri bukan pesaing dan ditampilkan terpisah (AC-038).

### 8.5 Penetrasi brand, kanibalisasi dan gap ekspansi

**Tumpang tindih catchment.** Untuk kandidat SPBU dan outlet sendiri dengan radius yang sama r dan jarak d:

```
porsi tumpang tindih = luas lensa dua lingkaran ÷ luas satu lingkaran
luas lensa = 2 r² acos(d ÷ 2r) − (d ÷ 2) √(4r² − d²)      untuk d < 2r, selain itu 0
```

Arah pembandingnya dinyatakan: "porsi catchment kandidat yang juga dicakup catchment outlet". Ini indikasi risiko. Tidak ada estimasi kehilangan penjualan.

**Gap ekspansi.** Per kota: jumlah SPBU, jumlah yang sudah "terjangkau" (ada outlet sendiri dalam 1.000 m, atau ada tenancy tercatat dengan nama brand yang persis sama), dan sisanya. Dua fakta itu disimpan terpisah. SPBU tanpa koordinat dihitung sebagai `unlocated`, bukan sebagai "belum terjangkau". Tidak ada preferensi tenant yang disimpulkan dari riwayat ini.

Outlet yang dideklarasikan sebuah brand bersifat privat: hanya anggota organisasinya (dan Officer untuk prospek yang dikelola NFR) yang dapat membacanya (AC-039).

## 9. Workspace peta

Peta tidak pernah memuat seluruh objek. Setiap permintaan membawa kotak pandang dan tingkat zoom.

| Lapisan | Isi | Metode |
|---|---|---|
| SPBU | Titik atau cluster | Di bawah zoom 11: cluster grid, satu sel sekitar 70 piksel layar. Dari zoom 11: titik, maksimal 400 per jawaban |
| Vacancy | Jumlah unit tersedia per SPBU | Dari katalog M2 |
| Rental rate | Median tarif tahunan per m² unit tersedia | Kuintil seluruh jaringan. Tarif "listed" adalah angka sumber yang belum tentu final, dan legenda menyebutkannya |
| Tenant existing | Jumlah tenant per SPBU | Dari katalog M2 |
| Peluang komersial | Kuadran Demand–Supply satu kategori | Dari profil lokasi |
| Heatmap penduduk | Sel WorldPop di dalam kotak pandang | Kueri kotak dengan indeks GiST |
| Heatmap tempat | Jumlah tempat per sel grid, maksimal 8.000 sel | Agregasi di database |
| Kompetitor | Titik pesaing langsung satu kategori | Hanya pada zoom dekat, maksimal 1.500 titik. Bila terpotong, peta menampilkan keterangan `places_capped` |

Daftar di samping peta selalu berasal dari jawaban yang sama dengan penanda peta, sehingga jumlahnya selaras (AC-034). Filter kota, kategori, archetype, kuadran, "hanya yang punya unit kosong" dan SPBU terpilih disimpan di URL.

Kinerja pada database development (median lima panggilan hangat): pandangan Jakarta zoom 12 0,9 ms • Jawa zoom 8 3,1 ms • Indonesia zoom 5 3 ms • heatmap penduduk 2,7 ms • heatmap tempat 97,4 ms • kompetitor jendela 3 km 8 ms • pembacaan satu SPBU 1 ms. Panggilan pertama setelah server menyala memuat katalog dan memakan sekitar 1,9 detik. Rincian ada di EVIDENCE.md.

## 10. Mesin spasial dan PostGIS

Instruksi M3 meminta PostGIS. **Status: Blocked.** PostGIS tidak terpasang pada cluster PostgreSQL lokal dan pemasangannya tidak dapat dilakukan pada sesi ini: pemasangan lewat Homebrew akan mengubah 120 paket milik pengguna sehingga perlu persetujuan eksplisit, unduhan biner alternatif ditolak oleh pengaman lingkungan, dan Docker tidak berjalan.

Perkembangan 22 Desember 2026: pengguna memutuskan memindahkan database development ke Supabase cloud, tempat PostGIS cukup diaktifkan (DEC-391). Sampai pemindahan selesai dan TD-50 dikerjakan, status di atas dan mesin pengganti di bawah tetap berlaku.

Sementara itu dipakai mesin pengganti (DEC-372):

| Kebutuhan | PostGIS | Yang dipakai sekarang |
|---|---|---|
| Penyimpanan titik | `geography(Point, 4326)` | Kolom `latitude`, `longitude` |
| Indeks spasial | GiST pada geography | GiST bawaan pada ekspresi `point(longitude, latitude)` dan `box(...)` |
| Saringan kotak | `ST_DWithin`, `&&` | Operator `<@` dan `&&` pada `point` dan `box` |
| Jarak tepat | `ST_Distance` (spheroid) | Vincenty WGS84 di TypeScript |
| Irisan lingkaran dan sel | `ST_Intersection`, `ST_Area` | Rumus analitik di TypeScript |

Hasil numerik keduanya setara untuk kebutuhan M3 karena jarak dihitung pada ellipsoid yang sama. Yang belum tersedia tanpa PostGIS: poligon batas administrasi, isochrone, dan kueri jarak langsung di SQL. Migrasi ke PostGIS dicatat di TECHNICAL_DEBT.md: tambah kolom `geography`, isi dari lon/lat, pindahkan saringan ke `ST_DWithin`, lalu bandingkan hasilnya dengan uji matematika yang sama.

## 11. Parameter

Semua parameter berversi di tabel `analysis_parameter`. Menerbitkan versi baru tidak mengubah versi lama. Versi baru wajib punya alasan (minimal 10 karakter) dan label yang dipilih Manager: `demo` atau `approved`. Seluruh versi yang aktif di database development berlabel **demo**.

| Kunci | Parameter | Nilai demo | Asal nilai |
|---|---|---|---|
| geo | `minConfidence` | 0,5 | Usulan kerja |
| geo | `analysisRadius` | 1.000 m | Usulan kerja |
| geo | `archetypeRadius` | 1.000 m | Usulan kerja |
| market | `minGroup` | 20 | Usulan kerja |
| archetype | `minPlaces`, `minShare`, `residentialPercentile`, `transitMinPlaces` | 5 • 0,35 • 50 • 3 | Usulan kerja |

Radius 500 m, 1 km, 3 km dan 5 km tetap di kode karena ditetapkan instruksi M3. Parameter skor (bobot permintaan, ambang, bobot matching, rubric, fee) ada di SCORING_METHODOLOGY.md.

## 12. Keterbatasan

1. **Penduduk bukan footfall.** WorldPop mengestimasi penduduk bermukim. Pekerja, pelintas dan pengunjung tidak terhitung.
2. **Tidak ada data mobilitas atau lalu lintas.** Lokasi transit tidak dinilai permintaannya dari penduduk. Archetype transit berasal dari teks nama dan alamat atau dari tempat transit di sekitarnya.
3. **Kelengkapan sumber tidak diukur.** Overture lebih lengkap di kota besar. Jumlah tempat yang rendah di daerah dapat berarti sumbernya tipis. Persentil dalam kelompok pembanding mengurangi bias ini tetapi tidak menghilangkannya.
4. **Resolusi penduduk sekitar 1 km.** Estimasi radius 500 m kasar dan diberi tanda.
5. **Taksonomi adalah pemetaan kerja.** Pemetaan kategori Overture ke 21 kelompok dan ke kategori usaha Brightspace belum disahkan pemilik produk. Lima kategori usaha tidak punya bukti supply.
6. **Brand pada sumber tidak lengkap.** Daftar brand pesaing bukan pangsa pasar.
7. **Extent berupa kotak.** Cakupan diuji terhadap kotak batas sumber, bukan terhadap garis pantai atau batas wilayah.
8. **36 SPBU nyata tidak dihitung** (33 tanpa koordinat, 3 berkoordinat tidak layak). Semua indikatornya "tidak diketahui".
9. **Parameter belum disahkan.** Ambang, radius analisis dan aturan archetype berlabel demo.
10. **PostGIS belum terpasang** (bagian 10).

## 13. Uji yang membuktikan

| Hal | Uji |
|---|---|
| Vincenty, pita jarak dengan batas 500 m, 20/65 → 45 | `tests/unit/m3-math.test.mjs` |
| Luas irisan lingkaran dan persegi, lensa dua lingkaran, porsi cakupan | `tests/unit/m3-math.test.mjs` |
| Cakupan tidak diketahui tidak pernah menjadi nol, versi enrichment, penghitungan ulang profil | `tests/integration/06-geo.test.mjs` |
| Peta, daftar, lapisan, cluster, URL, layar 375 px | `tests/peramban/uji-m3.mjs` |

## Riwayat dokumen

| Tanggal | Perubahan |
|---|---|
| 2026-12-22 | Dibuat pada M3. |
