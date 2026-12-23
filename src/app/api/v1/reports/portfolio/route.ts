import { endpoint } from "@/lib/api";
import { portfolioReport } from "@/modules/monitoring/index";

/**
 * GET /reports/portfolio?asOf=YYYY-MM-DD&region=<city key>. NFR only. Physical occupancy on the
 * reference day: `occupied` over `eligible` (verified units that enter the denominator), with
 * `excluded` units shown outside it (on hold, unverified, or a combined unit whose parts are
 * counted) and `basis` saying how the figure is read (BR-086). `contribution` is what Pertamina
 * received and confirmed up to the day; receipts on hold are not in it (BR-087). A day before the
 * first record answers 422 `history_unavailable` (BR-090).
 */
export const GET = endpoint({ auth: true }, async ({ actor, url, ctx }) => {
  const r = await portfolioReport(actor!, { asOf: url.searchParams.get("asOf") ?? undefined, region: url.searchParams.get("region") ?? undefined }, ctx);
  return { occupied: r.occupancy.occupied, eligible: r.occupancy.eligible, excluded: r.occupancy.excluded.total, basis: `${r.basis}; as of ${r.asOf}`, contribution: r.economics.realized.pertamina };
});
