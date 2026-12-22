/**
 * Commercial asset management (AST-01 to AST-04): station, physical area, cell, commercial unit,
 * tariff, availability, occupancy, verification, entitlement.
 *
 * Who may act: an NFR Officer for master data, and a Dealer Owner only on a station it holds an
 * active mandate for. The mandate is checked before the change and again inside its transaction.
 * Every change writes history (old value, new value, effective date, recorded date, actor, reason).
 */
import { recordAudit } from "../../../shared/audit.ts";
import { db, type Db, transaction, type Tx } from "../../../shared/db.ts";
import { AppError } from "../../../shared/errors.ts";
import { parse, reason as reasonText, uuid, z } from "../../../shared/validation.ts";
import { completeness, type EvidenceEntry, freshness, type HistoryEntry, inferOwnership, listEvidence, listHistory, recordChanges, recordEvidence, syncHolds, type Change } from "../../governance/index.ts";
import { type Action, assertMandate, authorize, authorizeStation, notifyRole, type RequestContext, type SessionActor } from "../../platform/index.ts";
import {
  annualTariff, type Availability, cellArea, type ContractStatus, type Occupancy, type PublicLabel, publicLabel, type RentPeriod, type ReservationStatus,
  SPEC_FIELDS, TARIFF_MODES, type TariffMode, tariffProblem,
} from "../domain/unit.ts";
import { commitmentsOf, noCommitments } from "./allocation.ts";

type Raw = Record<string, unknown>;
const today = (): string => new Date().toISOString().slice(0, 10);
const who = (actor: SessionActor) => ({ accountId: actor.accountId, role: actor.role });
const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/** Form values arrive as text. An empty field is "not provided" and stays null: it is never read as zero. */
const optionalNumber = (max: number) => z.preprocess((v) => (v === "" || v === null || v === undefined ? null : typeof v === "string" ? Number(v.replace(",", ".")) : v),
  z.number({ error: "validation.number" }).positive("validation.number").max(max, "validation.number").nullable());
const optionalText = (max: number) => z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : v), z.string().trim().max(max, "validation.too_long").nullable().optional()).transform((v) => v ?? null);
const day = z.string({ error: "validation.date" }).regex(/^\d{4}-\d{2}-\d{2}$/, "validation.date");
const optionalDay = z.preprocess((v) => (v === "" || v === undefined ? null : v), day.nullable());
const label = z.string({ error: "validation.required" }).trim().min(1, "validation.required").max(80, "validation.too_long");

/* ------------------------------------------------------------------ views */

export type TariffView = {
  id: string; mode: TariffMode; amount: number | null; upperAmount: number | null; period: RentPeriod | null; annualAmount: number | null; annualUpper: number | null;
  valueKind: string; verification: "unverified" | "verified"; sourceKind: string; sourceLabel: string; effectiveFrom: string; recordedAt: Date; note: string | null;
  freshness: "current" | "stale" | "unknown";
};
export type CellView = { id: string; label: string; sizeM2: number | null; areaId: string; areaLabel: string };
export type UnitView = {
  id: string; stationId: string; code: string; label: string | null; description: string | null; sizeM2: number | null; electricityW: number | null;
  heightM: number | null; lengthM: number | null; widthM: number | null; floor: string | null; position: "inside" | "outside" | null; photos: string[];
  rentPeriod: RentPeriod | null; origin: "import" | "managed" | "fixture"; lifecycle: "active" | "retired"; verification: "unverified" | "verified"; verifiedAt: Date | null;
  onHold: boolean; occupancy: Occupancy; occupantLabel: string | null; availability: Availability; availabilityFrom: string | null; availabilityVerified: boolean;
  availabilityNote: string | null; contract: ContractStatus; contractEnds: string | null; reservation: ReservationStatus; publicLabel: PublicLabel;
  cells: CellView[]; tariff: TariffView | null; missing: string[]; isSynthetic: boolean; version: number; updatedAt: Date;
};
export type AreaView = { id: string; label: string; sizeM2: number | null; floor: string | null; position: string | null; verification: string; effectiveFrom: string; cells: { id: string; label: string; sizeM2: number | null; units: string[] }[] };
export type StationView = {
  id: string; number: string; name: string; address: string | null; city: string | null; latitude: number | null; longitude: number | null; coordinateState: string;
  networkStatus: "unconfirmed" | "active" | "inactive"; ownershipInferred: string | null; verification: "unverified" | "verified"; numberConflict: boolean;
  origin: string; isSynthetic: boolean; version: number; sourceKey: string | null;
};
export type EntitlementView = { id: string; beneficiary: string; basis: string; note: string; startsOn: string; endsOn: string | null; verification: string };
export type StationWorkspace = {
  station: StationView; areas: AreaView[]; units: UnitView[]; entitlements: EntitlementView[]; openIssues: number;
  /** Physical area offered: each cell counted once, however many units use it (AST-01). Null when a cell has no size. */
  physicalAreaM2: number | null;
  /** Units without a cell map. Their area is listed apart, because it cannot be checked against the physical area. */
  unmappedUnits: number;
  can: { manageUnits: boolean; publishTariff: boolean; setAvailability: boolean; verify: boolean; manageEntitlement: boolean; editStation: boolean };
};

const UNIT_COLUMNS = `u.id, u.station_id, u.space_code, u.label, u.description, u.size_m2::float8 AS size_m2, u.electricity_w::float8 AS electricity_w,
  u.height_m::float8 AS height_m, u.length_m::float8 AS length_m, u.width_m::float8 AS width_m, u.floor, u."position", u.photos, u.rent_period, u.origin, u.lifecycle,
  u.verification, u.verified_at, u.reconciliation_hold, u.occupancy_state, u.occupant_label, u.availability, to_char(u.availability_from, 'YYYY-MM-DD') AS availability_from,
  u.availability_verified, u.availability_note, u.is_synthetic, u.row_version, u.updated_at`;
const TARIFF_COLUMNS = `t.id, t.unit_id, t.mode, t.amount::float8 AS amount, t.upper_amount::float8 AS upper_amount, t.period, t.value_kind, t.verification, t.source_kind, t.source_label,
  to_char(t.effective_from, 'YYYY-MM-DD') AS effective_from, t.recorded_at, t.note`;

const toTariff = (t: Raw): TariffView => ({
  id: t.id as string, mode: t.mode as TariffMode, amount: num(t.amount), upperAmount: num(t.upper_amount), period: (t.period as RentPeriod) ?? null,
  annualAmount: annualTariff(num(t.amount), (t.period as RentPeriod) ?? null), annualUpper: annualTariff(num(t.upper_amount), (t.period as RentPeriod) ?? null),
  valueKind: t.value_kind as string, verification: t.verification as "unverified" | "verified", sourceKind: t.source_kind as string, sourceLabel: t.source_label as string,
  effectiveFrom: t.effective_from as string, recordedAt: t.recorded_at as Date, note: (t.note as string) ?? null,
  freshness: freshness("tariff", t.source_kind === "import" ? (t.effective_from as string) : (t.recorded_at as Date)),
});

