/**
 * Shortlist and location comparison (MKT-04).
 *
 * A tenant keeps units from the marketplace and compares them on one basis: tariffs per year,
 * whatever period they were published in. "On request" and an unknown tariff stay what they are;
 * neither is shown or ordered as zero. Only public catalogue fields are used.
 *
 * Each item remembers the tariff the tenant saw. When the tariff in force is a different one, the
 * item is flagged for a second look; the earlier choice is not removed.
 */
import { recordAudit } from "../../../shared/audit.ts";
import { db, transaction } from "../../../shared/db.ts";
import { AppError } from "../../../shared/errors.ts";
import { parse, z } from "../../../shared/validation.ts";
import { authorize, type RequestContext, type SessionActor } from "../../platform/index.ts";
import { catalog, type Lahan, type Spbu } from "./catalog.ts";

export const SHORTLIST_LIMIT = 30;
export const COMPARE_LIMIT = 4;

export type ShortlistItem = {
  unit: Lahan; station: Spbu; addedAt: Date;
  /** The tariff in force is not the one seen when the unit was added. */
  tariffChanged: boolean;
};
export type Shortlist = { items: ShortlistItem[]; /** Units no longer in the public catalogue (retired or not offered). */ withdrawn: number };

const publicId = z.string({ error: "validation.invalid" }).trim().min(8, "validation.invalid").max(64, "validation.invalid").regex(/^[\w-]+$/, "validation.invalid");

export async function getShortlist(actor: SessionActor, ctx: RequestContext = {}): Promise<Shortlist> {
  await authorize(db, actor, "shortlist.manage", {}, ctx, { type: "shortlist" });
  const rows = await db.query<{ unit_id: string; tariff_seen: string | null; created_at: Date; tariff_now: string | null }>(
    `SELECT s.unit_id, s.tariff_seen, s.created_at, t.id AS tariff_now FROM shortlist_item s LEFT JOIN tariff t ON t.unit_id = s.unit_id AND t.effective_to IS NULL
     WHERE s.account_id = $1 ORDER BY s.created_at, s.unit_id`, [actor.accountId]);
  const c = await catalog();
  const byUuid = new Map(c.lahan.map((l) => [l.uuid, l]));
  const items: ShortlistItem[] = [];
  for (const r of rows) {
    const unit = byUuid.get(r.unit_id);
    const station = unit ? c.spbuById.get(unit.spbuId) : undefined;
    if (!unit || !station) continue;
    items.push({ unit, station, addedAt: r.created_at, tariffChanged: (r.tariff_seen ?? null) !== (r.tariff_now ?? null) });
  }
  return { items, withdrawn: rows.length - items.length };
}

/** Public identifiers of the units on the caller's shortlist, for marking buttons on marketplace pages. */
export async function shortlistedIds(accountId: string): Promise<Set<string>> {
  const rows = await db.query<{ unit_id: string }>("SELECT unit_id FROM shortlist_item WHERE account_id = $1", [accountId]);
  if (rows.length === 0) return new Set();
  const c = await catalog();
  const mine = new Set(rows.map((r) => r.unit_id));
  return new Set(c.lahan.filter((l) => mine.has(l.uuid)).map((l) => l.id));
}

/** Adds a unit by the identifier its public page uses. Adding it again is a no-op. */
export async function addToShortlist(actor: SessionActor, unitPublicId: unknown, ctx: RequestContext = {}): Promise<{ added: boolean }> {
  await authorize(db, actor, "shortlist.manage", {}, ctx, { type: "shortlist" });
  const id = parse(publicId, unitPublicId);
  const unit = (await catalog()).lahanById.get(id);
  // Not in the public catalogue: same answer whether it never existed or is not offered.
  if (!unit) throw new AppError("not_found");
  return transaction(async (tx) => {
    const [{ n }] = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM shortlist_item WHERE account_id = $1", [actor.accountId]);
    const [exists] = await tx.query("SELECT 1 FROM shortlist_item WHERE account_id = $1 AND unit_id = $2", [actor.accountId, unit.uuid]);
    if (exists) return { added: false };
    if (n >= SHORTLIST_LIMIT) throw new AppError("conflict", { detail: "shortlist_full" });
    await tx.query(
      "INSERT INTO shortlist_item (account_id, unit_id, tariff_seen) VALUES ($1, $2, (SELECT id FROM tariff WHERE unit_id = $2 AND effective_to IS NULL)) ON CONFLICT DO NOTHING",
      [actor.accountId, unit.uuid]);
    await recordAudit(tx, { action: "shortlist.add", objectType: "unit", objectId: unit.uuid, actor: { accountId: actor.accountId, role: actor.role }, organizationId: actor.organizationId, outcome: "success", requestId: ctx.requestId });
    return { added: true };
  });
}

export async function removeFromShortlist(actor: SessionActor, unitPublicId: unknown, ctx: RequestContext = {}): Promise<void> {
  await authorize(db, actor, "shortlist.manage", {}, ctx, { type: "shortlist" });
  const id = parse(publicId, unitPublicId);
  const unit = (await catalog()).lahanById.get(id);
  // A unit that left the catalogue is removed by its canonical identifier.
  await db.query("DELETE FROM shortlist_item WHERE account_id = $1 AND unit_id::text = $2", [actor.accountId, unit?.uuid ?? id]);
}

/** Marks the tariff now in force as seen, after the tenant looked at the change. */
export async function acknowledgeTariff(actor: SessionActor, unitPublicId: unknown, ctx: RequestContext = {}): Promise<void> {
  await authorize(db, actor, "shortlist.manage", {}, ctx, { type: "shortlist" });
  const unit = (await catalog()).lahanById.get(parse(publicId, unitPublicId));
  if (!unit) throw new AppError("not_found");
  await db.query("UPDATE shortlist_item SET tariff_seen = (SELECT id FROM tariff WHERE unit_id = $2 AND effective_to IS NULL) WHERE account_id = $1 AND unit_id = $2", [actor.accountId, unit.uuid]);
}

export type ComparisonRow = {
  unit: Lahan; station: Spbu;
  /** Tariff per year. Null when the tariff is on request or not known. */
  annual: number | null; annualUpper: number | null;
  tariffState: "amount" | "on_request" | "unknown";
  /** Per year and per m². Null when either figure is unknown. */
  annualPerM2: number | null;
};

/** Units side by side on a yearly basis. Order is the order asked for; nothing is ranked. */
export async function compareUnits(unitPublicIds: unknown): Promise<ComparisonRow[]> {
  const ids = parse(z.array(publicId).min(1, "validation.compare_count").max(COMPARE_LIMIT, "validation.compare_count"), unitPublicIds);
  const c = await catalog();
  const rows: ComparisonRow[] = [];
  for (const id of [...new Set(ids)]) {
    const unit = c.lahanById.get(id);
    const station = unit ? c.spbuById.get(unit.spbuId) : undefined;
    if (!unit || !station) continue;
    const annual = unit.tarif?.annualAmount ?? null;
    rows.push({
      unit, station, annual, annualUpper: unit.tarif?.annualUpper ?? null,
      tariffState: unit.tarif === null ? "unknown" : unit.tarif.mode === "on_request" ? "on_request" : "amount",
      annualPerM2: annual !== null && unit.luas !== null && unit.luas > 0 ? Math.round(annual / unit.luas) : null,
    });
  }
  return rows;
}
