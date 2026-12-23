/**
 * Whose rows a reader sees in monitoring and in the dashboards (M6).
 *
 * NFR reads every case. A tenant reads its own organisation's. A dealer reads the stations it
 * holds the mandate for at this moment, as PIC of its organisation: a mandate that ended or was
 * revoked stops showing the station at once, because the scope is read again on every request.
 * A technical administrator has no business scope at all.
 */
import type { Db } from "../../../shared/db.ts";
import { AppError } from "../../../shared/errors.ts";
import { MANDATE_OPEN } from "../../pipeline/index.ts";
import { authorize, type Action, type RequestContext, type SessionActor } from "../../platform/index.ts";
import type { Side } from "../domain/outlet.ts";

type Raw = Record<string, unknown>;
export const isNfr = (a: SessionActor): boolean => a.role === "officer" || a.role === "manager";
export const who = (a: SessionActor) => ({ accountId: a.accountId, role: a.role });
export const sideOf = (a: SessionActor): Side => (isNfr(a) ? "nfr" : a.role === "tenant" ? "tenant" : "dealer");

/**
 * A WHERE fragment that keeps the rows of the reader's scope. `org` and `station` are the SQL
 * expressions of the organisation and the station of a row; `next` is the number of the first free
 * parameter. Returns the fragment and the parameters to append.
 */
export function scopeSql(actor: SessionActor, org: string, station: string, next: number): { where: string; params: unknown[] } {
  if (isNfr(actor)) return { where: "TRUE", params: [] };
  if (actor.role === "tenant" && actor.organizationId) return { where: `${org} = $${next}`, params: [actor.organizationId] };
  if (actor.role === "dealer" && actor.membershipId && actor.isPic) {
    return { where: `${station} IN (SELECT md.station_id FROM mandate md JOIN membership mb ON mb.id = md.membership_id WHERE md.membership_id = $${next} AND ${MANDATE_OPEN})`, params: [actor.membershipId] };
  }
  return { where: "FALSE", params: [] };
}

/** The mandate the dealer holds on the station right now, or false. */
export async function holdsMandate(q: Db, actor: SessionActor, stationId: string): Promise<boolean> {
  if (actor.role !== "dealer" || !actor.membershipId || !actor.isPic) return false;
  const [m] = await q.query<{ id: string }>(`SELECT md.id FROM mandate md JOIN membership mb ON mb.id = md.membership_id WHERE md.station_id = $1 AND md.membership_id = $2 AND ${MANDATE_OPEN}`, [stationId, actor.membershipId]);
  return !!m;
}

export type ContractRef = {
  id: string; number: string; status: string; organizationId: string; stationId: string; opportunityId: string; predecessorId: string | null;
  from: string; to: string; annualRent: number; signedOn: string | null; synthetic: boolean;
  /** The first contract of the chain: the one the outlet belongs to. */
  rootId: string;
};

/** A contract with the first contract of its chain. */
export async function contractRef(q: Db, id: string, lock = false): Promise<ContractRef> {
  const [r] = await q.query<Raw>(
    `WITH RECURSIVE up AS (SELECT id, predecessor_id FROM contract WHERE id = $1 UNION ALL SELECT p.id, p.predecessor_id FROM contract p JOIN up ON p.id = up.predecessor_id)
     SELECT c.id, c.number, c.status, c.organization_id, c.station_id, c.opportunity_id, c.predecessor_id, c.annual_rent, c.is_synthetic,
            to_char(c.period_from, 'YYYY-MM-DD') AS d_from, to_char(c.period_to, 'YYYY-MM-DD') AS d_to, to_char(c.signed_on, 'YYYY-MM-DD') AS d_signed,
            (SELECT id FROM up WHERE predecessor_id IS NULL LIMIT 1) AS root_id
     FROM contract c WHERE c.id = $1 ${lock ? "FOR UPDATE OF c" : ""}`, [id]);
  if (!r) throw new AppError("not_found");
  return { id: r.id as string, number: r.number as string, status: r.status as string, organizationId: r.organization_id as string, stationId: r.station_id as string, opportunityId: r.opportunity_id as string,
    predecessorId: (r.predecessor_id as string) ?? null, from: r.d_from as string, to: r.d_to as string, annualRent: Number(r.annual_rent), signedOn: (r.d_signed as string) ?? null, synthetic: r.is_synthetic as boolean, rootId: (r.root_id as string) ?? (r.id as string) };
}

/**
 * Authorises an action on an object of one organisation and station. A reader outside the scope
 * is told "not found": people outside a contract do not learn that it exists. The refusal is on record.
 */
export async function authorizeScoped(q: Db, actor: SessionActor, action: Action, at: { organizationId: string; stationId: string }, ctx: RequestContext, object: { type: string; id: string }, hide = true): Promise<Side> {
  const mandateActive = await holdsMandate(q, actor, at.stationId);
  try {
    await authorize(q, actor, action, { organizationId: at.organizationId, mandateActive }, ctx, object);
  } catch (e) {
    if (hide && e instanceof AppError && e.code === "forbidden" && actor.role !== "admin") throw new AppError("not_found");
    throw e;
  }
  return sideOf(actor);
}

export const dbToday = async (q: Db): Promise<string> => (await q.query<{ d: string }>("SELECT to_char(current_date, 'YYYY-MM-DD') AS d"))[0].d;