/** Units with their four statuses, cells and current tariff. */
export async function loadUnits(q: Db, where: string, params: unknown[]): Promise<UnitView[]> {
  const rows = await q.query<Raw>(`SELECT ${UNIT_COLUMNS} FROM unit u WHERE ${where} ORDER BY u.lifecycle, u.space_code, u.id`, params);
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id as string);
  const tariffs = new Map((await q.query<Raw>(`SELECT ${TARIFF_COLUMNS} FROM tariff t WHERE t.effective_to IS NULL AND t.unit_id = ANY($1::uuid[])`, [ids])).map((t) => [t.unit_id as string, toTariff(t)]));
  const cells = new Map<string, CellView[]>();
  for (const c of await q.query<Raw>(
    `SELECT uc.unit_id, c.id, c.label, c.size_m2::float8 AS size_m2, a.id AS area_id, a.label AS area_label FROM unit_cell uc JOIN cell c ON c.id = uc.cell_id JOIN area a ON a.id = c.area_id
     WHERE uc.unit_id = ANY($1::uuid[]) AND uc.valid_to IS NULL ORDER BY a.label, c.label`, [ids])) {
    const list = cells.get(c.unit_id as string) ?? [];
    list.push({ id: c.id as string, label: c.label as string, sizeM2: num(c.size_m2), areaId: c.area_id as string, areaLabel: c.area_label as string });
    cells.set(c.unit_id as string, list);
  }
  const commitments = await commitmentsOf(q, ids, today());
  return rows.map((r) => {
    const c = commitments.get(r.id as string) ?? noCommitments();
    const facts = { occupancy: r.occupancy_state as Occupancy, availability: r.availability as Availability, contract: c.contract, reservation: c.reservation };
    const values: Raw = { size_m2: r.size_m2, electricity_w: r.electricity_w, height_m: r.height_m, length_m: r.length_m, width_m: r.width_m, floor: r.floor, position: r.position, description: r.description, photos: r.photos };
    const tariff = tariffs.get(r.id as string) ?? null;
    return {
      id: r.id as string, stationId: r.station_id as string, code: r.space_code as string, label: (r.label as string) ?? null, description: (r.description as string) ?? null,
      sizeM2: num(r.size_m2), electricityW: num(r.electricity_w), heightM: num(r.height_m), lengthM: num(r.length_m), widthM: num(r.width_m), floor: (r.floor as string) ?? null,
      position: (r.position as "inside" | "outside") ?? null, photos: (r.photos as string[]) ?? [], rentPeriod: (r.rent_period as RentPeriod) ?? null, origin: r.origin as UnitView["origin"],
      lifecycle: r.lifecycle as UnitView["lifecycle"], verification: r.verification as UnitView["verification"], verifiedAt: (r.verified_at as Date) ?? null, onHold: r.reconciliation_hold as boolean,
      occupancy: facts.occupancy, occupantLabel: (r.occupant_label as string) ?? null, availability: facts.availability, availabilityFrom: (r.availability_from as string) ?? null,
      availabilityVerified: r.availability_verified as boolean, availabilityNote: (r.availability_note as string) ?? null, contract: c.contract, contractEnds: c.contractEnds,
      reservation: c.reservation, publicLabel: publicLabel(facts), cells: cells.get(r.id as string) ?? [], tariff,
      missing: [...completeness(values, SPEC_FIELDS).missing, ...(tariff ? [] : ["tariff"])], isSynthetic: r.is_synthetic as boolean, version: r.row_version as number, updatedAt: r.updated_at as Date,
    };
  });
}

const toStation = (s: Raw): StationView => ({
  id: s.id as string, number: s.number as string, name: s.name as string, address: (s.address as string) ?? null, city: (s.city as string) ?? null, latitude: num(s.latitude), longitude: num(s.longitude),
  coordinateState: s.coordinate_state as string, networkStatus: s.network_status as StationView["networkStatus"], ownershipInferred: (s.ownership_inferred as string) ?? null,
  verification: s.verification as StationView["verification"], numberConflict: s.number_conflict as boolean, origin: s.origin as string, isSynthetic: s.is_synthetic as boolean, version: s.row_version as number,
  sourceKey: s.origin === "import" ? (s.source_key as string) : null,
});

async function stationRow(q: Db, stationId: string, lock = false): Promise<Raw> {
  const [s] = await q.query<Raw>(`SELECT * FROM station WHERE id = $1${lock ? " FOR UPDATE" : ""}`, [stationId]);
  if (!s) throw new AppError("not_found");
  return s;
}

/**
 * Everything a dealer or NFR needs to manage one station. A dealer without an active mandate is
 * refused before any data is read (CORE-03): the refusal carries no detail about the station.
 */
export async function getStationWorkspace(actor: SessionActor, stationId: unknown, ctx: RequestContext = {}): Promise<StationWorkspace> {
  const id = parse(uuid, stationId);
  await authorizeStation(db, actor, "station.read_workspace", id, ctx);
  const station = toStation(await stationRow(db, id));
  const units = await loadUnits(db, "u.station_id = $1", [id]);
  const areaRows = await db.query<Raw>(`SELECT id, label, size_m2::float8 AS size_m2, floor, "position", verification, to_char(effective_from, 'YYYY-MM-DD') AS effective_from FROM area WHERE station_id = $1 AND effective_to IS NULL ORDER BY label`, [id]);
  const cellRows = await db.query<Raw>("SELECT c.id, c.area_id, c.label, c.size_m2::float8 AS size_m2 FROM cell c JOIN area a ON a.id = c.area_id WHERE a.station_id = $1 AND a.effective_to IS NULL ORDER BY c.label", [id]);
  const unitsOfCell = new Map<string, string[]>();
  for (const u of units.filter((x) => x.lifecycle === "active")) for (const c of u.cells) unitsOfCell.set(c.id, [...(unitsOfCell.get(c.id) ?? []), u.code]);
  const areas: AreaView[] = areaRows.map((a) => ({
    id: a.id as string, label: a.label as string, sizeM2: num(a.size_m2), floor: (a.floor as string) ?? null, position: (a.position as string) ?? null, verification: a.verification as string, effectiveFrom: a.effective_from as string,
    cells: cellRows.filter((c) => c.area_id === a.id).map((c) => ({ id: c.id as string, label: c.label as string, sizeM2: num(c.size_m2), units: unitsOfCell.get(c.id as string) ?? [] })),
  }));
  const entitlements = (await db.query<Raw>(
    `SELECT e.id, o.name AS beneficiary, e.basis, e.note, to_char(e.starts_on, 'YYYY-MM-DD') AS starts_on, to_char(e.ends_on, 'YYYY-MM-DD') AS ends_on, e.verification
     FROM entitlement e JOIN organization o ON o.id = e.beneficiary WHERE e.station_id = $1 ORDER BY e.starts_on DESC`, [id]))
    .map((e) => ({ id: e.id as string, beneficiary: e.beneficiary as string, basis: e.basis as string, note: e.note as string, startsOn: e.starts_on as string, endsOn: (e.ends_on as string) ?? null, verification: e.verification as string }));
  const openIssues = Number((await db.query<{ n: string }>(
    `SELECT count(DISTINCT i.id) AS n FROM data_issue i LEFT JOIN data_issue_subject s ON s.issue_id = i.id
     WHERE i.status = 'open' AND (i.station_id = $1 OR (s.object_type = 'station' AND s.object_id = $1))`, [id]))[0].n);
  const usedCells = cellRows.filter((c) => unitsOfCell.has(c.id as string));
  const mandate = actor.role === "dealer";
  const officer = actor.role === "officer";
  return {
    station, areas, units, entitlements, openIssues,
    physicalAreaM2: cellArea(usedCells.map((c) => num(c.size_m2))),
    unmappedUnits: units.filter((u) => u.lifecycle === "active" && u.cells.length === 0).length,
    can: { manageUnits: mandate || officer, publishTariff: mandate, setAvailability: mandate || officer, verify: mandate || officer, manageEntitlement: officer, editStation: officer },
  };
}

