# Panduan demo Release 1 • BrightMatch

Terakhir diperbarui: 23 Desember 2026 • Berlaku untuk: M4 (Release 1) • Bukti uji: RUN-20261223-01

Panduan ini menuntun satu orang menjalankan alur demonstrasi Release 1 dari awal sampai akhir, dengan berpindah role lewat login manual. Seluruh data pada alur ini adalah data sintetis berlabel "simulasi". Tidak ada angka di sini yang berasal dari data Pertamina.

Alur ini adalah demonstrasi Release 1. Negosiasi, bidding, reservasi, kontrak dan laporan BI belum dibangun (M5 dan M6), jadi demo berhenti pada dibukanya percakapan komersial.

## 1. Persiapan

1. Jalankan aplikasi dari folder `brightspace-v2`:

   ```
   npm run db:migrate     # sekali, memasang tabel M4 pada database development
   npm run dev            # http://localhost:3220
   ```

2. Siapkan dua jendela peramban (satu biasa, satu privat) agar perpindahan role lebih cepat. Satu jendela pun cukup: keluar lalu masuk lagi.
3. Password akun sintetis ada di berkas lokal `var/akun-sintetis.txt`. Jangan menyalinnya ke dokumen, tangkapan layar atau obrolan.

| Peran pada demo | Email akun sintetis | Organisasi |
|---|---|---|
| NFR Officer | `officer.uji@brightspace.test` | NFR Pertamina (simulasi) |
| NFR Manager | `manager.uji@brightspace.test` | NFR Pertamina (simulasi) |
| Corporate Tenant (PIC) | `tenant01@brightspace.test` | PT Brand Uji Satu (simulasi) |
| Dealer Owner bermandat | `dealer01@brightspace.test` | Dealer Uji Satu (simulasi) |
| Dealer Owner tanpa mandat | `dealer02@brightspace.test` | Dealer Uji Dua (simulasi) |
| Technical Administrator | `admin.uji@brightspace.test` | — |

Catatan database development (DEC-406, sejak 23 Desember 2026): untuk uji coba mentor, organisasi `tenant01` dan `tenant02` bernama "Kopi Kenangan (simulasi uji coba)" dan "Tomoro Coffee (simulasi uji coba)", dan `dealer01` juga memegang mandat atas empat SPBU pilot. Brand Uji, SPBU Simulasi S1 dan unit FX-* tetap ada, jadi langkah di bawah tetap berlaku. Data ini dipasang dengan `npm run db:uji-coba`; database uji tidak memuatnya.

Data yang dipakai: merek Brand Uji dengan format Booth, SPBU Simulasi S1 (nomor 9900001) dan unit `FX-A` serta `FX-B`. `dealer01` memegang mandat atas SPBU Simulasi S1.

## 2. Alur dua belas langkah

Setiap langkah menyebut siapa yang masuk, halaman yang dibuka, tindakan, dan hasil yang seharusnya terlihat.

