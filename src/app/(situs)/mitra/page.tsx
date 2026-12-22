import { Suspense } from "react";
import type { Metadata } from "next";
import AjakanDaftar from "@/components/AjakanDaftar";
import { BarisHero, HeroBesar } from "@/components/Hero";
import { KartuIkon } from "@/components/Kartu";
import { data } from "@/lib/data";
import { fotoUrl } from "@/lib/format";
import { cx, tombolHero } from "@/lib/gaya";

export const metadata: Metadata = { title: "Tenant" };

const SKALA = [
  { nama: "Mitra Internasional", gambar: "/assets/brand/internasional.webp" },
  { nama: "Mitra Nasional", gambar: "/assets/brand/nasional.webp" },
  { nama: "Mitra Lokal", gambar: "/assets/brand/local.webp" },
];
const BIDANG = [
  { nama: "Food & Beverage", ikon: "foodbeverage" },
  { nama: "Convenience Store (C-Store)", ikon: "conveniencestore(c-store)" },
  { nama: "Auto Care", ikon: "autocare" },
  { nama: "Advertising", ikon: "advertising" },
  { nama: "Activation", ikon: "activation" },
  { nama: "Financial Service", ikon: "financialservice" },
  { nama: "Office", ikon: "office" },
  { nama: "Fasilitas EBT", ikon: "fasilitasebt" },
  { nama: "Produk pertamina", ikon: "produkpertamina" },
  { nama: "UMKM", ikon: "umkm" },
  { nama: "Other Service", ikon: "otherservice" },
];

/* Isi halaman mengikuti /mitra Brightspace. Logo brand diambil dari logo outlet di data replika. */
async function LogoMitra() {
  const merek = (await data()).merek.slice(0, 30);
  return (
    <>
      {merek.map((b) => (
              <li className="flex h-[100px] items-center justify-center rounded-sm border border-black/10 bg-white p-2.5 sm:h-[110px] sm:p-3 lg:h-[125px] lg:p-3.5" key={b.logo}>
                <img src={fotoUrl(b.logo, true)} alt={b.nama} title={b.nama} loading="lazy" className="max-h-20 max-w-full object-contain sm:max-h-[86px] lg:max-h-[97px]" />
              </li>
            ))}
    </>
  );
}

export default function Mitra() {
  return (
    <>
      <HeroBesar gambar="/assets/mitra.webp" gelap>
        <BarisHero tebal judul={["Raih Peluang Usaha dan", "Keuntungan dengan Mitra", "Andalan"]}
          keterangan={["Brightspace menghubungkan brand dan pelaku usaha dengan ribuan", "titik strategis di SPBU Pertamina."]} />
        <button type="button" data-buka-login className={cx(tombolHero.dasar, tombolHero.arang, "mt-4")}>Ajukan Kemitraan</button>
      </HeroBesar>
      <div className="wadah">
        <section className="mt-12">
          <h3 className="mb-4 text-center font-bold">Berbagai Jenis Usaha<br />Tersedia</h3>
          <p className="mb-6 text-center text-base text-[#052c65]">Apapun bisnismu, peluangmu bisa lebih besar dengan lokasi yang tepat.</p>
          <div className="mx-auto grid max-w-[900px] gap-4 md:grid-cols-2 lg:grid-cols-3">
            {SKALA.map((k) => (
              <div className="relative h-[320px] overflow-hidden rounded-[10px]" key={k.nama}>
                <img src={k.gambar} alt="" loading="lazy" className="size-full object-cover" />
                <div className="absolute inset-x-0 bottom-0 z-[1] h-1/2 bg-linear-to-b from-transparent via-[rgb(255_0_0/0.3)] via-60% to-[rgb(255_0_0/0.7)]"></div>
                <div className="absolute inset-x-0 bottom-5 z-[2] text-center text-xl font-semibold text-white [text-shadow:0_2px_4px_rgb(0_0_0/0.5)]">{k.nama}</div>
              </div>
            ))}
          </div>
        </section>
        <section className="mt-12">
          <h4 className="mb-4 text-center">Mitra Berdasarkan Bidang Usaha</h4>
          <div className="mx-auto -my-2 flex max-w-[900px] flex-wrap justify-center">
            {BIDANG.map((b) => (
              <div className="w-full p-2 sm:w-1/2 md:w-1/4" key={b.ikon}>
                <KartuIkon href="/list/lahan?IdTersewa=1" gambar={`/assets/mitra/${b.ikon}.webp`} nama={b.nama} />
              </div>
            ))}
          </div>
        </section>
      </div>
      <section className="mt-12">
        <div className="wadah py-12">
          <h2 className="mb-6 text-center font-bold">Dipercaya oleh Brand Domestik &amp; Internasional</h2>
          <ul className="mx-auto grid max-w-[960px] grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            <Suspense fallback={null}><LogoMitra /></Suspense>
          </ul>
        </div>
      </section>
      <div className="wadah mb-12">
        <AjakanDaftar />
      </div>
    </>
  );
}
