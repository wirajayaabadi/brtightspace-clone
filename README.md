# Brightspace v2 (replika)

Replika situs Pertamina Brightspace untuk prototipe ALP, dibuat dengan Next.js 16 (App Router) dan Tailwind CSS 4.
Proyek ini berisi situs dasarnya (halaman publik, peta jelajah lahan, Best Use Recommendation) dan fondasi platform
BrightMatch hasil milestone M1: akun dan sesi di PostgreSQL, lima peran, organisasi dan PIC, klaim dan mandat SPBU,
onboarding, workspace per peran, dua bahasa, serta API v1 untuk operasi akun dan organisasi.
Fitur matching, penawaran dan simulasi belum ada. Rencana dan status per milestone ada di `docs/brightmatch/`.

> Ini bukan situs resmi. Logo, tampilan, dan data adalah milik Pertamina Patra Niaga. Pakai hanya secara
> lokal untuk prototipe, dan jangan dipasang di alamat publik tanpa izin. Pita "Replika prototipe" dan
> header `noindex` sengaja dipasang di setiap halaman.

## Menjalankan

Butuh Node 24 ke atas, Python 3, dan PostgreSQL 17 (hanya programnya; klaster dibuat proyek ini sendiri).

```bash
npm install
npm run data        # sekali saja: membangun data/*.json dari ../out/data.json dan ../out/gambar
npm run db:init     # sekali saja: klaster PostgreSQL lokal di var/pg dan .env.local
npm run db:migrate && npm run db:seed
npm run dev         # http://localhost:3220
```

| Perintah | Guna |
| --- | --- |
| `npm run dev` | server pengembangan di port 3220 |
| `npm run build`, `npm start` | build produksi dan menjalankannya di port 3220 |
| `npm run typecheck` | `next typegen` lalu `tsc --noEmit` |
| `npm test` | uji unit (`tests/*.test.mjs`, `tests/unit`) |
| `npm run test:integration` | uji integrasi use case pada database uji |
| `npm run test:api` | uji kontrak `/api/v1` pada instans uji (port 3223) |
| `npm run uji-peramban` | uji kontrak API lalu uji interaksi di Chrome headless, pada instans uji sendiri |
| `npm run db:*` | klaster, migrasi dan data awal; lihat `db/README.md` |
| `npm run data` | membangun ulang `data/*.json` dari hasil scrape di `../out` |

Konfigurasi dibaca dari variabel lingkungan dan diperiksa saat dipakai (`src/shared/config.ts`); contohnya di `.env.example`.
Uji integrasi, API dan peramban mengosongkan database `brightspace_test` sendiri dan tidak menyentuh server dev.

Data berasal dari hasil scrape di `../out` (6.627 SPBU, 33.990 lahan, per 14 November 2026). Foto disajikan
dari `../out/gambar/berkas` lewat `/foto/[sha]`; letaknya bisa diganti dengan variabel lingkungan `GAMBAR_DIR`.
Replika tidak pernah menghubungi server Brightspace.

## Halaman

| Alamat | Isi |
| --- | --- |
| `/` | beranda: hero, cari kota atau kode, rekomendasi lahan, kota, mitra tenant |
| `/explore` | halaman Jelajahi Lokasi |
| `/list/lahan`, `/list/spbu` | daftar dengan saringan, urutan, dan paginasi |
| `/map/lahan?Lat=…&Long=…&Radius=…&Zoom=…` | peta jelajah lahan, layar penuh; dibuka dari tombol "Explor di Peta" di daftar lahan |
| `/map/lahan/items` | data peta (JSON) untuk letak dan saringan yang sama |
| `/detail/spbu?id=…`, `/detail/lahan?id=…&lahanId=…` | rincian SPBU dan lahan |
| `/mitra`, `/about` | daftar tenant dan tentang |
| `/dashboard` | ringkasan akun yang sedang masuk |
| `/dashboard/admin` | kelola akun, hanya admin |

Nama parameter alamat mengikuti situs asli (`NoSPBU`, `IdKota`, `MinLuas`, `MaxHarga`, `TypePeriod`, `Page`, dan seterusnya).

## Peta jelajah

Meniru `/map/lahan` di situs asli: daftar lahan di kiri, peta di kanan, satu penanda per SPBU dengan rentang harga
(hijau bila masih ada lahan tersedia), jendela "Daftar Lahan" saat penanda diklik, dan saringan yang sama dengan daftar lahan.

