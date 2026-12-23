import Link from "next/link";
import { newSimulation } from "@/app/actions/finance";
import { Alert, Badge, Card, EmptyState, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { SimulationBadge, ViabilityBadge } from "@/components/workspace/pipeline";
import { SimulationForm } from "@/components/workspace/SimulationForm";
import { SyntheticBadge } from "@/components/workspace/parts";
import { readable } from "@/lib/access";
import { requestContext, requireRole } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { ADVANCED_FIELDS, listSharedWithMe, listSimulationBriefs, listSimulations, REQUIRED_INPUTS, SCENARIO_KINDS } from "@/modules/pipeline/index";
import { PAGE_ROLES } from "@/modules/platform/index";
import { formatCurrency, formatDate, formatDateTime } from "@/shared/i18n/index";

const CRITERIA = ["minNpv", "maxPaybackYears", "minIrr"] as const;

/**
 * Financial feasibility (FIN-01 .. FIN-04). A Corporate Tenant keeps its simulations here; they
 * are private to its organisation. An NFR account sees only the results a tenant shared with that
 * account, metric by metric. Dealers and the administrator have no page here.
 */
export default async function FinancePage({ searchParams }: { searchParams: Promise<{ brief?: string; opportunity?: string }> }) {
  const actor = await requireRole([...PAGE_ROLES["/dashboard/finance"]], "/dashboard/finance");
  const t = await getT();
  const ctx = await requestContext();
  const query = await searchParams;

  if (actor.role !== "tenant") {
    const shared = (await readable(async () => listSharedWithMe(actor, {}, ctx))) ?? [];
    return (
      <div data-finance="shared">
        <PageHeader title={t("workspace.nav.finance")} description={t("finance.intro_nfr")} />
        <div className="grid gap-6">
          <Alert tone="info">{t("finance.nfr_scope")}</Alert>
          <Card title={t("finance.shared_title", { count: shared.length })}>
            {shared.length === 0 ? <EmptyState icon="shield-lock" title={t("finance.shared_empty")}>{t("finance.shared_empty_text")}</EmptyState> : (
              <div className="relative overflow-x-auto">
                <table className="w-full min-w-[680px] border-collapse" data-shared-list>
                  <thead><tr><th className={tableHead}>{t("finance.col_simulation")}</th><th className={tableHead}>{t("finance.col_tenant")}</th><th className={tableHead}>{t("finance.col_metrics")}</th><th className={tableHead}>{t("finance.col_expires")}</th><th className={tableHead}></th></tr></thead>
                  <tbody>
                    {shared.map((s) => (
                      <tr key={s.simulationId} data-shared={s.simulationName}>
                        <td className={tableCell}><span className="font-semibold">{s.simulationName}</span><span className="block text-xs text-abu">{s.brandName} • {s.formatName}</span></td>
                        <td className={tableCell}>{s.organizationName}</td>
                        <td className={tableCell}>{s.metricKeys.map((k) => t.dynamic(`finance.metric.${k}`)).join(", ")}</td>
                        <td className={tableCell}>{formatDateTime(s.expiresAt, t.locale)}</td>
                        <td className={tableCell}><Link href={`/dashboard/finance/${s.simulationId}`} className="font-semibold text-tautan hover:underline">{t("common.open")}</Link></td>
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

  const simulations = (await readable(async () => listSimulations(actor, {}, ctx))) ?? [];
  const briefs = (await readable(async () => listSimulationBriefs(actor, ctx))) ?? [];
  const spec = (name: string) => ({ name, label: t.dynamic(`finance.input.${name}`), hint: t.dynamic(`finance.hint.${name}`), unit: t.dynamic(`finance.unit.${name}`) });
  return (
    <div data-finance="own">
      <PageHeader title={t("workspace.nav.finance")} description={t("finance.intro_tenant")} />
      <div className="grid gap-6">
        <Alert tone="info" title={t("finance.private_title")}>{t("finance.private_text")}</Alert>
        <Card title={t("finance.list_title", { count: simulations.length })}>
          {simulations.length === 0 ? <EmptyState icon="calculator" title={t("finance.empty")}>{t("finance.empty_text")}</EmptyState> : (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[820px] border-collapse" data-simulation-list>
                <thead><tr><th className={tableHead}>{t("finance.col_simulation")}</th><th className={tableHead}>{t("finance.col_result")}</th><th className={tableHead}>{t("finance.metric.npv")}</th><th className={tableHead}>{t("finance.metric.cash_flow_year1")}</th><th className={tableHead}>{t("finance.col_shared")}</th><th className={tableHead}></th></tr></thead>
                <tbody>
                  {simulations.map((s) => (
                    <tr key={s.id} data-simulation={s.name} data-status={s.status}>
                      <td className={tableCell}><span className="font-semibold">{s.name}</span> <Badge tone="neutral">{t.dynamic(`finance.kind.${s.scenarioKind}`)}</Badge>{s.status === "archived" && <> <Badge tone="neutral">{t("finance.archived")}</Badge></>}{s.synthetic && <> <SyntheticBadge t={t} /></>}
                        <span className="block text-xs text-abu">{s.brandName} • {s.formatName} • {formatDate(s.createdAt, t.locale)}</span></td>
                      <td className={tableCell}>{s.complete ? <ViabilityBadge status={s.viability} t={t} /> : <Badge tone="warning">{t("finance.incomplete")}</Badge>}</td>
                      <td className={tableCell}>{s.npv === null ? <span className="text-abu italic">{t("finance.not_computed")}</span> : <span className="tabular-nums">{formatCurrency(s.npv, t.locale)}</span>}</td>
                      <td className={tableCell}>{s.cashFlowYear1 === null ? <span className="text-abu italic">{t("finance.not_computed")}</span> : <span className="tabular-nums">{formatCurrency(s.cashFlowYear1, t.locale)}</span>}</td>
                      <td className={tableCell}>{s.openGrants === 0 ? <span className="text-abu">{t("finance.shared_none")}</span> : t("finance.shared_count", { count: s.openGrants })}</td>
                      <td className={tableCell}><Link href={`/dashboard/finance/${s.id}`} className="font-semibold text-tautan hover:underline">{t("common.open")}</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <Card title={<span className="flex items-center gap-2">{t("finance.new_title")} <SimulationBadge t={t} /></span>} description={t("finance.new_text")}>
          {briefs.length === 0 ? <EmptyState icon="file-earmark-text" title={t("finance.no_brief")}>{t("finance.no_brief_text")}</EmptyState> : (
            <SimulationForm action={newSimulation} hidden={query.opportunity ? { opportunity: query.opportunity } : undefined} defaults={query.brief ? { brief: query.brief } : undefined}
              briefs={briefs.map((b) => ({ value: b.id, label: `${b.brandName} • ${b.formatName} (v${b.version})` }))}
              kinds={SCENARIO_KINDS.map((k) => ({ value: k, label: t.dynamic(`finance.kind.${k}`) }))}
              required={REQUIRED_INPUTS.map(spec)} advanced={ADVANCED_FIELDS.map(spec)} criteria={CRITERIA.map(spec)} />
          )}
        </Card>
      </div>
    </div>
  );
}
