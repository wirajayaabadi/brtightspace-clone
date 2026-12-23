import Link from "next/link";
import { decideAttributionAction, handleIssueAction, openOutletAction, raiseIssueAction, recordObservationAction, recordStepAction } from "@/app/actions/monitoring";
import { Alert, Badge, Card, EmptyState, Facts, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { NoAccess } from "@/components/workspace/commercial";
import { InlineAction } from "@/components/workspace/forms";
import { ChannelBadge, IssueStateBadge, OutletStateBadge, SeverityBadge } from "@/components/workspace/monitoring";
import { SyntheticBadge } from "@/components/workspace/parts";
import { SpecForm } from "@/components/workspace/SpecForm";
import { ContractStateBadge } from "@/components/workspace/transactions";
import { readable } from "@/lib/access";
import { requestContext, requireRole } from "@/lib/auth";
import { cx } from "@/lib/gaya";
import { getT } from "@/lib/i18n";
import { attributionHistory, CHANNELS, getAttribution, getOutlet, ISSUE_KINDS, ISSUE_SEVERITIES, TURNOVER_PERIODS } from "@/modules/monitoring/index";
import { PAGE_ROLES } from "@/modules/platform/index";
import { formatCurrency, formatDate, formatDateTime } from "@/shared/i18n/index";

/**
 * One outlet (M6.1): its preparation, the day it opened, what was seen there since, the issues on
 * its contracts and, for NFR, how the opening is attributed (M6.4). Four facts stay apart: the
 * contract was signed, the contract is active, the outlet opened, the outlet was seen trading.
 * A turnover figure is optional, comes from the tenant only and is shown to NFR when the tenant shares it.
 */
export default async function OutletPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireRole([...PAGE_ROLES["/dashboard/outlets"]], "/dashboard/outlets");
  const t = await getT();
  const { id } = await params;
  const ctx = await requestContext();
  const o = await readable(async () => getOutlet(actor, id, ctx));
  if (!o) return <NoAccess t={t} back="/dashboard/outlets" backLabel={t("workspace.nav.outlets")} />;
  const nfr = o.side === "nfr";
  const opening = o.opening;
  const attribution = nfr && opening ? await readable(async () => getAttribution(actor, opening.id, ctx)) : null;
  const decisions = attribution && opening ? await attributionHistory(actor, opening.id, ctx) : [];
  const day = (d: string | null) => (d ? formatDate(d, t.locale) : "–");
  const latest = o.contracts[o.contracts.length - 1];
  const remaining = o.steps.filter((s) => !s.doneOn);
  const showTurnover = o.side !== "dealer";
  const yes = (v: boolean) => t.dynamic(v ? "common.yes" : "common.no");

  return (
    <div data-outlet-page={o.id} data-outlet-state={o.status} data-side={o.side} data-outlet-version={o.version}>
      <PageHeader title={o.name} description={t.dynamic(`outlets.detail_text_${o.side}`)}
        actions={<span className="flex flex-wrap items-center gap-2"><OutletStateBadge state={o.status} t={t} />{o.synthetic && <SyntheticBadge t={t} />}<Link href="/dashboard/outlets" className="text-sm font-semibold text-tautan hover:underline">{t("workspace.nav.outlets")}</Link></span>} />
      <div className="grid gap-6">
        {o.stale && <Alert tone="warning" title={t("outlets.stale")}>{t("outlets.stale_text")}</Alert>}

        <Card title={t("outlets.facts_title")}>
          <Facts items={[
            { label: t("contracts.tenant"), value: <>{o.tenantName}<span className="block text-xs text-abu">{o.brandName}</span></> },
            { label: t("contracts.station"), value: <>SPBU {o.stationNumber} • {o.stationName}</> },
            { label: t("outlets.contracts"), value: (
              <ul className="grid gap-1" data-outlet-contracts>
                {o.contracts.map((c) => (
                  <li key={c.id} data-outlet-contract={c.number}><Link href={`/dashboard/contracts/${c.id}`} className="font-semibold text-tautan hover:underline">{c.number}</Link> <ContractStateBadge state={c.status} t={t} />
                    <span className="block text-xs text-abu">{formatDate(c.from, t.locale)} – {formatDate(c.to, t.locale)}</span></li>
                ))}
              </ul>
            ) },
            { label: t("outlets.planned_open"), value: o.plannedOpenOn ? day(o.plannedOpenOn) : <span className="text-abu">{t("common.not_provided")}</span> },
            { label: t("outlets.col_opened"), value: o.openedOn ? <span data-opened-on={o.openedOn}>{day(o.openedOn)}</span> : <span className="text-abu" data-opened-on="">{t("outlets.not_opened")}</span> },
            ...(o.closedOn ? [{ label: t("outlets.closed"), value: day(o.closedOn) }] : []),
            { label: t("outlets.col_last_seen"), value: o.lastObservedOn ? <>{day(o.lastObservedOn)} • {t.dynamic(`outlets.state.${o.lastObservedStatus}`)}</> : <span className="text-abu">{t("outlets.never_observed")}</span> },
          ]} />
        </Card>

        <Card title={t("outlets.steps_title")} description={t("outlets.steps_text")}>
          <ol className="grid gap-2 text-sm sm:grid-cols-5" data-outlet-steps>
            {o.steps.map((s) => (
              <li key={s.step} data-step={s.step} data-step-done={s.doneOn !== null} className={cx("rounded-md border px-3 py-2", s.doneOn ? "border-hijau/40 bg-hijau/5" : "border-garis bg-[#f9fafc]")}>
                <span className="block font-semibold text-malam">{t.dynamic(`outlets.step.${s.step}`)}</span>
                <span className="block text-xs text-abu">{s.doneOn ? day(s.doneOn) : t("contracts.milestone_not_yet")}{s.recordedByName ? ` • ${s.recordedByName}` : ""}</span>
                {s.note && <span className="block text-xs">{s.note}</span>}
              </li>
            ))}
          </ol>
          {o.can.recordStep && remaining.length > 0 && (
            <div className="mt-4 max-w-xl" data-record-step>
              <SpecForm action={recordStepAction} hidden={{ outletId: o.id }} idPrefix="step" variant="garis" summary={t("outlets.record_step")} submitLabel={t("outlets.record_step")}
                fields={[
                  { name: "step", label: t("outlets.field_step"), kind: "select", required: true, value: remaining[0].step, options: remaining.map((s) => ({ value: s.step, label: t.dynamic(`outlets.step.${s.step}`) })) },
                  { name: "doneOn", label: t("outlets.field_done_on"), kind: "date", required: true, value: o.today },
                  { name: "note", label: t("pipeline.note"), kind: "textarea", maxLength: 500 },
                ]} />
            </div>
          )}
        </Card>

        <Card title={t("outlets.opening_title")} description={t("outlets.opening_text")}>
          {opening ? (
            <p className="text-sm" data-opening={opening.id} data-opening-day={opening.openedOn}>
              <strong>{day(opening.openedOn)}</strong> <span className="text-xs text-abu">• {opening.recordedByName ?? t.dynamic(`role.${opening.recordedRole}`, undefined, opening.recordedRole)} • {formatDateTime(opening.createdAt, t.locale)}</span>
              {opening.note && <span className="block text-xs">{opening.note}</span>}
            </p>
          ) : (
            <p className="text-sm text-abu" data-opening="">{t.dynamic(o.contractStatus === "active" ? "outlets.opening_none" : "outlets.opening_waits_contract")}</p>
          )}
          {o.can.recordOpening && (
            <div className="mt-4 max-w-xl" data-record-opening>
              <SpecForm action={openOutletAction} hidden={{ contractId: o.contractId, outletId: o.id }} idPrefix="outlet-opening" variant="garis" summary={t("contracts.record_opening")} submitLabel={t("contracts.record_opening")} intro={t("contracts.record_opening_intro")}
                fields={[{ name: "opened", label: t("contracts.field_opened_on"), kind: "date", required: true, value: o.today }, { name: "note", label: t("pipeline.note"), kind: "textarea", maxLength: 1000 }]} />
            </div>
          )}
        </Card>

        <Card title={t("outlets.observations_title", { count: o.observations.length })} description={t.dynamic(showTurnover ? "outlets.observations_text" : "outlets.observations_text_dealer")}>
          {o.observations.length === 0 ? <EmptyState icon="binoculars" title={t("outlets.no_observation")}>{t("outlets.no_observation_text")}</EmptyState> : (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse" data-observations>
                <thead><tr><th className={tableHead}>{t("outlets.col_observed")}</th><th className={tableHead}>{t("outlets.col_state")}</th><th className={tableHead}>{t("outlets.col_by")}</th>{showTurnover && <th className={tableHead}>{t("outlets.col_turnover")}</th>}</tr></thead>
                <tbody>
                  {o.observations.map((ob) => (
                    <tr key={ob.id} data-observation={ob.observedOn} data-observation-state={ob.status} data-observation-side={ob.side} data-turnover={ob.turnover.state}>
                      <td className={tableCell}>{day(ob.observedOn)}{ob.note && <span className="block text-xs">{ob.note}</span>}</td>
                      <td className={tableCell}><OutletStateBadge state={ob.status} t={t} /></td>
                      <td className={tableCell}>{t.dynamic(`contracts.side.${ob.side}`, undefined, ob.side)}<span className="block text-xs text-abu">{ob.recordedByName ?? t.dynamic(`role.${ob.recordedRole}`, undefined, ob.recordedRole)} • {formatDateTime(ob.recordedAt, t.locale)}</span></td>
                      {showTurnover && (
                        <td className={tableCell}>
                          {ob.turnover.state === "value" ? <><span className="tabular-nums">{formatCurrency(ob.turnover.amount, t.locale)}</span> <span className="text-xs text-abu">{t.dynamic(`outlets.turnover_period.${ob.turnover.period}`)}</span>
                            <span className="block text-xs text-abu">{t.dynamic(ob.turnover.shared ? "outlets.turnover_shared" : "outlets.turnover_private")}</span></>
                            : <span className="text-abu italic">{t.dynamic(ob.turnover.state === "given_not_shared" ? "outlets.turnover_not_shared" : "outlets.turnover_none")}</span>}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {o.can.observe && (
            <div className="mt-4 max-w-2xl" data-record-observation>
              <SpecForm action={recordObservationAction} hidden={{ outletId: o.id }} idPrefix="observation" columns={2} variant="garis" summary={t("outlets.record_observation")} submitLabel={t("outlets.record_observation")}
                intro={t.dynamic(o.can.stateTurnover ? "outlets.observation_intro_tenant" : "outlets.observation_intro")}
                fields={[
                  { name: "observed", label: t("outlets.field_observed"), kind: "date", required: true, value: o.today },
                  { name: "status", label: t("outlets.field_status"), kind: "select", required: true, value: o.status === "onboarding" ? "not_open" : o.status,
                    options: (o.status === "onboarding" ? ["not_open"] : ["operating", "paused", "closed"]).map((s) => ({ value: s, label: t.dynamic(`outlets.state.${s}`) })), hint: o.status === "onboarding" ? t("outlets.field_status_hint_onboarding") : t("outlets.field_status_hint") },
                  { name: "note", label: t("pipeline.note"), kind: "textarea", maxLength: 1000, wide: true },
                  ...(o.can.stateTurnover ? [
                    { name: "turnover", label: t("outlets.field_turnover"), kind: "number" as const, hint: t("outlets.field_turnover_hint") },
                    { name: "turnoverPeriod", label: t("outlets.field_turnover_period"), kind: "select" as const, placeholder: t("outlets.turnover_none"), options: TURNOVER_PERIODS.map((p) => ({ value: p, label: t.dynamic(`outlets.turnover_period.${p}`) })) },
                    { name: "shareTurnover", label: t("outlets.field_share_turnover"), kind: "check" as const, hint: t("outlets.field_share_turnover_hint"), wide: true },
                  ] : []),
                ]} />
            </div>
          )}
        </Card>

        <Card title={t("issues.title", { count: o.issues.filter((i) => i.status !== "resolved").length })} description={t.dynamic(nfr ? "issues.text_nfr" : "issues.text_party")}>
          {o.issues.length === 0 ? <p className="text-sm text-abu">{t("issues.empty")}</p> : (
            <ul className="grid gap-3" data-issue-list>
              {o.issues.map((i) => (
                <li key={i.id} className="rounded-md border border-garis px-3 py-2.5 text-sm" data-issue={i.id} data-issue-state={i.status} data-issue-kind={i.kind}>
                  <p className="flex flex-wrap items-center gap-2"><span className="font-semibold text-malam">{i.title}</span><IssueStateBadge state={i.status} t={t} /><SeverityBadge severity={i.severity} t={t} /><span className="text-xs text-abu">{t.dynamic(`issues.kind.${i.kind}`)}</span></p>
                  <p className="mt-1">{i.description}</p>
                  <p className="mt-1 text-xs text-abu">{i.contractNumber} • {t.dynamic(`contracts.side.${i.side}`, undefined, i.side)}{i.raisedByName ? ` • ${i.raisedByName}` : ""} • {formatDateTime(i.createdAt, t.locale)}</p>
                  {i.resolution && <p className="mt-1 text-xs" data-issue-resolution><span className="font-semibold">{t("issues.resolution")}:</span> {i.resolution}</p>}
                  {o.can.handleIssue && i.status !== "resolved" && (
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
          {o.can.raiseIssue && latest && (
            <div className="mt-4 max-w-2xl" data-raise-issue>
              <SpecForm action={raiseIssueAction} hidden={{ contractId: latest.id }} idPrefix="issue-new" columns={2} variant="garis" summary={t("issues.raise")} submitLabel={t("issues.raise")} intro={t("issues.raise_intro", { number: latest.number })}
                fields={[
                  { name: "kind", label: t("issues.field_kind"), kind: "select", required: true, value: "operations", options: ISSUE_KINDS.filter((k) => k !== "reconciliation").map((k) => ({ value: k, label: t.dynamic(`issues.kind.${k}`) })) },
                  { name: "severity", label: t("issues.field_severity"), kind: "select", required: true, value: "medium", options: ISSUE_SEVERITIES.map((k) => ({ value: k, label: t.dynamic(`issues.severity.${k}`) })) },
                  { name: "title", label: t("issues.field_title"), required: true, minLength: 5, maxLength: 160, wide: true },
                  { name: "description", label: t("issues.field_description"), kind: "textarea", required: true, minLength: 10, maxLength: 2000, wide: true },
                ]} />
            </div>
          )}
        </Card>

        {attribution && (
          <Card title={t("attribution.title")} description={t("attribution.text")} actions={attribution.current ? <ChannelBadge channel={attribution.current.channel} t={t} /> : <Badge tone="warning">{t("attribution.channel.unclassified")}</Badge>}>
            <div data-attribution data-attribution-current={attribution.current?.channel ?? ""} data-attribution-suggested={attribution.suggested} data-attribution-supported={attribution.supported.join(",")} data-attribution-version={attribution.version}>
              <Facts items={[
                { label: t("attribution.lead_source"), value: <span data-lead-source={attribution.evidence.leadSource}>{t.dynamic(`pipeline.source.${attribution.evidence.leadSource}`, undefined, attribution.evidence.leadSource)}</span> },
                { label: t("attribution.lead_recorded"), value: <>{day(attribution.evidence.leadRecordedOn)} • {t.dynamic(`role.${attribution.evidence.leadRecordedRole}`, undefined, attribution.evidence.leadRecordedRole)}</> },
                { label: t("attribution.from_recommendation"), value: <>{yes(attribution.evidence.fromRecommendation)}<span className="block text-xs text-abu">{t("attribution.from_recommendation_hint")}</span></> },
                { label: t("attribution.plan_before_lead"), value: yes(attribution.evidence.planBeforeLead) },
                { label: t("attribution.proposal"), value: attribution.evidence.proposalSentOn ? <>{day(attribution.evidence.proposalSentOn)} • {t.dynamic(attribution.evidence.proposalAccepted ? "attribution.proposal_accepted" : "attribution.proposal_not_accepted")}</> : t("attribution.proposal_none") },
                { label: t("attribution.bid_awarded"), value: yes(attribution.evidence.bidAwarded) },
                { label: t("attribution.signed"), value: day(attribution.evidence.signedOn) },
                { label: t("attribution.suggested"), value: <><ChannelBadge channel={attribution.suggested} t={t} /><span className="block text-xs text-abu">{t("attribution.suggested_hint")}</span></> },
              ]} />
              {Object.keys(attribution.missing).length > 0 && (
                <ul className="mt-3 grid gap-1 text-xs text-abu" data-attribution-missing>
                  {CHANNELS.filter((c) => attribution.missing[c]).map((c) => <li key={c} data-missing={`${c}:${attribution.missing[c]}`}><span className="font-semibold">{t.dynamic(`attribution.channel.${c}`)}:</span> {t.dynamic(`validation.attribution_${attribution.missing[c]}`)}</li>)}
                </ul>
              )}
              {attribution.current && <p className="mt-3 text-sm" data-attribution-reason><span className="font-semibold">{t("attribution.current_reason")}:</span> {attribution.current.reason}<span className="text-xs text-abu"> • {attribution.current.decidedBy ?? t("contracts.by_system")} • {formatDateTime(attribution.current.decidedAt, t.locale)}</span></p>}
              {decisions.length > 1 && (
                <ul className="mt-2 grid gap-1 text-xs text-abu" data-attribution-history>
                  {decisions.filter((d) => d.status === "superseded").map((d, i) => <li key={i}>{t("attribution.earlier")}: {t.dynamic(`attribution.channel.${d.channel}`)} • {d.reason} • {formatDateTime(d.decidedAt, t.locale)}</li>)}
                </ul>
              )}
              <div className="mt-4 max-w-2xl" data-decide-attribution>
                <SpecForm action={decideAttributionAction} hidden={{ openingId: attribution.openingId, version: attribution.version }} idPrefix="attribution" variant="garis" summary={t.dynamic(attribution.current ? "attribution.change" : "attribution.decide")} submitLabel={t("attribution.decide")} intro={t("attribution.decide_intro")}
                  fields={[
                    { name: "channel", label: t("attribution.field_channel"), kind: "select", required: true, value: attribution.current?.channel ?? attribution.suggested,
                      options: CHANNELS.map((c) => ({ value: c, label: `${t.dynamic(`attribution.channel.${c}`)}${attribution.supported.includes(c) ? "" : ` (${t("attribution.not_supported")})`}` })) },
                    { name: "reason", label: t("field.reason"), kind: "textarea", required: true, minLength: 5, maxLength: 1000, hint: t("attribution.reason_hint") },
                  ]} />
              </div>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
