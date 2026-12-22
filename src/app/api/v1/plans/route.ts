import { endpoint, text } from "@/lib/api";
import { createPlan } from "@/modules/strategy/index";

/**
 * POST /plans. Creates an expansion plan. The contract carries `name` and `region`; `brand` is
 * needed when the organisation has more than one active brand, and for an Officer who keeps the
 * plan of a prospect. `periodFrom` and `periodTo` (YYYY-MM-DD) default to the next twelve months.
 */
export const POST = endpoint({ auth: true, mutation: true, status: 201 }, async ({ actor, body, ctx }) => {
  const result = await createPlan(actor!, { name: text(body, "name"), region: text(body, "region"), brand: text(body, "brand"), periodFrom: text(body, "periodFrom"), periodTo: text(body, "periodTo") }, ctx);
  return { plan: result.id };
});