export type UnitWorkspace = {
  station: StationView; unit: UnitView; evidence: EvidenceEntry[]; history: HistoryEntry[];
  openIssues: { id: string; kind: string }[];
  /** True when the size is carried by the unit itself (no designed cell map), so it can be corrected directly. */
  sizeEditable: boolean;
  can: StationWorkspace["can"];
};

/** One unit with its evidence and history, for the party that manages its station. Same access rule as the station workspace. */
export async function getUnitWorkspace(actor: SessionActor, unitId: unknown, ctx: RequestContext = {}): Promise<UnitWorkspace> {
  const id = parse(uuid, unitId);
  const stationId = await unitStation(id);
  await authorizeStation(db, actor, "station.read_workspace", stationId, ctx);
  const [unit] = await loadUnits(db, "u.id = $1", [id]);
  const openIssues = await db.query<{ id: string; kind: string }>(
    "SELECT DISTINCT i.id, i.kind FROM data_issue i JOIN data_issue_subject s ON s.issue_id = i.id WHERE i.status = 'open' AND s.object_type = 'unit' AND s.object_id = $1", [id]);
  const mandate = actor.role === "dealer";
  const officer = actor.role === "officer";
  return {
    station: toStation(await stationRow(db, stationId)), unit, evidence: await listEvidence(db, "unit", id), history: await listHistory(db, "unit", id, 40), openIssues,
    sizeEditable: unit.cells.length === 0 || (await soleCell(db, id)) !== null,
    can: { manageUnits: mandate || officer, publishTariff: mandate, setAvailability: mandate || officer, verify: mandate || officer, manageEntitlement: officer, editStation: officer },
  };
}

/** Organisations an entitlement on this station can name: those holding a mandate on it, and NFR itself. */
export async function listBeneficiaryOptions(actor: SessionActor, stationId: unknown, ctx: RequestContext = {}): Promise<{ id: string; name: string }[]> {
  const id = parse(uuid, stationId);
  await authorize(db, actor, "entitlement.manage", {}, ctx, { type: "station", id });
  return db.query<{ id: string; name: string }>(
    `SELECT o.id, o.name FROM organization o WHERE o.lifecycle <> 'merged' AND (o.kind = 'pertamina_nfr'
        OR EXISTS (SELECT 1 FROM mandate m WHERE m.organization_id = o.id AND m.station_id = $1 AND m.revoked_at IS NULL AND (m.ends_at IS NULL OR m.ends_at > now())))
     ORDER BY (o.kind = 'pertamina_nfr'), o.name`, [id]);
}

export type StationSearchItem = { id: string; number: string; name: string; city: string | null; units: number; networkStatus: string; isSynthetic: boolean };

/** Station list for NFR master data work. */
export async function listStations(actor: SessionActor, input: { search?: string; page?: number } = {}, ctx: RequestContext = {}): Promise<{ items: StationSearchItem[]; total: number; page: number; pageSize: number }> {
  await authorize(db, actor, "import.read", {}, ctx, { type: "station" });
  const f = parse(z.object({ search: z.string().trim().max(80).default(""), page: z.coerce.number().int().min(1).max(10_000).default(1) }), input);
  const term = f.search.replace(/[%_]/g, "");
  const where = "($1 = '' OR s.number ILIKE $1 || '%' OR s.name ILIKE '%' || $1 || '%' OR s.city ILIKE '%' || $1 || '%')";
  const total = Number((await db.query<{ n: string }>(`SELECT count(*) AS n FROM station s WHERE ${where}`, [term]))[0].n);
  const rows = await db.query<Raw>(
    `SELECT s.id, s.number, s.name, s.city, s.network_status, s.is_synthetic, (SELECT count(*)::int FROM unit u WHERE u.station_id = s.id AND u.lifecycle = 'active') AS units
     FROM station s WHERE ${where} ORDER BY s.is_synthetic DESC, s.number, s.id LIMIT 25 OFFSET $2`, [term, (f.page - 1) * 25]);
  return { total, page: f.page, pageSize: 25, items: rows.map((r) => ({ id: r.id as string, number: r.number as string, name: r.name as string, city: (r.city as string) ?? null, units: r.units as number, networkStatus: r.network_status as string, isSynthetic: r.is_synthetic as boolean })) };
}

/* ------------------------------------------------------- shared write path */

/** Authorises, opens a transaction, re-checks the dealer's mandate inside it and locks the station. */
async function onStation<T>(actor: SessionActor, action: Action, stationId: string, ctx: RequestContext, work: (tx: Tx, station: Raw) => Promise<T>): Promise<T> {
  await authorizeStation(db, actor, action, stationId, ctx);
  return transaction(async (tx) => {
    if (actor.role === "dealer") await assertMandate(tx, actor, stationId);
    return work(tx, await stationRow(tx, stationId, true));
  });
}

async function unitForUpdate(tx: Db, unitId: string): Promise<Raw> {
  const [u] = await tx.query<Raw>(`SELECT ${UNIT_COLUMNS} FROM unit u WHERE u.id = $1 FOR UPDATE`, [unitId]);
  if (!u) throw new AppError("not_found");
  return u;
}

const unitStation = async (unitId: string): Promise<string> => {
  const [u] = await db.query<{ station_id: string }>("SELECT station_id FROM unit WHERE id = $1", [unitId]);
  if (!u) throw new AppError("not_found");
  return u.station_id;
};

const checkVersion = (row: Raw, expected?: number): void => {
  if (expected !== undefined && expected !== row.row_version) throw new AppError("version_mismatch");
};

/* --------------------------------------------------------------- stations */

