import { endpoint, text } from "@/lib/api";
import { inviteAccount } from "@/modules/platform/index";

/** POST /invitations. Technical Administrator only. */
export const POST = endpoint({ auth: true, mutation: true, status: 201 }, async ({ actor, body, ctx }) => {
  const result = await inviteAccount(actor!, { email: text(body, "email"), role: text(body, "role"), name: text(body, "name") }, ctx);
  return { invitation: result.invitationId, expires: result.expiresAt.toISOString() };
});
