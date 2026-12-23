import { endpoint } from "@/lib/api";
import { sendProposal } from "@/modules/pipeline/index";

/**
 * POST /proposals/{id}/send. Freezes what the recipient reads, stores the PDF as a private file,
 * moves the opportunities to `proposed` and tells the recipient's PIC inside the application.
 * Sending a version that was already sent answers the first sending again and repeats nothing.
 * `If-Match` carries the version of the draft the sender looked at; an older one answers 412.
 * 409 while a unit is unconfirmed, under review, or the offer needs another look.
 */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true, ifMatch: true }, async ({ actor, params, ctx, version }) => {
  const sent = await sendProposal(actor!, params.id, ctx, version);
  return { state: sent.state, sentAt: sent.sentAt.toISOString() };
});
