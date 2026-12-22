"use client";
import { useActionState, useState } from "react";
import { gantiSandiAkun, tambahAkun, type HasilAkun } from "@/app/aksi-akun";
import { cx, label, tombol } from "@/lib/gaya";

const AWAL: HasilAkun = { galat: null, sandi: null, email: null };
const kodeSandi = "inline-block rounded-lg border border-dashed border-biru bg-white px-3.5 py-1.5 font-mono font-bold tracking-[0.08em] select-all";

/** Password hanya tampil sekali, tepat setelah dibuat. Yang disimpan hanya hash-nya. */
function SandiBaru({ h }: { h: HasilAkun }) {
  if (!h.sandi) return null;
  return (
    <div className="mt-4 rounded-md border border-[#a3cfbb] bg-[#d1e7dd] p-4 text-base text-[#0a3622]" role="status">
      <p className="mb-2 text-base">Password untuk <b>{h.email}</b>. Catat sekarang; password ini tidak bisa ditampilkan lagi.</p>
      <span className={cx(kodeSandi, "text-xl")}>{h.sandi}</span>
      <p className="mt-2 text-sm">Sampaikan langsung ke orangnya. Bila hilang, buat password baru dengan &quot;Ganti password&quot;.</p>
    </div>
  );
}

export function FormTambahAkun() {
  const [h, aksi, menunggu] = useActionState(tambahAkun, AWAL);
  const [peran, setPeran] = useState("tenant");
  return (
    <form action={aksi}>
      <div className="grid items-end gap-2 md:grid-cols-3">
        <div>
          <label className={label} htmlFor="akun-nama">Nama</label>
          <input id="akun-nama" name="nama" className="isian" maxLength={60} required placeholder="Misalnya: Tenant Kopi 1" />
        </div>
        <div>
          <label className={label} htmlFor="akun-email">Email</label>
          <input id="akun-email" name="email" type="email" className="isian" maxLength={80} required autoCapitalize="none" spellCheck={false} autoComplete="off" placeholder="tenant.kopi1@brightspace.test" />
        </div>
        <div>
          <label className={label} htmlFor="akun-peran">Peran</label>
          <select id="akun-peran" name="peran" className="isian isian-pilih" value={peran} onChange={(e) => setPeran(e.target.value)}>
            <option value="tenant">Tenant</option>
            <option value="spbu">Pengelola SPBU</option>
            <option value="admin">Admin</option>
          </select>
        </div>
        {peran === "spbu" && (
          <div>
            <label className={label} htmlFor="akun-spbu">Nomor SPBU</label>
            <input id="akun-spbu" name="nomorSpbu" className="isian" inputMode="numeric" required placeholder="Misalnya: 3113701" />
          </div>
        )}
        <div>
          <button type="submit" className={cx(tombol.utama, "w-full")} disabled={menunggu}>{menunggu ? "Membuat…" : "Buat akun"}</button>
        </div>
      </div>
      <p className="mt-2 text-sm text-abu">Password dibuat sistem dan tampil sekali. Pengguna tidak memilih password sendiri.</p>
      {h.galat && <div className="mt-4 rounded-md border border-[#f1aeb5] bg-[#f8d7da] px-4 py-2 text-base text-[#58151c]" role="alert">{h.galat}</div>}
      <SandiBaru h={h} />
    </form>
  );
}

export function TombolGantiSandi({ id, nama }: { id: string; nama: string }) {
  const [h, aksi, menunggu] = useActionState(gantiSandiAkun, AWAL);
  return (
    <form action={aksi} onSubmit={(e) => { if (!window.confirm(`Ganti password ${nama}? Password lama langsung tidak berlaku dan akun itu keluar dari semua sesi.`)) e.preventDefault(); }}>
      <input type="hidden" name="id" value={id} />
      <button type="submit" className={cx(tombol.garis, "px-2 py-1 text-sm whitespace-nowrap")} disabled={menunggu}>Ganti password</button>
      {h.galat && <div className="mt-1 text-sm text-bahaya" role="alert">{h.galat}</div>}
      {h.sandi && <div className="mt-2" role="status"><span className={cx(kodeSandi, "text-[15px]")}>{h.sandi}</span><div className="text-sm text-abu">Catat sekarang.</div></div>}
    </form>
  );
}
