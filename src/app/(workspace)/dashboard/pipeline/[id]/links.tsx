import Link from "next/link";
import { startThread } from "@/app/actions/inbox";
import { assessOpportunityAction, newProposal } from "@/app/actions/proposals";
import { Badge, Card, EmptyState, tableCell, tableHead } from "@/components/ui/basics";
import { InlineAction } from "@/components/workspace/forms";
import { ProposalStateBadge, RentSum, SimulationBadge, ViabilityBadge } from "@/components/workspace/pipeline";
import { SpecForm } from "@/components/workspace/SpecForm";
import { readable } from "@/lib/access";
import { DEMO_OPPORTUNITY_CRITERIA, isOpen, listEligibleParticipants, listProposals, listSharedWithMe, listSimulations, listThreads, opportunityAssessments, opportunityEconomics, type OpportunityView } from "@/modules/pipeline/index";
import type { RequestContext, SessionActor } from "@/modules/platform/index";
import { formatCurrency, formatDateTime, formatNumber } from "@/shared/i18n/index";
import type { Translate } from "@/shared/i18n/translate";

/**
 * What hangs on an opportunity besides its own facts: proposals, feasibility results, conversations
 * and NFR's assessments. Each block is read through its own use case, so each party sees its own part:
 * a dealer the conversations it is in, a tenant its simulations, NFR only what a tenant shared.
 */
