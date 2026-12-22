import Link from "next/link";
import { PERAN } from "@/lib/akun";
import { data } from "@/lib/data";
import { urlSpbu } from "@/lib/format";
import { tombol } from "@/lib/gaya";
import { wajibMasuk } from "@/lib/sesi";

const tanggal = (iso: string) => new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });

/** Ringkasan akun yang sedang masuk. Fitur per peran ditambahkan sebagai halaman lain di bawah /dashboard. */
export default async function Dasbor() {
  const akun = await wajibMasuk();
  const spbu = akun.spbuId ? data().spbuById.get(akun.spbuId) : undefined;
  return (
    <>
      <h2 className="mb-1 font-bold">Halo, {akun.nama}</h2>
      <p className="mb-6 text-base text-abu">Anda masuk dengan akun replika, bukan akun Brightspace atau Pertamina.</p>
      <section className="rounded-md bg-white p-4">
        <h5 className="mb-4">Akun Anda</h5>
        <dl className="grid gap-x-6 gap-y-3 text-base sm:grid-cols-[max-content_1fr]">
          <dt className="text-abu">Nama</dt><dd>{akun.nama}</dd>
          <dt className="text-abu">Email</dt><dd className="break-words">{akun.email}</dd>
          <dt className="text-abu">Peran</dt><dd>{PERAN[akun.peran]}</dd>
          {akun.peran === "spbu" && (
            <>
              <dt className="text-abu">SPBU</dt>
              <dd>{spbu ? <Link href={urlSpbu(spbu.id)} className="text-tautan hover:underline">{spbu.nama}</Link> : "SPBU tidak ditemukan di data replika"}</dd>
            </>
          )}
          <dt className="text-abu">Dibuat</dt><dd>{tanggal(akun.dibuat)}</dd>
        </dl>
      </section>
      <section className="mt-6 rounded-md bg-white p-4">
        <h5 className="mb-2">Mulai dari sini</h5>
        <p className="mb-4 text-base text-abu">Semua SPBU dan lahan bisa dilihat tanpa masuk. Dashboard ini tempat fitur per peran ditambahkan.</p>
        <div className="flex flex-wrap gap-2">
          <Link href="/list/lahan" className={tombol.biru}>Cari lahan</Link>
          <Link href="/list/spbu" className={tombol.garis}>Cari SPBU</Link>
          {akun.peran === "admin" && <Link href="/dashboard/admin" className={tombol.garis}>Kelola akun</Link>}
        </div>
      </section>
    </>
  );
}
