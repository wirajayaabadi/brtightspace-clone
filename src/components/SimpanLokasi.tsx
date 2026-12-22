"use client";
import Link from "next/link";
import { useActionState } from "react";
import { saveToShortlist } from "@/app/actions/commercial";
import { EMPTY_FORM } from "@/lib/form-state";
import { cx, tombol } from "@/lib/gaya";
import Ikon from "./Ikon";

/** Tombol "Simpan lokasi" untuk tenant yang sudah masuk. Daftarnya ada di ruang kerja. */
export default function SimpanLokasi({ unitId, tersimpan }: { unitId: string; tersimpan: boolean }) {
  const [keadaan, kirim, menunggu] = useActionState(saveToShortlist, EMPTY_FORM);
  const sudah = tersimpan || keadaan.ok;
  return (
    <div data-simpan-lokasi={sudah ? "tersimpan" : "belum"}>
      {sudah ? (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="font-semibold text-hijau"><Ikon nama="bookmark-check-fill" className="mr-1" />Lokasi tersimpan</span>
          <Link href="/dashboard/shortlist" className="font-semibold text-tautan hover:underline">Lihat dan bandingkan</Link>
        </p>
      ) : (
        <form action={kirim}>
          <input type="hidden" name="unitId" value={unitId} />
          <button type="submit" disabled={menunggu} className={cx(tombol.garis, "px-4")}><Ikon nama="bookmark-plus" className="mr-1" />{menunggu ? "Menyimpan…" : "Simpan lokasi"}</button>
        </form>
      )}
      {keadaan.message && !keadaan.ok && <p className="mt-1 text-sm text-bahaya" role="alert">{keadaan.message}</p>}
    </div>
  );
}
