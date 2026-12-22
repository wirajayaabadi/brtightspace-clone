"use client";
import Link from "next/link";
import { useEffect, useState, type KeyboardEvent } from "react";
import { cx, tombol } from "@/lib/gaya";
import Ikon from "./Ikon";

export type BarisTampil = { id: string; kategori: string; sub: string; aktual: number; harapan: number; gap: string; kurang: boolean };
type Sisi = "merah" | "biru";
const TAB: { id: Sisi; nama: string; kosong: string }[] = [
  { id: "merah", nama: "Red Ocean", kosong: "Data tidak tersedia" },
  { id: "biru", nama: "Blue Ocean", kosong: "Data tidak tersedia" },
];
const BARIS_PRATINJAU = 3;

function acak(baris: BarisTampil[]): BarisTampil[] {
  const k = baris.slice();
  for (let i = k.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [k[i], k[j]] = [k[j], k[i]];
  }
  return k.slice(0, BARIS_PRATINJAU);
}

/**
 * Dua tab Best Use Recommendation.
 * `pratinjau` (akun yang belum menjadi tenant): seperti di situs asli, tiap tab menampilkan tiga baris yang diambil
 * acak dari sepuluh baris teratas dan diacak lagi setiap tab dibuka, dengan tombol "Become Tenant to See More".
 */
export default function TabBestUse({ baris, pratinjau }: { baris: Record<Sisi, BarisTampil[]>; pratinjau: boolean }) {
  const [aktif, setAktif] = useState<Sisi>("merah");
  // Acakan hanya dibuat di peramban (setelah terpasang), supaya HTML dari server dan peramban tidak berbeda.
  const [terpilih, setTerpilih] = useState<Record<Sisi, BarisTampil[]> | null>(null);
  useEffect(() => {
    if (pratinjau) setTerpilih({ merah: acak(baris.merah), biru: acak(baris.biru) });
  }, [baris, pratinjau]);
  const buka = (sisi: Sisi) => {
    setAktif(sisi);
    if (pratinjau) setTerpilih((t) => ({ merah: t?.merah ?? [], biru: t?.biru ?? [], [sisi]: acak(baris[sisi]) }));
  };
  const pindah = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const lain: Sisi = aktif === "merah" ? "biru" : "merah";
    buka(lain);
    document.getElementById(`tab-bestuse-${lain}`)?.focus();
  };
  return (
    <div className="bg-[#f3f6fb] p-4 sm:p-6">
      <div className="mb-4 flex gap-6" role="tablist" aria-label="Best Use Recommendation">
        {TAB.map((t) => (
          <button key={t.id} type="button" role="tab" id={`tab-bestuse-${t.id}`} aria-selected={aktif === t.id} aria-controls={`panel-bestuse-${t.id}`}
            tabIndex={aktif === t.id ? 0 : -1} onClick={() => buka(t.id)} onKeyDown={pindah}
            className={cx("border-b-[3px] pb-2 text-base font-semibold transition-colors", aktif === t.id ? "border-[#b12025] text-[#b12025]" : "border-transparent text-[#6b7285] hover:text-tinta")}>
            {t.nama}
          </button>
        ))}
      </div>
      {TAB.map((t) => {
        const isi = pratinjau ? terpilih?.[t.id] : baris[t.id];
        return (
          <div key={t.id} role="tabpanel" id={`panel-bestuse-${t.id}`} aria-labelledby={`tab-bestuse-${t.id}`} hidden={aktif !== t.id} className="bg-white">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[540px] text-center text-sm">
                <thead className="bg-[#cfe2ff] text-xs font-bold tracking-wide uppercase">
                  <tr>
                    <th scope="col" className="px-3 py-3.5">Pertamina Category</th>
                    <th scope="col" className="px-3 py-3.5">Pertamina Sub-Category</th>
                    <th scope="col" className="px-3 py-3.5">Actual</th>
                    <th scope="col" className="px-3 py-3.5">Expected</th>
                    <th scope="col" className="px-3 py-3.5">Gap %</th>
                  </tr>
                </thead>
                <tbody>
                  {!isi && <tr className="border-b border-garis"><td colSpan={5} className="px-3 py-4 text-abu">Memuat data…</td></tr>}
                  {isi?.length === 0 && <tr className="border-b border-garis"><td colSpan={5} className="px-3 py-4 text-abu">{t.kosong}</td></tr>}
                  {isi?.map((b) => (
                    <tr key={b.id} className="border-b border-garis" data-baris>
                      <th scope="row" className="px-3 py-2.5 font-semibold">{b.kategori}</th>
                      <td className="px-3 py-2.5">{b.sub}</td>
                      <td className="px-3 py-2.5 font-semibold">{b.aktual}</td>
                      <td className="px-3 py-2.5 font-semibold">{b.harapan}</td>
                      <td className={cx("px-3 py-2.5 font-semibold", b.kurang && "text-bahaya")}>{b.gap}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {pratinjau && (
              <div className="p-4 text-center">
                <Link href="/mitra" className={cx(tombol.merah, "px-6 py-2 font-semibold")}><Ikon nama="lock-fill" /> Become Tenant to See More</Link>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
