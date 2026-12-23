import { endpoint, text } from "@/lib/api";
import { respondProposal } from "@/modules/pipeline/index";

/**
 * POST /proposals/{id}/responses. The recipient's PIC answers for the locations of one
 * opportunity, or for one of them with `unit`: `accept` (opens the discussion), `reject` or
 * `revise`, the last two with a reason. `state` is the state of the opportunity afterwards.
 * An answer is not a reservation and not a contract.
 */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true }, async ({ actor, body, params, ctx }) => {
  const r = await respondProposal(actor!, params.id, { opportunity: text(body, "opportunity"), unit: text(body, "unit"), decision: text(body, "decision"), reason: text(body, "reason") }, ctx);
  return { state: r.state };
});
