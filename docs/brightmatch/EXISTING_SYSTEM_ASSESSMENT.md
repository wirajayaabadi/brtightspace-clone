# Existing System Assessment • brightspace-v2

Milestone M0 • 22 Desember 2026 • Bukti: RUN-20261222-01 dan RUN-20261222-02 di [EVIDENCE.md](EVIDENCE.md)

Dokumen ini menjelaskan arsitektur `brightspace-v2` sebagaimana adanya, lalu menilai kecocokannya dengan Technical Blueprint (Paket 3). Fitur dibahas di [FEATURE_INVENTORY.md](FEATURE_INVENTORY.md) dan data di [DATA_ASSESSMENT.md](DATA_ASSESSMENT.md). Tidak ada source, data atau database yang diubah selama assessment.

## 1. Ringkasan

- Aplikasi adalah satu proyek Next.js yang kecil dan rapi: 64 berkas di `src`, sekitar 4.300 baris, 13 route.
- Kualitas baseline baik: type check bersih, 10 unit test lulus, build produksi berhasil tanpa peringatan, 75 pemeriksaan browser lulus.
- Lapisan tampilan dan marketplace layak dipertahankan. Lapisan penyimpanan, akun dan otorisasi harus diganti karena berbasis berkas JSON tanpa transaksi.
- Technical Blueprint cocok dengan repository pada arah besarnya. Enam penyesuaian diperlukan, dirinci di bagian 9.

## 2. Repository dan tooling

| Aspek | Temuan |
|---|---|
| Version control | Tidak ada. Folder bukan repository git, jadi tidak ada working tree, riwayat atau diff. |
| Package manager | npm 11.4.2 dengan `package-lock.json` (lockfileVersion 3, 116 paket). Tidak ada lockfile yarn, pnpm atau bun. |
| Runtime | Node 24.4.1. Tidak ada `.nvmrc` atau kolom `engines`. Unit test bergantung pada type stripping bawaan Node. |
| Dependency | Semua terpasang dan cocok dengan lockfile (`npm ls` tanpa galat). Enam dependency runtime, tujuh dev dependency. |
| Lint dan format | Tidak ada ESLint atau Prettier. |
| CI | Tidak ada. |
| Instruksi agen | `AGENTS.md` mewajibkan membaca panduan di `node_modules/next/dist/docs/` sebelum menulis kode Next.js. |
| Berkas di luar source | `Archive.zip` (18 MB) di akar proyek memuat salinan proyek termasuk akun, sesi dan berkas password replika. |

### Dependency terpasang

| Paket | Versi | Guna |
|---|---|---|
| next | 16.5.3 | Framework. App Router, Turbopack, Cache Components, Partial Prefetching. |
| react, react-dom | 19.3.1 | UI. |
| leaflet | 1.9.4 | Peta. Tile dari server publik OpenStreetMap. |
| bootstrap-icons | 1.11.3 | Ikon. |
| server-only | 0.0.1 | Menjaga modul server tidak ikut bundle klien. |
| tailwindcss, @tailwindcss/turbopack | 4.3.3 | Gaya. Token tema di `src/app/globals.css`. |
| typescript | 5.9.3 | Mode `strict`. Alias `@/*` ke `src/*`. |
| @types/node | 20.19.43 | Tertinggal dari runtime Node 24. |

## 3. Struktur direktori

