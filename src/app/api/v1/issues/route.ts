import { endpoint } from "@/lib/api";
import { listIssues } from "@/modules/governance/index";

/** GET /issues. The reconciliation queue. `reason` is the kind of issue; details stay in the workspace. */
export const GET = endpoint({ auth: true }, async ({ actor, url, ctx }) => {
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 25, 1), 100);
  const page = Math.max(Number(url.searchParams.get("cursor")) || 1, 1);
  const found = await listIssues(actor!, { status: (url.searchParams.get("state") ?? "open") as "open", stationId: url.searchParams.get("station") ?? undefined, page, pageSize: limit }, ctx);
  return { items: found.items.map((i) => ({ id: i.id, reason: i.kind, state: i.status })), ...(page * limit < found.total ? { nextCursor: String(page + 1) } : {}) };
});
