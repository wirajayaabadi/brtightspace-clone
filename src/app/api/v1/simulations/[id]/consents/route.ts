import { endpoint, text } from "@/lib/api";
import { grantConsent } from "@/modules/pipeline/index";

/**
 * POST /simulations/{id}/consents. The PIC of the owning organisation lets one NFR account read
 * the named metrics until `expires` (at most 365 days). A grant for a metric the recipient already
 * holds replaces the earlier one. Inputs are never part of a grant.
 */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true }, async ({ actor, body, params, ctx }) => {
  return grantConsent(actor!, params.id, { metrics: body.metrics, recipient: text(body, "recipient"), expires: text(body, "expires") }, ctx);
});
