import { endpoint, text } from "@/lib/api";
import { transitionOpportunity } from "@/modules/pipeline/index";

/**
 * POST /opportunities/{id}/transitions. Only the transitions a person may record by hand:
 * `negotiating` after a sent proposal, `lost` and `cancelled` with a reason. `proposed` comes from
 * sending a proposal; `selected`, `reserved` and `won` follow an agreed offer, a reservation and a signed
 * contract (M5) and answer 409 `transition_invalid` here. `If-Match` carries the version of the opportunity; an older one answers 412.
 */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true, ifMatch: true }, async ({ actor, body, params, ctx, version }) => {
  return transitionOpportunity(actor!, params.id, { target: text(body, "target"), reason: text(body, "reason"), reasonCode: text(body, "reasonCode"), evidence: text(body, "evidence") }, ctx, version);
});
