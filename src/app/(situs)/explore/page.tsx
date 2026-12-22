import type { Metadata } from "next";
import Link from "next/link";
import { AreaSekitar, RekomendasiLahan, RekomendasiSpbu, SpbuPerKota } from "@/components/Bagian";
import { BarisHero, HeroBesar } from "@/components/Hero";
import { cx, tombolHero } from "@/lib/gaya";

export const metadata: Metadata = { title: "Jelajahi Lokasi" };

export default function Jelajah() {
  return (
    <>
      <HeroBesar gambar="/assets/explore.webp">
        <BarisHero judul={["Cari Lokasi.", "Temukan Peluang."]}
          keterangan={["Telusuri ribuan lahan usaha di SPBU Pertamina. Cocok", "untuk F&B, retail, auto care, charging station, dan lainnya."]} />
        <Link href="/list/lahan" className={cx(tombolHero.dasar, tombolHero.arang, "mt-4")}>Cari Lokasi Usahamu</Link>
      </HeroBesar>
      <div className="wadah pb-12">
        <RekomendasiSpbu />
        <SpbuPerKota mulai={8} />
        <AreaSekitar />
        <RekomendasiLahan />
      </div>
    </>
  );
}
