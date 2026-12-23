import Link from "next/link";
import { handleIssueAction } from "@/app/actions/monitoring";
import { Badge, Card, EmptyState, Facts, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { InlineAction } from "@/components/workspace/forms";
import { IssueStateBadge, OutletStateBadge, percentText, RenewalBadge, SeverityBadge } from "@/components/workspace/monitoring";
import { Pager } from "@/components/workspace/commercial";
import { SyntheticBadge } from "@/components/workspace/parts";
import { SpecForm } from "@/components/workspace/SpecForm";
import { ContractStateBadge, ParameterBadge } from "@/components/workspace/transactions";
import { requireRole } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { pageHref, pageOf } from "@/lib/paging";
import { expansionHistory, listContractWatch, listIssues, listOutlets, retentionOf } from "@/modules/monitoring/index";
import { PAGE_ROLES } from "@/modules/platform/index";
import { formatCurrency, formatDate, formatDateTime, formatNumber } from "@/shared/i18n/index";

/**
 * Outlet monitoring (M6.1): the outlets of the reader's scope, the contracts that run out and where
 * each stands on renewal, tenant retention, commercial issues and the expansion history made here.
 * NFR reads every outlet; a tenant its own; a dealer those of the stations it holds the mandate for.
 * Turnover is never asked for on this page. Each list is shown fifty rows at a time (M6.5); the counts
 * in the titles and the retention figures are always those of the whole list.
 */
export default async function OutletsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireRole([...PAGE_ROLES["/dashboard/outlets"]], "/dashboard/outlets");
  const t = await getT();
  const nfr = actor.role === "officer" || actor.role === "manager";
  const [outlets, watch, issues, history] = [await listOutlets(actor), await listContractWatch(actor), await listIssues(actor), await expansionHistory(actor)];
  const retention = retentionOf(watch.items);
  const sp = await searchParams;
  const one = (name: string) => { const v = sp[name]; return Array.isArray(v) ? v[0] : v; };
  const href = (name: string) => pageHref("/dashboard/outlets", sp, name, name);
  // The history is read oldest first: it opens on its latest page.
  const [outletPage, watchPage, issuePage, historyPage] = [pageOf(outlets, one("gerai")), pageOf(watch.items, one("kontrak")), pageOf(issues, one("isu")), pageOf(history.entries, one("riwayat"), "last")];
  const day = (d: string | null) => (d ? formatDate(d, t.locale) : "–");

  return (
    <div data-outlets-page>
      <PageHeader title={t("workspace.nav.outlets")} description={t.dynamic(nfr ? "outlets.intro_nfr" : `outlets.intro_${actor.role}`)} />
      <div className="grid gap-6">
        <div id="gerai" className="min-w-0 scroll-mt-24"><Card title={t("outlets.list_title", { count: outlets.length })} description={t("outlets.list_text")}>
          {outlets.length === 0 ? <EmptyState icon="door-open" title={t("outlets.empty")}>{t("outlets.empty_text")} <Link href="/dashboard/contracts" className="font-semibold text-tautan hover:underline">{t("workspace.nav.contracts")}</Link></EmptyState> : (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[900px] border-collapse" data-outlet-list data-total={outlets.length} data-page={outletPage.page}>
                <thead><tr><th className={tableHead}>{t("outlets.col_outlet")}</th><th className={tableHead}>{t("outlets.col_location")}</th><th className={tableHead}>{t("outlets.col_state")}</th><th className={tableHead}>{t("outlets.col_opened")}</th><th className={tableHead}>{t("outlets.col_last_seen")}</th><th className={tableHead}>{t("outlets.col_issues")}</th></tr></thead>
                <tbody>
                  {outletPage.rows.map((o) => (
                    <tr key={o.id} data-outlet={o.id} data-outlet-state={o.status} data-outlet-contract={o.contractNumber} data-outlet-stale={o.stale}>
                      <td className={tableCell}><Link href={`/dashboard/outlets/${o.id}`} className="font-semibold text-tautan hover:underline">{o.name}</Link>{o.synthetic && <> <SyntheticBadge t={t} /></>}
                        <span className="block text-xs text-abu">{o.tenantName} • {o.brandName}</span></td>
                      <td className={tableCell}>SPBU {o.stationNumber}<span className="block text-xs text-abu">{o.stationName} • {o.contractNumber}</span></td>
                      <td className={tableCell}><OutletStateBadge state={o.status} t={t} />{o.status === "onboarding" && <span className="block text-xs text-abu">{t("outlets.steps_done", { done: o.stepsDone, total: 5 })}</span>}</td>
                      <td className={tableCell}>{o.openedOn ? day(o.openedOn) : <span className="text-abu">{o.plannedOpenOn ? t("outlets.planned", { date: day(o.plannedOpenOn) }) : t("outlets.not_opened")}</span>}
                        {o.closedOn && <span className="block text-xs text-abu">{t("outlets.closed_on", { date: day(o.closedOn) })}</span>}</td>
                      <td className={tableCell}>{o.lastObservedOn ? <>{day(o.lastObservedOn)}<span className="block text-xs text-abu">{t.dynamic(`outlets.state.${o.lastObservedStatus}`)}</span></> : <span className="text-abu">{t("outlets.never_observed")}</span>}
                        {o.stale && <span className="block"><Badge tone="warning" icon="clock-history">{t("outlets.stale")}</Badge></span>}</td>
                      <td className={tableCell}><span className="tabular-nums" data-open-issues={o.openIssues}>{o.openIssues}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pager page={outletPage.page} pageSize={outletPage.pageSize} total={outletPage.total} t={t} href={href("gerai")} />
        </Card></div>

        <div id="kontrak" className="min-w-0 scroll-mt-24"><Card title={t("watch.title", { count: watch.items.length })} description={t("watch.text", { days: watch.windowDays, thresholds: watch.reminderDays.join(", ") })} actions={<ParameterBadge label={watch.parameter.label} t={t} />}>
          {watch.items.length === 0 ? <EmptyState icon="file-earmark-text" title={t("watch.empty")}>{t("watch.empty_text")}</EmptyState> : (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[980px] border-collapse" data-contract-watch data-window-days={watch.windowDays} data-total={watch.items.length} data-page={watchPage.page}>
                <thead><tr><th className={tableHead}>{t("contracts.col_number")}</th><th className={tableHead}>{t("contracts.col_parties")}</th><th className={tableHead}>{t("watch.col_ends")}</th><th className={tableHead}>{t("offers.cmp_rent")}</th><th className={tableHead}>{t("watch.col_renewal")}</th><th className={tableHead}>{t("watch.col_reminders")}</th></tr></thead>
                <tbody>
                  {watchPage.rows.map((c) => (
                    <tr key={c.id} data-watch={c.number} data-watch-state={c.status} data-renewal={c.renewal} data-days-left={c.daysLeft} data-reminders={c.remindersSent.join(",")}>
                      <td className={tableCell}><Link href={`/dashboard/contracts/${c.id}`} className="font-semibold text-tautan hover:underline">{c.number}</Link>{c.synthetic && <> <SyntheticBadge t={t} /></>}
                        <span className="block"><ContractStateBadge state={c.status} t={t} /></span></td>
                      <td className={tableCell}>{c.tenantName}<span className="block text-xs text-abu">{c.brandName} • SPBU {c.stationNumber} {c.stationName}</span></td>
                      <td className={tableCell}>{formatDate(c.to, t.locale)}
                        <span className="block text-xs text-abu">{c.status === "signed" || c.status === "active" ? (c.daysLeft > 0 ? t("watch.days_left", { days: c.daysLeft }) : t("watch.period_over")) : t("watch.ended")}</span></td>
                      <td className={tableCell}><span className="tabular-nums">{formatCurrency(c.annualRent, t.locale)}</span> <span className="text-xs text-abu">{t("offers.per_year")}</span></td>
                      <td className={tableCell}><RenewalBadge state={c.renewal} t={t} />
                        {c.successor && <span className="block text-xs"><Link href={`/dashboard/contracts/${c.successor.id}`} className="font-semibold text-tautan hover:underline">{c.successor.number}</Link></span>}
                        {c.intents.map((i) => <span key={i.side} className="block text-xs text-abu" data-intent={`${i.side}:${i.intent}`}>{t.dynamic(`contracts.side.${i.side}`)}: {t.dynamic(`renewal.intent.${i.intent}`)}</span>)}</td>
                      <td className={tableCell}>{c.remindersSent.length ? t("watch.reminders_sent", { thresholds: c.remindersSent.join(", ") }) : <span className="text-abu">{t("watch.no_reminder")}</span>}
                        {c.openIssues > 0 && <span className="block text-xs">{t("watch.open_issues", { count: c.openIssues })}</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pager page={watchPage.page} pageSize={watchPage.pageSize} total={watchPage.total} t={t} href={href("kontrak")} />
        </Card></div>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card title={t("retention.title")} description={t("retention.text")}>
            <div data-retention data-retention-eligible={retention.eligible} data-retention-renewed={retention.renewed} data-retention-rate={retention.rate ?? ""}>
              <Facts items={[
                { label: t("retention.rate"), value: <strong>{percentText(retention.rate, t)}</strong> },
                { label: t("retention.eligible"), value: formatNumber(retention.eligible, t.locale, 0) },
                { label: t("retention.renewed"), value: formatNumber(retention.renewed, t.locale, 0) },
                { label: t("retention.declined"), value: formatNumber(retention.declined, t.locale, 0) },
                { label: t("retention.lapsed"), value: formatNumber(retention.lapsed, t.locale, 0) },
                { label: t("retention.in_window"), value: t("retention.in_window_value", { pending: retention.pending, progress: retention.inProgress }) },
                { label: t("retention.ended_early"), value: formatNumber(retention.endedEarly, t.locale, 0) },
              ]} />
              {retention.rate === null && <p className="mt-3 text-xs text-abu">{t("retention.none_yet")}</p>}
            </div>
          </Card>

          <div id="riwayat" className="min-w-0 scroll-mt-24"><Card title={t("expansion.title")} description={history.since ? t("expansion.text", { date: formatDate(history.since, t.locale) }) : t("expansion.text_none")}>
            {history.entries.length === 0 ? <EmptyState icon="signpost-split" title={t("expansion.empty")} /> : (
              <ol className="grid max-h-80 gap-2 overflow-y-auto text-sm" data-expansion-history tabIndex={0} aria-label={t("expansion.title")}>
                {historyPage.rows.map((e, i) => (
                  <li key={i} data-expansion={e.kind} className="flex flex-wrap gap-x-2">
                    <span className="text-abu tabular-nums">{formatDate(e.at, t.locale)}</span>
                    <span className="font-semibold">{t.dynamic(`expansion.kind.${e.kind}`)}</span>
                    <span>{e.brandName} • SPBU {e.stationNumber} {e.stationName} • {e.contractNumber}</span>
                  </li>
                ))}
              </ol>
            )}
            <Pager page={historyPage.page} pageSize={historyPage.pageSize} total={historyPage.total} t={t} href={href("riwayat")} />
            <p className="mt-3 text-xs text-abu">{t("expansion.limit")}{actor.role === "tenant" && history.ownNetwork > 0 && <> {t("expansion.own_network", { count: history.ownNetwork })}</>}</p>
          </Card></div>
        </div>

        <div id="isu" className="min-w-0 scroll-mt-24"><Card title={t("issues.title", { count: issues.filter((i) => i.status !== "resolved").length })} description={t.dynamic(nfr ? "issues.text_nfr" : "issues.text_party")}>
          {issues.length === 0 ? <EmptyState icon="chat-square-text" title={t("issues.empty")}>{t("issues.empty_text")}</EmptyState> : (
            <ul className="grid gap-3" data-issue-list data-total={issues.length} data-page={issuePage.page}>
              {issuePage.rows.map((i) => (
                <li key={i.id} className="rounded-md border border-garis px-3 py-2.5 text-sm" data-issue={i.id} data-issue-state={i.status} data-issue-kind={i.kind} data-issue-severity={i.severity}>
                  <p className="flex flex-wrap items-center gap-2"><span className="font-semibold text-malam">{i.title}</span><IssueStateBadge state={i.status} t={t} /><SeverityBadge severity={i.severity} t={t} /><span className="text-xs text-abu">{t.dynamic(`issues.kind.${i.kind}`)}</span></p>
                  <p className="mt-1">{i.description}</p>
                  <p className="mt-1 text-xs text-abu"><Link href={`/dashboard/contracts/${i.contractId}`} className="font-semibold text-tautan hover:underline">{i.contractNumber}</Link> • {t.dynamic(`contracts.side.${i.side}`, undefined, i.side)}{i.raisedByName ? ` • ${i.raisedByName}` : ""} • {formatDateTime(i.createdAt, t.locale)}</p>
                  {i.resolution && <p className="mt-1 text-xs" data-issue-resolution><span className="font-semibold">{t("issues.resolution")}:</span> {i.resolution}{i.resolvedAt && <span className="text-abu"> • {formatDateTime(i.resolvedAt, t.locale)}</span>}</p>}
                  {nfr && i.status !== "resolved" && (
                    <div className="mt-2 grid max-w-xl gap-2" data-issue-actions>
                      {i.status === "open" && <InlineAction action={handleIssueAction} fields={{ issueId: i.id, status: "in_progress", version: i.version }}>{t("issues.take_up")}</InlineAction>}
                      <SpecForm action={handleIssueAction} hidden={{ issueId: i.id, status: "resolved", version: i.version }} idPrefix={`issue-${i.id.slice(0, 8)}`} variant="garis" summary={t("issues.resolve")} submitLabel={t("issues.resolve")}
                        fields={[{ name: "resolution", label: t("issues.resolution"), kind: "textarea", required: true, minLength: 5, maxLength: 2000, hint: t("issues.resolution_hint") }]} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          <Pager page={issuePage.page} pageSize={issuePage.pageSize} total={issuePage.total} t={t} href={href("isu")} />
        </Card></div>
      </div>
    </div>
  );
}