| No | Role | Halaman | Tindakan | Yang terlihat |
|---|---|---|---|---|
| 1 | Officer | Mitra (`/dashboard/partners`) | Cari "Brand Uji Satu", buka profilnya. | Profil mitra dengan merek Brand Uji. NFR mengenali calon mitra. |
| 2 | Tenant | Merek → format Booth | Ubah judul kebutuhan, simpan draf, lalu konfirmasi. | Brief terkonfirmasi dengan nomor versi baru. Hanya PIC yang dapat mengonfirmasi. |
| 3 | Dealer 01 | Unit `FX-A` (`/dashboard/units/…`) | Isi catatan pemeriksaan lalu verifikasi unit. | Unit berstatus terverifikasi dan tersedia. |
| 4 | Officer | Pencocokan → format Booth | Tekan Jalankan pencocokan resmi. | Halaman run sisi NFR. Run sisi tenant tidak dipakai NFR. |
| 5 | Officer | Hasil run, lalu Pipeline (`/dashboard/pipeline`) | Lihat peringkat, lalu buka Pipeline. | Lokasi berperingkat dengan alasan. Di Pipeline, lokasi itu tampil sebagai kandidat. Belum ada peluang yang terbentuk sendiri. |
| 5b | Officer | Pipeline | Centang unit, isi periode, pemilik dan langkah berikutnya, lalu promosikan. | Peluang berstatus Qualified. Unit menunggu konfirmasi dealer dan proposal masih ditahan. Kandidat yang sama tidak ditawarkan lagi. |
| 6 | Manager | Peluang (`/dashboard/pipeline/…`) | Isi enam faktor penilaian lalu simpan. Ulangi sekali dengan nilai berbeda. | Sewa dealer dan estimasi kontribusi Grup tampil sebagai dua baris terpisah, yang kedua berlabel simulasi. Riwayat memuat dua penilaian. Portfolio Optimization menautkan penilaian terbaru. |
| 7 | Officer | Rencana Ekspansi (`/dashboard/plans`) | Buat rencana kerja untuk Brand Uji, lalu tambahkan lokasi dari hasil run. | Rencana kerja NFR berisi lokasi tersebut. Tenant tidak melihat rencana ini. |
| 7b | Dealer 01 | Pipeline → peluang | Konfirmasi unit untuk periode peluang. | Unit terkonfirmasi. Dealer tidak melihat nama tenant, proposal, simulasi maupun penilaian NFR. |
| 8 | Officer | Peluang → Buat proposal | Lengkapi isi komersial dan catatan internal, buka pratinjau penerima dan pratinjau PDF, lalu kirim. | Pratinjau dan PDF tidak memuat catatan internal. Setelah dikirim, isi dibekukan sebagai versi 1 dan peluang berstatus Proposed. |
| 9 | Tenant | Notifikasi, lalu Proposal (`/dashboard/proposals`) | Buka proposal dan unduh PDF. | Proposal versi terkirim, dengan jenis sewa (final atau indikatif) dan tanda data simulasi. Tanpa catatan internal. |
| 10 | Tenant | Kelayakan Finansial (`/dashboard/finance`) | Isi sepuluh angka dasar (lihat bagian 3 panduan ini) lalu hitung. | Proyeksi, arus kas, titik impas, payback, NPV, IRR, tiga skenario dan sensitivitas. Bagian lanjutan terlipat sampai dibuka. |
| 10b | Tenant | Simulasi | Beri izin metrik Status kelayakan dan NPV kepada Officer, lalu cabut izin NPV. | Officer hanya membaca metrik yang masih diizinkan. Riwayat akses mencatat siapa membuka apa. |
| 11 | Tenant | Proposal | Terima lokasi untuk dibahas (atau tolak atau minta revisi dengan alasan). | Jawaban tersimpan per lokasi. Peluang berstatus Negotiating. Jawaban bukan reservasi dan bukan kontrak. |
| 12 | Tenant, lalu Officer | Peluang → Percakapan, lalu Inbox (`/dashboard/inbox`) | Tenant membuka percakapan dan menulis pesan. Officer membalas. | Percakapan hanya terlihat oleh pesertanya, dengan tanda belum dibaca. Pesan tidak mengubah status apa pun. |

Langkah 5b, 7b dan 10b bukan bagian dari dua belas langkah pada instruksi, tetapi diperlukan agar alurnya sah: peluang hanya lahir lewat promosi oleh orang, proposal tidak dapat dikirim sebelum dealer mengonfirmasi unitnya, dan NFR tidak membaca hasil finansial tanpa izin.

## 3. Angka contoh untuk langkah 10

Angka ini adalah contoh hitung Paket 2 bagian 11. Hasil di layar harus sama dengan tabel kanan, karena perhitungannya dapat direproduksi.

