import Link from "next/link";
import type { ReactNode } from "react";
import { tombol } from "@/lib/gaya";
import Memuat from "./Memuat";

/** Kelas bersama formulir saring di halaman daftar. */
export const labelSaring = "mb-2 inline-block text-sm text-abu";
export const isianSaring = "isian bg-white/70";
export const pilihSaring = "isian isian-pilih bg-white/70";

/** Kartu saringan yang menimpa bagian bawah hero. */
export function KartuSaring({ children }: { children: ReactNode }) {
  return <div className="relative z-30 -mt-[150px] rounded-md bg-white/80 p-5 shadow-melayang backdrop-blur-[10px]">{children}</div>;
}

/** Dua isian "Min - Max" dalam satu baris. */
export function Rentang({ nama, min, max, label, mode }: { nama: [string, string]; min: string; max: string; label: string; mode: "decimal" | "numeric" }) {
  return (
    <div className="flex">
      <input type="text" inputMode={mode} name={nama[0]} className={`${isianSaring} min-w-0 rounded-r-none`} placeholder="Min" defaultValue={min} aria-label={`${label} minimum`} />
      <span className="flex items-center border-y border-garis bg-[#f8f9fa] px-3" aria-hidden="true">-</span>
      <input type="text" inputMode={mode} name={nama[1]} className={`${isianSaring} min-w-0 rounded-l-none`} placeholder="Max" defaultValue={max} aria-label={`${label} maksimum`} />
    </div>
  );
}

export function HasilKosong({ judul, jalur }: { judul: string; jalur: string }) {
  return (
    <div className="px-4 py-12 text-center text-abu">
      <h5 className="mb-2">{judul}</h5>
      <p className="mb-4">Tidak ada yang cocok dengan saringan ini. Longgarkan saringan atau mulai dari awal.</p>
      <Link href={jalur} className={tombol.utama}>Hapus saringan</Link>
    </div>
  );
}

/** Tampilan sementara halaman daftar selagi saringan dari alamat dibaca. */
export function KerangkaDaftar() {
  return (
    <>
      <div className="relative z-30 -mt-[150px] h-[300px] animate-pulse rounded-md bg-white/80 shadow-melayang" />
      <Memuat />
    </>
  );
}
