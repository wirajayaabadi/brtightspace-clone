"use client";
import { Children, useCallback, useEffect, useRef, useState, type ReactNode } from "react";

const tombolGeser = "absolute top-[40%] z-10 hidden size-[75px] items-center justify-center rounded-full bg-white/70 pb-2 text-[50px] leading-none text-black shadow-[0_2px_10px_rgb(0_0_0/0.12)] backdrop-blur-[10px] transition-colors hover:bg-[#cb1c20] hover:text-white disabled:pointer-events-none disabled:opacity-0 md:flex";

/** Korsel mendatar: gulir dengan snap, empat kartu per layar di desktop, tombol sebelum dan sesudah di kedua sisi. */
export default function Korsel({ children, label }: { children: ReactNode; label?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [ujung, setUjung] = useState({ kiri: true, kanan: false });
  const cek = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setUjung({ kiri: el.scrollLeft <= 2, kanan: el.scrollLeft + el.clientWidth >= el.scrollWidth - 2 });
  }, []);
  useEffect(() => {
    cek();
    window.addEventListener("resize", cek);
    return () => window.removeEventListener("resize", cek);
  }, [cek]);
  const geser = (arah: number) => ref.current?.scrollBy({ left: arah * ref.current.clientWidth, behavior: "smooth" });
  return (
    <div className="relative" role="group" aria-label={label}>
      <div ref={ref} onScroll={cek} className="tanpa-batang-gulir flex snap-x snap-mandatory gap-4 overflow-x-auto px-0.5 pt-1 pb-3">
        {Children.map(children, (c) => (
          <div className="min-w-0 shrink-0 grow-0 basis-[86%] snap-start sm:basis-[calc((100%-16px)/2)] lg:basis-[calc((100%-32px)/3)] xl:basis-[calc((100%-48px)/4)]">{c}</div>
        ))}
      </div>
      <button type="button" className={`${tombolGeser} -left-[3%]`} aria-label="Sebelumnya" disabled={ujung.kiri} onClick={() => geser(-1)}>
        <span aria-hidden="true">‹</span>
      </button>
      <button type="button" className={`${tombolGeser} -right-[3%]`} aria-label="Berikutnya" disabled={ujung.kanan} onClick={() => geser(1)}>
        <span aria-hidden="true">›</span>
      </button>
    </div>
  );
}
