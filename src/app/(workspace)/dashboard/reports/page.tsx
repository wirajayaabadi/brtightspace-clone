import Link from "next/link";
import { Alert, Badge, Card, EmptyState, Facts, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { ChannelBadge, percentText, ValueClassBadge } from "@/components/workspace/monitoring";
import { ParameterBadge } from "@/components/workspace/transactions";
import { requestContext, requireRole } from "@/lib/auth";
import { satu } from "@/lib/format";
import { tombol } from "@/lib/gaya";
import { getT } from "@/lib/i18n";
import { businessMeasures, CHANNELS, listAttributions, pipelineReport, portfolioReport, type PipelineReport, type PortfolioReport } from "@/modules/monitoring/index";
import { PAGE_ROLES } from "@/modules/platform/index";
import { isAppError } from "@/shared/errors";
import { formatCurrency, formatDate, formatNumber } from "@/shared/i18n/index";
import type { Translate } from "@/shared/i18n/translate";

type Refusal = { code: string; detail: string; message: string };

/** Runs a report and keeps a refusal the reader can act on (a day before the records start, a wrong day) as a message of the page. */
async function report<T>(work: () => Promise<T>, t: Translate): Promise<{ data: T | null; refusal: Refusal | null }> {
  try {
    return { data: await work(), refusal: null };
  } catch (e) {
    if (!isAppError(e) || (e.code !== "history_unavailable" && e.code !== "invalid_input")) throw e;
    const first = Object.values(e.fieldErrors)[0];
    return { data: null, refusal: { code: e.code, detail: e.message, message: first ? t.dynamic(first, undefined, t("validation.invalid")) : t.dynamic(`error.${e.code}`) } };
  }
}

/**
 * Business intelligence for NFR (M6.3, M6.4; BI-01 .. BI-06): the portfolio on a reference day with
 * its occupancy definition and a drill-down, the four kinds of value side by side, the pipeline of
 * a cohort, attribution and the business measures. Every figure says the day it is read on and what
 * it is divided by. Where the records do not reach, the page says so and shows no figure.
 */
export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireRole([...PAGE_ROLES["/dashboard/reports"]], "/dashboard/reports");
  const t = await getT();
  const ctx = await requestContext();
  const sp = await searchParams;
  const [asOf, region, start, end] = [satu(sp.asOf).trim(), satu(sp.region).trim(), satu(sp.start).trim(), satu(sp.end).trim()];
  const filtered = Boolean(asOf || region || start || end);
  const p = await report<PortfolioReport>(() => portfolioReport(actor, { asOf, region }, ctx), t);
  const c = await report<PipelineReport>(() => pipelineReport(actor, { start, end }, ctx), t);
  // The measures are read today over everything on record; they reuse the two reports when no filter narrows them.
  const measures = await businessMeasures(actor, ctx, filtered ? undefined : { portfolio: p.data, pipeline: c.data });
  const attributions = await listAttributions(actor, ctx);
  const n = (v: number | null | undefined) => (v === null || v === undefined ? "–" : formatNumber(v, t.locale, 0));
  const money = (v: number) => <span className="tabular-nums">{formatCurrency(v, t.locale)}</span>;
  const day = (d: string | null) => (d ? formatDate(d, t.locale) : "–");
  const query = (extra: Record<string, string>) => {
    const q = new URLSearchParams({ ...(asOf ? { asOf } : {}), ...(start ? { start } : {}), ...(end ? { end } : {}), ...extra });
    const s = q.toString();
    return s ? `/dashboard/reports?${s}` : "/dashboard/reports";
  };
  const portfolio = p.data;
  const pipeline = c.data;
  const eco = portfolio?.economics ?? null;

  return (
    <div data-reports-page data-as-of={portfolio?.asOf ?? ""}>
      <PageHeader title={t("workspace.nav.reports")} description={t("reports.intro")} actions={<Link href="/dashboard" className="text-sm font-semibold text-tautan hover:underline">{t("reports.to_dashboard")}</Link>} />
      <div className="grid gap-6">
        <Card title={t("reports.filter_title")} description={t("reports.filter_text")}>
          <form method="get" action="/dashboard/reports" className="flex flex-wrap items-end gap-3" data-report-filter>
            {region && <input type="hidden" name="region" value={region} />}
            <div><label htmlFor="asOf" className="mb-1.5 block text-sm font-semibold text-malam">{t("reports.field_as_of")}</label><input id="asOf" name="asOf" type="date" className="isian" defaultValue={asOf} /></div>
            <div><label htmlFor="start" className="mb-1.5 block text-sm font-semibold text-malam">{t("reports.field_start")}</label><input id="start" name="start" type="date" className="isian" defaultValue={start} /></div>
            <div><label htmlFor="end" className="mb-1.5 block text-sm font-semibold text-malam">{t("reports.field_end")}</label><input id="end" name="end" type="date" className="isian" defaultValue={end} /></div>
            <button type="submit" className={tombol.gelap}>{t("reports.apply")}</button>
            {filtered && <Link href="/dashboard/reports" className="text-sm font-semibold text-tautan hover:underline">{t("reports.reset")}</Link>}
          </form>
          <p className="mt-3 text-xs text-abu" data-history>{t("reports.history", { inventory: day(measures.history.inventoryFrom), pipeline: day(measures.history.pipelineFrom) })} {t("reports.no_trend")}</p>
        </Card>

        {p.refusal && <div data-portfolio-refusal={p.refusal.code}><Alert tone="warning" title={t("reports.portfolio_unavailable")} role="alert">{p.refusal.message}{p.refusal.code === "history_unavailable" && /^\d{4}-\d{2}-\d{2}$/.test(p.refusal.detail) && <> {t("reports.history_from", { date: day(p.refusal.detail) })}</>}</Alert></div>}

        {portfolio && (
          <>
            <Card title={portfolio.region ? t("reports.portfolio_title_region", { region: portfolio.region.name }) : t("reports.portfolio_title")} description={t("reports.read_on", { date: day(portfolio.asOf) })}
              actions={portfolio.region ? <Link href={query({})} className="text-sm font-semibold text-tautan hover:underline" data-drill-up>{t("reports.all_regions")}</Link> : undefined}>
              <div data-portfolio data-region={portfolio.region?.key ?? ""} data-eligible={portfolio.occupancy.eligible} data-occupied={portfolio.occupancy.occupied} data-excluded={portfolio.occupancy.excluded.total} data-units={portfolio.units}>
                <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                  <div><dt className="text-xs text-abu">{t("reports.physical_occupancy")}</dt><dd className="text-2xl font-bold text-malam tabular-nums" data-occupancy-rate={portfolio.occupancy.rate ?? ""}>{percentText(portfolio.occupancy.rate, t)}</dd><dd className="text-xs text-abu">{t("reports.occupied_of", { occupied: n(portfolio.occupancy.occupied), eligible: n(portfolio.occupancy.eligible) })}</dd></div>
                  <div><dt className="text-xs text-abu">{t("reports.commercial_occupancy")}</dt><dd className="text-2xl font-bold text-malam tabular-nums">{percentText(portfolio.occupancy.coverageRate, t)}</dd><dd className="text-xs text-abu">{t("reports.covered_of", { covered: n(portfolio.occupancy.covered), eligible: n(portfolio.occupancy.eligible) })}</dd></div>
                  <div><dt className="text-xs text-abu">{t("reports.stations_units")}</dt><dd className="text-2xl font-bold text-malam tabular-nums">{n(portfolio.stations)}</dd><dd className="text-xs text-abu">{t("reports.units_total", { units: n(portfolio.units) })}</dd></div>
                  <div><dt className="text-xs text-abu">{t("reports.contracts_in_force")}</dt><dd className="text-2xl font-bold text-malam tabular-nums">{n(portfolio.contracts.inForce)}</dd><dd className="text-xs text-abu">{t("reports.contracts_detail", { active: n(portfolio.contracts.active), waiting: n(portfolio.contracts.signedNotOpened) })}</dd></div>
                </dl>
                <div className="mt-4 rounded-md border border-garis bg-[#f9fafc] px-3 py-2.5 text-sm" data-occupancy-basis={portfolio.basis}>
                  <p className="font-semibold text-malam">{t("reports.basis_title")}</p>
                  <p className="mt-1">{t("reports.basis_text")}</p>
                  <ul className="mt-2 grid gap-1 text-xs sm:grid-cols-2" data-outside-denominator>
                    <li data-excluded-conflict={portfolio.occupancy.excluded.conflict}>{t("reports.excluded_conflict", { count: n(portfolio.occupancy.excluded.conflict) })}</li>
                    <li data-excluded-unverified={portfolio.occupancy.excluded.unverified}>{t("reports.excluded_unverified", { count: n(portfolio.occupancy.excluded.unverified) })}</li>
                    <li data-excluded-parent={portfolio.occupancy.excluded.parent}>{t("reports.excluded_parent", { count: n(portfolio.occupancy.excluded.parent) })}</li>
                    <li data-occupancy-unknown={portfolio.occupancy.unknown}>{t("reports.occupancy_unknown", { count: n(portfolio.occupancy.unknown) })}</li>
                    {portfolio.occupancy.coveredOutside > 0 && <li>{t("reports.covered_outside", { count: n(portfolio.occupancy.coveredOutside) })}</li>}
                  </ul>
                  {portfolio.readAsOfToday.length > 0 && <p className="mt-2 text-xs text-abu" data-read-as-of-today={portfolio.readAsOfToday.join(",")}>{t("reports.read_as_of_today")}</p>}
                </div>
                <p className="mt-3 text-sm">{t("reports.outlets_line", { operating: n(portfolio.outlets.operating), paused: n(portfolio.outlets.paused), closed: n(portfolio.outlets.closed), onboarding: n(portfolio.outlets.onboarding) })} <span className="text-xs text-abu">{t("reports.three_facts")}</span></p>
              </div>
            </Card>

            <Card title={t.dynamic(portfolio.drill.by === "city" ? "reports.drill_title_city" : "reports.drill_title_station", { count: portfolio.drill.rows.length })} description={t.dynamic(portfolio.drill.by === "city" ? "reports.drill_text_city" : "reports.drill_text_station")}>
              {portfolio.drill.rows.length === 0 ? <EmptyState icon="grid-3x3" title={t("reports.drill_empty")} /> : (
                <div className="relative max-h-[28rem] overflow-auto" tabIndex={0} aria-label={t("reports.drill_label")}>
                  <table className="w-full min-w-[820px] border-collapse" data-drill={portfolio.drill.by} data-drill-truncated={portfolio.drill.truncated}>
                    <thead className="sticky top-0"><tr><th className={tableHead}>{t.dynamic(portfolio.drill.by === "city" ? "reports.col_city" : "reports.col_station")}</th><th className={tableHead}>{t("reports.col_units")}</th><th className={tableHead}>{t("reports.col_eligible")}</th><th className={tableHead}>{t("reports.col_occupied")}</th><th className={tableHead}>{t("reports.col_rate")}</th><th className={tableHead}>{t("reports.col_covered")}</th><th className={tableHead}>{t("reports.col_outside")}</th></tr></thead>
                    <tbody>
                      {portfolio.drill.rows.map((r) => (
                        <tr key={r.key} data-drill-row={r.key} data-drill-eligible={r.eligible} data-drill-occupied={r.occupied} data-drill-excluded={r.excluded} data-drill-units={r.units}>
                          <td className={tableCell}>{portfolio.drill.by === "city" && r.key ? <Link href={query({ region: r.key })} className="font-semibold text-tautan hover:underline">{r.name || r.key}</Link> : portfolio.drill.by === "station" ? <Link href={`/dashboard/stations/${r.key}`} className="font-semibold text-tautan hover:underline">{r.name}</Link> : <span className="text-abu">{t("reports.no_city")}</span>}
                            {portfolio.drill.by === "city" && <span className="block text-xs text-abu">{t("reports.stations_count", { count: n(r.stations) })}</span>}</td>
                          <td className={`${tableCell} tabular-nums`}>{n(r.units)}</td>
                          <td className={`${tableCell} tabular-nums`}>{n(r.eligible)}</td>
                          <td className={`${tableCell} tabular-nums`}>{n(r.occupied)}{r.unknown > 0 && <span className="block text-xs text-abu">{t("reports.unknown_short", { count: n(r.unknown) })}</span>}</td>
                          <td className={`${tableCell} tabular-nums`}>{percentText(r.rate, t)}</td>
                          <td className={`${tableCell} tabular-nums`}>{n(r.covered)}</td>
                          <td className={`${tableCell} tabular-nums`}>{n(r.excluded)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {portfolio.drill.truncated && <p className="mt-2 text-xs text-abu">{t("reports.drill_truncated")}</p>}
            </Card>
          </>
        )}

        {eco && (
          <Card title={t("economics.summary_title")} description={t("economics.summary_text", { date: day(eco.asOf) })}>
            <div id="economics" className="grid gap-4 sm:grid-cols-2" data-economics data-realized-pertamina={eco.realized.pertamina} data-realized-holder={eco.realized.mandateHolder} data-held={eco.realized.held.events}>
              <div className="rounded-md border border-garis px-3 py-2.5" data-value-class="estimated">
                <p className="flex items-center gap-2 text-sm font-semibold text-malam"><ValueClassBadge kind="estimated" t={t} />{t("economics.estimated_title")}</p>
                <p className="mt-1 text-xl font-bold text-malam">{money(eco.estimated.rentPerYear)} <span className="text-xs font-normal text-abu">{t("offers.per_year")}</span></p>
                <p className="text-xs text-abu">{t("economics.estimated_text", { count: n(eco.estimated.opportunities), missing: n(eco.estimated.withoutFigure) })}</p>
              </div>
              <div className="rounded-md border border-garis px-3 py-2.5" data-value-class="simulated">
                <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-malam"><ValueClassBadge kind="simulated" t={t} />{t("economics.simulated_title")}{eco.simulated.label && <ParameterBadge label={eco.simulated.label} t={t} />}</p>
                <p className="mt-1 text-xl font-bold text-malam">{money(eco.simulated.feePerYear)} <span className="text-xs font-normal text-abu">{t("offers.per_year")}</span></p>
                <p className="text-xs text-abu">{eco.simulated.scenario ? t("economics.simulated_text", { count: n(eco.simulated.contracts), scenario: eco.simulated.scenario }) : t("economics.simulated_none")}</p>
              </div>
              <div className="rounded-md border border-garis px-3 py-2.5" data-value-class="contracted">
                <p className="flex items-center gap-2 text-sm font-semibold text-malam"><ValueClassBadge kind="contracted" t={t} />{t("economics.contracted_title")}</p>
                <p className="mt-1 text-xl font-bold text-malam">{money(eco.contracted.rentPerYear)} <span className="text-xs font-normal text-abu">{t("offers.per_year")}</span></p>
                <ul className="mt-1 grid gap-0.5 text-xs text-abu">
                  <li>{t("economics.contracted_holder")}: {money(eco.contracted.mandateHolderPerYear)}</li>
                  <li data-contracted-pertamina={eco.contracted.pertaminaPerYear}>{t("economics.contracted_pertamina")}: {money(eco.contracted.pertaminaPerYear)}</li>
                  <li>{t("economics.contracted_detail", { count: n(eco.contracted.contracts), withFee: n(eco.contracted.withFeeEntitlement), unknown: n(eco.contracted.valueUnknown) })}</li>
                </ul>
              </div>
              <div className="rounded-md border border-garis px-3 py-2.5" data-value-class="realized">
                <p className="flex items-center gap-2 text-sm font-semibold text-malam"><ValueClassBadge kind="realized" t={t} />{t("economics.realized_title")}</p>
                <ul className="mt-1 grid gap-0.5 text-sm">
                  <li>{t("economics.realized_pertamina")}: <strong>{money(eco.realized.pertamina)}</strong></li>
                  <li>{t("economics.realized_holder")}: <strong>{money(eco.realized.mandateHolder)}</strong></li>
                </ul>
                <p className="mt-1 text-xs text-abu">{t("economics.realized_text", { count: n(eco.realized.events) })}</p>
                {eco.realized.held.events > 0 && <p className="mt-1 text-xs" data-held-range={`${eco.realized.held.low}-${eco.realized.held.high}`}><Badge tone="warning">{t("economics.state.held")}</Badge> {t("economics.held_text", { count: n(eco.realized.held.events), low: formatCurrency(eco.realized.held.low, t.locale), high: formatCurrency(eco.realized.held.high, t.locale) })}</p>}
                {eco.realized.feesWithoutEntitlement > 0 && <p className="mt-1 text-xs text-abu">{t("economics.fees_without_entitlement", { count: n(eco.realized.feesWithoutEntitlement) })}</p>}
              </div>
            </div>
            <p className="mt-3 text-xs text-abu">{t("economics.never_summed")}</p>
          </Card>
        )}

        {c.refusal && <div data-pipeline-refusal={c.refusal.code}><Alert tone="warning" title={t("reports.pipeline_unavailable")} role="alert">{c.refusal.message}</Alert></div>}

        {pipeline && (
          <Card title={t("reports.pipeline_title")} description={t("reports.pipeline_text", { start: day(pipeline.start), end: day(pipeline.end), today: day(pipeline.asOf) })} actions={<ParameterBadge label={pipeline.conversion.parameter.label} t={t} />}>
            <div id="pipeline" data-pipeline data-created={pipeline.created} data-proposed={pipeline.proposed} data-won={pipeline.won} data-opened={pipeline.opened} data-unknown={pipeline.unknown}>
              {pipeline.partial && <p className="mb-3 text-xs text-abu" data-partial>{t("reports.cohort_partial", { date: day(pipeline.historyStart) })}</p>}
              <ol className="grid gap-2 text-sm sm:grid-cols-3 lg:grid-cols-6" data-funnel>
                {([["created", pipeline.created], ["proposed", pipeline.proposed], ["selected", pipeline.selected], ["won", pipeline.won], ["activated", pipeline.activated], ["opened", pipeline.opened]] as const).map(([k, v]) => (
                  <li key={k} className="rounded-md border border-garis bg-[#f9fafc] px-3 py-2" data-funnel-step={k} data-funnel-value={v}>
                    <span className="block text-xs text-abu">{t.dynamic(`reports.funnel.${k}`)}</span>
                    <span className="block text-xl font-bold text-malam tabular-nums">{n(v)}</span>
                  </li>
                ))}
              </ol>
              <p className="mt-2 text-xs text-abu">{t("reports.funnel_note", { open: n(pipeline.open), lost: n(pipeline.lost), cancelled: n(pipeline.cancelled), waiting: n(pipeline.signedNotOpened) })}</p>
              <div className="mt-4 grid gap-4 sm:grid-cols-3">
                <div data-conversion data-conversion-rate={pipeline.conversion.rate ?? ""}>
                  <p className="text-xs text-abu">{t("reports.conversion")}</p>
                  <p className="text-xl font-bold text-malam tabular-nums">{percentText(pipeline.conversion.rate, t)}</p>
                  <p className="text-xs text-abu">{t("reports.conversion_text", { opened: n(pipeline.conversion.opened), mature: n(pipeline.conversion.matureSelected), days: pipeline.conversion.observationDays, waiting: n(pipeline.conversion.waiting) })}</p>
                </div>
                <div data-time-to-offer={pipeline.timeToOffer.medianDays ?? ""}>
                  <p className="text-xs text-abu">{t("reports.time_to_offer")}</p>
                  <p className="text-xl font-bold text-malam tabular-nums">{pipeline.timeToOffer.medianDays === null ? t("bi.not_measurable") : t("reports.days", { days: formatNumber(pipeline.timeToOffer.medianDays, t.locale, 1) })}</p>
                  <p className="text-xs text-abu">{t("reports.time_to_offer_text", { offered: n(pipeline.timeToOffer.offered), briefs: n(pipeline.timeToOffer.briefs), not: n(pipeline.timeToOffer.notOffered) })}</p>
                </div>
                <div data-interest={pipeline.interest.opportunities}>
                  <p className="text-xs text-abu">{t("reports.interest")}</p>
                  <p className="text-xl font-bold text-malam tabular-nums">{n(pipeline.interest.opportunities)}</p>
                  <p className="text-xs text-abu">{t("reports.interest_text", { tenants: n(pipeline.interest.tenants), brands: n(pipeline.interest.brands), recorded: n(pipeline.interest.recorded) })}</p>
                </div>
              </div>
            </div>
          </Card>
        )}

        <Card title={t("measures.title")} description={t("measures.text", { date: day(measures.asOf) })}>
          <div className="grid gap-5" data-measures>
            <div data-incremental data-estimable={String(measures.incremental.estimable)}>
              <Alert tone="info" title={t("measures.incremental_title")}>{t("measures.incremental_text")}</Alert>
              <div className="relative mt-3 overflow-x-auto">
                <table className="w-full min-w-[720px] border-collapse" data-by-channel>
                  <thead><tr><th className={tableHead}>{t("attribution.field_channel")}</th><th className={tableHead}>{t("measures.col_outlets")}</th><th className={tableHead}>{t("measures.col_contracted")}</th><th className={tableHead}>{t("measures.col_realized_pertamina")}</th><th className={tableHead}>{t("measures.col_realized_holder")}</th></tr></thead>
                  <tbody>
                    {([...CHANNELS, "unclassified"] as const).map((k) => {
                      const v = measures.incremental.byChannel[k];
                      return (
                        <tr key={k} data-channel={k} data-channel-outlets={v.outlets}>
                          <td className={tableCell}><ChannelBadge channel={k} t={t} /></td>
                          <td className={`${tableCell} tabular-nums`}>{n(v.outlets)}</td>
                          <td className={tableCell}>{money(v.contractedRentPerYear)}</td>
                          <td className={tableCell}>{money(v.realizedPertamina)}</td>
                          <td className={tableCell}>{money(v.realizedMandateHolder)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-xs text-abu">{t("measures.by_channel_note")}</p>
            </div>
            <Facts items={[
              { label: t("measures.strategic"), value: <span data-strategic-rate={measures.strategic.rate ?? ""}><strong>{percentText(measures.strategic.rate, t)}</strong> <span className="text-xs text-abu">{t("measures.strategic_text", { partners: n(measures.strategic.partners), opportunity: n(measures.strategic.withOpportunity), contract: n(measures.strategic.withSignedContract), outlet: n(measures.strategic.withOperatingOutlet) })}</span></span> },
              { label: t("measures.expansion"), value: <span data-expansion-rate={measures.expansion.rate ?? ""}><strong>{percentText(measures.expansion.rate, t)}</strong> <span className="text-xs text-abu">{t("measures.expansion_text", { expanded: n(measures.expansion.brandsExpanded), signed: n(measures.expansion.brandsSigned), contracts: n(measures.expansion.contractsSigned), outlets: n(measures.expansion.outletsOpened) })}</span></span> },
              { label: t("measures.retention"), value: <span data-retention-rate={measures.retention.rate ?? ""}><strong>{percentText(measures.retention.rate, t)}</strong> <span className="text-xs text-abu">{t("measures.retention_text", { renewed: n(measures.retention.renewed), eligible: n(measures.retention.eligible), lapsed: n(measures.retention.lapsed), declined: n(measures.retention.declined) })}</span></span> },
              { label: t("measures.commercial_occupancy"), value: measures.commercialOccupancy ? <span><strong>{percentText(measures.commercialOccupancy.rate, t)}</strong> <span className="text-xs text-abu">{t("reports.covered_of", { covered: n(measures.commercialOccupancy.covered), eligible: n(measures.commercialOccupancy.eligible) })}</span></span> : <span className="text-abu">{t("bi.not_measurable")}</span> },
              { label: t("measures.time_to_offer"), value: measures.timeToOffer && measures.timeToOffer.medianDays !== null ? <strong>{t("reports.days", { days: formatNumber(measures.timeToOffer.medianDays, t.locale, 1) })}</strong> : <span className="text-abu">{t("bi.not_measurable")}</span> },
              { label: t("measures.qualified_interest"), value: measures.qualifiedInterest ? <span><strong>{n(measures.qualifiedInterest.opportunities)}</strong> <span className="text-xs text-abu">{t("reports.interest_text", { tenants: n(measures.qualifiedInterest.tenants), brands: n(measures.qualifiedInterest.brands), recorded: n(measures.qualifiedInterest.recorded) })}</span></span> : <span className="text-abu">{t("bi.not_measurable")}</span> },
            ]} />
            <p className="text-xs text-abu" data-no-trend={measures.history.trend}>{t("measures.no_trend")}</p>
          </div>
        </Card>

        <Card title={t("attribution.list_title", { count: attributions.length })} description={t("attribution.list_text")}>
          {attributions.length === 0 ? <EmptyState icon="diagram-3" title={t("attribution.empty")}>{t("attribution.empty_text")}</EmptyState> : (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[860px] border-collapse" data-attribution-list>
                <thead><tr><th className={tableHead}>{t("outlets.col_outlet")}</th><th className={tableHead}>{t("outlets.col_opened")}</th><th className={tableHead}>{t("attribution.lead_source")}</th><th className={tableHead}>{t("attribution.suggested")}</th><th className={tableHead}>{t("attribution.col_decided")}</th></tr></thead>
                <tbody>
                  {attributions.map((a) => (
                    <tr key={a.openingId} data-attribution-row={a.contractNumber} data-attribution-current={a.current?.channel ?? ""} data-attribution-suggested={a.suggested}>
                      <td className={tableCell}><Link href={`/dashboard/outlets/${a.outletId}`} className="font-semibold text-tautan hover:underline">{a.outletName}</Link><span className="block text-xs text-abu">{a.tenantName} • {a.contractNumber}</span></td>
                      <td className={tableCell}>{day(a.openedOn)}</td>
                      <td className={tableCell}>{t.dynamic(`pipeline.source.${a.evidence.leadSource}`, undefined, a.evidence.leadSource)}</td>
                      <td className={tableCell}><ChannelBadge channel={a.suggested} t={t} /></td>
                      <td className={tableCell}>{a.current ? <><ChannelBadge channel={a.current.channel} t={t} /><span className="block text-xs text-abu">{a.current.reason}</span></> : <Badge tone="warning">{t("attribution.channel.unclassified")}</Badge>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
