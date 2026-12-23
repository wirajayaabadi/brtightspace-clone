import { endpoint, text } from "@/lib/api";
import { locateVersion, withdrawAward, withdrawBid, withdrawOffer } from "@/modules/pipeline/index";
import { AppError } from "@/shared/errors";

/**
 * POST /offer-versions/{id}/withdraw. Takes back the offer whose version in force this is, with a reason.
 * - Direct negotiation: `If-Match` carries the version of the offer. After the agreement this also
 *   releases the hold; a signed contract refuses it.
 * - Bid before the deadline: the tenant's own bid.
 * - Selected bid: the winner steps back, or the organiser takes the selection back. Nobody moves up in its place.
 */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true, ifMatch: true }, async ({ actor, body, params, ctx, version }) => {
  const at = await locateVersion(params.id);
  const input = { reason: text(body, "reason") };
  if (at.kind === "direct") return { state: (await withdrawOffer(actor!, at.offerId, { ...input, basedOn: at.versionId }, ctx, version)).offerState };
  // A tenant names its own bid only: the version of another participant does not exist for it.
  if (actor!.role === "tenant" && at.organizationId !== actor!.organizationId) throw new AppError("not_found");
  if (at.awarded) return { state: (await withdrawAward(actor!, at.roundId, input, ctx)).awardState };
  if (actor!.role === "tenant" && at.state !== "current") throw new AppError("offer_version_stale");
  return { state: (await withdrawBid(actor!, at.roundId, input, ctx)).offerState };
});
