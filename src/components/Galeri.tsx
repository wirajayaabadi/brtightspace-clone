"use client";
import { useState } from "react";
import { fotoUrl } from "@/lib/format";
import { cx } from "@/lib/gaya";

const tombolFoto = "absolute z-10 flex items-center justify-center rounded-full bg-white/70 pb-1.5 leading-none text-black backdrop-blur-[10px] transition-colors hover:bg-[#cb1c20] hover:text-white";

/** Foto utama dengan tombol sebelum/sesudah dan deretan thumbnail, seperti korsel foto di halaman detail. */
export default function Galeri({ foto, alt, punya360 = false }: { foto: string[]; alt: string; punya360?: boolean }) {
  const [i, setI] = useState(0);
  const n = foto.length;
  const pindah = (d: number) => setI((v) => (v + d + n) % n);
  return (
    <div className="relative">
      <div className="relative aspect-video overflow-hidden rounded-t-md">
        <a href={fotoUrl(foto[i])} target="_blank" rel="noreferrer" className="block size-full" aria-label={`Buka foto ${i + 1} dari ${n} di tab baru`}>
          <img src={fotoUrl(foto[i])} alt={alt} className="size-full object-cover" />
        </a>
        {n > 1 && (
          <>
            <button type="button" className={cx(tombolFoto, "top-[45%] left-[2%] size-[50px] text-[33px] md:size-[75px] md:text-[50px]")} aria-label="Foto sebelumnya" onClick={() => pindah(-1)}><span aria-hidden="true">‹</span></button>
            <button type="button" className={cx(tombolFoto, "top-[45%] right-[2%] size-[50px] text-[33px] md:size-[75px] md:text-[50px]")} aria-label="Foto berikutnya" onClick={() => pindah(1)}><span aria-hidden="true">›</span></button>
          </>
        )}
        {punya360 && (
          <button type="button" disabled title="Tur 360° hanya ada di situs resmi"
            className="absolute right-2.5 bottom-4 z-10 inline-flex items-center gap-[0.5em] rounded-[1.5em] bg-hijau px-[1.2em] py-[0.5em] text-[clamp(0.75rem,1.5vw,1rem)] text-white opacity-65 md:right-5">
            <img src="/assets/360-degrees.svg" alt="" className="w-[1.25em] brightness-0 invert" /> Tampilkan 360°
          </button>
        )}
      </div>
      {n > 1 && (
        <div className="mt-5 flex overflow-x-auto pt-1 pb-2 [scrollbar-width:thin]">
          {foto.map((sha, k) => (
            <button type="button" key={sha} onClick={() => setI(k)} aria-label={`Foto ${k + 1}`} aria-current={k === i}
              className={cx(
                "mx-1.5 h-[54px] w-[110px] shrink-0 overflow-hidden rounded-lg border-2 transition sm:mx-2 sm:h-[60px] md:mx-2.5 md:h-[68px]",
                k === i ? "border-biru shadow-[0_0_0_2px_rgb(10_108_181/0.2)]" : "border-transparent hover:-translate-y-0.5 hover:border-biru",
              )}>
              <img src={fotoUrl(sha, true)} alt="" loading="lazy" className="size-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Foto lahan di daftar lahan: satu foto, atau korsel kecil bila lebih dari satu. */
export function FotoLahan({ foto, alt }: { foto: string[]; alt: string }) {
  const [i, setI] = useState(0);
  const n = foto.length;
  const kecil = "top-[35%] size-[50px] text-[33px]";
  return (
    <div className="relative aspect-video overflow-hidden rounded-md">
      <a href={fotoUrl(foto[i])} target="_blank" rel="noreferrer" className="block size-full" aria-label={`Buka foto ${alt} di tab baru`}>
        <img className="size-full object-cover" src={fotoUrl(foto[i], true)} alt={alt} loading="lazy" />
      </a>
      {n > 1 && (
        <>
          <button type="button" className={cx(tombolFoto, kecil, "left-[2%]")} aria-label="Foto sebelumnya" onClick={() => setI((v) => (v - 1 + n) % n)}><span aria-hidden="true">‹</span></button>
          <button type="button" className={cx(tombolFoto, kecil, "right-[2%]")} aria-label="Foto berikutnya" onClick={() => setI((v) => (v + 1) % n)}><span aria-hidden="true">›</span></button>
        </>
      )}
    </div>
  );
}
