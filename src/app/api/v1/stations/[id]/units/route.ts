import { endpoint, text } from "@/lib/api";
import { createUnit } from "@/modules/inventory/index";

/**
 * POST /stations/{id}/units. A unit formed from cells of the station. NFR Officer, or a dealer
 * holding the mandate. The area must equal the sum of the cells, otherwise the request is refused.
 */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true, ifMatch: true, status: 201 }, async ({ actor, params, body, ctx }) => {
  const cells = Array.isArray(body.cells) ? body.cells.filter((x): x is string => typeof x === "string") : [];
  const result = await createUnit(actor!, params.id, { spaceCode: text(body, "code"), cellIds: cells, sizeM2: typeof body.area === "number" ? body.area : undefined }, ctx);
  return { unit: result.unitId, state: result.duplicateCode ? "on_hold" : "active" };
});
