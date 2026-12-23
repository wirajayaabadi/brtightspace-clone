import { endpoint, text } from "@/lib/api";
import { cancelRound } from "@/modules/pipeline/index";

/**
 * POST /rounds/{id}/close. Ends a round by decision of its organiser, with a reason: a
 * cancellation. A round closes by itself at its deadline, by the clock of the database server;
 * there is no way to close the bidding earlier and still read the bids. The bids of a cancelled
 * round stay sealed for good.
 */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true, ifMatch: true }, async ({ actor, body, params, ctx, version }) => {
  const ended = await cancelRound(actor!, params.id, { reason: text(body, "reason") }, ctx, version);
  return { state: ended.status };
});
