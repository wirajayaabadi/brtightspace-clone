import { endpoint } from "@/lib/api";
import { conflictCode, planItemShape } from "@/lib/api-analysis";
import { getPlan } from "@/modules/strategy/index";

/**
 * GET /plans/{id}. The plan, its candidates and the pairs that exclude each other. A plan is
 * private to its organisation: anyone else is told it does not exist.
 */
export const GET = endpoint<{ id: string }>({ auth: true }, async ({ actor, params, ctx }) => {
  const view = await getPlan(actor!, params.id, ctx);
  return { plan: view.plan.id, items: view.items.map(planItemShape), conflicts: view.conflicts.map(conflictCode) };
});
