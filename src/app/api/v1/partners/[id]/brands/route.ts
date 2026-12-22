import { endpoint, text } from "@/lib/api";
import { createBrand } from "@/modules/partner/index";

/** POST /partners/{id}/brands. The tenant's PIC for its own company; an Officer while the company is still a prospect. */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true, ifMatch: true, status: 201 }, async ({ actor, params, body, ctx }) => {
  const result = await createBrand(actor!, params.id, { name: text(body, "name"), category: text(body, "category") }, ctx);
  return { brand: result.id };
});