| Lokasi | Fungsi |
|---|---|
| `src/app/layout.tsx` | Layout akar: html, body, skip link, modal login, pita "Replika prototipe". |
| `src/app/(situs)/` | Grup route dengan navbar dan footer: beranda, `explore`, `list`, `detail`, `mitra`, `about`, `dashboard`. |
| `src/app/map/lahan/` | Peta jelajah layar penuh dan route data `items`. Sengaja di luar grup `(situs)`. |
| `src/app/foto/[sha]/` | Route handler penyaji foto. |
| `src/app/aksi-akun.ts`, `aksi-kontak.ts` | Server Actions. |
| `src/proxy.ts` | Proxy (pengganti middleware di Next 16) untuk `/dashboard`. |
| `src/components/` | 28 komponen. 14 di antaranya Client Component. |
| `src/lib/` | 12 berkas: akses data, akun, sesi, format, gaya, Best Use, peta. |
| `scripts/` | `siapkan_data.py` membangun `data/*.json` dari folder induk. `buat_akun_uji.mjs` membuat akun uji. |
| `tests/` | Dua berkas unit test dan harness browser `tests/peramban/`. |
| `data/` | Data JSON, akun, sesi, dan dua berkas password. Dikecualikan dari git oleh `.gitignore`. |
| `public/assets/` | 96 aset statis: logo, ikon kategori, gambar kota dan mitra. |
| `docs/brightmatch/` | Dokumentasi BrightMatch. |

## 4. Konfigurasi build

`next.config.ts` mengaktifkan `cacheComponents` dan `partialPrefetching`, memasang loader Tailwind untuk Turbopack, dan menambah header `X-Robots-Tag: noindex, nofollow` pada semua path. Tidak ada konfigurasi gambar, redirect, atau i18n.

Hasil build: 12 route Partial Prerender, 2 route dinamis (`/foto/[sha]`, `/map/lahan/items`), satu Proxy. Akibat Cache Components, semua pembacaan cookie dan `searchParams` berada di dalam `<Suspense>` dan `akunSaatIni()` memanggil `io()` setelah `cookies()`. Aturan ini wajib diikuti kode baru.

## 5. Routing dan batas komponen

| Route | Jenis | Membaca |
|---|---|---|
| `/`, `/explore`, `/mitra`, `/about` | Halaman, Partial Prerender | Data JSON, sesi (navbar) |
| `/list/lahan`, `/list/spbu` | Halaman dengan filter lewat query string | Data JSON |
| `/detail/spbu`, `/detail/lahan` | Halaman detail lewat `?id=` | Data JSON, sesi, Best Use |
| `/map/lahan` | Halaman peta layar penuh | Data JSON |
| `/map/lahan/items` | Route Handler GET, JSON | Data JSON |
| `/foto/[sha]` | Route Handler GET, gambar WebP | Folder gambar di luar repository |
| `/dashboard` | Halaman, wajib login | Sesi, akun |
| `/dashboard/admin` | Halaman, wajib role admin | Akun |

- Server Components: semua halaman, layout, dan 14 komponen. Lima modul bertanda `server-only`: `data.ts`, `akun.ts`, `sesi.ts`, `peta.ts`, `bestuse.ts`.
- Client Components (14): `ModalLogin`, `KelolaAkun`, `FormKontak`, `PetaJelajah`, `Peta`, `Galeri`, `TabBestUse`, `Saring`, `Korsel`, `Bagikan`, `MenuTurun`, `MenuDasbor`, `NavbarMenu`, `KelompokTautan`.
- Server Actions (6): `masuk`, `keluar`, `tambahAkun`, `gantiSandiAkun`, `ubahAktifAkun`, `kirimKontak`.
- Route Handlers (2): `GET /map/lahan/items`, `GET /foto/[sha]`. Tidak ada route `/api`.
- Proxy: `src/proxy.ts`, matcher `/dashboard/:path*`. Hanya memeriksa keberadaan cookie sesi lalu mengalihkan ke `/?masuk=1`.

## 6. Authentication, session dan authorization

