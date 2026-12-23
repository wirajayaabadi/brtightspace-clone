import { endpoint } from "@/lib/api";
import { getRound } from "@/modules/pipeline/index";

/**
 * GET /rounds/{id}. State and deadline of a round the reader has a part in: its organiser, NFR, or
 * an invited tenant once the round is open. The terms are kept with the round, so `terms` is the
 * id of the round itself. Anybody else is told 404.
 */
export const GET = endpoint<{ id: string }>({ auth: true }, async ({ actor, params, ctx }) => {
  const view = await getRound(actor!, params.id, ctx);
  return { state: view.round.status, deadline: view.round.deadline.toISOString(), terms: view.round.id };
});
