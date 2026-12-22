import { endpoint } from "@/lib/api";
import { reasonCode } from "@/lib/api-analysis";
import { listRunResults } from "@/modules/intelligence/index";

/**
 * GET /matching/runs/{id}/results?eligibility=&cursor=&limit=. Results of one run, eligible first,
 * then by rank. Readable by the side that asked for the run only. A candidate that is not eligible
 * has no score: the field is left out.
 */
export const GET = endpoint<{ id: string }>({ auth: true }, async ({ actor, params, url, ctx }) => {
  const q = url.searchParams;
  const page = await listRunResults(actor!, params.id, { eligibility: q.get("eligibility") ?? undefined, cursor: q.get("cursor") ?? undefined, limit: q.get("limit") ?? undefined }, ctx);
  return {
    items: page.items.map((r) => ({ id: r.id, unit: r.unit.uuid, eligibility: r.eligibility, reasons: r.reasons.map(reasonCode), ...(r.score === null ? {} : { score: r.score }) })),
    ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}),
  };
});
