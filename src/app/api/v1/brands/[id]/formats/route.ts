import { endpoint, text } from "@/lib/api";
import { createFormat } from "@/modules/partner/index";

/** POST /brands/{id}/formats. One brand, several business formats. */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true, ifMatch: true, status: 201 }, async ({ actor, params, body, ctx }) => {
  const result = await createFormat(actor!, params.id, { name: text(body, "name") }, ctx);
  return { format: result.id };
});
