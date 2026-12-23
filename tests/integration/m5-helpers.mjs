// Shared set-up of the M5 transaction tests: units on synthetic station S1 (dealer 01 holds the
// mandate), a confirmed brief per tenant, and an opportunity brought to Negotiating through the
// real use cases (promotion, the dealer's confirmation, a sent proposal, the tenant's acceptance).
import assert from "node:assert/strict";
import * as intelligence from "../../src/modules/intelligence/index.ts";
import * as inventory from "../../src/modules/inventory/index.ts";
import * as partner from "../../src/modules/partner/index.ts";
import * as pipeline from "../../src/modules/pipeline/index.ts";
import { actorOf, db, newOrganizationPic, PASSWORD, platform } from "./helpers.mjs";

export const officer = () => actorOf("officer.uji@brightspace.test");
export const manager = () => actorOf("manager.uji@brightspace.test");
export const admin = () => actorOf("admin.uji@brightspace.test");
export const tenant1 = () => actorOf("tenant01@brightspace.test");
export const tenant2 = () => actorOf("tenant02@brightspace.test");
export const dealer1 = () => actorOf("dealer01@brightspace.test");
export const dealer2 = () => actorOf("dealer02@brightspace.test");
export const one = async (sql, params = []) => (await db.query(sql, params))[0];
export const n = async (sql, params = []) => Number((await one(sql, params)).n);
export const statusOf = async (id) => (await one("SELECT status FROM opportunity WHERE id = $1", [id])).status;
export const notified = (accountId, key) => n("SELECT count(*) AS n FROM notification WHERE account_id = $1 AND message_key = $2", [accountId, key]);
export const failsWith = async (promise, code, part) => {
  await assert.rejects(promise, (e) => {
    assert.equal(e?.code, code, `expected ${code}, got ${e?.code ?? e}: ${e?.message}`);
    if (part) assert.ok(String(e.message).includes(part), `${e.message} should name ${part}`);
    return true;
  });
};
export const fieldError = async (promise, field, message, code = "invalid_input") => {
  await assert.rejects(promise, (e) => {
    assert.equal(e?.code, code, `expected ${code}, got ${e?.code ?? e}`);
    assert.equal(e.fieldErrors[field], message, JSON.stringify(e.fieldErrors));
    return true;
  });
};

/** The comparison group of the fixture has three stations only. */
export async function smallMarketGroup() {
  const market = await intelligence.activeParameter("market");
  if (market.params.minGroup !== 3) await intelligence.publishParameter(await manager(), { key: "market", params: { ...market.params, minGroup: 3 }, reason: "Uji integrasi: kelompok pembanding fixture hanya tiga SPBU simulasi." });
}

export async function makeUnit(stationId, code, annualTariff = 30_000_000, sizeM2 = 12) {
  const d1 = await dealer1();
  const { unitId } = await inventory.createUnit(d1, stationId, { spaceCode: code, label: `Unit uji ${code}`, sizeM2, electricityW: 2200, position: "inside" });
  await inventory.publishTariff(d1, unitId, { mode: "fixed", amount: annualTariff, period: "year" });
  await inventory.setAvailability(d1, unitId, { availability: "available", note: "Uji M5: tersedia" });
  inventory.touchCatalog();
  return unitId;
}

/** A new format of `brandId` with a confirmed brief, evaluated by the tenant and by NFR for `units`. */
export async function briefFor(tenant, brandId, name, units) {
  const format = await partner.createFormat(tenant, brandId, { name });
  const draft = await partner.saveBriefDraft(tenant, format.id, { title: `Kebutuhan ${name} (uji M5)`, requirements: [{ criterion: "size_m2", operator: "min", value: { value: 6 }, kind: "mandatory" }] });
  await partner.confirmBrief(tenant, draft.id);
  for (const actor of [tenant, await officer()]) await intelligence.runMatching(actor, { brief: draft.id, mode: "official", units });
  return { formatId: format.id, briefId: draft.id };
}

/** An opportunity of `tenant` on `units` for `period`, in the state asked for: qualified, confirmed (by the dealer) or negotiating. */
export async function caseOf(tenant, briefId, units, period, upTo = "negotiating") {
  const o = await officer();
  const { id } = await pipeline.promote(o, { brief: briefId, units, ...period, owner: o.accountId, action: "Uji M5: bahas syarat komersial" });
  if (upTo === "qualified") return id;
  for (const u of units) await pipeline.decideUnit(await dealer1(), id, u, { decision: "confirm" });
  if (upTo === "confirmed") return id;
  const proposal = await pipeline.createProposal(o, { opportunities: [id], recipient: tenant.organizationId });
  await pipeline.sendProposal(o, proposal.id);
  await pipeline.respondProposal(tenant, proposal.id, { opportunity: id, decision: "accept" });
  assert.equal(await statusOf(id), "negotiating");
  return id;
}

