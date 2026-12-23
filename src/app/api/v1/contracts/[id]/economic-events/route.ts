import { endpoint, text } from "@/lib/api";
import { recordEconomicEvent } from "@/modules/monitoring/index";

/**
 * POST /contracts/{id}/economic-events. NFR records money a source confirmed, with its payment
 * reference. The answer names the event the report belongs to: a second report of the same
 * payment (the payment to Pertamina Retail, then its report to PPN) answers with the event
 * already on record, so the total of the Group does not move (BR-087). `state` is "confirmed", or
 * "held" when the reports do not match and a Manager has to decide. `If-Match`: version of the contract.
 */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true, ifMatch: true, status: 201 }, async ({ actor, body, params, ctx, version }) => {
  const r = await recordEconomicEvent(actor!, params.id, { kind: text(body, "kind"), amount: body.amount, source: text(body, "source"), reference: text(body, "reference"), booked: text(body, "booked") }, ctx, version);
  return { event: r.event, state: r.state };
});
