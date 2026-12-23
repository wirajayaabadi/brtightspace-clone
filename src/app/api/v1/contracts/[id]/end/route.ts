import { endpoint, text } from "@/lib/api";
import { endContract } from "@/modules/pipeline/index";

/**
 * POST /contracts/{id}/end. A Manager ends a contract in force before its agreed end. `date` is
 * the first day the space is no longer committed; `evidence`, when given, is an uploaded PDF kept
 * with the contract. A space still reported as occupied does not become available: it goes to a
 * physical check. `If-Match`: version of the contract.
 */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true, ifMatch: true }, async ({ actor, body, params, ctx, version }) => {
  const ended = await endContract(actor!, params.id, { endsOn: body.date, reason: text(body, "reason"), evidence: text(body, "evidence") }, ctx, version);
  return { state: ended.status };
});