| Aspek | Implementasi | Penilaian |
|---|---|---|
| Identitas | Email dan password. Akun hanya dibuat admin atau skrip. Password dibuat sistem. | Tidak ada registrasi, verifikasi email, invitation atau reset mandiri. |
| Penyimpanan password | scrypt dengan garam per akun, perbandingan waktu tetap. | Baik. Dapat dipertahankan. |
| Role | `admin`, `tenant`, `spbu`. Satu role per akun. Akun `spbu` membawa `spbuId`. | Harus menjadi lima role. `spbuId` bukan bukti kewenangan. |
| Sesi | Token acak 32 byte. Yang tersimpan hanya digest SHA-256 dan waktu kedaluwarsa (12 jam). Cookie HttpOnly, SameSite=Lax, Secure di produksi. | Rancangannya baik. Penyimpanannya berkas JSON yang ditulis ulang utuh tanpa kunci. |
| Pencabutan sesi | Saat logout, penonaktifan akun dan penggantian password. | Baik. Belum ada rotasi saat login. |
| Rate limit login | Lima kali gagal per lima menit per email, di memori proses. | Hilang saat restart. |
| Otorisasi | `wajibMasuk`, `wajibPeran`, `wajibAdmin` dipanggil di layout, halaman dan setiap Server Action. | Pola benar dan di server. Belum ada pemeriksaan per objek, organisasi atau mandat. |
| CSRF | Mengandalkan pemeriksaan origin bawaan Server Actions. | Cukup untuk aksi form. Belum cukup untuk API v1 yang meminta token eksplisit. |
| Audit | Tidak ada. | Wajib ada sejak M1 (NFR-05). |

## 7. Data access, file dan gambar

- **Data**: `src/lib/data.ts` membaca enam berkas JSON saat pertama dipanggil, membangun tiga indeks `Map`, dan menyimpannya di `globalThis`. Pencarian dan filter berjalan linear di memori. Tidak ada penulisan ke data marketplace.
- **Asal data**: `scripts/siapkan_data.py` membangun berkas dari `../out/data.json` dan `../out/gambar/manifest.csv`. Keduanya berada di luar repository.
- **Gambar**: foto SPBU, foto lahan dan logo outlet dirujuk dengan hash SHA-256. Route `/foto/[sha]` membaca dari `GAMBAR_DIR` (bawaan `../out/gambar`, 93.182 berkas, 7,4 GB). Bila berkas tidak ada, route menjawab gambar pengganti dengan status 200.
- **File storage**: tidak ada unggahan, tidak ada penyimpanan dokumen.

## 8. Pengujian dan environment

| Lapisan | Yang ada | Hasil baseline |
|---|---|---|
| Type check | `npm run typecheck` (`next typegen` lalu `tsc --noEmit`) | Lulus, exit 0 |
| Unit | `node --test`, 2 berkas, 10 test (hash password, klasifikasi jenis usaha) | 10 lulus |
| Build | `next build` | Berhasil, 0 peringatan |
| E2E | Harness sendiri di atas Chrome DevTools Protocol, 75 pemeriksaan | 75 lulus, tanpa error konsol |
| Integration, contract, security, performance | Tidak ada | — |

Environment variable yang dibaca kode: `NODE_ENV` (flag Secure cookie), `GAMBAR_DIR` (folder gambar), `ASAL` (alamat target uji browser). Tidak ada berkas `.env` dan belum ada secret.

### Masalah yang ditemukan saat baseline

| Jenis | Temuan | Tindak lanjut |
|---|---|---|
| Environment | Harness browser gagal dengan "Chrome tidak siap" karena proses Chrome headless dari eksekusi sebelumnya masih memegang port 9335. Setelah proses sisa dihentikan, suite lulus. | TD-20 |
| Existing | Detail dengan `id` tidak dikenal menampilkan pesan "tidak ditemukan" tetapi menjawab HTTP 200. Alamat yang tidak cocok dengan route mana pun menjawab 404 dengan benar. | TD-21 |
| Existing | Suite browser menulis sesi ke `data/sesi.json` yang juga dipakai server pengembangan. | TD-09 |
| Existing | HTML beranda 525 KB. | TD-22 |
| Existing | Header `X-Powered-By: Next.js` masih dikirim. | TD-23 |

