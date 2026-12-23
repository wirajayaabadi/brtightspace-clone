import { endpoint, text } from "@/lib/api";
import { decision } from "@/lib/api-m5";
import { decideContract } from "@/modules/pipeline/index";

/**
 * POST /contracts/{id}/approvals. `accept` or `reject` on exactly the document version named: by
 * the tenant's PIC, by the dealer that holds the mandate of the station now, and by a Manager who
 * did not write that version. An Officer never approves. A rejection needs a reason and sends the
 * document back. `If-Match`: version of the contract.
 */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true, ifMatch: true }, async ({ actor, body, params, ctx, version }) => {
  const made = await decideContract(actor!, params.id, { document: body.document, decision: decision(body.decision, "return"), reason: text(body, "reason") }, ctx, version);
  return { state: made.status };
});
