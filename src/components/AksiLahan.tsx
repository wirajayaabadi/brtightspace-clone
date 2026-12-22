import Link from "next/link";
import { getActor } from "@/lib/auth";
import type { Lahan, Spbu } from "@/lib/data";
import { cx, tombol } from "@/lib/gaya";
import { shortlistedIds } from "@/modules/inventory/index";
import { listMandates } from "@/modules/platform/index";
import Ikon from "./Ikon";
import SimpanLokasi from "./SimpanLokasi";

/**
 * Jembatan dari halaman publik ke ruang kerja, menurut peran yang sedang masuk:
 * tenant menyimpan lokasi, dealer pemegang mandat dan NFR membuka pengelolaan unit.
 * Tautan hanya memudahkan: hak membuka ruang kerja diperiksa lagi di sana.
 * Membaca sesi, jadi pemanggil membungkusnya dengan <Suspense>.
 */
export default async function AksiLahan({ l, s }: { l?: Lahan; s: Spbu }) {
  const akun = await getActor();
  if (!akun) {
    if (!l) return null;
    return (
      <p className="text-sm" data-aksi-lahan="tamu">
        <button type="button" data-buka-login className="font-semibold text-tautan hover:underline"><Ikon nama="bookmark-plus" className="mr-1" />Masuk untuk menyimpan lokasi ini</button>
      </p>
    );
  }
  if (akun.role === "tenant") {
    if (!l) return null;
    const tersimpan = (await shortlistedIds(akun.accountId)).has(l.id);
    return <div data-aksi-lahan="tenant"><SimpanLokasi unitId={l.id} tersimpan={tersimpan} /></div>;
  }
  const nfr = akun.role === "officer" || akun.role === "manager";
  const bermandat = akun.role === "dealer" && (await listMandates(akun)).some((m) => m.status === "active" && m.station.id === s.uuid);
  if (!nfr && !bermandat) return null;
  return (
    <p data-aksi-lahan={nfr ? "nfr" : "dealer"}>
      <Link href={l ? `/dashboard/units/${l.uuid}` : `/dashboard/stations/${s.uuid}`} className={cx(tombol.garis, "px-4")}>
        <Ikon nama="pencil-square" className="mr-1" />{l ? "Kelola unit ini di ruang kerja" : "Kelola aset SPBU ini di ruang kerja"}
      </Link>
    </p>
  );
}