Tidak ada kegagalan test, error build atau error type yang perlu dicatat sebagai defect.

## 9. Kecocokan Technical Blueprint dengan repository

| Usulan Paket 3 | Kondisi repository | Penilaian |
|---|---|---|
| Satu aplikasi Next.js, modular monolith (DEC-312) | Sudah satu aplikasi. Belum ada batas modul; logika domain di `src/lib`. | Cocok. `src/modules` dapat ditambahkan tanpa memindahkan halaman. |
| Server Actions dan Route Handlers memanggil use case yang sama | Server Actions memanggil fungsi `src/lib` langsung. | Cocok. Panduan Next.js terpasang menganjurkan pola yang sama (Data Access Layer dan DTO). |
| PostgreSQL dengan PostGIS (DEC-313) | Tidak ada database. PostgreSQL 17.5 berjalan di komputer ini dengan `btree_gist`. PostGIS belum terpasang. | Perlu penyesuaian 1: mulai dengan PostgreSQL saja, PostGIS menyusul di M3. Exclusion constraint alokasi hanya butuh `btree_gist`. |
| Worker terpisah dengan lease | Tidak ada. | Perlu penyesuaian 2: tunda sampai ada job nyata (impor M2). M1 tidak membutuhkan worker. |
| Object storage privat | Gambar dibaca dari folder lokal di luar repository. | Perlu penyesuaian 3: untuk demo, folder privat lokal di balik pemeriksaan hak. Penyedia object storage diputuskan sebelum pilot. |
| API v1, 96 operasi, CSRF, Idempotency-Key, If-Match (DEC-317) | Tidak ada route `/api`. UI memakai Server Actions. | Perlu penyesuaian 4: API dibangun per slice bersama contract check, bukan sekaligus. UI tetap memakai Server Actions di atas use case yang sama. |
| Layanan autentikasi teruji | Autentikasi buatan sendiri dengan scrypt dan sesi database-style. | Perlu penyesuaian 5: pertahankan mekanisme yang ada dan pindahkan ke database. Mengganti dengan pustaka pihak ketiga dinilai saat registrasi dibangun, karena kompatibilitas dengan Next 16.5 dan Cache Components harus dibuktikan dulu. |
| Katalog terjemahan id dan en | Teks tertanam. URL tanpa segmen bahasa. | Perlu penyesuaian 6: panduan Next.js memakai segmen `[lang]`, yang akan mengubah semua URL existing. Usulan: locale dari cookie dan profil akun tanpa mengubah URL (DEC-335). |
| Adapter baca berbentuk kompatibel | `data.ts` mengembalikan tipe `Spbu`, `Lahan`, `Sekitar`. | Cocok. Tipe ini menjadi kontrak adapter. |
| `bestuse.ts` sebagai benchmark legacy | Ada, parameter 300, 100 dan 50 km sesuai deskripsi Paket 3. | Cocok. |
| `aksi-kontak.ts` dihubungkan ke thread | Hanya validasi. | Cocok, dikerjakan di M4. |
| Hitungan migrasi Paket 3 bagian 19 | 6.627 SPBU, 33.990 baris, 33.986 ID unik, 4 baris kembar: sama. | Cocok. |

Kesimpulan: rancangan Paket 3 dapat diikuti. Keenam penyesuaian di atas mengubah urutan dan cara memulai, bukan arah. Tidak satu pun mengubah keputusan bisnis.

## 10. Klasifikasi komponen