export const terms = (lines, extra = {}) => ({ units: Object.entries(lines).map(([unit, annualRent]) => ({ unit, annualRent })), paymentSchedule: "annual_upfront", ...extra });

/**
 * A new tenant organisation, verified the way any organisation is (onboarding, identity claim,
 * review by an Officer), with a brand of its own. Bidding needs participants from different companies.
 * Only the synthetic label is set by hand; verification and every later step go through the use cases.
 */
export async function verifiedTenant(name) {
  const { email, actor: fresh } = await newOrganizationPic("tenant", name);
  const claim = (await platform.listClaimsForReview(await officer())).find((c) => c.kind === "organization_identity" && c.organization.id === fresh.organizationId);
  await platform.reviewClaim(await officer(), claim.id, { decision: "accept", reason: "Uji M5: dokumen sintetis sesuai." });
  const actor = await actorOf(email, PASSWORD);
  assert.equal(actor.organizationVerification, "verified");
  const { id: brandId } = await partner.createBrand(actor, actor.organizationId, { name: `Brand ${name}`, category: "food_beverage" });
  // Test only: label the organisation and its brand as synthetic fixtures, which is what they are.
  // A synthetic unit is never a candidate for a real brand, and nothing real exists in the test database.
  await db.query("UPDATE organization SET is_synthetic = true, origin = 'fixture' WHERE id = $1", [actor.organizationId]);
  await db.query("UPDATE brand SET is_synthetic = true WHERE id = $1", [brandId]);
  return { email, actor, brandId, signIn: () => actorOf(email, PASSWORD) };
}

/**
 * An opportunity brought to Selected through a direct negotiation: the dealer writes the offer
 * (its approval as author) and the tenant's PIC approves that version. Nothing is held yet.
 */
export async function agreedCase(tenant, briefId, lines, period) {
  const units = Object.keys(lines);
  const id = await caseOf(tenant, briefId, units, period);
  const offer = await pipeline.openOffer(await dealer1(), id, terms(lines));
  const decided = await pipeline.decideOfferVersion(tenant, offer.versionId, { decision: "approve" });
  assert.equal(decided.opportunityState, "selected");
  return { id, offerId: offer.id, versionId: offer.versionId };
}

/** An agreed opportunity whose space is held: the starting point of a contract. */
export async function reservedCase(tenant, briefId, lines, period) {
  const agreed = await agreedCase(tenant, briefId, lines, period);
  const hold = await pipeline.createReservation(tenant, agreed.id);
  return { ...agreed, reservationId: hold.id };
}

/** A small synthetic PDF, enough to pass the content check of an upload. */
export const pdfBytes = (text) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF\n`, "latin1");

/** Uploads a private file the way the application does: announce, send the content, confirm. Returns its id. */
export async function uploadFile(actor, purpose, name, mediaType, bytes) {
  const { id } = await pipeline.registerFile(actor, { name, mediaType, size: bytes.length, purpose });
  await pipeline.receiveContent(actor, id, bytes);
  await pipeline.completeFile(actor, id);
  return id;
}

/** The three approvals of the document version under review: the tenant's PIC, the mandate holder and a Manager. */
export async function approveAll(tenant, contractId, documentId) {
  await pipeline.decideContract(tenant, contractId, { document: documentId, decision: "approve" });
  await pipeline.decideContract(await dealer1(), contractId, { document: documentId, decision: "approve" });
  return pipeline.decideContract(await manager(), contractId, { document: documentId, decision: "approve" });
}

/** A contract drafted by the Officer, reviewed and approved by all three sides: ready for signature. */
export async function approvedContract(tenant, opportunityId) {
  const o = await officer();
  const draft = await pipeline.draftContract(o, opportunityId);
  await pipeline.submitContract(o, draft.id);
  const done = await approveAll(tenant, draft.id, draft.documentId);
  assert.equal(done.status, "approved");
  return draft;
}

/** Records the signature with a synthetic signed copy. */
export async function sign(contractId, documentId, signedOn) {
  const o = await officer();
  const file = await uploadFile(o, "contract_signed", "salinan-bertanda-tangan.pdf", "application/pdf", pdfBytes(`salinan bertanda tangan sintetis ${contractId}`));
  return pipeline.recordSignature(o, contractId, { document: documentId, signedOn, file });
}