- Tanpa pencarian, peta memuat SPBU dalam radius dari pusat peta dan memuat ulang saat digeser. Radius mengikuti zoom
  (zoom 15 = 2.900 m, zoom 13 = 12 km; tabelnya di `src/lib/peta-bersama.ts`). Di bawah zoom 11 peta meminta diperbesar.
- Dengan nama/kode atau wilayah, semua yang cocok ditampilkan dan peta dipaskan ke hasilnya.
- Satu muatan paling banyak 150 SPBU, yang terdekat lebih dulu. Di bawah zoom 15, SPBU yang berdekatan digabung menjadi gugus.
- Beda dari situs asli: peta dasar OpenStreetMap lewat Leaflet (bukan Google Maps), dan "Lihat POI sekitar" untuk tenant
  tidak ada karena data area sekitar hasil salin tidak punya koordinat.

## Setelah login

Tiga hal berubah setelah login, mengikuti Brightspace asli (dilihat 21 Desember 2026 dengan akun yang belum berstatus tenant):

- **Navbar**: tombol Login berganti sapaan "Selamat Datang, nama" dengan menu akun. Di situs asli isinya Profile, Lupa
  Password, Logout; di replika Dashboard dan Logout.
- **Kontak SPBU**: formulir menjadi aktif, nama dan email diisi dari akun, ada pilihan Lahan SPBU (hanya di halaman SPBU) dan
  Kategori (11 kategori Pertamina). Replika hanya memeriksa isian; tidak ada pesan yang dikirim atau disimpan. Tombol
  Handphone dan Whatsapp dimatikan karena nomor SPBU tidak ada di data replika.
- **Best Use Recommendation**: kartu di halaman detail SPBU (tidak ada di halaman lahan), di antara Area Sekitar dan List Lahan.

### Best Use Recommendation

- Akun yang belum menjadi tenant (peran `spbu`) mendapat pratinjau seperti di situs asli: tiga baris per tab, diambil acak
  dari sepuluh baris teratas dan diacak lagi setiap tab dibuka, dengan tombol "Become Tenant to See More".
- Peran `tenant` dan `admin` melihat semua baris. Tampilan tenant di situs asli belum pernah terlihat, jadi ini rancangan replika.
- Angkanya hitungan replika, bukan angka Pertamina. Jenis usaha tiap ruang tersewa ditebak dari nama outlet
  (`src/lib/jenis-usaha.ts`, 17 jenis; sekitar 94% ruang tersewa dikenali). Nama kategori mengikuti daftar Pertamina;
  sub-kategori memakai nama asli sejauh pernah terlihat, sisanya penamaan replika.
- "Sekitar" = SPBU terdekat sampai terkumpul 300 ruang tersewa (paling jauh 50 km). Expected = jumlah ruang itu × bagian
  jenis usaha tersebut di seluruh Indonesia. Gap % = Actual / Expected − 1. Positif masuk Red Ocean, negatif Blue Ocean.
- Baris dengan angka terlalu kecil dibuang (Actual di bawah 3 untuk Red Ocean, Expected di bawah 3 untuk Blue Ocean).

Belum ada di replika: panel analitik untuk tenant di situs asli (tabel Best Use lengkap dengan pencarian, POI di peta,
trafik, demografi, dan info area). Keberadaannya terbaca dari skrip halaman, tetapi tampilannya belum pernah terlihat.

## Akun, peran dan workspace

Login memakai email dan password akun replika, bukan akun Pertamina. Peringatan itu tampil di formulir login dan
di setiap formulir yang meminta password baru.

- Peran (satu akun satu peran): `manager` (NFR Manager), `officer` (NFR Officer), `tenant` (Corporate Tenant),
  `dealer` (Dealer Owner), `admin` (Technical Administrator).
- Corporate Tenant dan Dealer Owner mendaftar sendiri di `/register`, memverifikasi email, lalu melengkapi profil
  dasar di `/onboarding`. Akun internal Pertamina dibuat lewat undangan dari Technical Administrator.
- Email tidak pernah dikirim keluar. Tautan verifikasi, undangan dan reset ditulis ke kotak surat sandbox di
  `/dev/mailbox`; halaman itu tidak ada pada build produksi.
