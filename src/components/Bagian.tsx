import Link from "next/link";
import { Suspense } from "react";
import { AREA_SEKITAR, data, kotaUnggulan, rekomendasiLahan, rekomendasiSpbu } from "@/lib/data";
import { fotoUrl } from "@/lib/format";
import Ikon from "./Ikon";
import { KartuIkon, KartuKota, KartuLahan, KartuSpbu } from "./Kartu";
import Korsel from "./Korsel";

const judulBagian = "mb-4";

/** Bagian yang dipakai beranda dan halaman jelajah. */
/** Tempat kartu selama data dimuat: tinggi yang sama, supaya halaman tidak melompat. */
const KerangkaKorsel = () => <div className="h-[330px] animate-pulse rounded-md bg-black/5 motion-reduce:animate-none" aria-hidden="true" />;

async function KorselSpbu() {
  const d = await data();
  return <Korsel label="Rekomendasi lahan di SPBU">{rekomendasiSpbu(d).map((s) => <KartuSpbu key={s.id} s={s} />)}</Korsel>;
}

export function RekomendasiSpbu() {
  return (
    <section className="mt-12">
      <h4 className={judulBagian}>Rekomendasi Lahan di SPBU</h4>
      <Suspense fallback={<KerangkaKorsel />}><KorselSpbu /></Suspense>
    </section>
  );
}

export function SpbuPerKota({ mulai = 0 }: { mulai?: number }) {
  return (
    <section className="mt-12">
      <h4 className={judulBagian}>SPBU berdasarkan kota di Indonesia</h4>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
        {kotaUnggulan(mulai, 8).map((k) => <KartuKota key={k.kotaId} {...k} />)}
      </div>
    </section>
  );
}

async function KorselLahan() {
  const d = await data();
  return (
    <Korsel label="Rekomendasi lahan baru">
      {rekomendasiLahan(d).map((l) => {
        const s = d.spbuById.get(l.spbuId);
        return s ? <KartuLahan key={l.id} l={l} s={s} /> : null;
      })}
    </Korsel>
  );
}

export function RekomendasiLahan() {
  return (
    <section className="mt-12">
      <h4 className={judulBagian}>Rekomendasi Lahan Baru</h4>
      <Suspense fallback={<KerangkaKorsel />}><KorselLahan /></Suspense>
    </section>
  );
}

export function AreaSekitar() {
  return (
    <section className="mt-12">
      <h4 className={judulBagian}>SPBU Area sekitar</h4>
      <div className="-m-2 flex flex-wrap justify-center">
        {AREA_SEKITAR.map((a) => (
          <div className="w-full p-2 sm:w-1/2 md:w-1/4" key={a.id}>
            <KartuIkon href={`/list/spbu?AreaSekitar=${a.id}`} gambar={`/assets/categories/${a.ikon}.webp`} nama={a.nama} />
          </div>
        ))}
      </div>
    </section>
  );
}

/** Tiga pintu pencarian di beranda. Semuanya terbuka tanpa login dan tanpa mengisi profil. */
export function JalurCari() {
  const jalur = [
    { href: "/list/lahan", ikon: "grid-3x3-gap", judul: "Cari Lahan", teks: "Saring menurut kota, luas, tarif, periode sewa dan status ketersediaan." },
    { href: "/list/spbu", ikon: "fuel-pump", judul: "Cari SPBU", teks: "Mulai dari lokasi atau lingkungan sekitar, lalu lihat seluruh lahan di SPBU itu." },
    { href: "/map/lahan", ikon: "map", judul: "Jelajah di Peta", teks: "Geser peta untuk melihat lahan di sekitar titik yang Anda minati." },
  ];
  return (
    <section className="mt-12" aria-labelledby="judul-jalur-cari" data-jalur-cari>
      <h4 className={judulBagian} id="judul-jalur-cari">Cara Mencari</h4>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {jalur.map((j) => (
          <Link key={j.href} href={j.href} className="flex h-full items-start gap-4 rounded-md bg-white p-4 text-tinta transition-shadow hover:shadow-kartu">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-biru/10 text-xl text-biru"><Ikon nama={j.ikon} /></span>
            <span><span className="block font-semibold">{j.judul}</span><span className="mt-1 block text-sm text-abu">{j.teks}</span></span>
          </Link>
        ))}
      </div>
    </section>
  );
}

async function AngkaData() {
  const { meta } = await data();
  const angka = [
    { nilai: meta.spbu, label: "SPBU", href: "/list/spbu" }, { nilai: meta.lahan, label: "lahan tercatat", href: "/list/lahan" },
    { nilai: meta.lahanTersedia, label: "lahan tersedia", href: "/list/lahan?IdTersewa=2" }, { nilai: meta.kota, label: "kota dan kabupaten", href: "/explore" },
  ];
  const kapan = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jakarta" }).format(new Date(`${meta.tanggal.slice(0, 10)}T00:00:00+07:00`));
  return (
    <div data-ringkasan-data={`${meta.spbu}|${meta.lahan}|${meta.lahanTersedia}`}>
      <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {angka.map((a) => (
          <Link key={a.label} href={a.href} className="rounded-md bg-white p-4 text-center text-tinta transition-shadow hover:shadow-kartu">
            <dd className="text-2xl font-bold text-laut tabular-nums">{a.nilai.toLocaleString("id-ID")}</dd>
            <dt className="text-sm text-abu">{a.label}</dt>
          </Link>
        ))}
      </dl>
      <p className="mt-2 text-[13px] text-abu">Sumber: {meta.sumber}, keadaan per {kapan}. Lahan yang tidak ditawarkan pengelolanya tidak ikut dihitung.</p>
    </div>
  );
}

