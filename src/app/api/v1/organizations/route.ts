import { endpoint } from "@/lib/api";
import { searchOrganizations } from "@/modules/platform/index";

/** GET /organizations?search=. Claim candidates as a safe projection: id, name and kind, nothing else. */
export const GET = endpoint({ auth: true }, async ({ actor, url, ctx }) => {
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 20, 1), 100);
  const found = await searchOrganizations(actor!, url.searchParams.get("search") ?? "", limit, ctx);
  return { items: found.map(({ id, name, kind }) => ({ id, name, kind })) };
});
