import Link from "next/link";
import { Suspense } from "react";
import { BrandBerjalan, JalurCari, JalurPengguna, RekomendasiLahan, RekomendasiSpbu, RingkasanData, SpbuPerKota } from "@/components/Bagian";
import Ikon from "@/components/Ikon";
import { CariBeranda } from "@/components/Saring";
import { data } from "@/lib/data";
import { cx, tombolHero } from "@/lib/gaya";

/** Daftar wilayah dibaca dari basis data saat permintaan; formulirnya sendiri sudah tampil lebih dulu. */
async function Cari() {
  const kota = (await data()).kota.map(({ id, nama }) => ({ id, nama }));
  return <CariBeranda kota={kota} />;
}

export default function Beranda() {
  return (
    <>
      <div className="h-[90vh] bg-[url(/assets/spbu.webp)] bg-cover bg-center text-arang">
        <div className="wadah flex h-full flex-col items-start justify-center">
          <h1 className="mb-2.5 text-[32px] leading-[1.2] font-normal md:mb-[15px] md:text-5xl">Cari <strong className="font-bold">Lokasi Strategis</strong> untuk Bisnis Anda</h1>
          <p className="mb-[15px] text-[32px] leading-[1.2] font-black md:mb-5 md:text-5xl">Di SPBU Pertamina</p>
          <p className="mb-[25px] text-sm leading-normal opacity-95 md:mb-[30px] md:text-base">Ribuan pilihan tempat siap pakai untuk berbagai usaha anda</p>
          <div className="flex flex-wrap items-start gap-[15px] max-md:flex-col md:items-center md:gap-5">
            <Link href="/about" className={cx(tombolHero.dasar, tombolHero.merah)}>Selengkapnya</Link>
            <span className="text-base font-medium tracking-[1px] opacity-90 md:text-lg">#YourRightSpace</span>
          </div>
        </div>
      </div>
      <div className="wadah mt-12">
        <Suspense fallback={<CariBeranda kota={[]} />}><Cari /></Suspense>
        <JalurCari />
        <RingkasanData />
        <RekomendasiSpbu />
        <SpbuPerKota />
        <RekomendasiLahan />
        <div className="mt-6 text-center">
          <Link href="/explore" className="text-lg font-medium text-tautan hover:text-tautan-tua">Jelajah Lahan <Ikon nama="arrow-right" /></Link>
        </div>
        <JalurPengguna />
      </div>
      <BrandBerjalan />
    </>
  );
}
