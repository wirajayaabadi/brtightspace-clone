import Link from "next/link";
import type { ReactNode } from "react";
import { Alert, Card, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { Missing } from "@/components/workspace/commercial";
import { CoverageBadge, MarketQuadrant, radiusText, SourceLines } from "@/components/workspace/intelligence";
import { readable } from "@/lib/access";
import { requestContext, requireRole } from "@/lib/auth";
import { cx } from "@/lib/gaya";
import { getT } from "@/lib/i18n";
import { ANALYSED_CATEGORIES, compareStations, type StationIntelligence } from "@/modules/intelligence/index";
import { PAGE_ROLES } from "@/modules/platform/index";
import { formatNumber } from "@/shared/i18n/index";

/**
 * Location comparison (GEO-02): two to four stations side by side, in the order chosen. Facts and
 * readings only: the page does not rank the stations and gives no overall score.
 */
export default async function CompareStationsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireRole([...PAGE_ROLES["/dashboard/geo"]], "/dashboard/geo/compare");
  const t = await getT();
  const sp = await searchParams;
  const raw = sp.s;
  const keys = [...new Set((Array.isArray(raw) ? raw : raw ? [raw] : []).flatMap((x) => x.split(",")).map((x) => x.trim()).filter(Boolean))];
  const back = <Link href="/dashboard/geo" className="text-sm font-semibold text-tautan hover:underline">{t("geo.back_to_map")}</Link>;
  const rows = keys.length >= 2 && keys.length <= 4 ? await readable(async () => compareStations(actor, keys, await requestContext())) : null;
  if (!rows) {
    return (<><PageHeader title={t("geo.compare_title")} actions={back} /><div data-compare="invalid"><Alert tone="warning">{t("geo.compare_count")}</Alert></div></>);
  }
  const n = (v: number | null, digits = 0) => (v === null ? <Missing t={t} /> : formatNumber(v, t.locale, digits));
  const line = (label: ReactNode, cell: (s: StationIntelligence) => ReactNode, key: string) => (
    <tr key={key} data-compare-row={key}><th scope="row" className={cx(tableCell, "bg-[#f6f8fb] font-semibold")}>{label}</th>{rows.map((s) => <td key={s.station.id} className={tableCell}>{cell(s)}</td>)}</tr>
  );
  const at = (s: StationIntelligence, radius: number) => s.radii.find((r) => r.radius === radius);
  const radii = [500, 1000, 3000, 5000];
  return (
    <>
      <PageHeader title={t("geo.compare_title")} description={t("geo.compare_text")} actions={back} />
      <div className="grid gap-6" data-compare={rows.length}>
        <Card>
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse">
              <thead><tr><th className={tableHead}>{t("shortlist.fact")}</th>{rows.map((s) => (
                <th key={s.station.id} className={tableHead} data-compare-station={s.station.key}><Link href={`/dashboard/geo/stations/${encodeURIComponent(s.station.key)}`} className="text-tautan hover:underline">SPBU {s.station.number}</Link><span className="block font-normal normal-case">{s.station.name}</span></th>
              ))}</tr></thead>
              <tbody>
                {line(t("field.city"), (s) => s.station.city || <Missing t={t} />, "city")}
                {line(t("geo.archetype_label"), (s) => (s.profile ? t.dynamic(`geo.archetype.${s.profile.archetype}`) : <Missing t={t} />), "archetype")}
                {radii.map((r) => line(t("geo.compare_places", { radius: radiusText(r) }), (s) => { const x = at(s, r); return x ? <>{n(x.poi.total)} <CoverageBadge coverage={x.poi.coverage} share={x.poi.share} t={t} /></> : <Missing t={t} />; }, `poi-${r}`))}
                {radii.map((r) => line(t("geo.compare_population", { radius: radiusText(r) }), (s) => { const x = at(s, r); return x ? <>{n(x.population.total)} <CoverageBadge coverage={x.population.coverage} share={x.population.share} t={t} /></> : <Missing t={t} />; }, `pop-${r}`))}
                {ANALYSED_CATEGORIES.map((c) => line(t.dynamic(`business_type.${c}`), (s) => { const x = s.categories.find((k) => k.category === c); return x ? <MarketQuadrant quadrant={x.quadrant} t={t} /> : <Missing t={t} />; }, `cat-${c}`))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-abu">{t("geo.compare_note", { radius: radiusText(rows[0].analysisRadius) })}</p>
        </Card>
        <Card title={t("geo.sources_title")}>
          <SourceLines source={rows.find((s) => s.source)?.source ?? null} t={t} />
        </Card>
      </div>
    </>
  );
}