| Komponen | Klasifikasi | Alasan |
|---|---|---|
| Layout, navbar, footer, tema Tailwind, komponen kartu dan daftar | Reuse | Identitas visual Brightspace dipertahankan. |
| Halaman marketplace (beranda, daftar, detail, mitra, about) | Reuse, lalu Extend | Tampilan tetap. Sumber data pindah ke adapter. Label status dan tarif ditambah di M2. |
| `PetaJelajah.tsx`, `peta.ts` | Refactor, lalu Extend | Logika peta imperatif dalam satu komponen 499 baris. Perlu dipisah sebelum pilih-banyak dan layer (M3). |
| `Peta.tsx`, `Galeri.tsx`, `Korsel.tsx`, `Bagikan.tsx` | Reuse | Tidak bergantung pada perubahan domain. |
| `data.ts` | Replace di balik adapter | Bentuk keluaran dipertahankan, isi diganti query database (M2). |
| `akun.ts` (penyimpanan akun dan sesi) | Replace | Berkas JSON tanpa transaksi. Fungsi dan UX dipertahankan (M1). |
| `sandi.ts` (hash scrypt, normalisasi email) | Reuse | Sudah teruji unit. |
| `sesi.ts`, `proxy.ts` (guard) | Extend | Pola dipertahankan. Ditambah resolusi organisasi, mandat dan onboarding. |
| `ModalLogin.tsx`, `aksi-akun.ts` | Extend | Ditambah registrasi, aktivasi, reset, return path. |
| `KelolaAkun.tsx`, `/dashboard/admin` | Extend | Ditambah invitation, lima role, tanpa hak bisnis. |
| `/dashboard` dan `MenuDasbor.tsx` | Extend | Menjadi shell workspace per role. |
| `bestuse.ts`, `jenis-usaha.ts`, `BestUse.tsx`, `TabBestUse.tsx` | Reuse sebagai legacy, lalu Extend | Benchmark legacy berlabel. Demand–supply matrix baru di M3. |
| `FormKontak.tsx`, `aksi-kontak.ts` | Extend | Dihubungkan ke inbox (M4). |
| `scripts/siapkan_data.py` | Reuse | Tetap menjadi pembangun potret. Impor ke database memakai keluarannya. |
| `scripts/buat_akun_uji.mjs` | Replace | Diganti seed fixture lima role. |
| Harness `tests/peramban/` | Refactor, lalu Extend | Sesi per aktor, reset fixture, pembersihan proses Chrome. |
| Organisasi, mandat, inventory berlapis, brief, matching, AHP, opportunity, simulasi, proposal, inbox, bidding, kontrak, BI, API v1, audit, i18n | New Development | Belum ada. |
| Open bidding, akun tim corporate, model prediktif, travel-time, penagihan otomatis, integrasi produksi | Deferred | Di luar MVP menurut Paket 1 bagian 07. |

## 11. Risiko breaking change

| Perubahan | Yang bisa rusak | Pengaman |
|---|---|---|
| Akun dan sesi pindah ke database | Login, logout, guard dashboard, kelola akun. | 13 pemeriksaan browser pada login, dashboard dan kelola akun dijalankan sebelum dan sesudah. |
| Role `spbu` menjadi `dealer`, ditambah `manager` dan `officer` | `wajibPeran`, menu dashboard, pratinjau Best Use, skrip akun uji, test yang menyebut role. | Pemetaan DEC-328. Test diperbarui bersama perubahan, tidak dilonggarkan. |
| Sumber data pindah ke adapter database | Semua halaman marketplace, peta, Best Use. | Adapter mengembalikan tipe yang sama. 40 pemeriksaan browser marketplace dan peta sebagai regresi. |
| Katalog terjemahan | Teks yang dicari test, lebar layout pada 375 px. | Pemeriksaan lebar ponsel sudah ada. Test memakai selector, bukan teks, bila memungkinkan. |
| Cache Components | Halaman menjadi dinamis tanpa sengaja atau build gagal karena pembacaan cookie di luar Suspense. | Build produksi dijalankan pada setiap regresi. |
| Penggantian nama berkas Indonesia ke English | Impor rusak, riwayat sulit dibaca. | Tidak ada penggantian massal (DEC-327). |

## Riwayat dokumen

| Tanggal | Perubahan |
|---|---|
| 2026-12-22 | Dibuat pada M0. |
