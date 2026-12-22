import { endpoint, text } from "@/lib/api";
import { publishWeightSet } from "@/modules/intelligence/index";

/** The contract has no `reason`; the use case and the audit trail need one. */
const NO_REASON = "Diterbitkan melalui API tanpa alasan tertulis.";

/**
 * POST /weight-sets. A Manager publishes a new version of a category's five weights, in the
 * order space, commercial, environment, competition, preference. Refused unless every weight is
 * non-negative and the total is 100. A version published here is labelled `demo`.
 */
export const POST = endpoint({ auth: true, mutation: true, status: 201 }, async ({ actor, body, ctx }) => {
  const created = await publishWeightSet(actor!, { category: body.category, weights: body.weights, reason: text(body, "reason")?.trim() || NO_REASON }, ctx);
  return { weightSet: created.id, version: created.versionNo };
});
