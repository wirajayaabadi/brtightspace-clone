import { endpoint } from "@/lib/api";
import { getRound } from "@/modules/pipeline/index";
import { AppError } from "@/shared/errors";

/**
 * GET /rounds/{id}/offers. The bids of a round, sealed: the organiser and NFR read them only after
 * the deadline (409 `round_state` before, and for good when the round was cancelled); an invited
 * tenant reads the versions of its own bid and never another participant's.
 */
export const GET = endpoint<{ id: string }>({ auth: true }, async ({ actor, params, ctx }) => {
  const view = await getRound(actor!, params.id, ctx);
  const period = `${view.round.from}/${view.round.to}`;
  if (view.viewer === "participant") return { items: (view.bid?.versions ?? []).map((v) => ({ id: view.bid!.offerId, offerVersion: v.id, rent: v.annualRent, period, state: v.state })) };
  if (!view.comparison) throw new AppError("round_state", { detail: "sealed" });
  return { items: view.comparison.map((b) => ({ id: b.offerId, offerVersion: b.versionId, rent: b.annualRent, period, state: b.recommended ? "recommended" : b.valid ? "valid" : "not_valid" })) };
});