const stationSchema = z.object({
  number: z.string({ error: "validation.required" }).trim().regex(/^[0-9A-Za-z.\- ]{4,20}$/, "validation.station_number"),
  name: z.string({ error: "validation.required" }).trim().min(3, "validation.required").max(120, "validation.too_long"),
  address: optionalText(300),
  city: optionalText(80),
  latitude: z.preprocess((v) => (v === "" || v === undefined ? null : typeof v === "string" ? Number(v) : v), z.number().min(-90, "validation.coordinate").max(90, "validation.coordinate").nullable()),
  longitude: z.preprocess((v) => (v === "" || v === undefined ? null : typeof v === "string" ? Number(v) : v), z.number().min(-180, "validation.coordinate").max(180, "validation.coordinate").nullable()),
  reason: reasonText,
});

/** Indonesia, roughly. Kept in step with the import rule. */
const coordinateStateOf = (lat: number | null, lng: number | null): "ok" | "missing" | "suspect" =>
  lat === null || lng === null ? "missing" : lat >= -11.2 && lat <= 6.3 && lng >= 94.7 && lng <= 141.3 ? "ok" : "suspect";

/** An Officer adds a station that no source lists. It starts Unverified and outside the confirmed network. */
export async function createStation(actor: SessionActor, input: unknown, ctx: RequestContext = {}): Promise<{ stationId: string; numberConflict: boolean }> {
  const data = parse(stationSchema, input);
  await authorize(db, actor, "station.create", {}, ctx, { type: "station" });
  if ((data.latitude === null) !== (data.longitude === null)) throw new AppError("invalid_input", { fieldErrors: { longitude: "validation.coordinate" } });
  return transaction(async (tx) => {
    const [dup] = await tx.query("SELECT 1 FROM station WHERE number = $1 LIMIT 1", [data.number]);
    const [row] = await tx.query<{ id: string }>(
      // The ownership guess from the number is a label for analysis. It grants nothing (business rules 6 and 7).
      `INSERT INTO station (source_batch, source_key, number, name, address, city, latitude, longitude, coordinate_state, origin, created_by, number_conflict, ownership_inferred)
       VALUES ('managed', gen_random_uuid()::text, $1, $2, $3, $4, $5, $6, $7, 'managed', $8, $9, $10) RETURNING id`,
      [data.number, data.name, data.address, data.city, data.latitude, data.longitude, coordinateStateOf(data.latitude, data.longitude), actor.accountId, !!dup, inferOwnership(data.number)]);
    if (dup) {
      // The number already exists: the two stations go to reconciliation before any claim is accepted.
      const ids = (await tx.query<{ id: string }>("SELECT id FROM station WHERE number = $1", [data.number])).map((r) => r.id);
      const [issue] = await tx.query<{ id: string }>(
        `INSERT INTO data_issue (kind, risk, object_type, group_key, summary, blocks, opened_by) VALUES ('duplicate_station_number', 'high', 'station_number', $1, $2, ARRAY['claim'], $3)
         ON CONFLICT (kind, group_key) WHERE group_key IS NOT NULL DO UPDATE SET updated_at = now() RETURNING id`,
        [`managed|${data.number}`, JSON.stringify({ number: data.number, stations: ids.length }), actor.accountId]);
      for (const sid of ids) await tx.query("INSERT INTO data_issue_subject (issue_id, object_type, object_id) VALUES ($1, 'station', $2) ON CONFLICT DO NOTHING", [issue.id, sid]);
      await syncHolds(tx);
    }
    await recordChanges(tx, [{ objectType: "station", objectId: row.id, field: "*", oldValue: null, newValue: { number: data.number, name: data.name }, kind: "create", actor: who(actor), reason: data.reason, requestId: ctx.requestId }]);
    await recordAudit(tx, { action: "station.create", objectType: "station", objectId: row.id, actor: who(actor), reason: data.reason, requestId: ctx.requestId });
    return { stationId: row.id, numberConflict: !!dup };
  });
}

const stationPatchSchema = z.object({
  name: z.string().trim().min(3, "validation.required").max(120, "validation.too_long").optional(),
  address: optionalText(300).optional(),
  latitude: stationSchema.shape.latitude.optional(),
  longitude: stationSchema.shape.longitude.optional(),
  networkStatus: z.enum(["unconfirmed", "active", "inactive"]).optional(),
  effectiveDate: optionalDay.optional(),
  reason: reasonText,
});

/** An Officer corrects station master data. Each changed attribute is written to history with its reason. */
export async function updateStation(actor: SessionActor, stationId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<{ changed: string[] }> {
  const id = parse(uuid, stationId);
  const data = parse(stationPatchSchema, input);
  await authorize(db, actor, "station.create", {}, ctx, { type: "station", id });
  return transaction(async (tx) => {
    const s = await stationRow(tx, id, true);
    checkVersion(s, expectedVersion);
    const next: Raw = {};
    if (data.name !== undefined && data.name !== s.name) next.name = data.name;
    if (data.address !== undefined && data.address !== s.address) next.address = data.address;
    if (data.networkStatus !== undefined && data.networkStatus !== s.network_status) next.network_status = data.networkStatus;
    if (data.latitude !== undefined || data.longitude !== undefined) {
      const lat = data.latitude !== undefined ? data.latitude : num(s.latitude);
      const lng = data.longitude !== undefined ? data.longitude : num(s.longitude);
      if ((lat === null) !== (lng === null)) throw new AppError("invalid_input", { fieldErrors: { longitude: "validation.coordinate" } });
      if (lat !== num(s.latitude)) next.latitude = lat;
      if (lng !== num(s.longitude)) next.longitude = lng;
      const state = coordinateStateOf(lat, lng);
      if (state !== s.coordinate_state) next.coordinate_state = state;
    }
    const fields = Object.keys(next);
    if (fields.length === 0) return { changed: [] };
    await tx.query(`UPDATE station SET ${fields.map((f, i) => `${f} = $${i + 2}`).join(", ")}, updated_at = now(), row_version = row_version + 1 WHERE id = $1`, [id, ...fields.map((f) => next[f])]);
    await recordChanges(tx, fields.map((f): Change => ({ objectType: "station", objectId: id, field: f, oldValue: s[f], newValue: next[f], kind: "correction", effectiveDate: data.effectiveDate ?? null, actor: who(actor), reason: data.reason, requestId: ctx.requestId })));
    await recordAudit(tx, { action: "station.update", objectType: "station", objectId: id, actor: who(actor), reason: data.reason, metadata: { fields: fields.join(",") }, requestId: ctx.requestId });
    return { changed: fields };
  });
}

/* ---------------------------------------------------------- areas and cells */

const areaSchema = z.object({
  label,
  floor: optionalText(40),
  position: z.preprocess((v) => (v === "" ? null : v), z.enum(["inside", "outside"]).nullable()).optional(),
  /** Cells as "label:size" lines, e.g. "A:40" and "B:60". The area is the sum of its cells. */
  cells: z.array(z.object({ label, sizeM2: optionalNumber(1_000_000) })).min(1, "validation.cells").max(40, "validation.cells"),
});

/** Parses the cell lines of a form ("A:40" per line). */
export function parseCellLines(text: string): { label: string; sizeM2: string }[] {
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
    const at = line.lastIndexOf(":");
    return at < 0 ? { label: line, sizeM2: "" } : { label: line.slice(0, at).trim(), sizeM2: line.slice(at + 1).trim() };
  });
}

