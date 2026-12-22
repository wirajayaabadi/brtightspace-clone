import { endpoint } from "@/lib/api";
import { publicUnit } from "@/lib/api-units";
import { catalog } from "@/modules/inventory/index";
import { AppError } from "@/shared/errors";

/**
 * GET /units/{id}. The same public projection as the list and the marketplace pages (MKT-03):
 * a unit that is not offered is not found here either, whoever asks.
 */
export const GET = endpoint<{ id: string }>({}, async ({ params }) => {
  const c = await catalog();
  const l = c.lahan.find((x) => x.uuid === params.id);
  const s = l ? c.spbuById.get(l.spbuId) : undefined;
  if (!l || !s) throw new AppError("not_found");
  return { unit: publicUnit(l, s.uuid), verified: l.terverifikasi };
});
