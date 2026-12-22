import type { ReactNode } from "react";
import type { Lahan } from "@/lib/data";
import { rupiah } from "@/lib/format";
import { cx, lencana } from "@/lib/gaya";

/**
 * Tampilan status, tarif dan asal data lahan di marketplace. Satu sumber untuk kartu, daftar,
 * detail dan peta, supaya label yang sama selalu berarti hal yang sama.
 *
 * Nilai yang tidak tercatat ditulis "Belum tersedia". Tidak pernah ditampilkan sebagai 0.
 */

export const BELUM = "Belum tersedia";

/** Warna label status. Hijau dan merah mengikuti Brightspace; dua label baru memakai biru dan jingga. */
export const WARNA_STATUS: Record<Lahan["label"], string> = {
  available: "bg-hijau", occupied: "bg-bahaya", upcoming: "bg-biru", needs_confirmation: "bg-[#b45309]", not_offered: "bg-abu",
};
/** Warna yang sama untuk status yang hanya dikenal lewat teksnya (peta). */
export const warnaTeksStatus = (status: string): string =>
  status === "Tersedia" ? "bg-hijau" : status === "Tersewa" ? "bg-bahaya" : status === "Akan tersedia" ? "bg-biru" : status === "Perlu konfirmasi" ? "bg-[#b45309]" : "bg-abu";

export function LencanaStatus({ l, kelas }: { l: Lahan; kelas?: string }) {
  return <span className={cx(lencana, kelas, WARNA_STATUS[l.label])} data-label={l.label}>{l.status}</span>;
}

/** Lencana kecil untuk catatan simulasi: data uji, bukan data aktual. */
export function LencanaSimulasi({ kelas }: { kelas?: string }) {
  return <span className={cx("inline-block rounded-[25px] border border-abu px-2 py-[0.2em] text-[11px] leading-none font-semibold whitespace-nowrap text-abu", kelas)} data-simulasi>Data simulasi</span>;
}

/** Angka dengan satuannya, atau "Belum tersedia". */
export const nilai = (n: number | null | undefined, satuan: string): string => (n === null || n === undefined ? BELUM : `${n} ${satuan}`);
/** Untuk ruang sempit di kartu: tanda pisah dengan keterangan, bukan angka nol. */
export function NilaiRingkas({ n, satuan }: { n: number | null; satuan: string }) {
  return n === null ? <span title={BELUM} aria-label={BELUM}>–</span> : <>{n} {satuan}</>;
}

const TANGGAL = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jakarta" });
export const tanggal = (iso: string | null | undefined): string => {
  if (!iso) return "";
  const t = new Date(iso.length === 10 ? `${iso}T00:00:00+07:00` : iso);
  return Number.isNaN(t.getTime()) ? "" : TANGGAL.format(t);
};

const MODE: Record<string, string> = { negotiable: "Dapat dinegosiasikan", starting_from: "Mulai dari", range: "Rentang", listed: "", fixed: "" };

/** Tarif sebagai teks: jenisnya, nilainya, periodenya. "Atas permintaan" dan "Belum tersedia" adalah kata, bukan angka. */
export function teksTarif(l: Lahan): { awalan: string; nilai: string; periode: string; ada: boolean } {
  const t = l.tarif;
  if (!t) return { awalan: "", nilai: BELUM, periode: "", ada: false };
  if (t.mode === "on_request" || t.amount === null) return { awalan: "", nilai: "Atas permintaan", periode: "", ada: false };
  const angka = t.mode === "range" && t.upperAmount !== null ? `${rupiah(t.amount)} – ${rupiah(t.upperAmount)}` : rupiah(t.amount);
  return { awalan: t.mode === "range" ? "" : MODE[t.mode] ?? "", nilai: angka, periode: l.periode, ada: true };
}

/** Tarif di kartu: label kecil di atas, nilai di bawah. */
export function TarifKartu({ l, kelasLabel, kelasNilai }: { l: Lahan; kelasLabel?: string; kelasNilai?: string }) {
  const t = teksTarif(l);
  return (
    <>
      <p className={kelasLabel}>{t.awalan === "Mulai dari" ? "Mulai Dari:" : "Harga Sewa:"}</p>
      <h6 className={kelasNilai} data-tarif-mode={l.tarif?.mode ?? "none"}>{t.nilai}{t.awalan === "Dapat dinegosiasikan" && <span className="block text-[11px] font-normal text-abu">dapat dinegosiasikan</span>}</h6>
    </>
  );
}

/** Asal data dan tingkat pemeriksaannya: kata, sumber dan tanggal. Bukan skor. */
export function AsalData({ sumber, tanggalData, terverifikasi, simulasi, children }: { sumber: string; tanggalData: string | null; terverifikasi: boolean; simulasi?: boolean; children?: ReactNode }) {
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-abu" data-asal-data={terverifikasi ? "verified" : "unverified"}>
      <span className={cx("inline-block rounded-[25px] px-2 py-[0.25em] text-[11px] leading-none font-semibold text-white", terverifikasi ? "bg-hijau" : "bg-abu")}>{terverifikasi ? "Terverifikasi" : "Belum diverifikasi"}</span>
      {simulasi && <LencanaSimulasi />}
      <span>Sumber: {sumber}{tanggalData ? `, keadaan per ${tanggal(tanggalData)}` : ""}</span>
      {children}
    </p>
  );
}

/** Keterangan di bawah status: kapan tersedia, atau bahwa ketersediaannya masih dikonfirmasi. */
export function KeteranganStatus({ l }: { l: Lahan }) {
  if (l.label === "upcoming") {
    const kapan = tanggal(l.tersediaMulai);
    return (
      <p className="text-sm" data-akan-tersedia={l.ketersediaanTerverifikasi ? "verified" : "indicative"}>
        {!kapan ? "Tanggal tersedia belum dipastikan."
          : l.ketersediaanTerverifikasi ? <>Tersedia mulai <strong>{kapan}</strong>.</>
          : <>Perkiraan tersedia mulai <strong>{kapan}</strong>. Tanggal ini indikatif dan belum diverifikasi pengelola SPBU.</>}
      </p>
    );
  }
  if (l.label === "needs_confirmation") return <p className="text-sm" data-perlu-konfirmasi>Ketersediaan lahan ini sedang dikonfirmasi ke pengelola SPBU.</p>;
  return null;
}
