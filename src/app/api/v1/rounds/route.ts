import { endpoint, text } from "@/lib/api";
import { createRound, stationOfUnit } from "@/modules/pipeline/index";

/**
 * POST /rounds. Prepares an invitation-based bidding round as a draft: the commercial object
 * (units of one station and a period), the deadline and the terms every participant bids on.
 * `terms` carries the title, the payment schedule, the selection criteria and the optional terms;
 * the station is the one the units stand on. Nothing is visible to a tenant until the round is opened.
 */
export const POST = endpoint({ auth: true, mutation: true, status: 201 }, async ({ actor, body, ctx }) => {
  const terms = typeof body.terms === "object" && body.terms !== null && !Array.isArray(body.terms) ? (body.terms as Record<string, unknown>) : {};
  const first = Array.isArray(body.units) ? body.units[0] : undefined;
  const made = await createRound(actor!, { ...terms, station: text(body, "station") ?? (await stationOfUnit(first)), units: body.units, start: body.start, end: body.end, deadline: body.deadline }, ctx);
  return { round: made.id, state: "draft" };
});
