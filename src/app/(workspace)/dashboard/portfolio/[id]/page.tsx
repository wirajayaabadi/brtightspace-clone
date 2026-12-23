import Link from "next/link";
import { confirmAssessment, newAssessmentScenario, saveFactors } from "@/app/actions/intelligence";
import { Alert, Badge, Card, Facts, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { Missing, NoAccess } from "@/components/workspace/commercial";
import { ReasonAction } from "@/components/workspace/forms";
import { PolicyLabel, ReasonList } from "@/components/workspace/intelligence";
import { factorFields, PartialAmount, PortfolioQuadrant, QuadrantChart, StageBadge } from "@/components/workspace/portfolio";
import { SpecForm } from "@/components/workspace/SpecForm";
import { readable } from "@/lib/access";
import { requestContext, requireRole } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { activeParameter } from "@/modules/intelligence/index";
import { PAGE_ROLES } from "@/modules/platform/index";
import { getAssessment } from "@/modules/strategy/index";
import { formatCurrency, formatDate, formatNumber } from "@/shared/i18n/index";

type Sum = { known: number; unknown: number };
type ScenarioOutput = { feeScenario?: { key: string; label: string; basis: string; amount: number; parameters: string; parametersLabel: string }; years?: number; counted?: number; excluded?: { id: string; because: string }[]; pertaminaContribution?: Sum; dealerRentalIncome?: Sum };

/**
 * One Portfolio Optimization assessment (OPT-01, OPT-04, OPT-06, OPT-07): both axis scores with
 * every factor's weight and contribution, the quadrant and why, how the quadrant reacts when one
 * weight changes, and economic scenarios. A scenario is always a simulation and never the basis
 * of a Validated stage; Pertamina's contribution and the dealer's rental income are separate lines.
 */
export default async function AssessmentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requireRole([...PAGE_ROLES["/dashboard/portfolio"]], `/dashboard/portfolio/${id}`);
  const t = await getT();
  const view = await readable(async () => getAssessment(actor, id, await requestContext()));
  if (!view) return <NoAccess t={t} back="/dashboard/portfolio" backLabel={t("portfolio.back")} />;
  const fees = await activeParameter("fee_scenarios");
  const axis = (a: "x" | "y") => view.factors.filter((f) => f.axis === a);
  const score = (s: { score: number | null; low: number; high: number }) => (s.score !== null ? formatNumber(s.score, t.locale, 2) : t("portfolio.score_range", { low: formatNumber(s.low, t.locale, 2), high: formatNumber(s.high, t.locale, 2) }));
  const criteria = { x: axis("x").map((f) => ({ key: f.criterion, label: f.label, mandatory: f.mandatory })), y: axis("y").map((f) => ({ key: f.criterion, label: f.label, mandatory: f.mandatory })) };
  const labelOf = (a: "x" | "y", index: number) => axis(a)[index]?.label ?? String(index + 1);

  return (
    <div data-assessment={view.id} data-stage={view.stage} data-quadrant={view.quadrant} data-x={view.x.score === null ? "" : view.x.score.toFixed(2)} data-y={view.y.score === null ? "" : view.y.score.toFixed(2)} data-shifts={view.shifts}>
      <PageHeader title={<>{view.target.brandName} <StageBadge stage={view.stage} t={t} /></>}
        description={t("portfolio.detail_intro", { company: view.target.organizationName, level: t.dynamic(`portfolio.level.${view.level}`), months: view.horizonMonths })}
        actions={<Link href="/dashboard/portfolio" className="text-sm font-semibold text-tautan hover:underline">{t("portfolio.back")}</Link>} />
      <div className="grid gap-6">
        <Card title={t("portfolio.result_title")} description={t("portfolio.result_text")}
          actions={<span className="flex items-center gap-2 text-sm text-abu">{t("portfolio.rubric_line", { version: view.rubric.versionNo })} <PolicyLabel label={view.rubric.label} t={t} /></span>}>
          <div className="grid gap-6 lg:grid-cols-[minmax(0,460px)_1fr]">
            <QuadrantChart points={[{ n: 1, label: view.target.brandName, x: view.quadrant === "withheld" ? null : view.x.score, y: view.quadrant === "withheld" ? null : view.y.score, validated: view.stage === "validated" }]} threshold={view.rubric.threshold} t={t} />
            <div>
              <Facts items={[
                { label: t("portfolio.axis.x"), value: <span className="text-lg font-bold tabular-nums" data-score-x>{score(view.x)}</span> },
                { label: t("portfolio.axis.y"), value: <span className="text-lg font-bold tabular-nums" data-score-y>{score(view.y)}</span> },
                { label: t("portfolio.threshold"), value: `≥ ${formatNumber(view.rubric.threshold, t.locale, 2)}` },
                { label: t("portfolio.col_quadrant"), value: <PortfolioQuadrant quadrant={view.quadrant} t={t} /> },
                { label: t("portfolio.recommendation"), value: t.dynamic(`portfolio.recommend.${view.quadrant}`) },
                { label: t("portfolio.consistency"), value: `CR X ${view.rubric.crX === null ? "–" : formatNumber(view.rubric.crX, t.locale, 4)} • CR Y ${view.rubric.crY === null ? "–" : formatNumber(view.rubric.crY, t.locale, 4)}` },
              ]} />
              {view.reasons.length > 0 && <div className="mt-3"><Alert tone="warning" title={t("portfolio.withheld_title")}><ReasonList codes={view.reasons} t={t} family="portfolio.reason." /></Alert></div>}
              {view.note && <p className="mt-3 text-sm"><span className="font-semibold">{t("portfolio.note")}:</span> {view.note}</p>}
              <p className="mt-3 text-xs text-abu">{t("portfolio.created_line", { name: view.createdBy.name ?? "–", date: formatDate(view.createdAt, t.locale) })}{view.validatedAt ? ` • ${t("portfolio.validated_line", { name: view.validatedBy ?? "–", date: formatDate(view.validatedAt, t.locale) })}` : ""}</p>
            </div>
          </div>
        </Card>

        <Card title={t("portfolio.factors_title")} description={t("portfolio.factors_text")}>
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse" data-factors>
              <thead><tr><th className={tableHead}>{t("portfolio.axis_col")}</th><th className={tableHead}>{t("portfolio.criterion")}</th><th className={tableHead}>{t("matching.weight")}</th><th className={tableHead}>{t("matching.value")}</th><th className={tableHead}>{t("matching.contribution")}</th><th className={tableHead}>{t("portfolio.value_kind")}</th><th className={tableHead}>{t("portfolio.evidence")}</th></tr></thead>
              <tbody>
                {view.factors.map((f) => (
                  <tr key={`${f.axis}.${f.criterion}`} data-factor={`${f.axis}.${f.criterion}`} data-weight={f.weight.toFixed(6)} data-value={f.value ?? ""} data-contribution={f.contribution === null ? "" : f.contribution.toFixed(4)}>
                    <td className={tableCell}>{t.dynamic(`portfolio.axis_short.${f.axis}`)}</td>
                    <td className={tableCell}>{f.label}{f.mandatory && <> <Badge tone="danger">{t("briefs.kind.mandatory")}</Badge></>}</td>
                    <td className={tableCell}>{formatNumber(f.weight * 100, t.locale, 2)}%</td>
                    <td className={tableCell}>{f.value === null ? <Missing t={t} /> : formatNumber(f.value, t.locale, 2)}</td>
                    <td className={tableCell}>{f.contribution === null ? <Missing t={t} /> : formatNumber(f.contribution, t.locale, 2)}</td>
                    <td className={tableCell}><Badge tone={f.valueKind === "simulated" || f.valueKind === "estimated" ? "warning" : "info"}>{t.dynamic(`portfolio.value_kind.${f.valueKind}`)}</Badge></td>
                    <td className={tableCell}>{f.evidence ?? <span className="text-abu">{t("portfolio.evidence_none")}</span>}{f.evidenceReviewed && <> <Badge tone="success">{t("portfolio.evidence_reviewed")}</Badge></>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {view.can.edit && view.level === "partner" && (
            <div className="mt-3 max-w-4xl">
              <SpecForm action={saveFactors} hidden={{ assessmentId: view.id, version: view.version }} idPrefix="factors" summary={t("portfolio.edit_factors")} submitLabel={t("common.save")} columns={2} intro={t.dynamic(view.stage === "validated" ? "portfolio.edit_text_validated" : "portfolio.edit_text")}
                fields={factorFields(criteria, t, (a, key) => view.factors.find((f) => f.axis === a && f.criterion === key))} />
            </div>
          )}
        </Card>

        <Card title={t("portfolio.sensitivity_title")} description={t("portfolio.sensitivity_text", { change: formatNumber(view.rubric.sensitivityChange * 100, t.locale, 0) })}>
          {view.shifts > 0 ? <div className="mb-3"><Alert tone="warning" title={t("portfolio.sensitive_title")}>{t("portfolio.sensitive_text", { count: view.shifts })}</Alert></div> : <p className="mb-3 text-sm">{t("portfolio.stable")}</p>}
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse" data-sensitivity>
              <thead><tr><th className={tableHead}>{t("portfolio.axis_col")}</th><th className={tableHead}>{t("portfolio.criterion")}</th><th className={tableHead}>{t("portfolio.change")}</th><th className={tableHead}>{t("portfolio.score_after")}</th><th className={tableHead}>{t("portfolio.col_quadrant")}</th></tr></thead>
              <tbody>
                {view.sensitivity.map((s, i) => (
                  <tr key={i} data-sensitivity-row={`${s.axis}.${s.criterion}.${s.relativeChange > 0 ? "up" : "down"}`} data-score={s.score === null ? "" : s.score.toFixed(2)} data-shifted={s.shifted}>
                    <td className={tableCell}>{t.dynamic(`portfolio.axis_short.${s.axis}`)}</td><td className={tableCell}>{labelOf(s.axis, s.criterion)}</td>
                    <td className={tableCell}>{s.relativeChange > 0 ? "+" : "−"}{formatNumber(Math.abs(s.relativeChange) * 100, t.locale, 0)}%</td>
                    <td className={tableCell}>{s.score === null ? <Missing t={t} /> : formatNumber(s.score, t.locale, 2)}</td>
                    <td className={tableCell}><PortfolioQuadrant quadrant={s.quadrant} t={t} />{s.shifted && <> <Badge tone="warning">{t("portfolio.shifted")}</Badge></>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card title={t("portfolio.scenarios_title")} description={t("portfolio.scenarios_text")}>
          <div className="mb-3"><Alert tone="warning" title={t("portfolio.simulation_title")}>{t("portfolio.simulation_text")}</Alert></div>
          {view.scenarios.length === 0 ? <p className="text-sm text-abu">{t("portfolio.scenarios_empty")}</p> : (
            <ul className="divide-y divide-garis/70" data-scenarios>
              {view.scenarios.map((s) => {
                const o = s.output as ScenarioOutput;
                return (
                  <li key={s.id} className="py-3" data-scenario={s.name}>
                    <p className="font-semibold text-malam">{s.name} <Badge tone="warning" icon="cone-striped">{t("portfolio.value_kind.simulated")}</Badge></p>
                    <p className="text-sm text-abu">{o.feeScenario?.label} • <code className="text-xs">{o.feeScenario?.parameters}</code> • {t("portfolio.scenario_basis", { count: o.counted ?? 0, years: formatNumber(o.years ?? 0, t.locale, 1) })}</p>
                    <dl className="mt-1 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]">
                      <dt className="text-abu">{t("portfolio.pertamina_contribution")}</dt><dd data-pertamina>{o.pertaminaContribution ? <PartialAmount sum={o.pertaminaContribution} t={t} /> : <Missing t={t} />}</dd>
                      <dt className="text-abu">{t("portfolio.dealer_income")}</dt><dd data-dealer>{o.dealerRentalIncome ? <PartialAmount sum={o.dealerRentalIncome} t={t} /> : <Missing t={t} />}</dd>
                    </dl>
                    {(o.excluded?.length ?? 0) > 0 && <p className="mt-1 text-xs text-abu">{t("portfolio.scenario_excluded", { count: o.excluded?.length ?? 0 })}</p>}
                  </li>
                );
              })}
            </ul>
          )}
          {view.can.edit && (
            <div className="mt-3 max-w-3xl">
              <SpecForm action={newAssessmentScenario} hidden={{ assessmentId: view.id }} idPrefix="scenario" summary={t("portfolio.scenario_add")} submitLabel={t("portfolio.scenario_save")} columns={2} intro={t("portfolio.scenario_text")}
                fields={[{ name: "name", label: t("portfolio.scenario_name"), required: true, maxLength: 120 },
                  { name: "feeScenario", label: t("portfolio.fee_scenario"), kind: "select", required: true, value: fees.params.scenarios[0]?.key ?? "", options: fees.params.scenarios.map((f) => ({ value: f.key, label: `${f.label} (${f.basis === "share_of_rent" ? `${formatNumber(f.amount * 100, t.locale, 2)}%` : formatCurrency(f.amount, t.locale)})` })) },
                  { name: "outlets", label: t("portfolio.outlets"), hint: t("portfolio.outlets_hint"), required: true },
                  { name: "annualRentPerOutlet", label: t("portfolio.rent_per_outlet"), hint: t("portfolio.rent_per_outlet_hint") }]} />
            </div>
          )}
        </Card>

        <Card title={t("portfolio.validation_title")} description={t("portfolio.validation_text")}>
          <div data-blockers={view.blockers.join(",")} data-can-validate={view.can.validate}>
            {view.stage === "validated" ? <Alert tone="success">{t("portfolio.validated_line", { name: view.validatedBy ?? "–", date: formatDate(view.validatedAt, t.locale) })}</Alert>
              : view.blockers.length > 0 ? <Alert tone="warning" title={t("portfolio.blockers_title")}><ReasonList codes={view.blockers} t={t} family="portfolio.blocker." /></Alert>
              : view.can.validate ? <ReasonAction action={confirmAssessment} fields={{ assessmentId: view.id }} idPrefix="validate" summary={t("portfolio.validate")} submitLabel={t("portfolio.validate")} variant="utama">{t("portfolio.validate_text")}</ReasonAction>
              : <Alert tone="info">{t("portfolio.validate_other")}</Alert>}
          </div>
        </Card>
      </div>
    </div>
  );
}
