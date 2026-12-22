import type { ReactNode } from "react";
import { cx } from "@/lib/gaya";

/** Hero setinggi 570px untuk halaman Jelajahi Lokasi, Tenant, dan Tentang Kami. */
export function HeroBesar({ gambar, gelap = false, children }: { gambar: string; gelap?: boolean; children: ReactNode }) {
  return (
    <div className={cx("h-[570px] bg-cover bg-center", gelap ? "text-arang" : "text-white")} style={{ backgroundImage: `url(${gambar})` }}>
      <div className="wadah flex h-full flex-col items-start justify-center">{children}</div>
    </div>
  );
}

/** Hero setengah layar untuk halaman daftar dan detail. Judul menempel di bagian bawah gambar. */
export function HeroParuh({ gambar = "/assets/list-header.webp", posisi = "daftar", children }: { gambar?: string; posisi?: "daftar" | "detail"; children?: ReactNode }) {
  return (
    <div className="h-[50vh] bg-cover bg-center text-white" style={{ backgroundImage: `url(${gambar})` }}>
      <div className="wadah relative h-full">
        <div className={cx("absolute inset-x-3", posisi === "daftar" ? "bottom-[40%]" : "bottom-[20%]")}>{children}</div>
      </div>
    </div>
  );
}

/** Judul hero daftar: "Cari Lahan", "Cari SPBU". */
export function JudulHero({ children }: { children: ReactNode }) {
  return <h1 className="my-[30px] inline-block text-[calc(1.375rem+1.5vw)] font-bold xl:text-[2.5rem]">{children}</h1>;
}

const barisJudul = "mb-2 text-[32px] font-bold sm:text-[38px]";
const barisKeterangan = "mb-2 text-base sm:text-lg";

/** Baris judul dan keterangan hero besar; tiap baris satu elemen, seperti di situs asli. */
export function BarisHero({ judul, keterangan, tebal = false }: { judul: string[]; keterangan: string[]; tebal?: boolean }) {
  return (
    <>
      {judul.map((t) => <h1 className={barisJudul} key={t}>{t}</h1>)}
      {keterangan.map((t) => <h5 className={cx(barisKeterangan, tebal ? "font-medium" : "font-light")} key={t}>{t}</h5>)}
    </>
  );
}
