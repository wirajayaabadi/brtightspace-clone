import { endpoint } from "@/lib/api";
import { mapView } from "@/modules/intelligence/index";

/**
 * GET /geo/map. Data of the geospatial workspace for one map view: stations inside the bounding
 * box (clustered at low zoom) and one thematic layer. Not part of the published contract: it
 * serves the workspace page only (documented in API_M3.md as an internal read).
 */
export const GET = endpoint({ auth: true }, async ({ actor, url, ctx }) => mapView(actor!, Object.fromEntries(url.searchParams), ctx));
