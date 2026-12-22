import { endpoint } from "@/lib/api";
import { getCatchment } from "@/modules/intelligence/index";
import { AppError } from "@/shared/errors";

/**
 * GET /stations/{id}/catchment?radius=. Places and residents inside one radius (500, 1000, 3000 or
 * 5000 m). `coverage` is the coverage of the place source. A count is left out, never sent as zero,
 * when the source does not cover the circle; the resident count is sent only when the population
 * source covers the whole circle, because the contract has no field to mark a partial figure.
 * Residents are not footfall.
 */
export const GET = endpoint<{ id: string }>({ auth: true }, async ({ actor, params, url, ctx }) => {
  const { intelligence, radius } = await getCatchment(actor!, params.id, url.searchParams.get("radius"), ctx);
  // No active enrichment version at all: nothing can be said about any station.
  if (intelligence.state === "no_version") throw new AppError("not_configured", { detail: "enrichment" });
  const coverage = radius?.poi.coverage ?? "unknown";
  const poiCount = coverage === "unknown" ? null : (radius?.poi.total ?? null);
  const population = radius?.population.coverage === "covered" ? radius.population.total : null;
  return {
    coverage,
    dataVersion: intelligence.source?.label ?? "none",
    ...(poiCount === null ? {} : { poiCount }),
    ...(population === null ? {} : { population }),
  };
});
