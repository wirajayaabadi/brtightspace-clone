/**
 * What happens to the commercial objects of an opportunity when the ground under them moves: the
 * case is closed, or a unit leaves it. Kept apart from the use cases so that the opportunity
 * lifecycle can call it without depending on negotiation, reservation or contract code.
 */
import type { Db, Tx } from "../../../shared/db.ts";
import { releaseIn } from "../../inventory/index.ts";

/**
 * Ends every live offer of an opportunity. An approval given to a version does not survive the
 * change (Paket 2 section 06, "Perubahan material"): the version in force is closed with the reason.
 * Returns the number of offers ended.
 */
export async function voidOffers(tx: Tx, opportunityId: string, reason: string): Promise<number> {
  const offers = await tx.query<{ id: string }>(
    "UPDATE offer SET status = 'void', closed_at = now(), closed_reason = $2, updated_at = now(), row_version = row_version + 1 WHERE opportunity_id = $1 AND status IN ('open', 'agreed') RETURNING id", [opportunityId, reason]);
  if (offers.length === 0) return 0;
  await tx.query("UPDATE offer_version SET state = 'withdrawn', decided_at = now(), decided_reason = $2 WHERE offer_id = ANY($1::uuid[]) AND state IN ('current', 'agreed')", [offers.map((o) => o.id), reason]);
  await tx.query("UPDATE opportunity SET agreed_version_id = NULL WHERE id = $1", [opportunityId]);
  return offers.length;
}

/**
 * Is the opportunity in a bidding round that is still running? Then no direct negotiation is opened
 * beside it: one commercial process per case at a time. A round is over for a participant once
 * another participant's selection has been accepted.
 */
export async function inLiveRound(q: Db, opportunityId: string): Promise<boolean> {
  const rows = await q.query(
    `SELECT 1 FROM invitation i JOIN bid_round r ON r.id = i.round_id WHERE i.opportunity_id = $1 AND i.state = 'invited' AND r.status IN ('open', 'closed', 'evaluated', 'awarded')
       AND NOT EXISTS (SELECT 1 FROM award a WHERE a.round_id = r.id AND a.status = 'accepted' AND a.opportunity_id <> i.opportunity_id) LIMIT 1`, [opportunityId]);
  return rows.length > 0;
}

/**
 * Ends the live hold of an opportunity, if it has one: the reservation is closed and its ledger
 * rows are released in the caller's transaction, so the space is never left blocked by a case that
 * no longer needs it. Returns the reservation that ended, or null. The caller holds the lock on
 * the opportunity, writes the timeline entry and sets the status of the case.
 */
export async function endHold(tx: Tx, opportunityId: string, as: "released" | "expired", reason: string, by: string | null): Promise<string | null> {
  const [r] = await tx.query<{ id: string }>(
    "UPDATE reservation SET status = $2, ended_at = now(), ended_by = $4, end_reason = $3, row_version = row_version + 1 WHERE opportunity_id = $1 AND status = 'held' RETURNING id", [opportunityId, as, reason, by]);
  if (!r) return null;
  await releaseIn(tx, { commitmentKind: "reservation", commitmentRef: r.id, reason: as === "expired" ? "hold_expired" : reason });
  return r.id;
}

/**
 * Cancels the contract an opportunity has in the making (draft, under review or approved, not yet
 * signed) because the agreement under it is gone. A signed contract is never touched here.
 */
export async function voidContracts(tx: Tx, opportunityId: string, reason: string, by: { accountId: string; role: string } | null): Promise<number> {
  const rows = await tx.query<{ id: string; was: string }>(
    `UPDATE contract c SET status = 'cancelled', ended_at = now(), ended_by = $3, end_reason = $2, updated_at = now(), row_version = c.row_version + 1
     FROM (SELECT id, status AS was FROM contract WHERE opportunity_id = $1 AND predecessor_id IS NULL AND status IN ('draft', 'in_review', 'approved') FOR UPDATE) o
     WHERE c.id = o.id RETURNING c.id, o.was`, [opportunityId, reason, by?.accountId ?? null]);
  for (const r of rows) await tx.query("INSERT INTO contract_event (contract_id, kind, from_status, to_status, actor_account, actor_role, reason) VALUES ($1, 'cancelled', $2, 'cancelled', $3, $4, $5)", [r.id, r.was, by?.accountId ?? null, by?.role ?? "system", reason]);
  return rows.length;
}

/**
 * Does the opportunity have a signed contract that still binds? Then the agreement under it is no
 * longer withdrawn and the case is no longer closed by hand: the contract is ended first, by the
 * person allowed to end a contract.
 */
export async function hasBindingContract(q: Db, opportunityId: string): Promise<boolean> {
  return (await q.query("SELECT 1 FROM contract WHERE opportunity_id = $1 AND status IN ('signed', 'active') LIMIT 1", [opportunityId])).length > 0;
}
