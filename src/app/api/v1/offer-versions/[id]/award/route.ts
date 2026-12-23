import { endpoint, text } from "@/lib/api";
import { awardRound, locateVersion } from "@/modules/pipeline/index";
import { AppError } from "@/shared/errors";

/**
 * POST /offer-versions/{id}/award. The mandate holder of the station selects this bid, with a
 * reason. The mandate is read again by the server inside the transaction; `mandate`, when given,
 * must be that mandate. `If-Match` carries the version of the round. The selection becomes final
 * when the selected tenant accepts it.
 */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true, ifMatch: true, status: 201 }, async ({ actor, body, params, ctx, version }) => {
  const at = await locateVersion(params.id);
  if (at.kind !== "bid" || !at.roundId) throw new AppError("not_found");
  const made = await awardRound(actor!, at.roundId, { version: at.versionId, reason: text(body, "reason"), mandate: text(body, "mandate") }, ctx, version);
  return { award: made.awardId, state: "selected" };
});
