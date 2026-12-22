import { endpoint, text } from "@/lib/api";
import { createProspect } from "@/modules/partner/index";
import { AppError } from "@/shared/errors";

/**
 * POST /partners. A prospect entered by an NFR Officer. When a record of the same company is
 * already there nothing is created and the answer is 409: the Officer opens the candidates in
 * the workspace and decides there.
 */
export const POST = endpoint({ auth: true, mutation: true, status: 201 }, async ({ actor, body, ctx }) => {
  const result = await createProspect(actor!, { name: text(body, "name"), kind: text(body, "kind") }, ctx);
  if (!result.created) throw new AppError("conflict", { detail: "candidates_exist" });
  return { organization: result.id, state: "prospect" };
});
