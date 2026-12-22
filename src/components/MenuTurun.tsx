"use client";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cx } from "@/lib/gaya";

/**
 * Menu turun: tombol pemicu dan panel di bawahnya. Tutup dengan klik di luar atau tombol Escape.
 * Isi panel tetap ada di DOM saat tertutup, supaya pilihan radio di dalamnya ikut terkirim bersama formulir.
 */
export default function MenuTurun({ pemicu, kelas, kelasPemicu, kelasPanel, tutupSaatPilih = true, children }: {
  pemicu: ReactNode; kelas?: string; kelasPemicu?: string; kelasPanel?: string; tutupSaatPilih?: boolean; children: ReactNode;
}) {
  const [buka, setBuka] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!buka) return;
    const luar = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setBuka(false);
    };
    const tombol = (e: KeyboardEvent) => {
      if (e.key === "Escape") setBuka(false);
    };
    document.addEventListener("pointerdown", luar);
    document.addEventListener("keydown", tombol);
    return () => {
      document.removeEventListener("pointerdown", luar);
      document.removeEventListener("keydown", tombol);
    };
  }, [buka]);
  // Halaman yang ditinggalkan tetap disimpan (Activity); menu jangan masih terbuka saat kembali.
  useLayoutEffect(() => () => setBuka(false), []);

  return (
    <div ref={ref} className={cx("relative", kelas)}>
      <button type="button" className={kelasPemicu} aria-haspopup="true" aria-expanded={buka} onClick={() => setBuka((v) => !v)}>{pemicu}</button>
      <div hidden={!buka} onClick={tutupSaatPilih ? () => setBuka(false) : undefined}
        className={cx("absolute z-50 mt-0.5 min-w-40 rounded-md border border-[rgb(120_120_120/0.1)] bg-white py-2 text-left shadow-lg", kelasPanel)}>
        {children}
      </div>
    </div>
  );
}
