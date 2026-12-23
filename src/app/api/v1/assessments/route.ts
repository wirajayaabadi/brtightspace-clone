import { endpoint } from "@/lib/api";
import { assessOpportunity } from "@/modules/pipeline/index";
import { createAssessment } from "@/modules/strategy/index";

/**
 * POST /assessments. NFR creates a Preliminary assessment. `level` "partner": `target` is a brand.
 * `level` "opportunity" (M4): `target` is an opportunity; the rent of the dealer and the simulated
 * contribution of the Group are stored with the assessment as two separate lines, under the fee
 * scenario named in `feeScenario` (the first one in force when left out). Without `rubric` the
 * rubric in force for the level is used. A factor's `evidence` is a written note. The Matching
 * Score is not an input.
 */
export const POST = endpoint({ auth: true, mutation: true, status: 201 }, async ({ actor, body, ctx }) => {
  const created = body.level === "opportunity"
    ? await assessOpportunity(actor!, body.target, { factors: body.factors, feeScenario: typeof body.feeScenario === "string" ? body.feeScenario : undefined, note: body.note ?? undefined, rubric: body.rubric ?? undefined }, ctx)
    : await createAssessment(actor!, { target: body.target, level: body.level, rubric: body.rubric ?? undefined, factors: body.factors, horizonMonths: body.horizonMonths, note: body.note ?? undefined }, ctx);
  return { assessment: created.id, state: created.stage };
});
