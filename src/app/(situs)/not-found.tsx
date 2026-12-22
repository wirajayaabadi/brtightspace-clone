import Link from "next/link";
import { HeroParuh, JudulHero } from "@/components/Hero";
import { tombol } from "@/lib/gaya";

/** Untuk notFound() dari halaman situs (SPBU atau lahan tidak dikenal): tampil di dalam kerangka situs. */
export default function TidakDitemukan() {
  return (
    <>
      <HeroParuh><JudulHero>Halaman tidak ditemukan</JudulHero></HeroParuh>
      <div className="wadah">
        <div className="px-4 py-12 text-center text-abu">
          <p className="mb-4 text-base">SPBU, lahan, atau halaman ini tidak ada di data replika.</p>
          <Link href="/list/spbu" className={tombol.utama}>Cari SPBU</Link>
        </div>
      </div>
    </>
  );
}
