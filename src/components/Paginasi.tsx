import Link from "next/link";
import { cx } from "@/lib/gaya";

const sel = "block border border-garis px-3 py-1.5 text-base";
const butir = "-ml-px first:ml-0";

/** Paginasi seperti di daftar Brightspace. `dasar` adalah query tanpa parameter Page. */
export default function Paginasi({ jalur, dasar, halaman, jumlah }: { jalur: string; dasar: URLSearchParams; halaman: number; jumlah: number }) {
  if (jumlah <= 1) return null;
  const ke = (n: number) => {
    const q = new URLSearchParams(dasar);
    q.set("Page", String(n));
    return `${jalur}?${q.toString()}`;
  };
  const awal = Math.max(1, Math.min(halaman - 2, jumlah - 4));
  const nomor = Array.from({ length: Math.min(5, jumlah) }, (_, i) => awal + i);
  const panah = (label: string, tanda: string, tujuan: number, mati: boolean, sudut: string) =>
    mati ? (
      <span className={cx(sel, sudut, "bg-[#e9ecef] text-abu")} aria-disabled="true"><span aria-hidden="true">{tanda}</span><span className="sr-only">{label}</span></span>
    ) : (
      <Link className={cx(sel, sudut, "bg-white text-tautan hover:bg-[#f8f9fa]")} href={ke(tujuan)} aria-label={label}><span aria-hidden="true">{tanda}</span></Link>
    );
  return (
    <nav aria-label="Halaman">
      <ul className="mb-12 flex justify-center">
        <li className={butir}>{panah("Sebelumnya", "«", halaman - 1, halaman <= 1, "rounded-l-md")}</li>
        {nomor.map((n) => (
          <li key={n} className={butir}>
            <Link href={ke(n)} aria-current={n === halaman ? "page" : undefined}
              className={cx(sel, n === halaman ? "relative z-[1] border-tautan bg-tautan text-white" : "bg-white text-tautan hover:bg-[#f8f9fa]")}>{n}</Link>
          </li>
        ))}
        <li className={butir}>{panah("Berikutnya", "»", halaman + 1, halaman >= jumlah, "rounded-r-md")}</li>
      </ul>
    </nav>
  );
}
