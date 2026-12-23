import { endpoint, text } from "@/lib/api";
import { period, revisionInput, terms } from "@/lib/api-m5";
import { getNegotiation, locateVersion, openOffer, reviseOffer, singleUnitLine, submitBid } from "@/modules/pipeline/index";

/**
 * POST /offers. Three cases, told apart by the request:
 * - `round`: a sealed bid in that round, by the PIC of an invited tenant, received before the deadline by the server clock.
 * - `parent`: a counter-offer or revision that answers that version of a direct negotiation.
 * - neither: the first offer of a direct negotiation on the opportunity.
 * `rent` prices a single unit; a case with several units sends `units` with one amount per unit.
 */
export const POST = endpoint({ auth: true, mutation: true, status: 201 }, async ({ actor, body, ctx }) => {
  const opportunity = text(body, "opportunity");
  if (text(body, "round")) {
    const bid = await submitBid(actor!, body.round, { units: Array.isArray(body.units) ? body.units : await singleUnitLine(opportunity, body.rent), note: body.note }, ctx);
    return { offer: bid.offerId, offerVersion: bid.versionId };
  }
  if (text(body, "parent")) {
    const at = await locateVersion(body.parent);
    // The reader's own view of the negotiation: an outsider is told 404 here, before anything else is said.
    const answered = (await getNegotiation(actor!, at.opportunityId, ctx)).offers.find((o) => o.id === at.offerId)?.versions.find((v) => v.id === at.versionId);
    const made = await reviseOffer(actor!, at.offerId, revisionInput(body, answered, at.versionId), ctx);
    return { offer: at.offerId, offerVersion: made.versionId };
  }
  const made = await openOffer(actor!, opportunity, { ...terms(body), ...period(body.period), units: Array.isArray(body.units) ? body.units : await singleUnitLine(opportunity, body.rent) }, ctx);
  return { offer: made.id, offerVersion: made.versionId };
});
