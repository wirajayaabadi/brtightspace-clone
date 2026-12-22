import { endpoint } from "@/lib/api";
import { createAssessment } from "@/modules/strategy/index";

/**
 * POST /assessments. NFR creates a Preliminary assessment of a brand (`target`) at the Strategic
 * Partner level. Without `rubric` the rubric in force is used. A factor's `evidence` is a written
 * note here, not a file id: the file service does not exist yet. The Matching Score is not an input.
 */
export const POST = endpoint({ auth: true, mutation: true, status: 201 }, async ({ actor, body, ctx }) => {
  const created = await createAssessment(actor!, { target: body.target, level: body.level, rubric: body.rubric ?? undefined, factors: body.factors, horizonMonths: body.horizonMonths, note: body.note ?? undefined }, ctx);
  return { assessment: created.id, state: created.stage };
});
