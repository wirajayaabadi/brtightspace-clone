import { endpoint } from "@/lib/api";
import { searchStations } from "@/modules/platform/index";

/**
 * GET /stations?number=. Master stations by number or name. Finding a station gives no right
 * over it. Search by position (`lat`, `lng`, `radius`) waits for PostGIS (planned for M3).
 */
export const GET = endpoint({ auth: true }, async ({ url }) => {
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 10, 1), 50);
  const found = await searchStations(url.searchParams.get("number") ?? url.searchParams.get("city") ?? "", limit);
  return { items: found.map((s) => ({ id: s.id, number: s.number, name: s.name, ...(s.lat !== null && s.lng !== null ? { lat: Number(s.lat), lng: Number(s.lng) } : {}) })) };
});
