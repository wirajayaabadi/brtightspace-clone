import { endpoint, text } from "@/lib/api";
import { getContract, renewContract } from "@/modules/pipeline/index";
import { AppError } from "@/shared/errors";

/**
 * POST /contracts/{id}/renewals. NFR drafts a renewal: a new contract on the same units for the
 * period that starts on the day this one ends (`start` must be that day, `end` is exclusive). The
 * earlier contract and its rent are not changed. Without `units` the draft starts from the rent of
 * the earlier contract; it binds nobody until it is approved by the three sides and signed. The
 * renewal stays on the same opportunity, which is what the answer names; the new contract is found
 * with GET /contracts?opportunity=. `If-Match`: version of the earlier contract.
 */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true, ifMatch: true, status: 201 }, async ({ actor, body, params, ctx, version }) => {
  const c = await getContract(actor!, params.id, ctx);
  if (text(body, "start") !== c.to) throw new AppError("invalid_input", { fieldErrors: { start: "validation.renewal_start" } });
  await renewContract(actor!, params.id, {
    end: body.end, units: Array.isArray(body.units) ? body.units : c.units.map((u) => ({ unit: u.unitId, annualRent: u.annualRent })),
    paymentSchedule: body.paymentSchedule, deposit: body.deposit, includedServices: body.includedServices, conditions: body.conditions, clauses: body.clauses,
  }, ctx, version);
  return { opportunity: c.opportunityId };
});
