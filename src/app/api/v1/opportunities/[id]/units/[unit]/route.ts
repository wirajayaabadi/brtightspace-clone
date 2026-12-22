import { endpoint, text } from "@/lib/api";
import { decideUnit } from "@/modules/pipeline/index";

/**
 * POST /opportunities/{id}/units/{unit}. The dealer that holds the mandate confirms or declines
 * its space for the period. Outside the published contract; documented in API_M4.md.
 */
export const POST = endpoint<{ id: string; unit: string }>({ auth: true, mutation: true }, async ({ actor, body, params, ctx }) => {
  return decideUnit(actor!, params.id, params.unit, { decision: text(body, "decision"), reason: text(body, "reason") }, ctx);
});
