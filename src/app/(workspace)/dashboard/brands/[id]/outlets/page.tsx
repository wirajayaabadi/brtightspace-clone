import Link from "next/link";
import { addOutlet, dropOutlet } from "@/app/actions/intelligence";
import { Alert, Badge, Card, EmptyState, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { NoAccess } from "@/components/workspace/commercial";
import { InlineAction } from "@/components/workspace/forms";
import { radiusText, ReasonList } from "@/components/workspace/intelligence";
import { SyntheticBadge } from "@/components/workspace/parts";
import { SpecForm } from "@/components/workspace/SpecForm";
import { readable } from "@/lib/access";
import { requestContext, requireRole } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { getExpansionGap, listOutlets, OUTLET_LIMIT } from "@/modules/intelligence/index";
import { formatDate, formatNumber } from "@/shared/i18n/index";

/**
 * Own outlets of a brand, brand penetration and the geographic expansion gap (GEO-05, EXP-01).
 * Outlets are declared one by one with their position; importing an outlet file waits for the
 * file service. Presence is read from declared outlets and from tenancies recorded under exactly
 * the brand's name. Neither is turned into a preference.
 */
export default async function BrandOutletsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requireRole(["tenant", "officer"], `/dashboard/brands/${id}/outlets`);
  const t = await getT();
  const ctx = await requestContext();
  const back = actor.role === "tenant" ? "/dashboard/brands" : "/dashboard/partners";
  const view = await readable(() => listOutlets(actor, id, ctx));
  if (!view) return <NoAccess t={t} back={back} backLabel={t("briefs.back")} />;
  const gap = await readable(() => getExpansionGap(actor, id, ctx));
  const pct = (v: number) => `${formatNumber(v * 100, t.locale, 1)}%`;
  return (
    <div data-outlets={view.outlets.length} data-brand={view.brand.brandName}>
      <PageHeader title={<>{t("outlets.title", { brand: view.brand.brandName })} {view.brand.synthetic && <SyntheticBadge t={t} />}</>} description={t("outlets.intro", { company: view.brand.organizationName })}
        actions={<Link href={back} className="text-sm font-semibold text-tautan hover:underline">{t("briefs.back")}</Link>} />
      <div className="grid gap-6">
        <Card title={t("outlets.list_title", { count: view.outlets.length })} description={t("outlets.list_text", { limit: formatNumber(OUTLET_LIMIT, t.locale, 0) })}>
          {view.outlets.length === 0 ? <EmptyState icon="shop" title={t("outlets.empty")}>{t("outlets.empty_text")}</EmptyState> : (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse" data-outlet-list>
                <thead><tr><th className={tableHead}>{t("outlets.name")}</th><th className={tableHead}>{t("outlets.address")}</th><th className={tableHead}>{t("outlets.position")}</th><th className={tableHead}>{t("outlets.origin")}</th><th className={tableHead}></th></tr></thead>
                <tbody>
                  {view.outlets.map((o) => (
                    <tr key={o.id} data-outlet={o.name}>
                      <td className={tableCell}><span className="font-semibold">{o.name}</span><span className="block text-xs text-abu">{formatDate(o.createdAt, t.locale)}</span></td>
                      <td className={tableCell}>{o.address ?? <span className="text-abu">–</span>}</td>
                      <td className={tableCell}><code className="text-xs">{o.lat.toFixed(5)}, {o.lng.toFixed(5)}</code></td>
                      <td className={tableCell}><Badge tone="neutral">{t.dynamic(`outlets.origin.${o.origin}`)}</Badge></td>
                      <td className={tableCell}>{view.canManage && <InlineAction action={dropOutlet} fields={{ outletId: o.id }}>{t("shortlist.remove")}</InlineAction>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {view.canManage ? (
            <div className="mt-3 max-w-2xl">
              <SpecForm action={addOutlet} hidden={{ brandId: view.brand.brandId }} idPrefix="outlet" summary={t("outlets.add")} submitLabel={t("outlets.add")} columns={2} intro={t("outlets.add_text")}
                fields={[{ name: "name", label: t("outlets.name"), required: true, minLength: 2, maxLength: 120 }, { name: "address", label: t("outlets.address"), maxLength: 240 },
                  { name: "latitude", label: t("outlets.latitude"), hint: t("outlets.latitude_hint"), required: true, placeholder: "-6.24410" }, { name: "longitude", label: t("outlets.longitude"), hint: t("outlets.longitude_hint"), required: true, placeholder: "106.78360" }]} />
            </div>
          ) : <p className="mt-3 text-sm text-abu">{t("outlets.pic_only")}</p>}
          <div className="mt-3"><Alert tone="info">{t("outlets.import_blocked")}</Alert></div>
        </Card>

        {gap && (
          <Card title={t("gap.title")} description={t("gap.text", { radius: radiusText(gap.radius), category: t.dynamic(`business_type.${gap.brand.category}`, undefined, gap.brand.category) })}>
            <div data-expansion-gap data-penetration={gap.totals.penetration.toFixed(4)} data-reached={gap.totals.reached} data-gaps={gap.gaps.length}>
              <p className="mb-3 text-sm">{t("gap.summary", { reached: formatNumber(gap.totals.reached, t.locale, 0), stations: formatNumber(gap.totals.stations, t.locale, 0), share: pct(gap.totals.penetration) })}</p>
              {gap.gaps.length === 0 ? <p className="text-sm text-abu">{t.dynamic(gap.categoryHasReading ? "gap.none" : "gap.no_reading")}</p> : (
                <>
                  <p className="mb-1 text-sm font-semibold text-malam">{t("gap.gaps_title")}</p>
                  <div className="relative overflow-x-auto">
                    <table className="w-full min-w-[640px] border-collapse" data-gap-list>
                      <thead><tr><th className={tableHead}>{t("field.city")}</th><th className={tableHead}>{t("gap.col_stations")}</th><th className={tableHead}>{t("gap.col_vacancy")}</th><th className={tableHead}>{t("gap.col_white_space")}</th><th className={tableHead}></th></tr></thead>
                      <tbody>{gap.gaps.slice(0, 25).map((c) => (
                        <tr key={c.cityKey} data-gap-city={c.city}>
                          <td className={tableCell}>{c.city}</td><td className={tableCell}>{formatNumber(c.stations, t.locale, 0)}</td>
                          <td className={tableCell}>{t("gap.vacancy_line", { stations: c.stationsWithVacancy, units: c.vacantUnits })}</td><td className={tableCell}>{formatNumber(c.whiteSpace, t.locale, 0)}</td>
                          <td className={tableCell}><Link href={`/dashboard/geo?layer=opportunity&category=${encodeURIComponent(gap.brand.category)}`} className="text-tautan hover:underline">{t("gap.open_map")}</Link></td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                </>
              )}
              {gap.cities.some((c) => c.reached > 0) && (
                <details className="mt-3"><summary className="cursor-pointer text-sm font-semibold text-tautan hover:underline">{t("gap.present_title")}</summary>
                  <ul className="mt-2 space-y-1 text-sm" data-present>{gap.cities.filter((c) => c.reached > 0).slice(0, 40).map((c) => (
                    <li key={c.cityKey} data-present-city={c.city}>{c.city}: {t("gap.present_line", { reached: c.reached, stations: c.stations, share: pct(c.penetration), outlets: c.ownOutlets, tenancies: c.namedTenancies })}</li>
                  ))}</ul>
                </details>
              )}
              <div className="mt-3 text-abu"><ReasonList codes={gap.limitations} t={t} /></div>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
