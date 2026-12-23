import { endpoint, text } from "@/lib/api";
import { decision } from "@/lib/api-m5";
import { acceptAward, decideOfferVersion, locateVersion, withdrawAward } from "@/modules/pipeline/index";
import { AppError } from "@/shared/errors";

/**
 * POST /offer-versions/{id}/approvals. The formal decision of one side on exactly this version.
 * - Direct negotiation: `accept` or `reject` by the tenant's PIC or by a dealer that holds the
 *   mandate now. The mandate is read by the server, never taken from the request. A version that
 *   was replaced, has expired or was withdrawn cannot be accepted. `If-Match`: version of the offer.
 * - Selected bid: the selected tenant accepts, or steps back with a reason.
 */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true, ifMatch: true }, async ({ actor, body, params, ctx, version }) => {
  const at = await locateVersion(params.id);
  if (at.kind === "direct") return { state: (await decideOfferVersion(actor!, at.versionId, { decision: decision(body.decision, "reject"), reason: text(body, "reason") }, ctx, version)).versionState };
  if (actor!.role === "tenant" && at.organizationId !== actor!.organizationId) throw new AppError("not_found");
  if (body.decision === "reject") return { state: (await withdrawAward(actor!, at.roundId, { reason: text(body, "reason") }, ctx)).awardState };
  if (body.decision !== "accept") throw new AppError("invalid_input", { fieldErrors: { decision: "validation.invalid" } });
  // The acceptance is for this version: when the selection in force names another one, nothing is accepted.
  return { state: (await acceptAward(actor!, at.roundId, ctx, at.versionId)).awardState };
});
