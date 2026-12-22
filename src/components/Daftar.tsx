import Link from "next/link";
import type { ReactNode } from "react";
import { tombol } from "@/lib/gaya";
import Ikon from "./Ikon";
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

/** Satu saringan yang sedang dipakai. `kunci`: parameter alamat yang dilepas bersama (misalnya batas bawah dan atas). */
export type ChipSaring = { kunci: string[]; label: string };

/**
 * Saringan yang sedang dipakai, masing-masing dapat dilepas sendiri. Melepas satu saringan hanya
 * mengubah alamat: saringan lain dan datanya tetap.
 */
export function SaringAktif({ jalur, dasar, chip, tengah = false }: { jalur: string; dasar: URLSearchParams; chip: ChipSaring[]; tengah?: boolean }) {
  if (chip.length === 0) return null;
  return (
    <ul className={`flex flex-wrap items-center gap-2 ${tengah ? "justify-center" : ""}`} aria-label="Saringan aktif" data-saring-aktif={chip.length}>
      {chip.map((c) => {
        const sisa = new URLSearchParams([...dasar].filter(([k]) => !c.kunci.includes(k)));
        return (
          <li key={c.kunci.join("+")}>
            <Link href={`${jalur}${sisa.size > 0 ? `?${sisa}` : ""}`} data-lepas-saring={c.kunci[0]} aria-label={`Lepas saringan ${c.label}`}
              className="inline-flex items-center gap-1.5 rounded-full border border-garis bg-white px-3 py-1 text-sm text-tinta hover:border-bahaya hover:text-bahaya">
              {c.label} <Ikon nama="x-lg" className="text-[10px]" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function HasilKosong({ judul, jalur, children }: { judul: string; jalur: string; children?: ReactNode }) {
  return (
    <div className="px-4 py-12 text-center text-abu" data-hasil-kosong>
      <h5 className="mb-2">{judul}</h5>
      <p className="mb-4">{children ? "Tidak ada yang cocok dengan gabungan saringan ini. Lepas salah satu saringan, atau hapus semuanya." : "Tidak ada yang cocok dengan saringan ini. Longgarkan saringan atau mulai dari awal."}</p>
      {children && <div className="mb-4">{children}</div>}
      <Link href={jalur} className={tombol.utama}>Hapus semua saringan</Link>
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
