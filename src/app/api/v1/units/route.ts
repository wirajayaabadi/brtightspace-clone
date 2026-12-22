import { endpoint } from "@/lib/api";
import { publicUnit } from "@/lib/api-units";
import { catalog } from "@/modules/inventory/index";
import { AppError } from "@/shared/errors";

const LABELS = ["available", "occupied", "upcoming", "needs_confirmation"];
const number = (v: string | null): number | undefined => (v !== null && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined);

/**
 * GET /units. The public catalogue with the marketplace filters. An unknown size or rent is
 * left out of the item; a filter on that attribute never matches it (unknown is not zero).
 */
export const GET = endpoint({}, async ({ url }) => {
  const q = url.searchParams;
  const status = q.get("status");
  if (status && !LABELS.includes(status)) throw new AppError("invalid_input", { fieldErrors: { status: "validation.invalid" } });
  const limit = Math.min(Math.max(Number(q.get("limit")) || 25, 1), 100);
  const offset = Math.max(Number(q.get("cursor")) || 0, 0);
  const [minArea, maxArea, minRent, maxRent] = [number(q.get("minArea")), number(q.get("maxArea")), number(q.get("minRent")), number(q.get("maxRent"))];
  const position = { inside: "Didalam Bangunan", outside: "Diluar Bangunan" }[q.get("position") ?? ""];
  const period = { year: "Tahun", month: "Bulan" }[q.get("period") ?? ""];
  const city = (q.get("city") ?? "").trim().toLowerCase();
  const stationNumber = (q.get("number") ?? "").trim();
  const c = await catalog();
  const found = c.lahan.filter((l) => {
    const s = c.spbuById.get(l.spbuId);
    if (!s) return false;
    if (q.get("station") && s.uuid !== q.get("station")) return false;
    if (stationNumber && !s.nomor.startsWith(stationNumber)) return false;
    if (city && s.kotaId !== city && s.kota.toLowerCase() !== city) return false;
    if (status && l.label !== status) return false;
    if (minArea !== undefined && !(l.luas !== null && l.luas >= minArea)) return false;
    if (maxArea !== undefined && !(l.luas !== null && l.luas <= maxArea)) return false;
    if (minRent !== undefined && !(l.harga !== null && l.harga >= minRent)) return false;
    if (maxRent !== undefined && !(l.harga !== null && l.harga <= maxRent)) return false;
    if (q.get("position") && l.posisi !== position) return false;
    if (q.get("period") && l.periode !== period) return false;
    return true;
  });
  const page = found.slice(offset, offset + limit);
  return { items: page.map((l) => publicUnit(l, c.spbuById.get(l.spbuId)!.uuid)), ...(offset + limit < found.length ? { nextCursor: String(offset + limit) } : {}) };
});