- Akun sintetis untuk demo dibuat `npm run db:seed`; password acaknya ada di `var/akun-sintetis.txt` (tidak ikut git).
- Hak akses diputuskan satu fungsi (`src/modules/platform/domain/policy.ts`) dari peran, organisasi, status PIC dan
  mandat. Technical Administrator tidak memiliki hak keputusan bisnis.
- Workspace (`/dashboard`) memakai kerangka yang sama untuk semua peran; menunya mengikuti peran dan hanya memuat
  halaman yang sudah berfungsi.

## Data komersial (M2)

Marketplace membaca database, bukan berkas JSON. Berkas di `data/` adalah sumber impor dan tidak diubah.

```bash
npm run db:import -- snapshot                  # potret data/*.json sebagai sumber utama
npm run db:import -- reference --dir <folder>  # sumber acuan: hanya kolom pengenal yang dibaca
npm run db:import -- status                    # daftar batch
npm run db:expiries                            # menutup komitmen yang masanya lewat
```

- Mengimpor versi yang sama dua kali tidak mengubah apa pun. Setiap baris sumber berakhir dengan satu hasil
  (`linked`, `duplicate`, `quarantined`, `matched`, `unmatched`). `npm run db:reset` menjalankan impor potret.
- Kode lahan yang berulang tidak pernah menggabungkan unit. Unitnya ditahan dan masuk antrean di `/dashboard/data`.
- Nilai kosong tetap kosong dan ditampilkan "Belum tersedia". Nilai 0 dari sumber diperlakukan sebagai tidak diisi.
- Fixture `S1` sampai `S3` (nomor 9900001 sampai 9900003) berlabel "Data simulasi" dan tampil di marketplace.
- Workspace: `/dashboard/assets`, `/dashboard/stations/{id}`, `/dashboard/units/{id}` (NFR dan dealer bermandat),
  `/dashboard/data` (kualitas data, laporan migrasi, isu), `/dashboard/partners` (NFR), `/dashboard/brands` dan
  `/dashboard/shortlist` (tenant).
- Dokumen: `docs/brightmatch/milestones/M2.md`, `API_M2.md`, `RELEASE_0_REVIEW.md`.

## Commercial intelligence (M3)

```bash
npm run db:configure                           # parameter, bobot dan rubrik demo; enrichment SPBU simulasi
npm run geo:stations                           # var/geo/stations.csv untuk scripts/geo/prepare-places.py
npm run geo:enrich -- build --places <csv> --population <tif> --label "<label>" --activate
npm run matching:evaluate                      # evaluasi terjadwal semua brief terkonfirmasi
npm run perf:m3                                # pengukuran kinerja pada database dev
```

- Sumber lingkungan dibaca dari berkas lokal di luar repository (Overture Maps places, WorldPop). Tidak ada yang
  diunduh. Sumber yang tidak diberikan membuat indikatornya "tidak diketahui", bukan nol.
- PostGIS belum terpasang. Analisis spasial memakai indeks GiST bawaan PostgreSQL dan geodesi WGS84 di aplikasi.
- Database development berada di Supabase cloud sejak 22 Desember 2026 (DEC-391); PostGIS aktif di sana tetapi belum dipakai kueri. Langkah dan aturan
  pengamannya ada di `db/README.md` bagian Database cloud (`npm run db:cloud check|prepare|copy|verify|switch`).
  Database uji tetap lokal.
- Semua bobot, ambang, rubrik dan fee berlabel demo sampai NFR Manager menerbitkan versi approved di
  `/dashboard/analysis`. Penduduk adalah penduduk bermukim, bukan jumlah pengunjung.
- Workspace: `/dashboard/geo` (peta, analisis lokasi, Best Use), `/dashboard/matching`, `/dashboard/plans`
  (tenant dan NFR), `/dashboard/portfolio` dan `/dashboard/analysis` (NFR). Benchmark Blue Ocean dan Red Ocean
  lama tetap di halamannya sendiri.
- Dokumen: `docs/brightmatch/milestones/M3.md`, `SCORING_METHODOLOGY.md`, `GEOSPATIAL_METHODOLOGY.md`, `API_M3.md`.

## Commercial pipeline dan financial feasibility (M4, Release 1)

- Workspace: `/dashboard/pipeline` (kandidat, daftar dan Kanban peluang), `/dashboard/finance` (simulasi finansial
  privat tenant dan metrik yang dibagikan), `/dashboard/proposals`, `/dashboard/inbox`.