/** Records a physical area and how it is split into cells. Units are then composed from the cells. */
export async function createArea(actor: SessionActor, stationId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ areaId: string; cellIds: string[] }> {
  const id = parse(uuid, stationId);
  const data = parse(areaSchema, input);
  if (new Set(data.cells.map((c) => c.label.toLowerCase())).size !== data.cells.length) throw new AppError("invalid_input", { fieldErrors: { cells: "validation.cells_unique" } });
  return onStation(actor, "unit.manage", id, ctx, async (tx) => {
    const [dup] = await tx.query("SELECT 1 FROM area WHERE station_id = $1 AND lower(label) = lower($2) AND effective_to IS NULL", [id, data.label]);
    if (dup) throw new AppError("name_taken");
    const size = cellArea(data.cells.map((c) => c.sizeM2));
    const [area] = await tx.query<{ id: string }>(
      `INSERT INTO area (station_id, label, size_m2, floor, "position", created_by, is_synthetic) VALUES ($1, $2, $3, $4, $5, $6, (SELECT is_synthetic FROM station WHERE id = $1)) RETURNING id`, [id, data.label, size, data.floor, data.position ?? null, actor.accountId]);
    const cellIds: string[] = [];
    for (const c of data.cells) cellIds.push((await tx.query<{ id: string }>("INSERT INTO cell (area_id, label, size_m2) VALUES ($1, $2, $3) RETURNING id", [area.id, c.label, c.sizeM2]))[0].id);
    await recordChanges(tx, [{ objectType: "area", objectId: area.id, field: "*", oldValue: null, newValue: { label: data.label, cells: data.cells.map((c) => `${c.label}:${c.sizeM2 ?? "?"}`).join(", ") }, kind: "create", actor: who(actor), requestId: ctx.requestId }]);
    await recordAudit(tx, { action: "area.create", objectType: "area", objectId: area.id, actor: who(actor), metadata: { cells: cellIds.length }, requestId: ctx.requestId });
    return { areaId: area.id, cellIds };
  });
}

/* ------------------------------------------------------------------ units */

const unitSchema = z.object({
  spaceCode: z.string({ error: "validation.required" }).trim().min(1, "validation.required").max(80, "validation.too_long"),
  label: optionalText(80),
  description: optionalText(1000),
  /** Cells the unit is made of. With cells, the size is the sum of the cells (Derived). */
  cellIds: z.array(uuid).max(40).default([]),
  sizeM2: optionalNumber(1_000_000).optional(),
  electricityW: optionalNumber(100_000_000).optional(),
  heightM: optionalNumber(1000).optional(),
  floor: optionalText(40),
  position: z.preprocess((v) => (v === "" ? null : v), z.enum(["inside", "outside"]).nullable()).optional(),
  rentPeriod: z.preprocess((v) => (v === "" ? null : v), z.enum(["year", "month"]).nullable()).optional(),
});

async function cellsOfStation(tx: Db, stationId: string, cellIds: string[]): Promise<{ id: string; size: number | null; areaId: string }[]> {
  const rows = await tx.query<{ id: string; size_m2: string | null; area_id: string }>(
    "SELECT c.id, c.size_m2, c.area_id FROM cell c JOIN area a ON a.id = c.area_id WHERE a.station_id = $1 AND a.effective_to IS NULL AND c.id = ANY($2::uuid[])", [stationId, cellIds]);
  if (rows.length !== new Set(cellIds).size) throw new AppError("invalid_input", { fieldErrors: { cellIds: "validation.cells_station" } });
  return rows.map((r) => ({ id: r.id, size: num(r.size_m2), areaId: r.area_id }));
}

/**
 * Creates a commercial unit on a station. Two units may share cells (A, B and the combined A+B):
 * that is Flexible Space Allocation. The ledger makes sure they are never committed for the same period.
 * A new unit starts as "needs confirmation": it is offered only after availability is set.
 */
export async function createUnit(actor: SessionActor, stationId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ unitId: string; duplicateCode: boolean }> {
  const id = parse(uuid, stationId);
  const data = parse(unitSchema, input);
  return onStation(actor, "unit.manage", id, ctx, async (tx) => {
    const cells = await cellsOfStation(tx, id, data.cellIds);
    const derived = cells.length > 0 ? cellArea(cells.map((c) => c.size)) : null;
    // With cells the size is their sum. A different figure typed next to them is refused, not silently dropped.
    if (cells.length > 0 && data.sizeM2 != null && data.sizeM2 !== derived) throw new AppError("invalid_input", { fieldErrors: { sizeM2: "validation.size_from_cells" } });
    const size = cells.length > 0 ? derived : data.sizeM2 ?? null;
    // A unit on a simulated station is simulated data, whoever types it in.
    const [{ is_synthetic: synthetic }] = await tx.query<{ is_synthetic: boolean }>("SELECT is_synthetic FROM station WHERE id = $1", [id]);
    const sameArea = cells.length > 0 && cells.every((c) => c.areaId === cells[0].areaId) ? cells[0].areaId : null;
    const [dup] = await tx.query("SELECT 1 FROM unit WHERE station_id = $1 AND lower(space_code) = lower($2) AND lifecycle = 'active' LIMIT 1", [id, data.spaceCode]);
    // A code already used on this station is refused for a new unit: a repeated code is how ambiguous joins start.
    if (dup) throw new AppError("name_taken");
    const provenance = { size_m2: cells.length > 0 ? { kind: "derived", from: "cells" } : { kind: "reported", by: actor.role } };
    const [unit] = await tx.query<{ id: string }>(
      `INSERT INTO unit (station_id, area_id, space_code, label, description, size_m2, electricity_w, height_m, floor, "position", rent_period, origin, availability, provenance, created_by, is_synthetic)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'managed', 'needs_confirmation', $12, $13, $14) RETURNING id`,
      [id, sameArea, data.spaceCode, data.label, data.description, size, data.electricityW ?? null, data.heightM ?? null, data.floor, data.position ?? null, data.rentPeriod ?? null, JSON.stringify(provenance), actor.accountId, synthetic]);
    for (const c of cells) await tx.query("INSERT INTO unit_cell (unit_id, cell_id) VALUES ($1, $2)", [unit.id, c.id]);
    await recordChanges(tx, [{ objectType: "unit", objectId: unit.id, field: "*", oldValue: null, newValue: { code: data.spaceCode, size_m2: size, cells: cells.length }, kind: "create", actor: who(actor), requestId: ctx.requestId }]);
    await recordAudit(tx, { action: "unit.create", objectType: "unit", objectId: unit.id, actor: who(actor), metadata: { cells: cells.length }, requestId: ctx.requestId });
    return { unitId: unit.id, duplicateCode: false };
  });
}

