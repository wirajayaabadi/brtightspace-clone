import Link from "next/link";
import { addStation } from "@/app/actions/commercial";
import { Badge, Card, EmptyState, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { Pager } from "@/components/workspace/commercial";
import { SyntheticBadge } from "@/components/workspace/parts";
import { SpecForm } from "@/components/workspace/SpecForm";
import { requestContext, requireRole } from "@/lib/auth";
import { satu } from "@/lib/format";
import { tombol } from "@/lib/gaya";
import { getT } from "@/lib/i18n";
import { listStations } from "@/modules/inventory/index";
import { PAGE_ROLES } from "@/modules/platform/index";

/** NFR: every station on record, with the door to its asset management. An Officer adds a station no source lists. */
export default async function AssetsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireRole([...PAGE_ROLES["/dashboard/assets"]], "/dashboard/assets");
  const t = await getT();
  const query = await searchParams;
  const search = satu(query.cari).trim().slice(0, 80);
  const page = Math.max(1, Number(satu(query.hal)) || 1);
  const list = await listStations(actor, { search, page }, await requestContext());

  return (
    <>
      <PageHeader title={t("workspace.nav.assets")} description={t("assets.intro")} />
      <div className="grid gap-6">
        <Card title={t("assets.stations_title", { count: list.total })}>
          <form method="get" action="/dashboard/assets" className="mb-4 flex flex-wrap items-end gap-2" role="search">
            <div className="min-w-0 flex-1">
              <label htmlFor="cari" className="mb-1.5 block text-sm font-semibold text-malam">{t("assets.search_label")}</label>
              <input id="cari" name="cari" className="isian" defaultValue={search} maxLength={80} />
            </div>
            <button type="submit" className={tombol.gelap}>{t("common.search")}</button>
          </form>
          {list.items.length === 0 ? <EmptyState icon="search" title={t("assets.no_station", { search })} /> : (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse">
                <thead><tr><th className={tableHead}>SPBU</th><th className={tableHead}>{t("assets.city")}</th><th className={tableHead}>{t("assets.units_active")}</th><th className={tableHead}>{t("assets.network_status")}</th><th className={tableHead}><span className="sr-only">{t("common.actions")}</span></th></tr></thead>
                <tbody>
                  {list.items.map((s) => (
                    <tr key={s.id} data-station-number={s.number}>
                      <td className={tableCell}><span className="font-semibold text-malam">{s.number}</span> · {s.name} {s.isSynthetic && <SyntheticBadge t={t} />}</td>
                      <td className={tableCell}>{s.city ?? <span className="text-abu italic">{t("common.unknown")}</span>}</td>
                      <td className={tableCell}>{s.units}</td>
                      <td className={tableCell}><Badge tone={s.networkStatus === "active" ? "success" : "neutral"}>{t.dynamic(`assets.network.${s.networkStatus}`)}</Badge></td>
                      <td className={tableCell}><Link href={`/dashboard/stations/${s.id}`} className="font-semibold text-tautan hover:underline">{t("assets.open_station")}</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pager page={list.page} pageSize={list.pageSize} total={list.total} t={t} href={(p) => `/dashboard/assets?cari=${encodeURIComponent(search)}&hal=${p}`} />
        </Card>

        {actor.role === "officer" && (
          <Card title={t("assets.add_station")} description={t("assets.add_station_text")}>
            <SpecForm action={addStation} idPrefix="station-new" submitLabel={t("assets.add_station")} columns={2} fields={[
              { name: "number", label: t("assets.station_number"), required: true, maxLength: 20, hint: t("assets.station_number_hint") },
              { name: "name", label: t("assets.station_name"), required: true, maxLength: 120 },
              { name: "address", label: t("assets.address"), maxLength: 300, wide: true },
              { name: "city", label: t("assets.city"), maxLength: 80 },
              { name: "latitude", label: t("assets.latitude"), kind: "number" },
              { name: "longitude", label: t("assets.longitude"), kind: "number" },
              { name: "reason", label: t("field.reason"), hint: t("field.reason_hint"), kind: "textarea", required: true, minLength: 5, maxLength: 500, wide: true },
            ]} />
          </Card>
        )}
      </div>
    </>
  );
}
