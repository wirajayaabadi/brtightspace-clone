import { endpoint, text } from "@/lib/api";
import { inviteToRound } from "@/modules/pipeline/index";

/**
 * POST /rounds/{id}/invitations. Puts a verified tenant on the list of a draft round, through the
 * opportunity it follows for this object. `tenant`, when given, must be the organisation of that
 * opportunity. `If-Match` carries the version of the round.
 */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true, ifMatch: true, status: 201 }, async ({ actor, body, params, ctx, version }) => {
  const made = await inviteToRound(actor!, params.id, { opportunity: text(body, "opportunity"), tenant: text(body, "tenant") }, ctx, version);
  return { invitation: made.invitationId };
});
