import { endpoint, text } from "@/lib/api";
import { revokeConsent } from "@/modules/pipeline/index";

/** POST /consents/{id}/revoke. Ends a grant at once, with a reason. The next read by the recipient is refused. */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true }, async ({ actor, body, params, ctx }) => {
  return revokeConsent(actor!, params.id, { reason: text(body, "reason") }, ctx);
});
