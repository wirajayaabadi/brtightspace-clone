import { endpoint } from "@/lib/api";
import { conflictCode } from "@/lib/api-analysis";
import { addPlanItems, getPlan } from "@/modules/strategy/index";
import { AppError } from "@/shared/errors";

/**
 * POST /plans/{id}/items. Adds matching results (`results`) or chosen units (`units`, each
 * `{unit, format}`) to a plan and answers with the pairs that now exclude each other.
 * If-Match carries the plan's version; it is compared here before the use case runs, because
 * the use case takes no expected version.
 */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true, ifMatch: true, status: 201 }, async ({ actor, params, body, ctx, version }) => {
  const current = await getPlan(actor!, params.id, ctx);
  if (current.plan.version !== version) throw new AppError("version_mismatch");
  const result = await addPlanItems(actor!, params.id, { results: body.results ?? undefined, units: body.units ?? undefined }, ctx);
  return { plan: result.plan.plan.id, conflicts: result.plan.conflicts.map(conflictCode) };
});
