"use client";
import Form from "next/form";
import { useId, useState, type ReactNode } from "react";
import { cx, tombol } from "@/lib/gaya";
import Ikon from "./Ikon";
import MenuTurun from "./MenuTurun";

const tab = "rounded-full px-6 py-3 text-base transition max-sm:flex-1";
const tombolTampilkan = "rounded-md border border-tinta bg-tinta px-6 py-2 font-medium text-white transition enabled:hover:-translate-y-px enabled:hover:bg-[#0d1117] enabled:hover:shadow-[0_4px_12px_rgb(33_37_41/0.2)] disabled:cursor-not-allowed disabled:border-abu disabled:bg-abu disabled:opacity-70";

/** Kotak cari di beranda: dua tab (kota, kode SPBU). Tombol Tampilkan aktif setelah isian terisi, seperti di situs asli. */
export function CariBeranda({ kota }: { kota: { id: string; nama: string }[] }) {
  const [mode, setMode] = useState<"kota" | "kode">("kota");
  const [idKota, setIdKota] = useState("");
  const [kode, setKode] = useState("");
  const tabs = [{ id: "kota", nama: "Cari Kota" }, { id: "kode", nama: "Cari Kode" }] as const;
  return (
    <div className="relative z-30 mx-auto -mt-[150px] max-w-[800px] rounded-md bg-white/80 p-[15px] shadow-melayang backdrop-blur-[10px]">
      <div className="mb-4 flex justify-center gap-2.5" role="tablist" aria-label="Cara mencari">
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" id={`tab-${t.id}`} aria-selected={mode === t.id} aria-controls={`panel-${t.id}`} onClick={() => setMode(t.id)}
            className={cx(tab, mode === t.id ? "bg-merah/90 text-white shadow-[0_2px_8px_rgb(237_28_35/0.3)]" : "bg-white/20 text-arang hover:bg-white/40 hover:text-merah")}>
            {t.nama}
          </button>
        ))}
      </div>
      <div className="mt-4">
        <div role="tabpanel" id="panel-kota" aria-labelledby="tab-kota" hidden={mode !== "kota"}>
          <Form action="/list/lahan">
            <select className="isian isian-pilih" name="IdKota" value={idKota} onChange={(e) => setIdKota(e.target.value)} aria-label="Kota">
              <option value="">Cari ruang usaha berdasarkan Kota</option>
              {kota.map((k) => <option key={k.id} value={k.id}>{k.nama}</option>)}
            </select>
            <div className="mt-4"><button type="submit" className={tombolTampilkan} disabled={!idKota}>Tampilkan</button></div>
          </Form>
        </div>
        <div role="tabpanel" id="panel-kode" aria-labelledby="tab-kode" hidden={mode !== "kode"}>
          <Form action="/list/lahan">
            <input type="text" className="isian" name="NoSPBU" value={kode} onChange={(e) => setKode(e.target.value)} placeholder="Cari ruang usaha berdasarkan Kode SPBU" aria-label="Kode SPBU" />
            <div className="mt-4"><button type="submit" className={tombolTampilkan} disabled={!kode.trim()}>Tampilkan</button></div>
          </Form>
        </div>
      </div>
    </div>
  );
}

/** Baris "Filter | Urutkan" dan saringan lanjutan yang bisa dilipat. Isian yang terlipat tetap ikut terkirim. */
export function LipatSaring({ urutkan, children }: { urutkan: ReactNode; children: ReactNode }) {
  const [buka, setBuka] = useState(true);
  const id = useId();
  return (
    <>
      <div className="my-4 flex max-sm:text-center">
        <button type="button" className={cx(tombol.polos, "max-sm:flex-1")} aria-controls={id} aria-expanded={buka} onClick={() => setBuka((v) => !v)}>
          <Ikon nama="funnel" className="mr-1" /> Filter
        </button>
        {urutkan}
      </div>
      <div id={id} hidden={!buka}>{children}</div>
    </>
  );
}

/** Menu Urutkan: pilihan radio di dalam formulir saring; memilih langsung mengirim formulir. */
export function Urutkan({ nama, nilai, pilihan }: { nama: string; nilai: string; pilihan: { nilai: string; label: string }[] }) {
  return (
    <MenuTurun kelas="max-sm:flex-1" kelasPemicu={cx(tombol.polos, "max-sm:w-full")} pemicu={<><Ikon nama="sort-down" className="mr-1" /> Urutkan</>}>
      <ul>
        {pilihan.map((p) => (
          <li key={p.nilai}>
            <label className="flex cursor-pointer items-center gap-2 px-[15px] py-[7px] text-sm whitespace-nowrap hover:bg-[#f8f9fa]">
              <input className="size-4 accent-tautan" type="radio" name={nama} value={p.nilai} defaultChecked={nilai === p.nilai} onChange={(e) => e.currentTarget.form?.requestSubmit()} />
              {p.label}
            </label>
          </li>
        ))}
      </ul>
    </MenuTurun>
  );
}

/** Tombol "Lokasi Saya": mengisi Lat dan Long di formulir lalu mengirimnya. Lokasi hanya dipakai untuk mengurutkan hasil. */
export function LokasiSaya() {
  const [pesan, setPesan] = useState("");
  const minta = (tombolIni: HTMLButtonElement) => {
    const form = tombolIni.form;
    if (!form || !navigator.geolocation) return setPesan("Peramban ini tidak mendukung lokasi.");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        (form.elements.namedItem("Lat") as HTMLInputElement).value = p.coords.latitude.toFixed(5);
        (form.elements.namedItem("Long") as HTMLInputElement).value = p.coords.longitude.toFixed(5);
        form.requestSubmit();
      },
      () => setPesan("Lokasi tidak diizinkan. Izinkan akses lokasi di peramban, lalu coba lagi."),
    );
  };
  return (
    <>
      <button type="button" className={cx(tombol.garis, "px-6")} onClick={(e) => minta(e.currentTarget)}>
        <Ikon nama="geo-alt" className="text-sm" /> <span className="text-sm">Lokasi Saya</span>
      </button>
      {pesan && <span className="self-center text-sm text-bahaya" role="alert">{pesan}</span>}
    </>
  );
}
