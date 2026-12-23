import { endpoint } from "@/lib/api";
import { evaluateRound } from "@/modules/pipeline/index";

/**
 * POST /rounds/{id}/evaluate (not in contract 0.9.0). Ranks the valid bids of a closed round by
 * rent and records the recommendation. A recommendation selects nobody: the mandate holder does.
 */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true }, async ({ actor, params, ctx }) => {
  const r = await evaluateRound(actor!, params.id, ctx);
  return { state: r.status, outcome: r.outcome, validBids: r.validBids, ...(r.recommendedVersionId ? { recommended: r.recommendedVersionId } : {}) };
});
