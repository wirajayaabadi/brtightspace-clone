/**
 * Standardisation of source rows. Pure module: no I/O, unit tested.
 *
 * The raw row is never changed. Every rule applied here leaves a note, so a reviewer can see
 * why the canonical value differs from the raw one. An unknown value becomes null, never zero
 * (business rule 13).
 */

export type Note = string;
export type Standardized<T> = { ok: true; value: T; notes: Note[] } | { ok: false; reason: string };

export type CoordinateState = "ok" | "missing" | "suspect";
export type StationValue = {
  key: string; number: string; name: string; address: string | null; city: string | null; cityKey: string | null;
  latitude: number | null; longitude: number | null; coordinateState: CoordinateState;
  facilities: string[]; hasTour360: boolean; photos: string[]; ownershipInferred: "coco" | "codo" | "dodo" | null;
};

export type RentPeriod = "year" | "month";
export type UnitValue = {
  key: string; stationKey: string; code: string; description: string | null;
  sizeM2: number | null; electricityW: number | null; heightM: number | null; lengthM: number | null; widthM: number | null;
  floor: string | null; position: "inside" | "outside" | null; photos: string[]; rentPeriod: RentPeriod | null;
  occupancy: "occupied" | "vacant" | "unknown"; availability: "available" | "not_offered" | "needs_confirmation";
  occupantLabel: string | null; occupantLogo: string | null;
  tariff: { amount: number; period: RentPeriod } | null;
};

type Raw = Record<string, unknown>;
const isRecord = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => {
  if (typeof v !== "string" && typeof v !== "number") return null;
  const t = String(v).trim().replace(/\s+/g, " ");
  return t === "" ? null : t;
};
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(text).filter((x): x is string => x !== null) : []);

/** A measured quantity. Zero is how the source writes "not filled in", so it becomes unknown. */
function quantity(raw: Raw, field: string, notes: Note[]): number | null {
  const v = raw[field];
  if (v === null || v === undefined || v === "") return null;
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0) {
    notes.push(`${field}_invalid`);
    return null;
  }
  if (v === 0) {
    notes.push(`${field}_zero_as_unknown`);
    return null;
  }
  return v;
}

/** Rough bounding box of Indonesia. A point outside it is kept but flagged for review. */
const INDONESIA = { south: -11.2, north: 6.3, west: 94.7, east: 141.3 };

export function coordinateState(latitude: number | null, longitude: number | null): CoordinateState {
  if (latitude === null || longitude === null) return "missing";
  const inside = latitude >= INDONESIA.south && latitude <= INDONESIA.north && longitude >= INDONESIA.west && longitude <= INDONESIA.east;
  return inside ? "ok" : "suspect";
}

/**
 * Operating model guessed from the second digit of a standard station number (1 COCO, 2 CODO, 3 and 4 DODO).
 * A label for analysis only: Derived and Unverified. It grants no authority over the station
 * (business rules 6 and 7).
 */
export function inferOwnership(number: string): StationValue["ownershipInferred"] {
  const digits = number.replace(/[.\s-]/g, "");
  if (!/^\d{7,8}$/.test(digits)) return null;
  const second = digits[1];
  return second === "1" ? "coco" : second === "2" ? "codo" : second === "3" || second === "4" ? "dodo" : null;
}

export function standardizeStation(input: unknown): Standardized<StationValue> {
  if (!isRecord(input)) return { ok: false, reason: "not_an_object" };
  const key = text(input.id);
  if (!key) return { ok: false, reason: "missing_identifier" };
  const number = text(input.nomor);
  const name = text(input.nama);
  if (!number && !name) return { ok: false, reason: "missing_number_and_name" };
  const notes: Note[] = [];
  const coordinate = (field: "lat" | "lng", limit: number): number | null => {
    const v = input[field];
    if (v === null || v === undefined || v === "") return null;
    if (typeof v !== "number" || !Number.isFinite(v) || Math.abs(v) > limit) {
      notes.push(`${field}_invalid`);
      return null;
    }
    return v;
  };
  let latitude = coordinate("lat", 90);
  let longitude = coordinate("lng", 180);
  // (0, 0) is the source's empty coordinate, not a place in the Gulf of Guinea.
  if (latitude === 0 && longitude === 0) {
    notes.push("coordinate_zero_as_unknown");
    latitude = longitude = null;
  }
  if (latitude === null || longitude === null) latitude = longitude = null;
  const state = coordinateState(latitude, longitude);
  if (state === "suspect") notes.push("coordinate_outside_indonesia");
  if (!number) notes.push("number_missing");
  return {
    ok: true, notes,
    value: {
      key, number: number ?? "", name: name ?? `SPBU ${number}`, address: text(input.alamat), city: text(input.kota), cityKey: text(input.kotaId),
      latitude, longitude, coordinateState: state, facilities: list(input.fasilitas), hasTour360: input.punya360 === true, photos: list(input.foto),
      ownershipInferred: number ? inferOwnership(number) : null,
    },
  };
}

