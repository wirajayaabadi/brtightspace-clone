"use client";
import Link from "next/link";
import { useLayoutEffect, useState, type ReactNode } from "react";
import { cx } from "@/lib/gaya";
import Ikon from "./Ikon";

const MENU = [
  { href: "/", nama: "Beranda" },
  { href: "/explore", nama: "Jelajahi Lokasi" },
  { href: "/mitra", nama: "Tenant" },
  { href: "/about", nama: "Tentang Kami" },
];

export const kelasTautanNav = "block px-6 py-3 text-base font-medium whitespace-nowrap text-black/70";
export const kelasPilNav = "block rounded-full bg-merah px-6 py-3 text-base font-medium whitespace-nowrap text-white";

/** Navbar menempel di atas. Di layar sempit, menu menjadi panel yang dibuka dengan tombol. */
export default function NavbarMenu({ slotAkun }: { slotAkun: ReactNode }) {
  const [buka, setBuka] = useState(false);
  useLayoutEffect(() => () => setBuka(false), []);
  return (
    <nav className="fixed inset-x-0 top-0 z-[1000] bg-white py-2.5 shadow-navbar" aria-label="Menu utama">
      <div className="wadah relative flex h-[55px] items-center justify-between">
        <Link href="/" className="shrink-0">
          <img src="/assets/BrightSpace.webp" alt="Pertamina Brightspace" width={200} className="h-auto w-[200px]" />
        </Link>
        <button type="button" className="px-3 py-1 lg:hidden" aria-controls="menu-utama" aria-expanded={buka} aria-label={buka ? "Tutup menu" : "Buka menu"} onClick={() => setBuka((v) => !v)}>
          <Ikon nama={buka ? "x-lg" : "list"} className="text-3xl" />
        </button>
        <ul id="menu-utama" onClick={() => setBuka(false)}
          className={cx(
            "absolute inset-x-3 top-full mt-2.5 flex-col items-center rounded-[10px] bg-white px-5 py-2.5 shadow-navbar",
            "lg:static lg:mt-0 lg:flex lg:flex-row lg:rounded-none lg:bg-transparent lg:p-0 lg:shadow-none",
            buka ? "flex" : "hidden",
          )}>
          {MENU.map((m) => (
            <li key={m.href}><Link className={kelasTautanNav} href={m.href}>{m.nama}</Link></li>
          ))}
          {slotAkun}
        </ul>
      </div>
    </nav>
  );
}
