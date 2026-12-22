# Brightspace v2 (replika)

Replika situs Pertamina Brightspace untuk prototipe ALP, dibuat dengan Next.js 16 (App Router) dan Tailwind CSS 4.
Proyek ini berisi situs dasarnya: halaman publik, peta jelajah lahan, Best Use Recommendation (setelah login),
login replika, dan dashboard kosong per peran.
Fitur BrightMatch belum ada; proyek ini fondasi untuk membangunnya dari awal.

> Ini bukan situs resmi. Logo, tampilan, dan data adalah milik Pertamina Patra Niaga. Pakai hanya secara
> lokal untuk prototipe, dan jangan dipasang di alamat publik tanpa izin. Pita "Replika prototipe" dan
> header `noindex` sengaja dipasang di setiap halaman.

## Menjalankan

Butuh Node 20.9 ke atas dan Python 3.

```bash
npm install
npm run data        # sekali saja: membangun data/*.json dari ../out/data.json dan ../out/gambar
npm run dev         # http://localhost:3220
```

| Perintah | Guna |
| --- | --- |
| `npm run dev` | server pengembangan di port 3220 |
| `npm run build`, `npm start` | build produksi dan menjalankannya di port 3220 |
| `npm run typecheck` | `next typegen` lalu `tsc --noEmit` |
| `npm test` | uji unit (`tests/*.test.mjs`) |
| `npm run uji-peramban` | uji interaksi di Chrome headless; butuh server berjalan dan akun uji |
| `npm run data` | membangun ulang `data/*.json` dari hasil scrape di `../out` |
| `npm run akun-uji` | membuat 21 akun uji (1 admin, 10 tenant, 10 pengelola SPBU) |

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

## Login dan peran

Login memakai email dan password akun replika, bukan akun Pertamina. Password selalu dibuat sistem, jadi tidak
ada yang perlu mengetik kata sandi miliknya sendiri di situs yang tampilannya mirip Brightspace.

- Peran: `admin`, `tenant`, `spbu` (pengelola SPBU, terikat pada satu SPBU).
- Saat pertama dijalankan, akun `admin@brightspace.test` dibuat sendiri dan password-nya ditulis ke `data/akun-awal.txt`.
- `npm run akun-uji` menulis password akun uji ke `data/akun-uji.txt`.
- Admin menambah akun, mengganti password, dan menonaktifkan akun di `/dashboard/admin`. Password baru tampil sekali saja.
- Akun, sesi, dan kedua berkas password ada di `data/` dan tidak ikut git.

## Susunan kode

Nama berkas, variabel, dan komentar memakai bahasa Indonesia.

```text
src/app/            layout akar, aksi server (aksi-akun.ts), rute foto
src/app/(situs)/    halaman dengan navbar dan footer (beranda, daftar, detail, dashboard, ...)
src/app/map/lahan/  peta jelajah layar penuh dan rute datanya (di luar grup (situs))
src/components/     komponen tampilan; yang interaktif bertanda "use client"
src/lib/data.ts     memuat data/*.json dan pencarian/saringan
src/lib/peta.ts     data peta jelajah; peta-bersama.ts berisi tipe dan tetapan yang dipakai peramban juga
src/lib/jenis-usaha.ts  aturan jenis usaha dan hitungan gap (murni, diuji `npm test`); bestuse.ts memakainya per SPBU
src/lib/akun.ts     akun, password, sesi (berkas JSON di data/)
src/lib/sesi.ts     akunSaatIni, wajibMasuk, wajibPeran, wajibAdmin
src/lib/gaya.ts     varian kelas Tailwind (tombol, kartu, lencana)
src/app/globals.css tema Tailwind: warna, breakpoint, utilitas wadah/tombol/isian
src/proxy.ts        mengalihkan /dashboard ke /?masuk=1 bila belum ada kuki sesi
scripts/            siapkan_data.py, buat_akun_uji.mjs
```

## Catatan Next.js 16

Proyek memakai Cache Components dan Partial Prefetching (`next.config.ts`). Sebelum menulis kode Next, baca
panduan di `node_modules/next/dist/docs/` seperti diminta `AGENTS.md`. Pola yang dipakai di sini:

- Yang membaca `searchParams`, `params`, atau kuki harus berada di dalam `<Suspense>`. Komponen halaman tetap
  sinkron dan meneruskan janji `searchParams` ke komponen anak yang asinkron.
- Sesi dibaca lewat `akunSaatIni()`; fungsi itu memanggil `await io()` sesudah `cookies()` supaya pemeriksaan
  jam dan berkas sesi tidak ikut prarender.
- `notFound()` dari halaman situs memakai `src/app/(situs)/not-found.tsx`; alamat yang tidak cocok dengan rute mana pun
  memakai `src/app/not-found.tsx`, yang memasang kerangka situs sendiri.
- Setiap halaman baru di bawah `/dashboard` diawali `wajibMasuk()` atau `wajibPeran()` dan butuh `loading.tsx`
  sendiri di foldernya, supaya pindah antarhalaman dashboard langsung terasa.
- Setiap aksi server memeriksa sesi dan peran sendiri; jangan mengandalkan `proxy.ts` atau layout saja.
- Formulir saring memakai `next/form` dan diberi `key` dari isi alamat, sehingga "Reset" benar-benar mengosongkan isian.

## Menambah fitur

Fitur per peran ditambahkan sebagai halaman di bawah `src/app/(situs)/dashboard/`, lalu didaftarkan di
`src/components/MenuDasbor.tsx`. Menu situs ada di `src/components/NavbarMenu.tsx`.