| Masukan | Nilai | | Hasil | Nilai |
|---|---|---|---|---|
| Investasi awal | Rp100.000.000 | | Omzet per tahun | Rp600.000.000 |
| Transaksi per hari | 100 | | Arus kas per tahun | Rp45.000.000 |
| Nilai rata-rata transaksi | Rp20.000 | | NPV | Rp11.908.340 |
| Hari operasi per tahun | 300 | | IRR | 16,65% |
| HPP | 55% | | Payback | 2,22 tahun |
| Biaya operasi per tahun | Rp159.000.000 | | Omzet titik impas | Rp500.000.000 |
| Sewa per tahun | Rp60.000.000 | | Status | Memenuhi kriteria (NPV ≥ 0, kriteria bawaan) |
| Management fee per tahun | Rp6.000.000 | | | |
| Horizon | 3 tahun | | | |
| Tingkat diskonto | 10% | | | |

Untuk menunjukkan bahwa masukan kosong tidak dianggap nol, kosongkan Sewa per tahun lalu hitung: hasil tidak dihitung dan layar menyebut angka yang kurang. Rumus lengkap ada di `FINANCIAL_METHODOLOGY.md`.

## 4. Pemeriksaan kerahasiaan yang dapat diperagakan

| Peragaan | Cara | Hasil yang benar |
|---|---|---|
| NFR tidak membaca masukan finansial | Masuk sebagai Officer, buka Kelayakan Finansial. | Hanya metrik yang diizinkan tenant yang tampil. Tidak ada masukan. |
| Izin per orang | Masuk sebagai Manager, buka alamat simulasi yang sama. | Halaman tidak ditemukan: izin diberikan kepada Officer, bukan kepada Manager. |
| Pencabutan berlaku seketika | Tenant mencabut izin NPV, Officer memuat ulang. | NPV hilang, Status kelayakan tetap ada. |
| Dealer dan admin tidak punya jalur | Masuk sebagai dealer atau admin, buka alamat simulasi atau proposal. | Halaman tidak ditemukan, dan menu Proposal serta Kelayakan Finansial tidak ada. |
| Catatan internal tidak terkirim | Bandingkan halaman proposal sisi Officer dan sisi tenant. | Catatan internal, penilaian NFR dan skenario fee hanya ada di sisi Officer. |
| Skor NFR tidak tampil ke tenant | Tenant membuka halaman peluang. | Status memenuhi tampil, skor sisi NFR tidak. |
| Dealer lain tertutup | Masuk sebagai `dealer02`, buka alamat peluang. | Halaman tidak ditemukan. |
| Berkas tanpa tautan lepas | Salin alamat unduh PDF, buka tanpa sesi. | Ditolak. Alamat hanya bekerja untuk pihak yang berhak pada saat itu. |

## 5. Mengulang demo

- Demo dapat diulang dengan unit lain (`FX-B`) atau periode lain. Kombinasi format, periode dan unit yang sama membuka peluang yang sudah ada, tidak membuat yang kedua.
- Untuk mengosongkan seluruh data development dan mulai dari fixture: `npm run db:reset`. Perintah ini menghapus semua data pada skema aplikasi di database development, jadi jalankan hanya bila memang ingin mulai dari awal.
- Uji otomatis alur ini: `npm run uji-peramban` (seluruh rangkaian) atau `HANYA=m4 npm run uji-peramban`. Uji memakai database uji lokal, bukan database development.

## 6. Batasan yang perlu disampaikan saat demo

- Semua angka adalah simulasi. Bobot, ambang, skenario fee dan kriteria kelayakan bawaan berlabel demo dan belum disahkan sebagai kebijakan.
- Proposal dikirim sebagai notifikasi di dalam aplikasi. Belum ada email.
- PDF proposal belum memuat gambar peta.
- Status Selected, Reserved dan Won belum dapat dicatat. Negosiasi formal, bidding, reservasi dan kontrak adalah cakupan M5.
- Alur ini diuji otomatis pada database uji lokal (RUN-20261223-01). Pada database development, alur dijalankan dengan mengikuti tabel di atas secara manual.

## Riwayat dokumen

| Tanggal | Perubahan |
|---|---|
| 2026-12-23 | Dibuat pada M4. |
