"use client";
import { useId, useState, type ReactNode } from "react";
import { cx } from "@/lib/gaya";
import Ikon from "./Ikon";

/** Kelompok tautan di footer. Di ponsel daftar dilipat dan dibuka dengan tombol panah; di layar lebar selalu tampil. */
export default function KelompokTautan({ judul, children }: { judul: string; children: ReactNode }) {
  const [buka, setBuka] = useState(false);
  const id = useId();
  return (
    <div>
      <div className="relative max-sm:mb-2.5 max-sm:border-b max-sm:border-white/30 max-sm:pb-2.5">
        <h6 className="mb-2 font-semibold">{judul}</h6>
        <button type="button" className="absolute top-0 right-0 text-white sm:hidden" aria-controls={id} aria-expanded={buka} aria-label={`${buka ? "Tutup" : "Buka"} daftar ${judul}`} onClick={() => setBuka((v) => !v)}>
          <Ikon nama="chevron-down" className={cx("inline-block transition-transform", buka && "rotate-180")} />
        </button>
      </div>
      <ul id={id} className={cx("sm:block", buka ? "block" : "hidden")}>{children}</ul>
    </div>
  );
}
