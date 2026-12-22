import Link from "next/link";
import { claimStation, endMandate, withdrawMyClaim } from "@/app/actions/workspace";
import { Alert, Badge, Card, EmptyState, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { InlineAction, ReasonAction, StationClaimForm } from "@/components/workspace/forms";
import { StatusBadge, SyntheticBadge } from "@/components/workspace/parts";
import { requireRole } from "@/lib/auth";
import { satu } from "@/lib/format";
import { tombol } from "@/lib/gaya";
import { getT } from "@/lib/i18n";
import { listMandates, listMyClaims, PAGE_ROLES, searchStations, type StationRef } from "@/modules/platform/index";
import { isAppError } from "@/shared/errors";
import { formatDate, formatDateTime } from "@/shared/i18n/index";

/**
 * Dealer Owner: stations, claims and mandates. Owning a station or knowing its number gives no
 * right to act; a mandate issued by NFR does (ORG-03, business rules 5 to 7).
 */
export default async function StationsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireRole([...PAGE_ROLES["/dashboard/stations"]], "/dashboard/stations");
  const t = await getT();
  const search = satu((await searchParams).cari).trim();
  const ready = !!actor.organizationId && actor.isPic;
  let stations: StationRef[] = [];
  if (search.length >= 2) {
    try {
      stations = await searchStations(search, 10);
    } catch (e) {
      if (!isAppError(e)) throw e;
    }
  }
  const claims = (await listMyClaims(actor)).filter((c) => c.kind === "station_mandate");
  const mandates = await listMandates(actor);
  const openClaimStations = new Set(claims.filter((c) => c.status === "submitted").map((c) => c.station?.id));
  const mandatedStations = new Set(mandates.filter((m) => m.status === "active").map((m) => m.station.id));

  return (
    <>
      <PageHeader title={t("workspace.nav.stations")} description={t("stations.intro")} />
      {!ready && <div className="mb-6"><Alert tone="warning" title={t("stations.not_ready_title")}>{t("stations.not_ready_text")}</Alert></div>}

      <div className="grid gap-6">
        <Card title={t("stations.mandates_title")} description={t("stations.mandates_text")}>
          {mandates.length === 0 ? <EmptyState icon="key" title={t("stations.no_mandate")}>{t("stations.no_mandate_text")}</EmptyState> : (
            <ul className="divide-y divide-garis/70">
              {mandates.map((m) => (
                <li key={m.id} className="flex flex-wrap items-start justify-between gap-3 py-3" data-mandate-status={m.status}>
                  <div className="min-w-0">
                    <p className="font-semibold text-malam">SPBU {m.station.number} · {m.station.name} {m.station.isSynthetic && <SyntheticBadge t={t} />}</p>
                    <p className="text-sm text-abu">{t("mandate.validity", { from: formatDate(m.startsAt, t.locale), until: m.endsAt ? formatDate(m.endsAt, t.locale) : t("mandate.until_revoked") })} · {t("mandate.holder", { name: m.holderName })}</p>
                    {m.revokeReason && <p className="mt-1 text-sm">{t("field.reason")}: {m.revokeReason}</p>}
                  </div>
                  <div className="flex w-full max-w-sm flex-col items-end gap-2">
                    <StatusBadge group="mandate" status={m.status} t={t} />
                    {m.status === "active" && <Link href={`/dashboard/stations/${m.station.id}`} className={tombol.garis} data-manage-assets>{t("stations.manage_assets")}</Link>}
                    {m.status === "active" && actor.isPic && <ReasonAction action={endMandate} fields={{ mandateId: m.id }} idPrefix={`mandate-${m.id}`} summary={t("mandate.relinquish")} submitLabel={t("mandate.relinquish")} />}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title={t("stations.search_title")} description={t("stations.search_text")}>
          <form method="get" action="/dashboard/stations" className="mb-4 flex flex-wrap items-end gap-2" role="search">
            <div className="min-w-0 flex-1">
              <label htmlFor="cari" className="mb-1.5 block text-sm font-semibold text-malam">{t("stations.search_label")}</label>
              <input id="cari" name="cari" className="isian" defaultValue={search} minLength={2} maxLength={80} required />
            </div>
            <button type="submit" className={tombol.gelap}>{t("common.search")}</button>
          </form>
          {search.length >= 2 && stations.length === 0 && <EmptyState icon="search" title={t("stations.none", { search })} />}
          {stations.length > 0 && (
            <ul className="divide-y divide-garis/70">
              {stations.map((s) => (
                <li key={s.id} className="py-3" data-station-number={s.number}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-malam">SPBU {s.number}</span><span>{s.name}</span>{s.city && <span className="text-sm text-abu">· {s.city}</span>}
                    {s.isSynthetic && <SyntheticBadge t={t} />}
                    {s.numberConflict && <Badge tone="danger" icon="exclamation-triangle">{t("stations.number_conflict")}</Badge>}
                  </div>
                  <div className="mt-2">
                    {s.numberConflict ? <p className="text-sm text-abu">{t("stations.number_conflict_text")}</p>
                      : mandatedStations.has(s.id) ? <p className="text-sm text-hijau">{t("stations.already_mandated")}</p>
                      : openClaimStations.has(s.id) ? <p className="text-sm text-abu">{t("stations.already_claimed")}</p>
                      : ready ? <StationClaimForm action={claimStation} stationId={s.id} /> : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title={t("stations.claims_title")}>
          {claims.length === 0 ? <EmptyState icon="clipboard" title={t("stations.no_claim")} /> : (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[620px] border-collapse">
                <thead><tr><th className={tableHead}>SPBU</th><th className={tableHead}>{t("stations.submitted")}</th><th className={tableHead}>{t("accounts.state")}</th><th className={tableHead}>{t("field.reason")}</th><th className={tableHead}><span className="sr-only">{t("common.actions")}</span></th></tr></thead>
                <tbody>
                  {claims.map((c) => (
                    <tr key={c.id} data-claim-status={c.status}>
                      <td className={tableCell}>{c.station ? <>{c.station.number} · {c.station.name}</> : "–"}</td>
                      <td className={`${tableCell} whitespace-nowrap`}>{formatDateTime(c.createdAt, t.locale)}</td>
                      <td className={tableCell}><StatusBadge group="claim" status={c.status} t={t} /></td>
                      <td className={tableCell}>{c.decisionReason ?? "–"}</td>
                      <td className={tableCell}>{c.status === "submitted" && <InlineAction action={withdrawMyClaim} fields={{ claimId: c.id }}>{t("stations.withdraw")}</InlineAction>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
