import { endpoint, text } from "@/lib/api";
import { reviewClaim } from "@/modules/platform/index";

/** POST /claims/{id}/review. NFR Officer or Manager, never the claimant. */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true, ifMatch: true }, async ({ actor, params, body, ctx, version }) => {
  const result = await reviewClaim(actor!, params.id, { decision: text(body, "decision"), reason: text(body, "reason"), validUntil: text(body, "validUntil") }, ctx, version);
  return { state: result.state };
});
