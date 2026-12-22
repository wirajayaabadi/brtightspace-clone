import Link from "next/link";
import { AREA_SEKITAR, data, kotaUnggulan, rekomendasiLahan, rekomendasiSpbu } from "@/lib/data";
import { fotoUrl } from "@/lib/format";
import Ikon from "./Ikon";
import { KartuIkon, KartuKota, KartuLahan, KartuSpbu } from "./Kartu";
import Korsel from "./Korsel";

const judulBagian = "mb-4";

/** Bagian yang dipakai beranda dan halaman jelajah. */
export function RekomendasiSpbu() {
  return (
    <section className="mt-12">
      <h4 className={judulBagian}>Rekomendasi Lahan di SPBU</h4>
      <Korsel label="Rekomendasi lahan di SPBU">{rekomendasiSpbu().map((s) => <KartuSpbu key={s.id} s={s} />)}</Korsel>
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

export function RekomendasiLahan() {
  const d = data();
  return (
    <section className="mt-12">
      <h4 className={judulBagian}>Rekomendasi Lahan Baru</h4>
      <Korsel label="Rekomendasi lahan baru">
        {rekomendasiLahan().map((l) => {
          const s = d.spbuById.get(l.spbuId);
          return s ? <KartuLahan key={l.id} l={l} s={s} /> : null;
        })}
      </Korsel>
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

/** Dua baris logo brand yang berjalan berlawanan arah. Tiap baris berisi dua set kembar supaya putarannya mulus. */
export function BrandBerjalan() {
  const merek = data().merek.slice(0, 80);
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
      <div className="mb-4 h-[125px] overflow-hidden">
        <div className="flex w-max animate-geser-kiri will-change-transform">{set(baris[0], false)}{set(baris[0], true)}</div>
      </div>
      <div className="h-[125px] overflow-hidden">
        <div className="flex w-max animate-geser-kanan will-change-transform">{set(baris[1], false)}{set(baris[1], true)}</div>
      </div>
    </section>
  );
}