- Hasil matching tidak menjadi peluang dengan sendirinya: seseorang mempromosikannya. NFR dan tenant masing-masing
  hanya membaca evaluasinya sendiri.
- Masukan finansial tenant privat. NFR membaca metrik yang diizinkan tenant per akun, sampai izin dicabut atau
  kedaluwarsa. Semua angka berlabel simulasi.
- Berkas privat (PDF proposal, lampiran pesan) disimpan di `var/files` (`FILE_STORAGE_DIR`) dan hanya dibaca lewat
  rute aplikasi yang memeriksa hak pada setiap unduhan. Dengan `FILE_STORAGE=r2` berkas itu disimpan di bucket R2
  privat (`R2_PRIVATE_BUCKET`, bukan bucket foto) dan tetap hanya dibaca lewat rute yang sama; lihat `.env.example`
  dan `db/README.md`. Database lokal selalu memakai folder.
- Uji demo dua belas langkah: `HANYA=m4 npm run uji-peramban` (sekitar 25 menit).
- Negosiasi, bidding, reservasi dan kontrak tersedia sejak M5 (bagian berikutnya).
- Dokumen: `docs/brightmatch/milestones/M4.md`, `FINANCIAL_METHODOLOGY.md`, `DEMO_GUIDE.md`, `RELEASE_1_REVIEW.md`,
  `API_M4.md`.

## Transaksi komersial (M5)

- Workspace: `/dashboard/bidding` dan `/dashboard/contracts`, serta bagian negosiasi, reservasi dan perbandingan
  penawaran pada halaman peluang.
- Negosiasi langsung dengan versi penawaran, bidding undangan dengan bid tertutup, reservasi pada ledger alokasi,
  kontrak dari templat sampai tanda tangan, aktivasi, renewal dan pengakhiran.
- Selected, Reserved dan Won tidak dapat diatur dengan tangan. Tenggat memakai jam server database.
- Pemeriksaan berkala (putaran, reservasi, kontrak, pengingat): `npm run db:expiries`. Belum ada penjadwal.
- Dokumen: `docs/brightmatch/milestones/M5.md`, `API_M5.md`, `ERD_M5.md`.

## Pemantauan, BI dan stabilisasi (M6, Release 2)

- Workspace: `/dashboard/outlets` (gerai, pembukaan, pengamatan, pemantauan kontrak, isu komersial, atribusi) dan
  `/dashboard/reports` (laporan portofolio, pipeline, kontribusi ekonomi, ukuran bisnis; hanya NFR). Halaman
  `/dashboard` menampilkan dashboard menurut peran.
- Kontrak aktif bukan gerai beroperasi: pembukaan dicatat orang. Omzet tenant opsional, hanya dari tenant, dan tidak
  pernah terlihat dealer.
- Empat jenis nilai ditampilkan berdampingan dan tidak dijumlahkan: estimasi, simulasi, kontrak, realisasi. Sewa adalah
  milik pemegang mandat; nilai milik Pertamina hanya yang haknya dicatat pada kontrak. Satu pembayaran yang dilaporkan
  dua entitas dihitung satu kali.
- Occupancy dibaca bersama penyebut, pengecualian dan tanggal acuan. Tidak ada tren historis dan tidak ada estimasi
  inkremen; layar menyebut alasannya.
- Daftar panjang 50 baris per halaman. Hanya teks yang dipakai komponen klien yang dikirim ke peramban
  (`src/shared/i18n/client.ts`).
- Kinerja: `scripts/perf/` (lihat `PERFORMANCE_REPORT.md` bagian 9). Latihan pemulihan:
  `scripts/db/recovery-rehearsal.mjs`. Tinjauan aksesibilitas dan responsif: `tests/peramban/tinjau-m6.mjs`.
- Uji lima flow ujung ke ujung: `npm run test:integration -- tests/integration/22-release2.test.mjs`.
- Dokumen: `docs/brightmatch/milestones/M6.md`, `RELEASE_2_REVIEW.md`, `TEST_REPORT.md`, `PERFORMANCE_REPORT.md`,
  `KNOWN_LIMITATIONS.md`, `USER_GUIDE.md`, `API_M6.md`, `ERD_M6.md`.

## Susunan kode

Kode baru BrightMatch memakai penamaan Inggris; kode replika yang sudah ada tetap berbahasa Indonesia.

