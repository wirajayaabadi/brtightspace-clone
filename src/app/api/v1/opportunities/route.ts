import { endpoint, text } from "@/lib/api";
import { listOpportunities, type OpportunitySummary, promote } from "@/modules/pipeline/index";

const opportunityShape = (o: OpportunitySummary) => ({ id: o.id, brief: o.briefId, units: o.units.map((u) => u.id), state: o.state, start: o.from, end: o.to });

/**
 * GET /opportunities. The cases the reader is a party to: NFR all of them, a tenant those of its
 * organisation, a dealer those that touch a station it holds a mandate for (its own units only).
 */
export const GET = endpoint({ auth: true }, async ({ actor, url, ctx }) => {
  const cursor = Number(url.searchParams.get("cursor") ?? "0");
  const page = await listOpportunities(actor!, { state: url.searchParams.get("state") ?? undefined, cursor: Number.isInteger(cursor) && cursor > 0 ? cursor : 0, limit: Number(url.searchParams.get("limit") ?? "50") || 50 }, ctx);
  return { items: page.items.map(opportunityShape), ...(page.next === null ? {} : { nextCursor: String(page.next) }) };
});

/**
 * POST /opportunities. Promotes candidates to an opportunity (Candidate → Qualified): a brief, at
 * least one unit, the period (start inclusive, end exclusive), the owner and the next action.
 * Answers 409 `opportunity_hold` while the mandate, the evaluation or a mandatory requirement is
 * unclear. A second promotion of the same combination answers the existing case (BR-065).
 */
export const POST = endpoint({ auth: true, mutation: true, status: 201 }, async ({ actor, body, ctx }) => {
  const r = await promote(actor!, { brief: text(body, "brief"), units: body.units, start: text(body, "start"), end: text(body, "end"), owner: text(body, "owner"), action: text(body, "action"), leadSource: text(body, "leadSource") || undefined }, ctx);
  return { opportunity: r.id, state: r.state };
});
