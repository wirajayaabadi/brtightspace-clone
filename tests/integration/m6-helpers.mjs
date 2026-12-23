// Shared set-up of the M6 tests: a contract of a tenant on a unit of synthetic station S1, signed
// through the real use cases of M5 and, when asked, active.
import assert from "node:assert/strict";
import * as pipeline from "../../src/modules/pipeline/index.ts";
import { approvedContract, dealer1, officer, reservedCase, sign, terms } from "./m5-helpers.mjs";

export const iso = (d) => d.toISOString().slice(0, 10);
const now = new Date();
export const TODAY = iso(now);
export const shift = (days) => iso(new Date(now.getTime() + days * 86_400_000));
/** The first day of the current month, `offset` years from now. */
export const year = (offset) => `${now.getUTCFullYear() + offset}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
/** A period that has already started, so that a signed contract can become active today. */
export const P = { start: year(0), end: year(2) };

/** A signed contract of `tenant` on `unit` for `period`; active unless told otherwise. */
export async function signedContract(tenant, briefId, unit, period = P, { activate = true, rent = 60_000_000 } = {}) {
  const held = await reservedCase(tenant, briefId, { [unit]: rent }, period);
  const c = await approvedContract(tenant, held.id);
  assert.equal((await sign(c.id, c.documentId, TODAY)).allocation, "secured");
  if (activate) await pipeline.activateContract(await officer(), c.id);
  return { ...c, opportunityId: held.id, versionId: held.versionId };
}

/**
 * A signed, active contract whose lead was recorded with `leadSource`. With `accepted: false` the
 * tenant answers nothing on the platform: NFR records by hand that it agreed to discuss.
 */
export async function contractFromLead(tenant, briefId, unit, leadSource, { accepted = true, period = P, rent = 60_000_000 } = {}) {
  const o = await officer();
  const d1 = await dealer1();
  const { id } = await pipeline.promote(o, { brief: briefId, units: [unit], ...period, owner: o.accountId, action: "Uji M6: sumber lead dicatat", ...(leadSource ? { leadSource } : {}) });
  await pipeline.decideUnit(d1, id, unit, { decision: "confirm" });
  const proposal = await pipeline.createProposal(o, { opportunities: [id], recipient: tenant.organizationId });
  await pipeline.sendProposal(o, proposal.id);
  if (accepted) await pipeline.respondProposal(tenant, proposal.id, { opportunity: id, decision: "accept" });
  else await pipeline.transitionOpportunity(o, id, { target: "negotiating", reason: "Uji M6: tenant setuju membahas lewat telepon, tanpa jawaban di platform." });
  const offer = await pipeline.openOffer(d1, id, terms({ [unit]: rent }));
  await pipeline.decideOfferVersion(tenant, offer.versionId, { decision: "approve" });
  await pipeline.createReservation(tenant, id);
  const c = await approvedContract(tenant, id);
  assert.equal((await sign(c.id, c.documentId, TODAY)).allocation, "secured");
  await pipeline.activateContract(o, c.id);
  return { ...c, opportunityId: id };
}
