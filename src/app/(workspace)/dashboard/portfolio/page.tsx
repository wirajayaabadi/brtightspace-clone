import Link from "next/link";
import { newAssessment } from "@/app/actions/intelligence";
import { Alert, Badge, Card, EmptyState, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { Missing } from "@/components/workspace/commercial";
import { PolicyLabel } from "@/components/workspace/intelligence";
import { factorFields, PortfolioQuadrant, QuadrantChart, StageBadge } from "@/components/workspace/portfolio";
import { SpecForm } from "@/components/workspace/SpecForm";
import { requestContext, requireRole } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { listReaderBrands } from "@/modules/intelligence/index";
import { PAGE_ROLES } from "@/modules/platform/index";
import { AVAILABLE_LEVELS, LEVELS, listAssessments, listLatestOpportunityAssessments, listRubrics } from "@/modules/strategy/index";
import { formatDate, formatNumber } from "@/shared/i18n/index";

/**
 * Portfolio Optimization (OPT-01, OPT-04 .. OPT-06): NFR's own prioritisation of partners on two
 * axes, Economic Contribution and Partnership Viability, weighted by AHP. It is separate from the
 * Matching Score, which says how well one location fits one brief. Strategic Partner assessments
 * are made here; Commercial Opportunity assessments (OPT-02) are made on the opportunity's page and
 * listed here; the offer level is named and switched off.
 */
export default async function PortfolioPage() {
  const actor = await requireRole([...PAGE_ROLES["/dashboard/portfolio"]], "/dashboard/portfolio");
  const t = await getT();
  const ctx = await requestContext();
  const [rows, rubrics, brands, opportunityRows] = await Promise.all([listAssessments(actor, { latestPerBrand: true }, ctx), listRubrics(actor, ctx), listReaderBrands(actor), listLatestOpportunityAssessments(actor, ctx)]);
  const rubric = rubrics.rubrics.find((r) => r.level === "partner" && r.status === "active");
  const points = rows.map((r, i) => ({ n: i + 1, label: r.brandName, x: r.quadrant === "withheld" ? null : r.x, y: r.quadrant === "withheld" ? null : r.y, validated: r.stage === "validated" }));
  const n = (v: number | null) => (v === null ? <Missing t={t} /> : formatNumber(v, t.locale, 2));
  return (
    <div data-portfolio>
      <PageHeader title={t("workspace.nav.portfolio")} description={t("portfolio.intro")} />
      <div className="grid gap-6">
        <Alert tone="info">{t("portfolio.not_matching_score")}</Alert>
        <Card title={t("portfolio.levels_title")} description={t("portfolio.levels_text")}>
          <ul className="grid gap-3 sm:grid-cols-3" data-levels>
            {LEVELS.map((l) => (
              <li key={l} className="rounded-md border border-garis px-3 py-2" data-level={l} data-available={AVAILABLE_LEVELS.includes(l)}>
                <p className="font-semibold text-malam">{t.dynamic(`portfolio.level.${l}`)} {AVAILABLE_LEVELS.includes(l) ? <Badge tone="success">{t("portfolio.level_on")}</Badge> : <Badge tone="neutral">{t("portfolio.level_off")}</Badge>}</p>
                <p className="text-sm text-abu">{t.dynamic(`portfolio.level_text.${l}`)}</p>
              </li>
            ))}
          </ul>
        </Card>

        <Card title={t("portfolio.quadrant_title")} description={t("portfolio.quadrant_text")}
          actions={rubric ? <span className="flex items-center gap-2 text-sm text-abu">{t("portfolio.rubric_line", { version: rubric.versionNo })} <PolicyLabel label={rubric.label} t={t} /></span> : undefined}>
          {rows.length === 0 ? <EmptyState icon="bar-chart-steps" title={t("portfolio.empty")}>{t("portfolio.empty_text")}</EmptyState> : (
            <div className="grid gap-6 lg:grid-cols-[minmax(0,460px)_1fr]">
              <QuadrantChart points={points} threshold={rubric?.threshold ?? 70} t={t} />
              <div className="relative min-w-0 overflow-x-auto">
                <table className="w-full min-w-[560px] border-collapse" data-assessments>
                  <thead><tr><th className={tableHead}>#</th><th className={tableHead}>{t("portfolio.col_brand")}</th><th className={tableHead}>X</th><th className={tableHead}>Y</th><th className={tableHead}>{t("portfolio.col_quadrant")}</th><th className={tableHead}>{t("portfolio.col_stage")}</th><th className={tableHead}></th></tr></thead>
                  <tbody>
                    {rows.map((r, i) => (
                      <tr key={r.id} data-assessment={r.id} data-brand={r.brandName} data-quadrant={r.quadrant} data-stage={r.stage} data-x={r.x === null ? "" : r.x.toFixed(2)} data-y={r.y === null ? "" : r.y.toFixed(2)}>
                        <td className={tableCell}>{i + 1}</td>
                        <td className={tableCell}><span className="font-semibold">{r.brandName}</span><span className="block text-xs text-abu">{r.organizationName} • {formatDate(r.createdAt, t.locale)}</span></td>
                        <td className={tableCell}>{n(r.x)}</td><td className={tableCell}>{n(r.y)}</td>
                        <td className={tableCell}><PortfolioQuadrant quadrant={r.quadrant} t={t} />{r.shifts > 0 && <span className="block text-xs text-abu">{t("portfolio.shifts", { count: r.shifts })}</span>}</td>
                        <td className={tableCell}><StageBadge stage={r.stage} t={t} /></td>
                        <td className={tableCell}><Link href={`/dashboard/portfolio/${r.id}`} className="font-semibold text-tautan hover:underline">{t("matching.open")}</Link></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </Card>

        <Card title={t("portfolio.opportunity_title", { count: opportunityRows.length })} description={t("portfolio.opportunity_text")}>
          {opportunityRows.length === 0 ? <EmptyState icon="kanban" title={t("portfolio.opportunity_empty")}>{t("portfolio.opportunity_empty_text")} <Link href="/dashboard/pipeline" className="font-semibold text-tautan hover:underline">{t("workspace.nav.pipeline")}</Link></EmptyState> : (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse" data-opportunity-assessments>
                <thead><tr><th className={tableHead}>{t("portfolio.col_opportunity")}</th><th className={tableHead}>X</th><th className={tableHead}>Y</th><th className={tableHead}>{t("portfolio.col_quadrant")}</th><th className={tableHead}>{t("portfolio.col_stage")}</th><th className={tableHead}></th></tr></thead>
                <tbody>
                  {opportunityRows.map((r) => (
                    <tr key={r.id} data-opportunity-assessment={r.opportunityId} data-quadrant={r.quadrant}>
                      <td className={tableCell}><span className="font-semibold">{r.brandName}</span><span className="block text-xs text-abu">{r.organizationName} • {formatDate(r.createdAt, t.locale)} • {t("portfolio.rubric_line", { version: r.rubricVersion })}</span></td>
                      <td className={tableCell}>{n(r.x)}</td><td className={tableCell}>{n(r.y)}</td>
                      <td className={tableCell}><PortfolioQuadrant quadrant={r.quadrant} t={t} /></td>
                      <td className={tableCell}><StageBadge stage={r.stage} t={t} /></td>
                      <td className={tableCell}><Link href={`/dashboard/pipeline/${r.opportunityId}`} className="font-semibold text-tautan hover:underline">{t("portfolio.opportunity_open")}</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title={t("portfolio.new_title")} description={t("portfolio.new_text")}>
          {!rubric ? <Alert tone="warning">{t("portfolio.no_rubric")}</Alert> : brands.length === 0 ? <p className="text-sm text-abu">{t("portfolio.no_brand")}</p> : (
            <SpecForm action={newAssessment} idPrefix="assessment" submitLabel={t("portfolio.create")} columns={2} summary={t("portfolio.new_open")}
              fields={[
                { name: "brandId", label: t("portfolio.col_brand"), kind: "select", required: true, options: brands.map((b) => ({ value: b.id, label: `${b.name} • ${b.organization.name}` })), wide: true },
                { name: "horizonMonths", label: t("portfolio.horizon"), hint: t("portfolio.horizon_hint"), value: "36", required: true },
                { name: "note", label: t("portfolio.note"), maxLength: 1000 },
                ...factorFields({ x: rubric.criteriaX, y: rubric.criteriaY }, t),
              ]} />
          )}
        </Card>
      </div>
    </div>
  );
}
