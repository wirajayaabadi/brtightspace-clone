import type { Metadata } from "next";
import { ubahAktifAkun } from "@/app/aksi-akun";
import { FormTambahAkun, TombolGantiSandi } from "@/components/KelolaAkun";
import { daftarAkun, PERAN, type Peran } from "@/lib/akun";
import { data } from "@/lib/data";
import { cx, tombol } from "@/lib/gaya";
import { wajibAdmin } from "@/lib/sesi";

export const metadata: Metadata = { title: "Kelola akun" };
const tanggal = (iso: string) => new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
const sel = "border-b border-garis px-2 py-2 text-left align-middle";

export default async function Admin() {
  const saya = await wajibAdmin();
  const akun = daftarAkun();
  const aktif = akun.filter((a) => a.aktif);
  const d = data();

  return (
    <>
      <h2 className="mb-1 font-bold">Kelola akun</h2>
      <p className="mb-6 text-base text-abu">Akun replika untuk admin, tenant, dan pengelola SPBU. Hanya admin yang bisa membuka halaman ini.</p>

      <section className="mb-6 rounded-md bg-white p-4">
        <h5 className="mb-4">Tambah akun</h5>
        <FormTambahAkun />
      </section>

      <section className="rounded-md bg-white p-4">
        <h5 className="mb-1">Akun</h5>
        <p className="mb-4 text-[13px] text-abu">{aktif.length} akun aktif: {(Object.keys(PERAN) as Peran[]).map((p) => `${aktif.filter((a) => a.peran === p).length} ${PERAN[p].toLowerCase()}`).join(", ")}.</p>
        <div className="overflow-x-auto">
          <table className="w-full text-base">
            <thead>
              <tr>
                <th className={cx(sel, "font-bold")}>Nama</th><th className={cx(sel, "font-bold")}>Email</th><th className={cx(sel, "font-bold")}>Peran</th>
                <th className={cx(sel, "font-bold")}>Dibuat</th><th className={cx(sel, "font-bold")}>Status</th><th className={sel}><span className="sr-only">Tindakan</span></th>
              </tr>
            </thead>
            <tbody>
              {akun.map((a) => (
                <tr key={a.id} className={a.aktif ? "" : "text-abu"}>
                  <td className={sel}>{a.nama}{a.id === saya.id && <span className="ml-1 rounded-md bg-[#f8f9fa] px-2 py-0.5 text-xs font-bold">Anda</span>}</td>
                  <td className={sel}><code>{a.email}</code></td>
                  <td className={sel}>
                    {PERAN[a.peran]}
                    {a.peran === "spbu" && <div className="text-sm text-abu">{d.spbuById.get(a.spbuId ?? "")?.nama ?? "SPBU tidak ditemukan"}</div>}
                  </td>
                  <td className={cx(sel, "whitespace-nowrap")}>{tanggal(a.dibuat)}</td>
                  <td className={sel}>{a.aktif ? "Aktif" : "Nonaktif"}</td>
                  <td className={sel}>
                    <div className="flex items-start justify-end gap-2">
                      <TombolGantiSandi id={a.id} nama={a.nama} />
                      {a.id !== saya.id && (
                        <form action={ubahAktifAkun}>
                          <input type="hidden" name="id" value={a.id} />
                          <input type="hidden" name="aktif" value={a.aktif ? "0" : "1"} />
                          <button type="submit" className={cx(tombol.garis, "px-2 py-1 text-sm whitespace-nowrap")}>{a.aktif ? "Nonaktifkan" : "Aktifkan"}</button>
                        </form>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-4 text-[13px] text-abu">Akun disimpan di <code>data/akun.json</code> di komputer ini. Ini akun replika, bukan akun Brightspace atau Pertamina.</p>
      </section>
    </>
  );
}
