import type { Lahan, Sekitar, Spbu } from "@/lib/data";
import { BELUM, nilai } from "./Status";
import { cx } from "@/lib/gaya";

const IKON_FASILITAS: [RegExp, string][] = [
  [/cctv/i, "cctv"], [/atm/i, "atm"], [/mushola|masjid/i, "mosque"], [/parkir/i, "parking"],
  [/merokok/i, "smoking"], [/toilet/i, "toilet"], [/wifi/i, "wifi"],
];
export const ikonFasilitas = (nama: string) => IKON_FASILITAS.find(([pola]) => pola.test(nama))?.[1] ?? null;

export function Fasilitas({ s }: { s: Spbu }) {
  if (s.fasilitas.length === 0) return null;
  return (
    <div className="mb-4">
      <h5 className="mb-4">Fasilitas</h5>
      <ul className="grid gap-x-1 md:grid-cols-2 lg:grid-cols-3">
        {s.fasilitas.map((f) => {
          const ikon = ikonFasilitas(f);
          return (
            <li key={f} className="mb-4 text-sm">
              {ikon && <img src={`/assets/fasility/${ikon}.png`} alt="" width={24} className="mr-2 inline-block" />}{f}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function DaftarSekitar({ daftar }: { daftar: Sekitar[] }) {
  if (daftar.length === 0) return null;
  return (
    <div>
      <h5 className="mb-4">Area Sekitar</h5>
      <ul className="grid gap-x-6 lg:grid-cols-2">
        {daftar.map((a, i) => (
          <li className="flex" key={`${a.nama}-${i}`}>
            <img src={`/assets/categories/${a.kategori}.png`} alt="" width={36} className="mt-2 size-9 shrink-0" />
            <div className="ml-4 min-w-0 grow">
              {a.jarak !== null && <div className="float-right mr-2 text-xs text-abu">{a.jarak.toFixed(2)} km</div>}
              <h6>{a.nama}</h6>
              <p className="mb-4">{a.keterangan}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Satu baris "label : isi" dengan garis bawah. */
export function BarisRincian({ label, garis = true, lebarLabel = "sm:w-5/12", children }: { label: React.ReactNode; garis?: boolean; lebarLabel?: string; children: React.ReactNode }) {
  return (
    <div className={cx("sm:flex", garis && "mb-4 border-b border-garis pb-2")}>
      <dt className={cx("shrink-0", lebarLabel)}>{label}</dt>
      <dd className="min-w-0 grow">: {children}</dd>
    </div>
  );
}

/** Lima baris spesifikasi lahan dalam dua kolom, seperti di halaman detail. */
export function Spesifikasi({ l }: { l: Lahan }) {
  return (
    <div className="grid gap-x-6 text-sm md:grid-cols-2">
      <dl>
        <BarisRincian label="Tinggi Bangunan">{nilai(l.tinggi, "m")}</BarisRincian>
        <BarisRincian label="Panjang Lahan">{nilai(l.panjang, "m")}</BarisRincian>
        <BarisRincian label="Lebar Lahan" garis={false}>{nilai(l.lebar, "m")}</BarisRincian>
      </dl>
      <dl className="max-md:mt-4">
        <BarisRincian label="Posisi Lantai">{l.lantai || BELUM}</BarisRincian>
        <BarisRincian label="Posisi Lahan">{l.posisi || BELUM}</BarisRincian>
      </dl>
    </div>
  );
}
