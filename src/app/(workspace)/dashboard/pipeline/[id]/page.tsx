import Link from "next/link";
import { changeOpportunityOwner, decideOpportunityUnit, finishActivity, moveOpportunity, newActivity, saveNextAction } from "@/app/actions/pipeline";
import { Alert, Badge, Card, EmptyState, Facts, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { NoAccess } from "@/components/workspace/commercial";
import { InlineAction, ReasonAction } from "@/components/workspace/forms";
import { EligibilityBadge } from "@/components/workspace/intelligence";
import { SyntheticBadge } from "@/components/workspace/parts";
import { DealerStateBadge, OpportunityStateBadge, RentSum } from "@/components/workspace/pipeline";
import { SpecForm } from "@/components/workspace/SpecForm";
import { readable } from "@/lib/access";
import { requestContext, requireRole } from "@/lib/auth";
import { cx } from "@/lib/gaya";
import { getT } from "@/lib/i18n";
import { ACTIVITY_KINDS, CANCEL_REASONS, getOpportunity, listOwners, LOST_REASONS, SURVEY_FINDINGS, SURVEY_RATINGS, SURVEY_RESULTS } from "@/modules/pipeline/index";
import { PAGE_ROLES } from "@/modules/platform/index";
import { formatCurrency, formatDate, formatDateTime, formatNumber } from "@/shared/i18n/index";
import { OpportunityLinks } from "./links";
import { OpportunityTransactions } from "./transactions";

/**
 * One commercial opportunity (OPP-01 .. OPP-03): its units and the dealer's word on each, the
 * owner and next action, follow-up work and site surveys, the timeline, and the transitions a
 * person may record by hand. Each party reads the case in its own scope.
 */
export default async function OpportunityPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireRole([...PAGE_ROLES["/dashboard/pipeline"]], "/dashboard/pipeline");
  const t = await getT();
  const { id } = await params;
  const ctx = await requestContext();
  const view = await readable(async () => getOpportunity(actor, id, ctx));
  if (!view) return <NoAccess t={t} back="/dashboard/pipeline" backLabel={t("workspace.nav.pipeline")} />;
  const o = view.summary;
  const nfr = view.party === "nfr";
  const dealer = view.party === "dealer";
  const owners = view.can.manage ? await listOwners(actor, ctx) : [];
  const activeUnits = view.units.filter((u) => u.state === "active");
  const open = view.activities.filter((a) => a.status === "open");
  const reasonOptions = (codes: readonly string[]) => codes.map((c) => ({ value: c, label: t.dynamic(`pipeline.reason.${c}`) }));

  return (
    <div data-opportunity-page={o.id} data-state={o.state} data-party={view.party}>
      <PageHeader title={<>{o.brand.name} • {o.format.name}</>} description={t("pipeline.detail_text")}
        actions={<span className="flex flex-wrap items-center gap-2"><OpportunityStateBadge state={o.state} t={t} />{o.synthetic && <SyntheticBadge t={t} />}<Link href="/dashboard/pipeline" className="text-sm font-semibold text-tautan hover:underline">{t("workspace.nav.pipeline")}</Link></span>} />
      <div className="grid gap-6">
        {o.closedReasonCode && <Alert tone={o.state === "lost" ? "danger" : "neutral"} title={t.dynamic(`pipeline.state.${o.state}`)}><span data-closed-reason={o.closedReasonCode}>{t.dynamic(`pipeline.reason.${o.closedReasonCode}`)}</span></Alert>}
        {!o.closedReasonCode && nfr && view.proposalBlockers.length > 0 && (
          <Alert tone="warning" title={t("pipeline.blockers_title")}><ul className="list-disc pl-4" data-blockers={view.proposalBlockers.join(",")}>{view.proposalBlockers.map((b) => <li key={b}>{t.dynamic(`pipeline.blocker.${b}`)}</li>)}</ul></Alert>
        )}
        {view.tenantWithoutAccount && !o.closedReasonCode && <Alert tone="warning" title={t("pipeline.no_account_title")}><span data-tenant-no-account>{t("pipeline.no_account_text", { company: o.organization.name })}</span></Alert>}
        {!view.brief.current && !o.closedReasonCode && <Alert tone="warning">{t("pipeline.brief_changed")}</Alert>}

        <Card title={t("pipeline.summary_title")}>
          <Facts items={[
            ...(dealer ? [] : [{ label: t("pipeline.tenant"), value: o.organization.name }]),
            { label: t("pipeline.brief"), value: dealer ? `${o.brand.name} • ${o.format.name}` : <>{view.brief.title} <span className="text-abu">• {t("pipeline.brief_version", { version: view.brief.version })}</span></> },
            { label: t("pipeline.col_period"), value: <span data-period>{formatDate(o.from, t.locale)} – {formatDate(o.to, t.locale)} <span className="text-xs text-abu">({t("pipeline.end_hint")})</span></span> },
            { label: t("pipeline.owner"), value: <span data-owner>{o.owner.name}</span> },
            { label: t("pipeline.lead_source"), value: <>{t.dynamic(`pipeline.source.${o.leadSource}`)}{o.interest > 1 && <span className="text-abu" data-interest={o.interest}> • {t("pipeline.interest", { count: o.interest })}</span>}</> },
            { label: t("pipeline.next_action"), value: <span data-next-action>{o.nextAction}{o.nextActionDue && <> • <span className={cx(o.overdue && "font-semibold text-bahaya")}>{formatDate(o.nextActionDue, t.locale)}</span></>}</span> },
            { label: t("pipeline.col_rent"), value: <><RentSum sum={o.annualRent} t={t} /> <span className="text-xs text-abu">{t("pipeline.rent_note")}</span></> },
          ]} />
          {view.can.manage && (
            <div className="mt-4 grid gap-2 md:grid-cols-2" data-manage>
              <SpecForm action={saveNextAction} hidden={{ opportunityId: o.id }} idPrefix="next" summary={t("pipeline.next_change")} submitLabel={t("common.save")} variant="garis"
                fields={[{ name: "action", label: t("pipeline.next_action"), required: true, minLength: 3, maxLength: 300, value: o.nextAction }, { name: "due", label: t("pipeline.next_due"), kind: "date", value: o.nextActionDue ?? "" }]} />
              <SpecForm action={changeOpportunityOwner} hidden={{ opportunityId: o.id, version: o.version }} idPrefix="owner" summary={t("pipeline.owner_change")} submitLabel={t("common.save")} variant="garis"
                fields={[{ name: "owner", label: t("pipeline.owner"), kind: "select", required: true, value: o.owner.id, options: owners.map((x) => ({ value: x.id, label: `${x.name} • ${t.dynamic(`role.${x.role}`)}` })) },
                  { name: "reason", label: t("field.reason"), kind: "textarea", required: true, minLength: 5, maxLength: 500, hint: t("field.reason_hint") }]} />
            </div>
          )}
        </Card>

        <Card title={t("pipeline.units_title", { count: view.units.length })} description={t.dynamic(dealer ? "pipeline.units_text_dealer" : "pipeline.units_text")}>
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse" data-units>
              <thead><tr><th className={tableHead}>{t("pipeline.col_unit")}</th><th className={tableHead}>{t("pipeline.col_station")}</th>{!dealer && <th className={tableHead}>{t("pipeline.col_match")}</th>}<th className={tableHead}>{t("pipeline.col_rent")}</th><th className={tableHead}>{t("pipeline.col_dealer")}</th><th className={tableHead}></th></tr></thead>
              <tbody>
                {view.units.map((u) => (
                  <tr key={u.unitId} data-unit={u.code} data-unit-state={u.state} data-dealer-state={u.dealerState}>
                    <td className={tableCell}><span className={cx("font-semibold", u.state !== "active" && "text-abu line-through")}>{u.code}</span>{u.label && <span className="block text-xs text-abu">{u.label}</span>}
                      <span className="block text-xs text-abu">{u.sizeM2 === null ? t("common.unknown") : `${formatNumber(u.sizeM2, t.locale)} m²`}</span>
                      {u.changed.map((c) => <span key={c} className="block text-xs text-bahaya" data-changed={c}>{t.dynamic(`pipeline.changed.${c}`)}</span>)}</td>
                    <td className={tableCell}>SPBU {u.station.number}<span className="block text-xs text-abu">{u.station.name}{u.station.city ? ` • ${u.station.city}` : ""}</span></td>
                    {!dealer && <td className={tableCell}>{u.eligibility ? <EligibilityBadge eligibility={u.eligibility} t={t} /> : <span className="text-abu italic">{t("common.unknown")}</span>} {u.score !== null && <span className="tabular-nums">{formatNumber(u.score, t.locale, 2)}</span>}</td>}
                    <td className={tableCell}>{u.annualRent === null ? <span className="text-abu italic">{t("pipeline.rent_unknown")}</span> : <>{formatCurrency(u.annualRent, t.locale)}<span className="block text-xs text-abu">{t(u.rentFinal ? "pipeline.rent_final" : "pipeline.rent_indicative")}</span></>}</td>
                    <td className={tableCell}>{u.state === "rejected" ? <Badge tone="danger">{t("pipeline.unit_state.rejected")}</Badge> : <DealerStateBadge state={u.dealerState} t={t} />}
                      {u.dealerReason && <span className="mt-1 block text-xs" data-dealer-reason>{u.dealerReason}</span>}
                      {u.dealerAt && <span className="block text-xs text-abu">{formatDateTime(u.dealerAt, t.locale)}</span>}</td>
                    <td className={tableCell}>{u.mayDecide && (
                      <span className="flex flex-col items-start gap-1" data-decide={u.code}>
                        <InlineAction action={decideOpportunityUnit} fields={{ opportunityId: o.id, unitId: u.unitId, decision: "confirm" }} variant="utama">{t("pipeline.unit_confirm")}</InlineAction>
                        <ReasonAction action={decideOpportunityUnit} fields={{ opportunityId: o.id, unitId: u.unitId, decision: "decline" }} idPrefix={`decline-${u.unitId}`} summary={t("pipeline.unit_decline")} submitLabel={t("pipeline.unit_decline")} reasonHint={t("pipeline.unit_decline_hint")} />
                      </span>
                    )}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <OpportunityTransactions actor={actor} view={view} t={t} ctx={ctx} />
        <OpportunityLinks actor={actor} view={view} t={t} ctx={ctx} />

        {!dealer && (
          <Card title={t("pipeline.activities_title", { count: view.activities.length })} description={t.dynamic(nfr ? "pipeline.activities_text" : "pipeline.activities_text_tenant")}>
            {view.activities.length === 0 ? <EmptyState icon="list-check" title={t("pipeline.activities_empty")} /> : (
              <ul className="grid gap-3" data-activities>
                {view.activities.map((a) => (
                  <li key={a.id} className="rounded-md border border-garis p-3" data-activity={a.title} data-activity-kind={a.kind} data-activity-status={a.status}>
                    <p className="flex flex-wrap items-center gap-2 text-sm"><span className="font-semibold">{a.title}</span><Badge tone="neutral">{t.dynamic(`pipeline.activity.${a.kind}`)}</Badge>
                      <Badge tone={a.status === "done" ? "success" : a.status === "cancelled" ? "neutral" : a.overdue ? "danger" : "info"}>{t.dynamic(`pipeline.activity_status.${a.status}`)}</Badge>
                      {a.internal && <Badge tone="neutral" icon="lock">{t("pipeline.internal")}</Badge>}{a.unitCode && <span className="text-xs text-abu">{a.unitCode}</span>}</p>
                    <p className="mt-1 text-xs text-abu">{a.assignee?.name ?? a.createdBy}{a.dueOn && <> • {t("pipeline.due", { date: formatDate(a.dueOn, t.locale) })}</>}</p>
                    {a.detail && <p className="mt-1 text-sm">{a.detail}</p>}
                    {a.outcome && <p className="mt-1 text-sm" data-outcome>{t("pipeline.outcome")}: {a.outcome}</p>}
                    {a.surveyResult && (
                      <p className="mt-1 text-sm" data-survey={a.surveyResult}>{t("pipeline.survey_result")}: <strong>{t.dynamic(`pipeline.survey.${a.surveyResult}`)}</strong>
                        {SURVEY_FINDINGS.map((f) => <span key={f} className="ml-2 text-xs text-abu">{t.dynamic(`pipeline.finding.${f}`)}: {a.surveyFindings?.[f] ? t.dynamic(`pipeline.rating.${String(a.surveyFindings[f])}`) : t("pipeline.not_observed")}</span>)}
                        {typeof a.surveyFindings?.measuredSizeM2 === "number" && <span className="ml-2 text-xs text-abu">{t("pipeline.measured")}: {formatNumber(a.surveyFindings.measuredSizeM2, t.locale)} m²</span>}</p>
                    )}
                    {view.can.manage && a.status === "open" && (
                      <div className="mt-2">
                        <SpecForm action={finishActivity} hidden={{ activityId: a.id, version: a.version }} idPrefix={`done-${a.id}`} summary={t(a.kind === "site_survey" ? "pipeline.survey_record" : "pipeline.activity_close")} submitLabel={t("common.save")} columns={2} variant="garis"
                          fields={[
                            { name: "outcome", label: t("pipeline.outcome"), kind: "textarea", required: true, minLength: 3, maxLength: 2000, wide: true },
                            ...(a.kind === "site_survey" ? [
                              { name: "surveyResult", label: t("pipeline.survey_result"), kind: "select" as const, required: true, options: SURVEY_RESULTS.map((r) => ({ value: r, label: t.dynamic(`pipeline.survey.${r}`) })), hint: t("pipeline.survey_hint"), wide: true },
                              ...SURVEY_FINDINGS.map((f) => ({ name: f, label: t.dynamic(`pipeline.finding.${f}`), kind: "select" as const, placeholder: t("pipeline.not_observed"), options: SURVEY_RATINGS.map((r) => ({ value: r, label: t.dynamic(`pipeline.rating.${r}`) })) })),
                              { name: "measuredSizeM2", label: t("pipeline.measured"), kind: "number" as const, hint: t("pipeline.measured_hint") },
                            ] : []),
                          ]} />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {view.can.manage && (
              <div className="mt-4 max-w-3xl" data-add-activity>
                <SpecForm action={newActivity} hidden={{ opportunityId: o.id }} idPrefix="activity" summary={t("pipeline.activity_add")} submitLabel={t("pipeline.activity_add")} columns={2} variant="garis" intro={t("pipeline.activity_add_text", { open: open.length })}
                  fields={[
                    { name: "kind", label: t("pipeline.activity_kind"), kind: "select", required: true, options: ACTIVITY_KINDS.map((k) => ({ value: k, label: t.dynamic(`pipeline.activity.${k}`) })) },
                    { name: "title", label: t("pipeline.activity_title"), required: true, minLength: 3, maxLength: 200 },
                    { name: "unit", label: t("pipeline.activity_unit"), kind: "select", hint: t("pipeline.activity_unit_hint"), placeholder: t("pipeline.activity_unit_none"), options: activeUnits.map((u) => ({ value: u.unitId, label: `${u.code} • SPBU ${u.station.number}` })) },
                    { name: "dueOn", label: t("pipeline.next_due"), kind: "date" },
                    { name: "assignee", label: t("pipeline.assignee"), kind: "select", value: actor.accountId, options: owners.map((x) => ({ value: x.id, label: x.name })) },
                    { name: "shared", label: t("pipeline.shared"), kind: "check", hint: t("pipeline.shared_hint") },
                    { name: "detail", label: t("pipeline.activity_detail"), kind: "textarea", maxLength: 2000, wide: true },
                  ]} />
              </div>
            )}
          </Card>
        )}

        <Card title={t("pipeline.timeline_title")} description={t.dynamic(nfr ? "pipeline.timeline_text" : "pipeline.timeline_text_party")}>
          <ol className="grid gap-2" data-timeline>
            {view.timeline.map((e) => (
              <li key={e.id} className="border-l-2 border-garis pl-3 text-sm" data-event={e.kind} data-event-to={e.to ?? ""}>
                <span className="font-semibold">{t.dynamic(`pipeline.event.${e.kind}`)}</span>{e.to && <> → <OpportunityStateBadge state={e.to} t={t} /></>}{e.unitCode && <span className="text-abu"> • {e.unitCode}</span>}
                {e.internal && <> <Badge tone="neutral" icon="lock">{t("pipeline.internal")}</Badge></>}
                {e.payload.recordedByNfr === true && <> <Badge tone="warning">{t("proposals.recorded_by_nfr")}</Badge></>}
                {e.reasonCode && <span className="block text-xs">{t.dynamic(`pipeline.reason.${e.reasonCode}`, undefined, e.reasonCode)}</span>}
                {e.reason && <span className="block text-sm" data-event-reason>{e.reason}</span>}
                <span className="block text-xs text-abu">{e.actorName ?? (e.actorRole ? t.dynamic(`pipeline.side.${e.actorRole}`) : t("pipeline.side.system"))} • {formatDateTime(e.at, t.locale)}</span>
              </li>
            ))}
          </ol>
        </Card>

        {(view.can.advance || view.can.close) && (
          <Card title={t("pipeline.transitions_title")} description={t("pipeline.transitions_text")}>
            <div className="grid gap-3" data-transitions>
              {view.can.advance && (
                <SpecForm action={moveOpportunity} hidden={{ opportunityId: o.id, target: "negotiating", version: o.version }} idPrefix="negotiate" summary={t("pipeline.to_negotiating")} submitLabel={t("pipeline.to_negotiating")}
                  intro={t("pipeline.to_negotiating_text")} fields={[{ name: "reason", label: t("pipeline.note"), kind: "textarea", required: true, minLength: 5, maxLength: 1000 }]} />
              )}
              {view.can.close && (
                <SpecForm action={moveOpportunity} hidden={{ opportunityId: o.id, target: "lost", version: o.version, ...(nfr ? {} : { reasonCode: "tenant_declined" }) }} idPrefix="lost" summary={t.dynamic(nfr ? "pipeline.to_lost" : "pipeline.to_lost_tenant")} submitLabel={t.dynamic(nfr ? "pipeline.to_lost" : "pipeline.to_lost_tenant")} variant="merah"
                  intro={t("pipeline.to_lost_text")}
                  fields={[...(nfr ? [{ name: "reasonCode", label: t("pipeline.reason_code"), kind: "select" as const, required: true, options: reasonOptions(LOST_REASONS) }] : []),
                    { name: "reason", label: t("field.reason"), kind: "textarea", required: true, minLength: 5, maxLength: 1000, hint: t("field.reason_hint") }]} />
              )}
              {view.can.cancel && (
                <SpecForm action={moveOpportunity} hidden={{ opportunityId: o.id, target: "cancelled", version: o.version }} idPrefix="cancel" summary={t("pipeline.to_cancelled")} submitLabel={t("pipeline.to_cancelled")} variant="merah"
                  intro={t("pipeline.to_cancelled_text")}
                  fields={[{ name: "reasonCode", label: t("pipeline.reason_code"), kind: "select", required: true, options: reasonOptions(CANCEL_REASONS) },
                    { name: "reason", label: t("field.reason"), kind: "textarea", required: true, minLength: 5, maxLength: 1000, hint: t("field.reason_hint") }]} />
              )}
              <p className="text-xs text-abu">{t("pipeline.transitions_later")}</p>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
