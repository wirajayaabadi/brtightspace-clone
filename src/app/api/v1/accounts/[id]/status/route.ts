import { endpoint, text } from "@/lib/api";
import { setAccountStatus } from "@/modules/platform/index";

/** POST /accounts/{id}/status. Technical Administrator only; deactivation ends every session of the account. */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true, ifMatch: true }, async ({ actor, params, body, ctx, version }) =>
  setAccountStatus(actor!, params.id, { active: body.active, reason: text(body, "reason") }, ctx, version));
