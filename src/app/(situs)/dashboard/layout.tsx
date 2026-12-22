import type { Metadata } from "next";
import { Suspense } from "react";
import { keluar } from "@/app/aksi-akun";
import Ikon from "@/components/Ikon";
import Memuat from "@/components/Memuat";
import MenuDasbor from "@/components/MenuDasbor";
import { PERAN } from "@/lib/akun";
import { cx, tombol } from "@/lib/gaya";
import { wajibMasuk } from "@/lib/sesi";

export const metadata: Metadata = { title: "Dashboard" };

/** Kerangka dashboard: hanya untuk akun yang sudah masuk. Menu di kiri, isi di kanan. */
async function Kerangka({ children }: { children: React.ReactNode }) {
  const akun = await wajibMasuk();
  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <aside className="lg:col-span-3">
        <div className="rounded-md bg-white p-4">
          <h5 className="mb-1 font-bold">Dashboard</h5>
          <p className="mb-1 text-[13px] text-abu">{akun.nama} · {PERAN[akun.peran].toLowerCase()}</p>
          <p className="mb-4 text-[13px] break-words text-abu">{akun.email}</p>
          <MenuDasbor peran={akun.peran} />
          <form action={keluar} className="mt-4">
            <button type="submit" className={cx(tombol.garis, "w-full px-2 py-1 text-sm")}><Ikon nama="box-arrow-right" className="mr-1" /> Keluar</button>
          </form>
        </div>
      </aside>
      <div className="min-w-0 lg:col-span-9">{children}</div>
    </div>
  );
}

export default function DasborLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="wadah mb-12 pt-24">
      <Suspense fallback={<Memuat tinggi={420} />}>
        <Kerangka>{children}</Kerangka>
      </Suspense>
    </div>
  );
}
