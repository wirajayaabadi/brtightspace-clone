import { endpoint, text } from "@/lib/api";
import { revisionInput } from "@/lib/api-m5";
import { getNegotiation, locateOffer, reviseOffer, singleUnitLine, submitBid } from "@/modules/pipeline/index";
import { AppError } from "@/shared/errors";

/**
 * POST /offers/{id}/revisions. A new version of the offer. The earlier version stays on record
 * and can no longer be approved. For a bid this replaces the sealed amount before the deadline.
 * `If-Match` carries the version of the offer: a request made on an older state answers 412.
 */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true, ifMatch: true, status: 201 }, async ({ actor, body, params, ctx, version }) => {
  const at = await locateOffer(params.id);
  if (at.kind === "bid") {
    // A bid is revised by the organisation that wrote it. The bid of another participant does not exist for anybody else.
    if (actor!.organizationId !== at.organizationId) throw new AppError("not_found");
    const bid = await submitBid(actor!, at.roundId, { units: Array.isArray(body.units) ? body.units : await singleUnitLine(at.opportunityId, body.rent), note: body.note }, ctx, version);
    return { offerVersion: bid.versionId };
  }
  const offer = (await getNegotiation(actor!, at.opportunityId, ctx)).offers.find((o) => o.id === at.offerId);
  const basedOn = text(body, "basedOn") ?? at.currentVersionId ?? offer?.versions[0]?.id;
  const made = await reviseOffer(actor!, at.offerId, revisionInput(body, offer?.versions.find((v) => v.id === basedOn), basedOn), ctx, version);
  return { offerVersion: made.versionId };
});
