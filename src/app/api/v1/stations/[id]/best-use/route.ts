import { endpoint } from "@/lib/api";
import { getBestUse } from "@/modules/intelligence/index";
import { AppError } from "@/shared/errors";

/**
 * GET /stations/{id}/best-use?category=&radius=. Market reading of one business category around
 * a station: the quadrant, demand potential and supply (0 to 100, relative to the comparison
 * group) and the representation gap in percent. `evidence` lists what supports and what limits the reading,
 * then the parameter versions and the data version it was computed with. A value that cannot
 * be computed is left out and the quadrant says `insufficient_data`.
 */
export const GET = endpoint<{ id: string }>({ auth: true }, async ({ actor, params, url, ctx }) => {
  const category = url.searchParams.get("category");
  const radius = url.searchParams.get("radius");
  const fieldErrors: Record<string, string> = {};
  if (!category) fieldErrors.category = "validation.required";
  if (!radius) fieldErrors.radius = "validation.radius";
  if (Object.keys(fieldErrors).length > 0) throw new AppError("invalid_input", { fieldErrors });
  const view = await getBestUse(actor!, params.id, { radius }, ctx);
  const reading = view.categories.find((c) => c.category === category);
  if (!reading) throw new AppError("invalid_input", { fieldErrors: { category: "validation.invalid" } });
  const evidence = [
    ...reading.supporting.map((code) => `supporting:${code}`),
    ...reading.limiting.map((code) => `limiting:${code}`),
    ...Object.values(view.parameters).map((ref) => `parameters:${ref}`),
    ...(view.intelligence.source ? [`data:${view.intelligence.source.label}`] : []),
  ];
  return {
    quadrant: reading.quadrant,
    evidence,
    ...(reading.demand === null ? {} : { demand: reading.demand }),
    ...(reading.supply === null ? {} : { supply: reading.supply }),
    ...(reading.gap?.defined ? { gap: reading.gap.gapPct } : {}),
  };
});