```text
src/modules/platform/   modul platform (modular monolith)
src/modules/governance/ sumber data, impor, crosswalk, isu, riwayat perubahan
src/modules/inventory/  SPBU, area, sel, unit, tarif, okupansi, alokasi, katalog publik, shortlist
src/modules/partner/    mitra, brand, format usaha, brief kebutuhan
src/modules/intelligence/ enrichment lokasi, Best Use, matching, parameter analisis
src/modules/strategy/   penilaian mitra, Portfolio Optimization, rencana ekspansi
src/modules/pipeline/   peluang, simulasi, proposal, pesan, negosiasi, bidding, reservasi, kontrak, berkas privat
src/modules/monitoring/ gerai, pembukaan, pengamatan, isu, ekonomi, atribusi, laporan, dashboard per peran
  domain/               aturan murni: peran, policy, password, profil, navigasi
  application/          use case: auth, akun, organisasi, klaim dan mandat, transfer PIC, workspace
  index.ts              satu-satunya pintu masuk bagi src/app dan modul lain
src/shared/             konfigurasi, koneksi database dan transaksi, galat, validasi, audit, logger, i18n
src/app/(situs)/        halaman publik, registrasi, aktivasi, lupa password, onboarding
src/app/(workspace)/    workspace per peran di bawah /dashboard
src/app/api/v1/         Route Handler sesuai OpenAPI; memanggil use case yang sama dengan Server Action
src/app/actions/        Server Action (auth, onboarding, workspace)
src/app/map/lahan/      peta jelajah layar penuh dan rute datanya
src/components/         komponen tampilan; ui/ berisi komponen bersama, workspace/ kerangka dan formulir workspace
src/lib/                adaptor Next (auth.ts, i18n.ts, actions.ts, api.ts) dan pustaka marketplace (data.ts, peta.ts, ...)
src/proxy.ts            mengalihkan /dashboard dan /onboarding ke /?masuk=1 bila belum ada kuki sesi
db/migrations/          migrasi SQL bernomor; scripts/db/ berisi runner, seed dan pengelola klaster
tests/                  unit/, integration/, api/, peramban/
```

Modul di `src/modules` dan `src/shared` memakai impor relatif berakhiran `.ts` dan tidak bergantung pada Next,
supaya dapat dijalankan langsung oleh `node --test`.

## Catatan Next.js 16

Proyek memakai Cache Components dan Partial Prefetching (`next.config.ts`). Sebelum menulis kode Next, baca
panduan di `node_modules/next/dist/docs/` seperti diminta `AGENTS.md`. Pola yang dipakai di sini:

- Yang membaca `searchParams`, `params`, atau kuki harus berada di dalam `<Suspense>`. Komponen halaman tetap
  sinkron dan meneruskan janji `searchParams` ke komponen anak yang asinkron.
- Sesi dibaca lewat `getActor()` (`src/lib/auth.ts`); fungsi itu memanggil `await io()` sesudah `cookies()` supaya
  pembacaan database tidak ikut prarender. Hasilnya sengaja tidak di-cache antarpermintaan, sehingga sesi yang
  dicabut atau PIC yang berganti berlaku seketika.
- `notFound()` dari halaman situs memakai `src/app/(situs)/not-found.tsx`; alamat yang tidak cocok dengan rute mana pun
  memakai `src/app/not-found.tsx`, yang memasang kerangka situs sendiri.
- Setiap halaman baru di bawah `/dashboard` diawali `requireWorkspaceActor()` atau `requireRole()`;
  `loading.tsx` di folder dashboard menjadi tampilan tunggu saat berpindah halaman.
- Setiap aksi server dan Route Handler memeriksa sesi sendiri, dan use case memeriksa izinnya lewat policy;
  jangan mengandalkan `proxy.ts`, layout, atau tombol yang disembunyikan.
- Formulir saring memakai `next/form` dan diberi `key` dari isi alamat, sehingga "Reset" benar-benar mengosongkan isian.

## Menambah fitur

Halaman workspace ditambahkan di bawah `src/app/(workspace)/dashboard/` dan didaftarkan di
`src/modules/platform/domain/navigation.ts` (menu dan peran yang boleh membukanya; uji unit memeriksa keduanya
selaras). Teks antarmuka ditambahkan di `src/shared/i18n/id.ts` dan `en.ts`; uji unit gagal bila kuncinya berbeda.
Menu situs publik ada di `src/components/Navbar.tsx`.
