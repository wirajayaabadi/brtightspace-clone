import { endpoint } from "@/lib/api";
import { sensitivityCodes } from "@/lib/api-analysis";
import { getAssessment } from "@/modules/strategy/index";

/**
 * GET /assessments/{id}. Stage, quadrant, the two axis scores and the one-at-a-time sensitivity
 * rows. An axis whose mandatory factor has no value has no score: the field is left out.
 * Readable by NFR only.
 */
export const GET = endpoint<{ id: string }>({ auth: true }, async ({ actor, params, ctx }) => {
  const a = await getAssessment(actor!, params.id, ctx);
  return { stage: a.stage, quadrant: a.quadrant, sensitivity: sensitivityCodes(a), ...(a.x.score === null ? {} : { x: a.x.score }), ...(a.y.score === null ? {} : { y: a.y.score }) };
});