export async function OpportunityLinks({ actor, view, t, ctx }: { actor: SessionActor; view: OpportunityView; t: Translate; ctx: RequestContext }) {
  const o = view.summary;
  const nfr = view.party === "nfr";
  const tenant = view.party === "tenant_pic" || view.party === "tenant_member";
  const open = isOpen(o.state);
  const proposals = nfr || tenant ? (await readable(async () => listProposals(actor, { opportunityId: o.id }, ctx))) ?? [] : [];
  const simulations = tenant ? (await readable(async () => listSimulations(actor, { opportunityId: o.id }, ctx))) ?? [] : [];
  const shared = nfr ? (await readable(async () => listSharedWithMe(actor, { opportunityId: o.id }, ctx))) ?? [] : [];
  const threads = (await readable(async () => listThreads(actor, { opportunityId: o.id }, ctx))) ?? [];
  const people = open ? (await readable(async () => listEligibleParticipants(actor, o.id, ctx))) ?? [] : [];
  const economics = nfr ? await readable(async () => opportunityEconomics(actor, o.id, undefined, ctx)) : null;
  const assessments = nfr ? (await readable(async () => opportunityAssessments(actor, o.id, ctx))) ?? [] : [];
  const money = (v: number | null) => (v === null ? <span className="text-abu italic">{t("common.unknown")}</span> : <span className="tabular-nums">{formatCurrency(v, t.locale)}</span>);

  return (
    <>
      {(nfr || tenant) && (
        <Card title={t("pipeline.proposals_title", { count: proposals.length })} description={t.dynamic(nfr ? "pipeline.proposals_text_nfr" : "pipeline.proposals_text_tenant")}>
          {proposals.length === 0 ? <EmptyState icon="file-earmark-richtext" title={t("pipeline.proposals_empty")} /> : (
            <ul className="grid gap-2 text-sm" data-opportunity-proposals>
              {proposals.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-2" data-proposal-link={p.version} data-proposal-state={p.status}>
                  <Link href={`/dashboard/proposals/${p.id}`} className="font-semibold text-tautan hover:underline">{p.title}</Link><span className="text-xs text-abu">{t("proposals.version", { version: p.version })}</span><ProposalStateBadge state={p.status} t={t} />
                  {p.needsReview && <Badge tone="warning">{t("proposals.needs_review")}</Badge>}{p.sentAt && <span className="text-xs text-abu">{formatDateTime(p.sentAt, t.locale)}</span>}
                </li>
              ))}
            </ul>
          )}
          {nfr && open && !proposals.some((p) => p.status === "draft") && (
            <div className="mt-3" data-create-proposal><InlineAction action={newProposal} fields={{ opportunities: o.id, recipient: o.organization.id }} variant="utama">{t("pipeline.proposal_create")}</InlineAction></div>
          )}
        </Card>
      )}

      {tenant && (
        <Card title={<span className="flex items-center gap-2">{t("pipeline.finance_title")} <SimulationBadge t={t} /></span>} description={t("pipeline.finance_text_tenant")}>
          {simulations.length === 0 ? <EmptyState icon="calculator" title={t("pipeline.finance_empty")} /> : (
            <ul className="grid gap-2 text-sm" data-opportunity-simulations>
              {simulations.map((s) => <li key={s.id} className="flex flex-wrap items-center gap-2"><Link href={`/dashboard/finance/${s.id}`} className="font-semibold text-tautan hover:underline">{s.name}</Link><ViabilityBadge status={s.complete ? s.viability : null} t={t} />{s.openGrants > 0 && <span className="text-xs text-abu">{t("finance.shared_count", { count: s.openGrants })}</span>}</li>)}
            </ul>
          )}
          <p className="mt-3"><Link href={`/dashboard/finance?brief=${o.briefId}&opportunity=${o.id}`} className="text-sm font-semibold text-tautan hover:underline" data-new-simulation>{t("pipeline.finance_new")}</Link></p>
        </Card>
      )}
      {nfr && (
        <Card title={<span className="flex items-center gap-2">{t("pipeline.finance_title")} <SimulationBadge t={t} /></span>} description={t("pipeline.finance_text_nfr")}>
          {shared.length === 0 ? <EmptyState icon="shield-lock" title={t("pipeline.finance_none_shared")} /> : (
            <ul className="grid gap-2 text-sm" data-opportunity-shared>
              {shared.map((s) => <li key={s.simulationId}><Link href={`/dashboard/finance/${s.simulationId}`} className="font-semibold text-tautan hover:underline">{s.simulationName}</Link> <span className="text-xs text-abu">{s.metricKeys.map((k) => t.dynamic(`finance.metric.${k}`)).join(", ")}</span></li>)}
            </ul>
          )}
        </Card>
      )}

      <Card title={t("pipeline.threads_title", { count: threads.length })} description={t("pipeline.threads_text")}>
        {threads.length === 0 ? <EmptyState icon="chat-dots" title={t("pipeline.threads_empty")} /> : (
          <ul className="grid gap-2 text-sm" data-opportunity-threads>
            {threads.map((x) => <li key={x.id} className="flex flex-wrap items-center gap-2"><Link href={`/dashboard/inbox/${x.id}`} className="font-semibold text-tautan hover:underline">{x.subject}</Link>{x.unread > 0 && <Badge tone="info">{t("inbox.unread", { count: x.unread })}</Badge>}{x.closed && <Badge tone="neutral">{t("inbox.closed")}</Badge>}<span className="text-xs text-abu">{t("inbox.participants", { count: x.participants })}</span></li>)}
          </ul>
        )}
        {open && people.length > 0 && (
          <div className="mt-3 max-w-2xl" data-open-thread>
            <SpecForm action={startThread} hidden={{ opportunityId: o.id }} idPrefix="thread" summary={t("pipeline.thread_open")} submitLabel={t("pipeline.thread_open")} variant="garis" intro={t("inbox.not_approval")}
              fields={[
                { name: "participants", label: t("inbox.participants_label"), kind: "checks", required: true, hint: t("inbox.invite_hint"), options: people.map((x) => ({ value: x.id, label: `${x.name} • ${t.dynamic(`inbox.party.${x.party}`)}${x.organizationName ? ` • ${x.organizationName}` : ""}` })) },
                { name: "subject", label: t("inbox.subject"), maxLength: 160 },
                { name: "body", label: t("inbox.message"), kind: "textarea", maxLength: 4000 },
              ]} />
          </div>
        )}
      </Card>

      {nfr && economics && (
        <Card title={<span className="flex items-center gap-2">{t("pipeline.assess_title")} <Badge tone="neutral" icon="lock">{t("pipeline.internal")}</Badge> <SimulationBadge t={t} /></span>} description={t("pipeline.assess_text")}>
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse" data-economics data-fee-scenario={economics.feeScenario.key}>
              <thead><tr><th className={tableHead}>{t("pipeline.col_unit")}</th><th className={tableHead}>{t("pipeline.econ_rent_year")}</th><th className={tableHead}>{t("pipeline.econ_dealer", { years: formatNumber(economics.period.years, t.locale, 2) })}</th><th className={tableHead}>{t("pipeline.econ_group")}</th></tr></thead>
              <tbody>
                {economics.units.filter((u) => u.state === "active").map((u) => (
                  <tr key={u.unitId} data-econ-unit={u.unitCode}><td className={tableCell}><span className="font-semibold">{u.unitCode}</span><span className="block text-xs text-abu">SPBU {u.stationNumber}</span></td>
                    <td className={tableCell}>{money(u.annualRent)}{u.annualRent !== null && <span className="block text-xs text-abu">{t(u.rentKind === "final" ? "pipeline.rent_final" : "pipeline.rent_indicative")}</span>}</td>
                    <td className={tableCell} data-dealer-line>{money(u.dealerRentalIncome)}</td><td className={tableCell} data-group-line>{money(u.pertaminaContribution)}</td></tr>
                ))}
                <tr data-econ-total><td className={tableCell}><strong>{t("pipeline.econ_total")}</strong></td><td className={tableCell}></td><td className={tableCell}><RentSum sum={economics.dealerRentalIncome} t={t} /></td><td className={tableCell}><RentSum sum={economics.pertaminaContribution} t={t} /></td></tr>
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-abu">{t("pipeline.econ_note", { scenario: economics.feeScenario.label })}</p>

          <h3 className="mt-5 text-sm font-semibold text-malam">{t("pipeline.assess_history", { count: assessments.length })}</h3>
          {assessments.length === 0 ? <p className="mt-1 text-sm text-abu">{t("pipeline.assess_empty")}</p> : (
            <ul className="mt-2 grid gap-2 text-sm" data-assessments>
              {assessments.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-2" data-assessment={a.quadrant} data-rubric-version={a.rubricVersion}>
                  <Link href={`/dashboard/portfolio/${a.id}`} className="font-semibold text-tautan hover:underline">{formatDateTime(a.createdAt, t.locale)}</Link>
                  <Badge tone="info">{t.dynamic(`portfolio.quadrant.${a.quadrant}`)}</Badge><Badge tone="neutral">{t.dynamic(`portfolio.stage.${a.stage}`)}</Badge>
                  <span className="text-xs text-abu">X {a.x === null ? "–" : formatNumber(a.x, t.locale, 2)} • Y {a.y === null ? "–" : formatNumber(a.y, t.locale, 2)} • {t("pipeline.assess_rubric", { version: a.rubricVersion })} • {a.createdByName ?? ""}</span>
                  {a.note && <span className="block w-full text-xs">{a.note}</span>}
                </li>
              ))}
            </ul>
          )}
          {open && (
            <div className="mt-4 max-w-3xl" data-assess-form>
              <SpecForm action={assessOpportunityAction} hidden={{ opportunityId: o.id }} idPrefix="assess" summary={t("pipeline.assess_new")} submitLabel={t("pipeline.assess_new")} columns={2} variant="garis" intro={t("pipeline.assess_intro")}
                fields={[...DEMO_OPPORTUNITY_CRITERIA.map((c) => ({ name: `${c.axis}.${c.key}`, label: `${c.axis.toUpperCase()} • ${t.dynamic(`pipeline.criterion.${c.key}`)}${c.mandatory ? " *" : ""}`, kind: "number" as const, hint: t("pipeline.assess_value_hint") })),
                  { name: "note", label: t("pipeline.note"), kind: "textarea" as const, maxLength: 1000, wide: true }]} />
            </div>
          )}
        </Card>
      )}
    </>
  );
}