const unitPatchSchema = z.object({
  spaceCode: unitSchema.shape.spaceCode.optional(),
  label: optionalText(80).optional(),
  description: optionalText(1000).optional(),
  sizeM2: optionalNumber(1_000_000).optional(),
  electricityW: optionalNumber(100_000_000).optional(),
  heightM: optionalNumber(1000).optional(),
  lengthM: optionalNumber(10_000).optional(),
  widthM: optionalNumber(10_000).optional(),
  floor: optionalText(40).optional(),
  position: z.preprocess((v) => (v === "" ? null : v), z.enum(["inside", "outside"]).nullable()).optional(),
  effectiveDate: optionalDay.optional(),
  reason: reasonText,
});
const PATCH_COLUMNS: Record<string, string> = { spaceCode: "space_code", label: "label", description: "description", sizeM2: "size_m2", electricityW: "electricity_w", heightM: "height_m", lengthM: "length_m", widthM: "width_m", floor: "floor", position: "position" };

/** The unit's cell when the unit is its only user and the cell is the only one of its area; null for a designed map. */
export async function soleCell(tx: Db, unitId: string): Promise<string | null> {
  const cells = await tx.query<{ cell_id: string; users: number; siblings: number }>(
    `SELECT uc.cell_id, (SELECT count(*)::int FROM unit_cell o WHERE o.cell_id = uc.cell_id AND o.valid_to IS NULL) AS users,
            (SELECT count(*)::int FROM cell s WHERE s.area_id = c.area_id) AS siblings
     FROM unit_cell uc JOIN cell c ON c.id = uc.cell_id WHERE uc.unit_id = $1 AND uc.valid_to IS NULL`, [unitId]);
  return cells.length === 1 && cells[0].users === 1 && cells[0].siblings === 1 ? cells[0].cell_id : null;
}

export type UnitUpdateResult = { state: "updated" | "unchanged" | "review"; changed: string[]; issueId: string | null };

/**
 * Corrects unit attributes. A change of size while a commitment is active does not take effect:
 * the old figure stays, the proposed one is stored as evidence and a review task is opened (BR-018).
 */
