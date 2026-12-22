import Link from "next/link";
import { dropStation } from "@/app/actions/intelligence";
import { Card, EmptyState, PageHeader } from "@/components/ui/basics";
import { Missing } from "@/components/workspace/commercial";
import { InlineAction } from "@/components/workspace/forms";
import { SyntheticBadge } from "@/components/workspace/parts";
import { requestContext, requireRole } from "@/lib/auth";
import { cx, tombol } from "@/lib/gaya";
import { getT } from "@/lib/i18n";
import { listSavedStations, SAVED_STATION_LIMIT } from "@/modules/intelligence/index";
import { PAGE_ROLES } from "@/modules/platform/index";
import { formatCurrency, formatDate } from "@/shared/i18n/index";

/** Geographic shortlist (GEO-02): stations the reader saved from the map, private to the account. */
export default async function SavedStationsPage() {
  const actor = await requireRole([...PAGE_ROLES["/dashboard/geo"]], "/dashboard/geo/saved");
  const t = await getT();
  const items = await listSavedStations(actor, await requestContext());
  return (
    <>
      <PageHeader title={t("geo.saved_title")} description={t("geo.saved_text", { limit: SAVED_STATION_LIMIT })}
        actions={<Link href="/dashboard/geo" className="text-sm font-semibold text-tautan hover:underline">{t("geo.back_to_map")}</Link>} />
      <Card title={t("geo.saved_list", { count: items.length })} description={t("geo.saved_compare_hint")}>
        {items.length === 0 ? <EmptyState icon="geo-alt" title={t("geo.saved_empty")}>{t("geo.saved_empty_text")}</EmptyState> : (
          <form method="get" action="/dashboard/geo/compare">
            <ul className="divide-y divide-garis/70" data-saved-stations>
              {items.map((i) => (
                <li key={i.station.uuid} className="flex flex-wrap items-start justify-between gap-3 py-3" data-saved-station={i.station.key}>
                  <label className="flex min-w-0 flex-1 items-start gap-3">
                    <input type="checkbox" name="s" value={i.station.key} className="mt-1 size-4" aria-label={t("geo.pick", { number: i.station.number })} />
                    <span className="min-w-0">
                      <span className="block font-semibold text-malam">SPBU {i.station.number} • {i.station.name} {i.station.synthetic && <SyntheticBadge t={t} />}</span>
                      <span className="block text-sm text-abu">{i.station.city} • {t("geo.item_vacant", { vacant: i.vacant })} • {i.ratePerM2 === null ? <Missing t={t} /> : t("geo.rate_per_m2", { amount: formatCurrency(i.ratePerM2, t.locale) })}</span>
                      <span className="block text-xs text-abu">{t("shortlist.added_on", { date: formatDate(i.savedAt, t.locale) })}{i.note ? ` • ${i.note}` : ""}</span>
                    </span>
                  </label>
                  <span className="flex items-center gap-3">
                    <Link href={`/dashboard/geo/stations/${encodeURIComponent(i.station.key)}`} className="text-sm font-semibold text-tautan hover:underline">{t("geo.open_analysis")}</Link>
                    <InlineAction action={dropStation} fields={{ station: i.station.key }}>{t("shortlist.remove")}</InlineAction>
                  </span>
                </li>
              ))}
            </ul>
            <button type="submit" className={cx(tombol.utama, "mt-4")}>{t("geo.compare_checked")}</button>
          </form>
        )}
      </Card>
    </>
  );
}
