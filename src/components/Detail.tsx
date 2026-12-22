import type { ReactNode } from "react";
import { HeroParuh } from "./Hero";
import Memuat from "./Memuat";

export const judulDetail = "mb-2 text-[calc(1.375rem+1.5vw)] font-bold tracking-[2px] xl:text-[2.5rem]";

/** Kartu putih dengan kepala biru: "List Lahan", "Kontak SPBU". */
export function KartuBerkepala({ judul, kelas, children }: { judul: string; kelas?: string; children: ReactNode }) {
  return (
    <section className={`rounded-md bg-white ${kelas ?? ""}`}>
      <div className="rounded-t-md bg-laut px-4 py-2">
        <h4 className="py-2.5 font-bold text-white">{judul}</h4>
      </div>
      {children}
    </section>
  );
}

/** Tampilan sementara halaman detail selagi id dari alamat dibaca. */
export function KerangkaDetail() {
  return (
    <>
      <HeroParuh gambar="/assets/detail-header.webp" posisi="detail" />
      <div className="wadah pt-12"><Memuat tinggi={480} /></div>
    </>
  );
}