export async function updateUnit(actor: SessionActor, unitId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<UnitUpdateResult> {
  const id = parse(uuid, unitId);
  const data = parse(unitPatchSchema, input) as Record<string, unknown> & { reason: string; effectiveDate?: string | null };
  const stationId = await unitStation(id);
  return onStation(actor, "unit.manage", stationId, ctx, async (tx) => {
    const u = await unitForUpdate(tx, id);
    checkVersion(u, expectedVersion);
    if (u.lifecycle !== "active") throw new AppError("unit_retired");
    const next: Raw = {};
    for (const [key, column] of Object.entries(PATCH_COLUMNS)) {
      if (data[key] === undefined) continue;
      const before = column === "space_code" || ["label", "description", "floor", "position"].includes(column) ? u[column] ?? null : num(u[column]);
      if (data[key] !== before) next[column] = data[key];
    }
    const [mapped] = await tx.query("SELECT 1 FROM unit_cell WHERE unit_id = $1 AND valid_to IS NULL LIMIT 1", [id]);
    // A unit that is its own single cell (the map made for an imported unit) carries its size itself.
    const ownCell = mapped ? await soleCell(tx, id) : null;
    // With a designed cell map the size follows the cells. It is changed by changing the cells, not typed in.
    if ("size_m2" in next && mapped && !ownCell) throw new AppError("invalid_input", { fieldErrors: { sizeM2: "validation.size_from_cells" } });
    if (next.space_code !== undefined) {
      const [dup] = await tx.query("SELECT 1 FROM unit WHERE station_id = $1 AND lower(space_code) = lower($2) AND lifecycle = 'active' AND id <> $3 LIMIT 1", [stationId, next.space_code, id]);
      if (dup) throw new AppError("name_taken");
    }
    let issueId: string | null = null;
    if ("size_m2" in next) {
      const [committed] = await tx.query("SELECT 1 FROM allocation WHERE active AND unit_id = $1 LIMIT 1", [id]);
      if (committed) {
        const proposed = next.size_m2;
        delete next.size_m2;
        const [issue] = await tx.query<{ id: string }>(
          `INSERT INTO data_issue (kind, risk, object_type, object_id, station_id, summary, blocks, opened_by)
           VALUES ('material_change_review', 'high', 'unit', $1, $2, $3, ARRAY['allocation'], $4) RETURNING id`,
          [id, stationId, JSON.stringify({ code: u.space_code, field: "size_m2", current: num(u.size_m2), proposed, reason: data.reason }), actor.accountId]);
        await tx.query("INSERT INTO data_issue_subject (issue_id, object_type, object_id) VALUES ($1, 'unit', $2)", [issue.id, id]);
        await recordEvidence(tx, { objectType: "unit", objectId: id, field: "size_m2", value: proposed, valueKind: "reported", verification: "unverified", sourceKind: actor.role === "dealer" ? "dealer" : "nfr", sourceLabel: actor.organizationName ?? actor.role, note: data.reason, effectiveDate: data.effectiveDate ?? null, actor: who(actor), issueId: issue.id });
        await notifyRole(tx, "officer", "notification.material_change", { code: String(u.space_code) }, `/dashboard/data/issues/${issue.id}`);
        await syncHolds(tx);
        issueId = issue.id;
      }
    }
    const fields = Object.keys(next);
    if (fields.length > 0) {
      // The value being replaced is kept as evidence the first time a person corrects an imported attribute (DGV-01).
      for (const f of fields.filter((x) => x !== "space_code" && x !== "label")) {
        const [has] = await tx.query("SELECT 1 FROM attribute_evidence WHERE object_type = 'unit' AND object_id = $1 AND field = $2 LIMIT 1", [id, f]);
        if (!has && u.origin === "import") await recordEvidence(tx, { objectType: "unit", objectId: id, field: f, value: u[f], valueKind: "reported", verification: "unverified", sourceKind: "import", sourceLabel: "Listing", actor: null });
        await recordEvidence(tx, { objectType: "unit", objectId: id, field: f, value: next[f], valueKind: "reported", verification: "unverified", sourceKind: actor.role === "dealer" ? "dealer" : "nfr", sourceLabel: actor.organizationName ?? actor.role, note: data.reason, effectiveDate: data.effectiveDate ?? null, actor: who(actor), reference: { reason: data.reason } });
      }
      await tx.query(`UPDATE unit SET ${fields.map((f, i) => `"${f}" = $${i + 2}`).join(", ")}, updated_at = now(), row_version = row_version + 1 WHERE id = $1`, [id, ...fields.map((f) => next[f])]);
      if ("size_m2" in next && ownCell) await tx.query("UPDATE cell SET size_m2 = $2 WHERE id = $1", [ownCell, next.size_m2]);
      await recordChanges(tx, fields.map((f): Change => ({ objectType: "unit", objectId: id, field: f, oldValue: u[f], newValue: next[f], kind: "correction", effectiveDate: data.effectiveDate ?? null, actor: who(actor), reason: data.reason, requestId: ctx.requestId })));
      if (next.space_code !== undefined) await syncHolds(tx);
    }
    await recordAudit(tx, { action: "unit.update", objectType: "unit", objectId: id, actor: who(actor), reason: data.reason, metadata: { fields: fields.join(","), review: issueId !== null }, requestId: ctx.requestId });
    return { state: issueId ? "review" : fields.length > 0 ? "updated" : "unchanged", changed: fields, issueId };
  });
}

/* ----------------------------------------------------------------- tariff */

const tariffSchema = z.object({
  mode: z.enum(TARIFF_MODES, { error: "validation.required" }),
  amount: optionalNumber(1_000_000_000_000),
  upperAmount: optionalNumber(1_000_000_000_000).optional(),
  period: z.preprocess((v) => (v === "" || v === undefined ? null : v), z.enum(["year", "month"]).nullable()),
  effectiveFrom: optionalDay.optional(),
  note: optionalText(300),
});

/**
 * Publishes the rental tariff of a unit. Dealer with an active mandate only: the tariff is the
 * dealer's commercial decision. The previous tariff is closed, not overwritten, and the listing
 * value stays visible as evidence next to the dealer's statement (DGV-01).
 */
export async function publishTariff(actor: SessionActor, unitId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ tariffId: string; annualAmount: number | null }> {
  const id = parse(uuid, unitId);
  const data = parse(tariffSchema, input);
  const t = { mode: data.mode as TariffMode, amount: data.amount, upperAmount: data.upperAmount ?? null, period: data.mode === "on_request" ? null : data.period };
  const problem = tariffProblem(t);
  if (problem) throw new AppError("invalid_input", { fieldErrors: { [problem.field]: problem.message } });
  const stationId = await unitStation(id);
  return onStation(actor, "tariff.publish", stationId, ctx, async (tx) => {
    const u = await unitForUpdate(tx, id);
    if (u.lifecycle !== "active") throw new AppError("unit_retired");
    const from = data.effectiveFrom ?? today();
    const [current] = await tx.query<Raw>(`SELECT ${TARIFF_COLUMNS} FROM tariff t WHERE t.unit_id = $1 AND t.effective_to IS NULL FOR UPDATE`, [id]);
    if (current) {
      const [has] = await tx.query("SELECT 1 FROM attribute_evidence WHERE object_type = 'unit' AND object_id = $1 AND field = 'tariff' LIMIT 1", [id]);
      if (!has) await recordEvidence(tx, { objectType: "unit", objectId: id, field: "tariff", value: { mode: current.mode, amount: num(current.amount), upperAmount: num(current.upper_amount), period: current.period }, valueKind: current.value_kind as "reported", verification: current.verification as "unverified", sourceKind: current.source_kind === "import" ? "import" : "dealer", sourceLabel: current.source_label as string, effectiveDate: current.effective_from as string, actor: null });
      await tx.query("UPDATE tariff SET effective_to = GREATEST(effective_from, $2::date) WHERE id = $1", [current.id, from]);
    }
    const [row] = await tx.query<{ id: string }>(
      `INSERT INTO tariff (unit_id, mode, amount, upper_amount, period, value_kind, verification, source_kind, source_label, note, effective_from, recorded_by)
       VALUES ($1, $2, $3, $4, $5, 'reported', 'verified', 'dealer', $6, $7, $8::date, $9) RETURNING id`,
      [id, t.mode, t.amount === null ? null : Math.round(t.amount), t.upperAmount === null ? null : Math.round(t.upperAmount), t.period, actor.organizationName ?? "Dealer", data.note, from, actor.accountId]);
    if (t.period && t.period !== u.rent_period) await tx.query("UPDATE unit SET rent_period = $2 WHERE id = $1", [id, t.period]);
    await tx.query("UPDATE unit SET updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id]);
    const value = { mode: t.mode, amount: t.amount, upperAmount: t.upperAmount, period: t.period };
    await recordEvidence(tx, { objectType: "unit", objectId: id, field: "tariff", value, valueKind: "reported", verification: "verified", sourceKind: "dealer", sourceLabel: actor.organizationName ?? "Dealer", note: data.note, effectiveDate: from, actor: who(actor), reference: { reason: "Statement of the dealer holding the mandate." } });
    await recordChanges(tx, [{ objectType: "unit", objectId: id, field: "tariff", oldValue: current ? { mode: current.mode, amount: num(current.amount), upperAmount: num(current.upper_amount), period: current.period } : null, newValue: value, kind: "update", effectiveDate: from, actor: who(actor), reason: data.note, requestId: ctx.requestId }]);
    await recordAudit(tx, { action: "tariff.publish", objectType: "unit", objectId: id, actor: who(actor), metadata: { mode: t.mode }, requestId: ctx.requestId });
    return { tariffId: row.id, annualAmount: annualTariff(t.amount, t.period) };
  });
}

/* ----------------------------------------------- availability and occupancy */

const availabilitySchema = z.object({
  availability: z.enum(["available", "upcoming", "needs_confirmation", "not_offered"], { error: "validation.required" }),
  availableFrom: optionalDay.optional(),
  effectiveDate: optionalDay.optional(),
  note: optionalText(300),
});

/**
 * Sets commercial availability. It never changes occupancy, contract or reservation status.
 * Refused while the unit is held by an open blocking issue, and "available" is refused while a
 * contract runs on any of the unit's cells.
 */
export async function setAvailability(actor: SessionActor, unitId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<{ availability: Availability; publicLabel: PublicLabel }> {
  const id = parse(uuid, unitId);
  const data = parse(availabilitySchema, input);
  if (data.availability === "upcoming" && !data.availableFrom) throw new AppError("invalid_input", { fieldErrors: { availableFrom: "validation.available_from" } });
  const stationId = await unitStation(id);
  return onStation(actor, "availability.set", stationId, ctx, async (tx) => {
    const u = await unitForUpdate(tx, id);
    checkVersion(u, expectedVersion);
    if (u.lifecycle !== "active") throw new AppError("unit_retired");
    if (u.reconciliation_hold && data.availability !== "not_offered") throw new AppError("unit_on_hold");
    const c = (await commitmentsOf(tx, [id], today())).get(id) ?? noCommitments();
    if (data.availability === "available" && c.contract === "active") throw new AppError("unit_committed");
    if (data.availability === "upcoming" && c.contractEnds && data.availableFrom! < c.contractEnds) throw new AppError("invalid_input", { fieldErrors: { availableFrom: "validation.available_before_contract_end" } });
    const from = data.availability === "upcoming" ? data.availableFrom : null;
    await tx.query(
      "UPDATE unit SET availability = $2, availability_from = $3::date, availability_verified = true, availability_note = $4, updated_at = now(), row_version = row_version + 1 WHERE id = $1",
      [id, data.availability, from, data.note]);
    await recordChanges(tx, [{ objectType: "unit", objectId: id, field: "availability", oldValue: { availability: u.availability, from: u.availability_from }, newValue: { availability: data.availability, from }, kind: "update", effectiveDate: data.effectiveDate ?? null, actor: who(actor), reason: data.note, requestId: ctx.requestId }]);
    await recordAudit(tx, { action: "availability.set", objectType: "unit", objectId: id, actor: who(actor), metadata: { availability: data.availability }, requestId: ctx.requestId });
    return { availability: data.availability, publicLabel: publicLabel({ occupancy: u.occupancy_state as Occupancy, availability: data.availability, contract: c.contract, reservation: c.reservation }) };
  });
}

const occupancySchema = z.object({
  state: z.enum(["occupied", "vacant", "unknown"], { error: "validation.required" }),
  occupantLabel: optionalText(120),
  /** When the state was seen. A correction may carry a date in the past; it is recorded today. */
  observedOn: optionalDay.optional(),
  note: optionalText(300),
});

/** Records a physical check of the space. An observation by the party with authority counts as Verified. */
export async function recordOccupancy(actor: SessionActor, unitId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ state: Occupancy }> {
  const id = parse(uuid, unitId);
  const data = parse(occupancySchema, input);
  const observedOn = data.observedOn ?? today();
  if (observedOn > today()) throw new AppError("invalid_input", { fieldErrors: { observedOn: "validation.date_future" } });
  const stationId = await unitStation(id);
  return onStation(actor, "data.verify", stationId, ctx, async (tx) => {
    const u = await unitForUpdate(tx, id);
    const occupant = data.state === "occupied" ? data.occupantLabel : null;
    await tx.query(
      `INSERT INTO occupancy (unit_id, state, occupant_label, observed_on, value_kind, verification, source_kind, source_label, note, recorded_by)
       VALUES ($1, $2, $3, $4::date, 'reported', 'verified', $5, $6, $7, $8)`,
      [id, data.state, occupant, observedOn, actor.role === "dealer" ? "dealer" : "nfr", actor.organizationName ?? actor.role, data.note, actor.accountId]);
    // The unit shows the latest observation by date; a late-recorded older check does not replace a newer one.
    const [latest] = await tx.query<{ state: Occupancy; occupant_label: string | null }>("SELECT state, occupant_label FROM occupancy WHERE unit_id = $1 ORDER BY observed_on DESC, recorded_at DESC LIMIT 1", [id]);
    await tx.query("UPDATE unit SET occupancy_state = $2, occupant_label = $3, occupant_logo = CASE WHEN $2 = 'occupied' THEN occupant_logo END, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id, latest.state, latest.occupant_label]);
    await recordChanges(tx, [{ objectType: "unit", objectId: id, field: "occupancy", oldValue: { state: u.occupancy_state, occupant: u.occupant_label }, newValue: { state: data.state, occupant }, kind: observedOn < today() ? "correction" : "update", effectiveDate: observedOn, actor: who(actor), reason: data.note, requestId: ctx.requestId }]);
    await recordAudit(tx, { action: "occupancy.record", objectType: "unit", objectId: id, actor: who(actor), metadata: { state: data.state, observedOn }, requestId: ctx.requestId });
    return { state: latest.state };
  });
}

/**
 * Space verification: the party with authority confirms that the unit's specification is right.
 * Verified is a statement by a named account on a date, with a note. It is not a score.
 */
export async function verifyUnit(actor: SessionActor, unitId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ verification: "verified" }> {
  const id = parse(uuid, unitId);
  const data = parse(z.object({ note: z.string({ error: "validation.note" }).trim().min(10, "validation.note").max(1000, "validation.note") }), input);
  const stationId = await unitStation(id);
  return onStation(actor, "data.verify", stationId, ctx, async (tx) => {
    const u = await unitForUpdate(tx, id);
    if (u.lifecycle !== "active") throw new AppError("unit_retired");
    if (u.reconciliation_hold) throw new AppError("unit_on_hold");
    await tx.query("UPDATE unit SET verification = 'verified', verified_by = $2, verified_at = now(), updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id, actor.accountId]);
    await recordEvidence(tx, { objectType: "unit", objectId: id, field: "specification", value: { size_m2: num(u.size_m2), electricity_w: num(u.electricity_w), floor: u.floor, position: u.position }, valueKind: "reported", verification: "verified", sourceKind: actor.role === "dealer" ? "dealer" : "nfr", sourceLabel: actor.organizationName ?? actor.role, note: data.note, actor: who(actor), reference: { reason: data.note } });
    await recordChanges(tx, [{ objectType: "unit", objectId: id, field: "verification", oldValue: u.verification, newValue: "verified", kind: "update", actor: who(actor), reason: data.note, requestId: ctx.requestId }]);
    await recordAudit(tx, { action: "unit.verify", objectType: "unit", objectId: id, actor: who(actor), reason: data.note, requestId: ctx.requestId });
    return { verification: "verified" };
  });
}

/* ------------------------------------------------------------- entitlement */

const entitlementSchema = z.object({
  beneficiaryId: uuid,
  basis: z.enum(["dealer_revenue", "pertamina_contribution", "management_fee", "other"], { error: "validation.required" }),
  note: z.string({ error: "validation.reason" }).trim().min(5, "validation.reason").max(500, "validation.reason"),
  startsOn: day,
  endsOn: optionalDay.optional(),
});

/** An Officer records who holds which economic right on a station. An entitlement is not a mandate and grants no right to act. */
export async function recordEntitlement(actor: SessionActor, stationId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ entitlementId: string }> {
  const id = parse(uuid, stationId);
  const data = parse(entitlementSchema, input);
  if (data.endsOn && data.endsOn <= data.startsOn) throw new AppError("invalid_input", { fieldErrors: { endsOn: "validation.period" } });
  await authorize(db, actor, "entitlement.manage", {}, ctx, { type: "station", id });
  return transaction(async (tx) => {
    await stationRow(tx, id);
    const [org] = await tx.query("SELECT 1 FROM organization WHERE id = $1 AND lifecycle <> 'merged'", [data.beneficiaryId]);
    if (!org) throw new AppError("invalid_input", { fieldErrors: { beneficiaryId: "validation.invalid" } });
    const [row] = await tx.query<{ id: string }>("INSERT INTO entitlement (station_id, beneficiary, basis, note, starts_on, ends_on, recorded_by) VALUES ($1, $2, $3, $4, $5::date, $6::date, $7) RETURNING id",
      [id, data.beneficiaryId, data.basis, data.note, data.startsOn, data.endsOn ?? null, actor.accountId]);
    await recordAudit(tx, { action: "entitlement.record", objectType: "entitlement", objectId: row.id, actor: who(actor), metadata: { basis: data.basis }, requestId: ctx.requestId });
    return { entitlementId: row.id };
  });
}
