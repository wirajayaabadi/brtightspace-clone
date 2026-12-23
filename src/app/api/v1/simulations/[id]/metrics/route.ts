import { endpoint } from "@/lib/api";
import { readMetrics } from "@/modules/pipeline/index";

/**
 * GET /simulations/{id}/metrics. The owning organisation reads every metric. An NFR account reads
 * the metrics the tenant granted to that account and that are neither expired nor revoked, and
 * nothing else: no inputs, no other metric. Every read from outside is written to the access
 * history. Without any valid grant the answer is 404: the existence of a private simulation is not confirmed.
 */
export const GET = endpoint<{ id: string }>({ auth: true }, async ({ actor, params, ctx }) => {
  const shared = await readMetrics(actor!, params.id, "api", ctx);
  return { metrics: shared.metrics.map((m) => {
    const value = m.key === "viability_status" ? (m.text === "meets_criteria" ? 1 : m.text === "does_not_meet" ? 0 : null) : m.value;
    return { id: m.id, name: m.key, ...(value === null ? { reason: m.reason ?? m.text ?? "not_available" } : { value }) };
  }) };
});
