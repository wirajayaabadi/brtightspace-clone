import Link from "next/link";
import { Alert, PageHeader } from "@/components/ui/basics";
import { GeoWorkspace } from "@/components/workspace/GeoWorkspace";
import { requireRole } from "@/lib/auth";
import { tombol } from "@/lib/gaya";
import { getT } from "@/lib/i18n";
import { ANALYSED_CATEGORIES, ARCHETYPES, MAP_LAYERS, type MapLayer, MARKET_QUADRANTS, RADII, savedStationKeys } from "@/modules/intelligence/index";
import { PAGE_ROLES } from "@/modules/platform/index";

const first = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] ?? "" : v ?? "");
const within = (v: string, min: number, max: number, fallback: number): number => { const n = Number(v); return v !== "" && Number.isFinite(n) && n >= min && n <= max ? n : fallback; };

/**
 * Integrated geospatial workspace (GEO-02). Stations, vacancy, tariffs, tenants, the market reading
 * and the open-data layers on one map, with the same stations listed beside it. Nothing is loaded
 * for the whole network at once: the map asks for the current view only.
 */
export default async function GeoPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireRole([...PAGE_ROLES["/dashboard/geo"]], "/dashboard/geo");
  const t = await getT();
  const sp = await searchParams;
  const layer = (MAP_LAYERS as readonly string[]).includes(first(sp.layer)) ? (first(sp.layer) as MapLayer) : "stations";
  const category = ANALYSED_CATEGORIES.includes(first(sp.category)) ? first(sp.category) : "food_beverage";
  const saved = [...(await savedStationKeys(actor.accountId))];
  return (
    <>
      <PageHeader title={t("workspace.nav.geo")} description={t("geo.intro")}
        actions={<Link href="/dashboard/geo/saved" className={tombol.garis} data-geo-saved-link>{t("geo.saved_link", { count: saved.length })}</Link>} />
      <div className="mb-3"><Alert tone="info">{t("geo.intro_limits")}</Alert></div>
      <GeoWorkspace layers={[...MAP_LAYERS]} radii={[...RADII]} saved={saved}
        categories={ANALYSED_CATEGORIES.map((c) => ({ value: c, label: t.dynamic(`business_type.${c}`) }))}
        archetypes={ARCHETYPES.filter((a) => a !== "unclassified").map((a) => ({ value: a, label: t.dynamic(`geo.archetype.${a}`) }))}
        quadrants={MARKET_QUADRANTS.map((q) => ({ value: q, label: t.dynamic(`geo.quadrant.${q}`) }))}
        initial={{ lat: within(first(sp.lat), -11, 6.5, -6.22), lng: within(first(sp.lng), 94, 142, 106.83), zoom: within(first(sp.zoom), 4, 18, 11), layer, category, focus: first(sp.focus) || null,
          archetype: (ARCHETYPES as readonly string[]).includes(first(sp.archetype)) ? first(sp.archetype) : "", quadrant: (MARKET_QUADRANTS as readonly string[]).includes(first(sp.quadrant)) ? first(sp.quadrant) : "", vacantOnly: first(sp.vacant) === "1" }} />
    </>
  );
}