/** Jumlah SPBU dan lahan di katalog, dengan sumber dan tanggal datanya. */
export function RingkasanData() {
  return (
    <section className="mt-12" aria-label="Ringkasan data katalog">
      <Suspense fallback={<div className="h-[104px] animate-pulse rounded-md bg-black/5 motion-reduce:animate-none" aria-hidden="true" />}><AngkaData /></Suspense>
    </section>
  );
}

/** Dari marketplace ke ruang kerja: apa yang dapat dilakukan tenant dan pengelola SPBU setelah masuk. */
export function JalurPengguna() {
  const peran = [
    { href: "/dashboard/shortlist", ikon: "shop", judul: "Untuk Tenant", butir: ["Simpan lokasi yang menarik dan bandingkan tarifnya dengan dasar tahunan.", "Kelola brand dan format usaha dalam satu akun perusahaan.", "Tuliskan kebutuhan ruang per format usaha, dengan kata-kata Anda sendiri."], aksi: "Buka lokasi tersimpan" },
    { href: "/dashboard/stations", ikon: "fuel-pump", judul: "Untuk Pengelola SPBU", butir: ["Klaim SPBU yang Anda kelola dan dapatkan mandat dari NFR.", "Atur unit, tarif dan ketersediaan lahan di SPBU bermandat.", "Laporkan data yang keliru agar diperiksa."], aksi: "Buka SPBU saya" },
  ];
  return (
    <section className="mt-12 mb-12" aria-labelledby="judul-jalur-pengguna" data-jalur-pengguna>
      <h4 className={judulBagian} id="judul-jalur-pengguna">Lanjutkan di Ruang Kerja</h4>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {peran.map((p) => (
          <div key={p.href} className="flex h-full flex-col rounded-md bg-white p-5">
            <h5 className="mb-3 flex items-center gap-2"><Ikon nama={p.ikon} className="text-biru" />{p.judul}</h5>
            <ul className="mb-4 list-disc space-y-1 pl-5 text-sm">{p.butir.map((b) => <li key={b}>{b}</li>)}</ul>
            <p className="mt-auto"><Link href={p.href} className="font-medium text-tautan hover:text-tautan-tua">{p.aksi} <Ikon nama="arrow-right" /></Link></p>
          </div>
        ))}
      </div>
      <p className="mt-2 text-[13px] text-abu">Perlu masuk lebih dulu. Belum punya akun? <Link href="/register" className="text-tautan hover:underline">Daftar</Link>.</p>
    </section>
  );
}

/** Dua baris logo brand yang berjalan berlawanan arah. Tiap baris berisi dua set kembar supaya putarannya mulus. */
async function BarisBrand() {
  const merek = (await data()).merek.slice(0, 80);
  const baris = [merek.slice(0, 40), merek.slice(40)];
  const set = (daftar: typeof merek, kembar: boolean) => (
    <div className="flex shrink-0" aria-hidden={kembar}>
      {daftar.map((b) => (
        <div className="relative ml-5 h-[125px] w-[150px] shrink-0 rounded-md border border-black/10 bg-white" key={b.logo}>
          <img className="absolute top-1/2 left-1/2 w-[100px] -translate-1/2 rounded-md object-cover" src={fotoUrl(b.logo, true)} alt={kembar ? "" : b.nama} loading="lazy" />
        </div>
      ))}
    </div>
  );
  return (
    <>
      <div className="mb-4 h-[125px] overflow-hidden">
        <div className="flex w-max animate-geser-kiri will-change-transform">{set(baris[0], false)}{set(baris[0], true)}</div>
      </div>
      <div className="h-[125px] overflow-hidden">
        <div className="flex w-max animate-geser-kanan will-change-transform">{set(baris[1], false)}{set(baris[1], true)}</div>
      </div>
    </>
  );
}

/** Dua baris logo brand yang berjalan berlawanan arah. */
export function BrandBerjalan() {
  return (
    <section className="bg-white">
      <div className="wadah mb-6 pt-12">
        <div className="grid grid-cols-1 gap-x-6 md:grid-cols-2">
          <div>
            <h4 className="mb-2">Mitra Tenant Kami</h4>
            <p className="mb-4">Lebih dari 100 Tenant telah bekerja sama dengan menjadi mitra Pertamina</p>
          </div>
          <div className="mt-4 md:text-right">
            <Link href="/mitra" className="text-tautan hover:text-tautan-tua">Lihat di Sini <Ikon nama="arrow-right" /></Link>
          </div>
        </div>
      </div>
      <Suspense fallback={<div className="h-[266px]" aria-hidden="true" />}><BarisBrand /></Suspense>
    </section>
  );
}
