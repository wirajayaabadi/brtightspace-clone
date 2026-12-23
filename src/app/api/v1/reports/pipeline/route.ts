import { endpoint } from "@/lib/api";
import { pipelineReport } from "@/modules/monitoring/index";

/**
 * GET /reports/pipeline?start=YYYY-MM-DD&end=YYYY-MM-DD. NFR only. The cohort of opportunities
 * promoted in the window: how many reached a sent proposal, a signed contract (`won`) and a
 * recorded opening (`opened`). A signature is never counted as an opening (BR-085). `unknown` is
 * the opened outlets without a supported classification: decided "unknown" or not decided (BR-088).
 * A window that ends before the first record answers 422 `history_unavailable` (BR-090).
 */
export const GET = endpoint({ auth: true }, async ({ actor, url, ctx }) => {
  const r = await pipelineReport(actor!, { start: url.searchParams.get("start") ?? undefined, end: url.searchParams.get("end") ?? undefined }, ctx);
  return { proposed: r.proposed, won: r.won, opened: r.opened, unknown: r.unknown };
});
