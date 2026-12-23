import { endpoint, text } from "@/lib/api";
import { recordObservation } from "@/modules/monitoring/index";

/**
 * POST /outlets/{id}/observations. What was seen at the outlet on a day. A turnover figure is never
 * required; when none is sent, none is stored, and no report reads the gap as zero (BR-089). Only
 * the tenant may send its own turnover, and `shareTurnover` says whether NFR may read it.
 * `If-Match`: version of the outlet.
 */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true, ifMatch: true, status: 201 }, async ({ actor, body, params, ctx, version }) => {
  const r = await recordObservation(actor!, params.id, {
    observed: text(body, "observed"), status: text(body, "status"), note: text(body, "note"),
    ...(body.turnover === undefined || body.turnover === null ? {} : { turnover: body.turnover }), turnoverPeriod: text(body, "turnoverPeriod"), ...(typeof body.shareTurnover === "boolean" ? { shareTurnover: body.shareTurnover } : {}),
  }, ctx, version);
  return { observation: r.id };
});
