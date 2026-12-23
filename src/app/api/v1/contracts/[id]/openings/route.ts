import { endpoint, text } from "@/lib/api";
import { recordOpening } from "@/modules/monitoring/index";
import { AppError, isAppError } from "@/shared/errors";

/**
 * POST /contracts/{id}/openings. Records the day the outlet of an active contract opened: the
 * fact "outlet operational", kept apart from the signature and from the activation (BR-085).
 * `outlet` names the outlet being opened when it was prepared before; without it the outlet is
 * created with the opening. Open to NFR, the tenant's organisation and the mandate holder.
 * `If-Match`: version of the contract.
 */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true, ifMatch: true, status: 201 }, async ({ actor, body, params, ctx, version }) => {
  try {
    const r = await recordOpening(actor!, params.id, { opened: text(body, "opened"), outlet: text(body, "outlet"), note: text(body, "note") }, ctx, version);
    return { opening: r.openingId };
  } catch (e) {
    // The use case names the day the way the contract page does; this operation calls the field "opened".
    if (isAppError(e) && e.code === "invalid_input" && e.fieldErrors.openedOn) throw new AppError("invalid_input", { fieldErrors: { opened: e.fieldErrors.openedOn } });
    throw e;
  }
});
