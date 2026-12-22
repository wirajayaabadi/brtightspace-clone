/**
 * Public catalogue: the one projection every marketplace page, the map and the public API read
 * (MKT-03). It is built from the canonical tables and kept in memory; any committed change to
 * those tables raises `catalog_state.version`, and the next read reloads.
 *
 * Field names of the projection follow the existing marketplace (nomor, luas, harga, ...), so the
 * pages built before the database keep working unchanged. Only what a visitor may see is here:
 * no source rows, no evidence, no issue detail, no account.
 *
 * An unknown value is null. It is never shown or compared as zero.
 */
import { type Db, db } from "../../../shared/db.ts";
import { type Availability, type Occupancy, PUBLIC_LABEL_TEXT, type PublicLabel, publicLabel, type RentPeriod, type TariffMode, annualTariff, isFinalTariff } from "../domain/unit.ts";
import { commitmentsOf, noCommitments } from "./allocation.ts";

export type PublicTariff = {
  mode: TariffMode; amount: number | null; upperAmount: number | null; period: RentPeriod | null;
  /** The same amount per year. Null for "on request". */
  annualAmount: number | null; annualUpper: number | null;
  /** false for "starting from", a range, negotiable and listing prices: an opening, not the final value. */
  final: boolean; verified: boolean; source: string; effectiveFrom: string;
};
export type Spbu = {
  id: string; nomor: string; nama: string; alamat: string; kota: string; kotaId: string;
  lat: number | null; lng: number | null; fasilitas: string[]; punya360: boolean;
  jumlahLahan: number; lahanTersedia: number; hargaMin: number | null; foto: string[];
  /** Canonical identifier. `id` is the address identifier the existing links use. */
  uuid: string; simulasi: boolean; terverifikasi: boolean;
};
export type Lahan = {
  id: string; spbuId: string; kode: string; status: string; luas: number | null; daya: number | null;
  harga: number | null; periode: string; outlet: string; deskripsi: string; tinggi: number | null;
  panjang: number | null; lebar: number | null; lantai: string; posisi: string; foto: string[]; logo: string | null;
  uuid: string; label: PublicLabel; tarif: PublicTariff | null; tersediaMulai: string | null; ketersediaanTerverifikasi: boolean;
  terverifikasi: boolean; diperiksa: boolean; simulasi: boolean; asal: "import" | "managed" | "fixture"; nama: string | null;
  /** Where the figures come from and the date they describe. */
  sumber: string; tanggalSumber: string | null;
};
export type Sekitar = { nama: string; keterangan: string; kategori: string; jarak: number | null };
export type Kota = { id: string; nama: string; spbu: number };
export type Merek = { logo: string; nama: string; lahan: number };
export type Meta = { sumber: string; tanggal: string; spbu: number; lahan: number; lahanTersedia: number; outlet: number; merek: number; kota: number };

export type Catalog = {
  version: number; loadedAt: Date;
  spbu: Spbu[]; lahan: Lahan[]; kota: Kota[]; merek: Merek[]; meta: Meta;
  sekitar: Record<string, Sekitar[]>;
  spbuById: Map<string, Spbu>; lahanById: Map<string, Lahan>; lahanPerSpbu: Map<string, Lahan[]>;
};

type Raw = Record<string, unknown>;
const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const PERIOD_TEXT: Record<string, string> = { year: "Tahun", month: "Bulan" };
const POSITION_TEXT: Record<string, string> = { inside: "Didalam Bangunan", outside: "Diluar Bangunan" };

/** Newest row of the primary source that stands for an object: its address identifier and its place in the source order. */
const SOURCE_ROW = (type: "station" | "unit") => `LEFT JOIN LATERAL (
    SELECT r.external_key, r.row_no, b.source, b.version_label, b.manifest->>'effectiveDate' AS effective_date
    FROM entity_link l JOIN source_row r ON r.id = l.source_row_id JOIN source_batch b ON b.id = r.batch_id
    WHERE l.object_type = '${type}' AND l.object_id = x.id AND r.object_type = '${type}' AND b.role = 'primary' AND r.outcome = 'linked'
    ORDER BY b.created_at DESC, r.row_no LIMIT 1) k ON true`;

export const catalogVersion = async (q: Db = db): Promise<number> => Number((await q.query<{ version: string }>("SELECT version FROM catalog_state"))[0]?.version ?? 0);