const PERIOD: Record<string, RentPeriod> = { tahun: "year", bulan: "month", year: "year", month: "month" };
const POSITION: Record<string, "inside" | "outside"> = { "didalam bangunan": "inside", "diluar bangunan": "outside", inside: "inside", outside: "outside" };

export function standardizeUnit(input: unknown): Standardized<UnitValue> {
  if (!isRecord(input)) return { ok: false, reason: "not_an_object" };
  const key = text(input.id);
  if (!key) return { ok: false, reason: "missing_identifier" };
  const stationKey = text(input.spbuId);
  if (!stationKey) return { ok: false, reason: "missing_station_identifier" };
  const code = text(input.kode);
  if (!code) return { ok: false, reason: "missing_space_code" };
  const notes: Note[] = [];

  const rentPeriod = PERIOD[(text(input.periode) ?? "").toLowerCase()] ?? null;
  if (text(input.periode) && !rentPeriod) notes.push("period_unrecognised");
  const position = POSITION[(text(input.posisi) ?? "").toLowerCase()] ?? null;
  if (text(input.posisi) && !position) notes.push("position_unrecognised");

  // The listing says "Tersewa" or "Tersedia". It is a report by the source, not a verified contract status.
  const status = (text(input.status) ?? "").toLowerCase();
  let occupancy: UnitValue["occupancy"] = "unknown";
  let availability: UnitValue["availability"] = "needs_confirmation";
  if (status === "tersewa") { occupancy = "occupied"; availability = "not_offered"; }
  else if (status === "tersedia") { occupancy = "vacant"; availability = "available"; }
  else notes.push("status_unrecognised");

  // A price needs its period to mean anything. An empty price stays unknown: it is not "free" and not "on request".
  let tariff: UnitValue["tariff"] = null;
  const price = input.harga;
  if (price !== null && price !== undefined && price !== "") {
    if (typeof price !== "number" || !Number.isFinite(price) || price < 0) notes.push("price_invalid");
    else if (price === 0) notes.push("price_zero_as_unknown");
    else if (!rentPeriod) notes.push("price_without_period");
    else tariff = { amount: Math.round(price), period: rentPeriod };
  }

  return {
    ok: true, notes,
    value: {
      key, stationKey, code, description: text(input.deskripsi),
      sizeM2: quantity(input, "luas", notes), electricityW: quantity(input, "daya", notes),
      heightM: quantity(input, "tinggi", notes), lengthM: quantity(input, "panjang", notes), widthM: quantity(input, "lebar", notes),
      floor: text(input.lantai), position, photos: list(input.foto), rentPeriod, occupancy, availability,
      // The outlet name is free text from the listing. It is shown as written and is not a brand identity.
      occupantLabel: occupancy === "occupied" ? text(input.outlet) : null, occupantLogo: occupancy === "occupied" ? text(input.logo) : null,
      tariff,
    },
  };
}

/** Values far outside what a station can physically hold. They are kept and sent to review, never corrected silently. */
export const EXTREME_LIMITS = { sizeM2: 10_000, electricityW: 1_000_000, heightM: 30, lengthM: 500, widthM: 500, annualTariff: 10_000_000_000 } as const;

export function extremeFindings(u: UnitValue): string[] {
  const found: string[] = [];
  if (u.sizeM2 !== null && u.sizeM2 > EXTREME_LIMITS.sizeM2) found.push("size_m2");
  if (u.electricityW !== null && u.electricityW > EXTREME_LIMITS.electricityW) found.push("electricity_w");
  if (u.heightM !== null && u.heightM > EXTREME_LIMITS.heightM) found.push("height_m");
  if (u.lengthM !== null && u.lengthM > EXTREME_LIMITS.lengthM) found.push("length_m");
  if (u.widthM !== null && u.widthM > EXTREME_LIMITS.widthM) found.push("width_m");
  if (u.tariff && annualAmount(u.tariff.amount, u.tariff.period) > EXTREME_LIMITS.annualTariff) found.push("tariff");
  return found;
}

/** One basis for comparing tariffs: a monthly amount counts twelve times (BR-015). */
export const annualAmount = (amount: number, period: RentPeriod): number => (period === "month" ? amount * 12 : amount);

/**
 * Minimal CSV reader (RFC 4180: quoted fields, doubled quotes, line breaks inside quotes).
 * `only` limits the columns that are kept, so that columns the caller may not read never leave this function.
 */
export function parseCsv(textInput: string, only?: readonly string[]): Record<string, string>[] {
  const rows: string[][] = [];
  let field = "";
  let row: string[] = [];
  let quoted = false;
  const src = textInput.charCodeAt(0) === 0xfeff ? textInput.slice(1) : textInput;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== "" || row.length > 0) { row.push(field); rows.push(row); }
  if (rows.length === 0) return [];
  const header = rows[0].map((h) => h.trim());
  const keep = header.map((h, i) => ({ h, i })).filter(({ h }) => !only || only.includes(h));
  return rows.slice(1).map((r) => Object.fromEntries(keep.map(({ h, i }) => [h, r[i] ?? ""])));
}
