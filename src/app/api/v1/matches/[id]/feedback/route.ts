import { endpoint } from "@/lib/api";
import { addFeedback } from "@/modules/intelligence/index";

/**
 * POST /matches/{id}/feedback. What a reader thinks of one result. It is stored as given and
 * changes no weight and no later score. If-Match is required by the contract; a result never
 * changes after its run, so the value is not compared.
 */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true, ifMatch: true, status: 201 }, async ({ actor, params, body, ctx }) => {
  const result = await addFeedback(actor!, params.id, { useful: body.useful, reason: body.reason }, ctx);
  return { feedback: result.id };
});
