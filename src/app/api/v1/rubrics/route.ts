import { endpoint, text } from "@/lib/api";
import { publishRubric } from "@/modules/strategy/index";

/** The contract has no `reason`; the use case and the audit trail need one. */
const NO_REASON = "Diterbitkan melalui API tanpa alasan tertulis.";

/**
 * POST /rubrics. A Manager publishes a rubric version from two pairwise comparison matrices.
 * Weights and consistency ratios are computed, never typed in. When a ratio is not below the
 * limit the version is stored as held and the rubric in force stays in force: the answer is
 * still 201 and `crX`, `crY` show why. A ratio that is not defined (two criteria) is sent as 0.
 */
export const POST = endpoint({ auth: true, mutation: true, status: 201 }, async ({ actor, body, ctx }) => {
  const created = await publishRubric(actor!, {
    level: body.level, matrixX: body.matrixX, matrixY: body.matrixY,
    criteriaX: body.criteriaX ?? undefined, criteriaY: body.criteriaY ?? undefined,
    crLimit: body.crLimit ?? undefined, threshold: body.threshold ?? undefined, sensitivityChange: body.sensitivityChange ?? undefined,
    reason: text(body, "reason")?.trim() || NO_REASON,
  }, ctx);
  return { rubric: created.id, crX: created.crX ?? 0, crY: created.crY ?? 0 };
});
