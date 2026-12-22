import Link from "next/link";
import type { Lahan, Spbu } from "@/lib/data";
import { bilangan, fotoUrl, rupiah, urlLahan, urlSpbu } from "@/lib/format";
import { cx, lencana, tombol } from "@/lib/gaya";
import Ikon from "./Ikon";

const kartu = "h-full rounded-md bg-white p-4 transition-shadow hover:shadow-kartu";
const teksKecil = "lg:max-xl:text-xs";

function HargaDanDetail({ label, harga, href }: { label: string; harga: number | null; href: string }) {
  return (
    <div className="mt-4 grid grid-cols-2 gap-6">
      <div>
        <p className={cx("mt-[7px] text-black/50", teksKecil)}>{label}</p>
        <h6 className="lg:max-xl:text-[13px]">{rupiah(harga)}</h6>
      </div>
      <div className="mt-2">
        <Link href={href} className={cx(tombol.biru, "w-full")}>Detail</Link>
      </div>
    </div>
  );
}

export function KartuSpbu({ s, judul }: { s: Spbu; judul?: string }) {
  const tersedia = s.lahanTersedia > 0;
  return (
    <article className={kartu}>
      <div className="mb-2 flex items-center gap-1">
        <h5 className="min-w-0 flex-1 truncate">{judul ?? s.nomor}</h5>
        <span className={cx(lencana, "text-xs", tersedia ? "bg-hijau" : "bg-bahaya")}>{tersedia ? "Tersedia" : "Tersewa"}</span>
      </div>
      <p className={cx("mb-4 truncate", teksKecil)}>{s.alamat}</p>
      <div className="aspect-video overflow-hidden rounded-md">
        <img className="size-full object-cover" src={fotoUrl(s.foto[0], true)} alt={`Foto ${s.nama}`} loading="lazy" />
      </div>
      <HargaDanDetail label="Mulai Dari:" harga={s.hargaMin} href={urlSpbu(s.id)} />
    </article>
  );
}

export function KartuLahan({ l, s }: { l: Lahan; s: Spbu }) {
  const tersedia = l.status === "Tersedia";
  return (
    <article className={kartu}>
      <div className="relative aspect-video overflow-hidden rounded-md">
        <img className="size-full object-cover" src={fotoUrl(l.foto[0] ?? s.foto[0], true)} alt={`Foto lahan ${l.kode}`} loading="lazy" />
        <span className={cx(lencana, "absolute right-0 bottom-0 m-2.5 text-xs", tersedia ? "bg-hijau" : "bg-bahaya")}>{l.status}</span>
      </div>
      <h5 className="mt-4 mb-2 truncate text-sm">{l.kode}</h5>
      <p className={cx("mb-4 truncate", teksKecil)}>{s.alamat}</p>
      <div className="grid grid-cols-3 rounded-md border border-[#e9ecef] bg-[#fcfcfd] p-2 text-sm text-[#495057] lg:max-xl:text-center">
        <div className="border-r border-garis px-1"><Ikon nama="rulers" className="lg:max-xl:block" /> {bilangan(l.luas)} m²</div>
        <div className="border-r border-garis px-1"><Ikon nama="lightning" className="lg:max-xl:block" /> {bilangan(l.daya)} w</div>
        <div className="px-1"><Ikon nama="clock" className="lg:max-xl:block" /> {l.periode}</div>
      </div>
      <HargaDanDetail label="Harga Sewa:" harga={l.harga} href={urlLahan(s.id, l.id)} />
    </article>
  );
}

export function KartuKota({ nama, gambar, kotaId }: { nama: string; gambar: string; kotaId: string }) {
  return (
    <Link href={`/list/spbu?IdKota=${kotaId}`} className="group relative block h-[150px] overflow-hidden rounded-md bg-white text-center">
      <img src={gambar} alt="" loading="lazy" className="absolute top-1/2 left-1/2 w-full -translate-1/2 object-cover" />
      <span className="absolute inset-0 z-[1] bg-black/30 group-hover:backdrop-blur-[5px]"></span>
      <span className="absolute top-1/2 left-1/2 z-[2] -translate-1/2 text-white">{nama}</span>
      <img src="/assets/inframe-logo.svg" alt="" className="absolute right-2 bottom-2 z-[2] h-auto w-11 opacity-90" />
    </Link>
  );
}

/** Kartu ikon dan label: area sekitar SPBU, bidang usaha mitra. */
export function KartuIkon({ href, gambar, nama }: { href: string; gambar: string; nama: string }) {
  return (
    <Link href={href} className="flex min-h-[110px] flex-col items-center justify-center gap-2 rounded-md bg-white px-3 py-4 text-center text-tinta transition-transform hover:scale-[1.02] hover:shadow-[0_0_0_0.15rem_rgb(170_194_54/0.4)] sm:min-h-[130px] sm:gap-2.5 sm:px-4 sm:py-5">
      <img src={gambar} alt="" loading="lazy" className="h-auto w-10 sm:w-[50px]" />
      <p className="leading-[1.3]">{nama}</p>
    </Link>
  );
}