export async function loadCatalog(q: Db = db): Promise<Catalog> {
  const version = await catalogVersion(q);
  const today = new Date().toISOString().slice(0, 10);
  const stationRows = await q.query<Raw>(
    `SELECT x.id, x.number, x.name, x.address, x.city, x.city_key, x.latitude, x.longitude, x.facilities, x.has_tour_360, x.photos, x.verification, x.is_synthetic,
            k.external_key, k.row_no
     FROM station x ${SOURCE_ROW("station")} ORDER BY k.row_no NULLS LAST, x.created_at, x.id`);
  const unitRows = await q.query<Raw>(
    `SELECT x.id, x.station_id, x.space_code, x.label, x.description, x.size_m2::float8 AS size_m2, x.electricity_w::float8 AS electricity_w, x.height_m::float8 AS height_m,
            x.length_m::float8 AS length_m, x.width_m::float8 AS width_m, x.floor, x."position", x.photos, x.rent_period, x.origin, x.verification, x.reconciliation_hold,
            x.occupancy_state, x.occupant_label, x.occupant_logo, x.availability, to_char(x.availability_from, 'YYYY-MM-DD') AS availability_from, x.availability_verified, x.is_synthetic,
            k.external_key, k.row_no, k.source, k.version_label, k.effective_date,
            t.mode, t.amount::float8 AS amount, t.upper_amount::float8 AS upper_amount, t.period, t.verification AS tariff_verification, t.source_label AS tariff_source,
            to_char(t.effective_from, 'YYYY-MM-DD') AS tariff_from
     FROM unit x ${SOURCE_ROW("unit")} LEFT JOIN tariff t ON t.unit_id = x.id AND t.effective_to IS NULL
     WHERE x.lifecycle = 'active' ORDER BY k.row_no NULLS LAST, x.created_at, x.id`);
  const commitments = await commitmentsOf(q, null, today);

  const spbu: Spbu[] = stationRows.map((s) => ({
    id: (s.external_key as string) ?? (s.id as string), nomor: s.number as string, nama: s.name as string, alamat: (s.address as string) ?? "", kota: (s.city as string) ?? "", kotaId: (s.city_key as string) ?? "",
    lat: num(s.latitude), lng: num(s.longitude), fasilitas: (s.facilities as string[]) ?? [], punya360: s.has_tour_360 as boolean, jumlahLahan: 0, lahanTersedia: 0, hargaMin: null,
    foto: (s.photos as string[]) ?? [], uuid: s.id as string, simulasi: s.is_synthetic as boolean, terverifikasi: s.verification === "verified",
  }));
  const spbuByUuid = new Map(spbu.map((s) => [s.uuid, s]));
  const lahan: Lahan[] = [];
  const lahanPerSpbu = new Map<string, Lahan[]>();
  for (const u of unitRows) {
    const station = spbuByUuid.get(u.station_id as string);
    if (!station) continue;
    const c = commitments.get(u.id as string) ?? noCommitments();
    const label = publicLabel({ occupancy: u.occupancy_state as Occupancy, availability: u.availability as Availability, contract: c.contract, reservation: c.reservation });
    // A unit the party with authority does not offer is not part of the public catalogue.
    if (label === "not_offered") continue;
    const mode = (u.mode as TariffMode) ?? null;
    const period = (u.period as RentPeriod) ?? null;
    const tarif: PublicTariff | null = mode ? {
      mode, amount: num(u.amount), upperAmount: num(u.upper_amount), period, annualAmount: annualTariff(num(u.amount), period), annualUpper: annualTariff(num(u.upper_amount), period),
      final: isFinalTariff(mode), verified: u.tariff_verification === "verified", source: u.tariff_source as string, effectiveFrom: u.tariff_from as string,
    } : null;
    const occupied = label === "occupied";
    const item: Lahan = {
      id: (u.external_key as string) ?? (u.id as string), spbuId: station.id, kode: u.space_code as string, status: PUBLIC_LABEL_TEXT[label], luas: num(u.size_m2), daya: num(u.electricity_w),
      harga: tarif?.amount ?? null, periode: PERIOD_TEXT[(period ?? (u.rent_period as string)) ?? ""] ?? "", outlet: occupied ? (u.occupant_label as string) ?? "" : "", deskripsi: (u.description as string) ?? "",
      tinggi: num(u.height_m), panjang: num(u.length_m), lebar: num(u.width_m), lantai: (u.floor as string) ?? "", posisi: POSITION_TEXT[(u.position as string) ?? ""] ?? "",
      foto: (u.photos as string[]) ?? [], logo: occupied ? (u.occupant_logo as string) ?? null : null,
      uuid: u.id as string, label, tarif, tersediaMulai: (u.availability_from as string) ?? null, ketersediaanTerverifikasi: u.availability_verified as boolean,
      terverifikasi: u.verification === "verified", diperiksa: u.reconciliation_hold as boolean, simulasi: u.is_synthetic as boolean, asal: u.origin as Lahan["asal"], nama: (u.label as string) ?? null,
      sumber: u.source ? `${u.source as string} ${u.version_label as string}` : u.origin === "fixture" ? "Data simulasi" : "Dealer / NFR", tanggalSumber: (u.effective_date as string) ?? null,
    };
    lahan.push(item);
    const list = lahanPerSpbu.get(station.id);
    if (list) list.push(item); else lahanPerSpbu.set(station.id, [item]);
    station.jumlahLahan += 1;
    if (label === "available") station.lahanTersedia += 1;
    if (item.harga !== null && (station.hargaMin === null || item.harga < station.hargaMin)) station.hargaMin = item.harga;
  }

  const sekitar: Record<string, Sekitar[]> = {};
  for (const r of await q.query<Raw>("SELECT station_id, name, note, category, distance_km FROM station_surrounding ORDER BY station_id, position")) {
    const station = spbuByUuid.get(r.station_id as string);
    if (!station) continue;
    (sekitar[station.id] ??= []).push({ nama: r.name as string, keterangan: (r.note as string) ?? "", kategori: r.category as string, jarak: num(r.distance_km) });
  }
  const perCity = new Map<string, number>();
  for (const s of spbu) if (s.kotaId) perCity.set(s.kotaId, (perCity.get(s.kotaId) ?? 0) + 1);
  const kota: Kota[] = (await q.query<{ key: string; name: string }>("SELECT key, name FROM city ORDER BY name, key")).map((c) => ({ id: c.key, nama: c.name, spbu: perCity.get(c.key) ?? 0 }));
  const merek: Merek[] = (await q.query<{ name: string; logo: string; units: number }>("SELECT name, logo, units FROM marketplace_brand_logo ORDER BY position")).map((b) => ({ logo: b.logo, nama: b.name, lahan: b.units }));
  const [batch] = await q.query<{ description: string | null; date: string | null }>(
    "SELECT manifest->>'description' AS description, manifest->>'effectiveDate' AS date FROM source_batch WHERE role = 'primary' AND status = 'processed' AND NOT is_synthetic ORDER BY processed_at DESC LIMIT 1");
  const occupied = lahan.filter((l) => l.label === "occupied");
  const meta: Meta = {
    sumber: batch?.description ?? "Basis data pengembangan", tanggal: batch?.date ?? today, spbu: spbu.length, lahan: lahan.length, lahanTersedia: lahan.filter((l) => l.label === "available").length,
    outlet: occupied.length, merek: new Set(occupied.map((l) => l.outlet).filter(Boolean)).size, kota: kota.length,
  };
  return {
    version, loadedAt: new Date(), spbu, lahan, kota, merek, meta, sekitar,
    spbuById: new Map(spbu.map((s) => [s.id, s])), lahanById: new Map(lahan.map((l) => [l.id, l])), lahanPerSpbu,
  };
}

type Holder = { current?: Catalog; loading?: Promise<Catalog>; checkedAt?: number };
const holder: Holder = ((globalThis as unknown as { __brightspaceCatalog?: Holder }).__brightspaceCatalog ??= {});
/** How long a version check is trusted. Within this window a burst of requests asks the database once. */
const CHECK_INTERVAL_MS = 1000;

/** The catalogue for this request: the copy in memory when its version is still current, a fresh load otherwise. */
export async function catalog(): Promise<Catalog> {
  const now = Date.now();
  if (holder.current && holder.checkedAt && now - holder.checkedAt < CHECK_INTERVAL_MS) return holder.current;
  if (holder.loading) return holder.loading;
  if (holder.current && (await catalogVersion()) === holder.current.version) {
    holder.checkedAt = now;
    return holder.current;
  }
  holder.loading = loadCatalog().then((c) => {
    holder.current = c;
    holder.checkedAt = Date.now();
    return c;
  }).finally(() => { holder.loading = undefined; });
  return holder.loading;
}

/** After a write in this process: the next read checks the version at once instead of trusting the last check. */
export function touchCatalog(): void {
  holder.checkedAt = undefined;
}
