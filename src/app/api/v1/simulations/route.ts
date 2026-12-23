import { endpoint } from "@/lib/api";
import { createSimulation, type MetricView } from "@/modules/pipeline/index";

/**
 * Metric of the contract: a number, or the reason why there is none. The status is a word, so it
 * is carried as 1 (meets the tenant's own criteria) or 0 (does not), and as a reason when it cannot be decided.
 */
const metricShape = (m: MetricView) => {
  const value = m.key === "viability_status" ? (m.text === "meets_criteria" ? 1 : m.text === "does_not_meet" ? 0 : null) : m.value;
  return { id: m.id, name: m.key, ...(value === null ? { reason: m.reason ?? m.text ?? "not_available" } : { value }) };
};

/**
 * POST /simulations. A Corporate Tenant stores a private financial simulation for one of its
 * confirmed briefs. Either the contract's short form (`initial`, `flows`, `discount`) or the
 * components form (`inputs`), never both. An input that is left out is unknown, not zero: the
 * metrics that need it come back with a reason and no value. Nobody outside the organisation
 * reads the inputs, and no metric is shared until the tenant grants it.
 */
export const POST = endpoint({ auth: true, mutation: true, status: 201 }, async ({ actor, body, ctx }) => {
  const created = await createSimulation(actor!, body, ctx);
  return { simulation: created.id, metrics: created.metrics.map(metricShape) };
});
