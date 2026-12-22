import { endpoint, text } from "@/lib/api";
import { submitStationClaim } from "@/modules/platform/index";
import { AppError } from "@/shared/errors";

/**
 * POST /claims. In M1 the API accepts the station mandate claim of a dealer PIC. A membership
 * claim on an organisation is submitted through onboarding; without `station` the request is refused.
 */
export const POST = endpoint({ auth: true, mutation: true, status: 201 }, async ({ actor, body, ctx }) => {
  if (text(body, "organization") !== actor!.organizationId) throw new AppError("forbidden", { detail: "claim_for_other_organization" });
  if (!text(body, "station")) throw new AppError("invalid_input", { fieldErrors: { station: "validation.required" } });
  const result = await submitStationClaim(actor!, { stationId: text(body, "station"), evidenceNote: text(body, "evidence") }, ctx);
  return { claim: result.claimId, state: result.state };
});
