import Link from "next/link";
import { newPlan } from "@/app/actions/intelligence";
import { Alert, Badge, Card, EmptyState, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { SpecForm } from "@/components/workspace/SpecForm";
import { readable } from "@/lib/access";
import { requestContext, requireRole } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { listReaderBrands } from "@/modules/intelligence/index";
import { PAGE_ROLES } from "@/modules/platform/index";
import { listPlans } from "@/modules/strategy/index";
import { formatDate } from "@/shared/i18n/index";

/**
 * Expansion plans (EXP-01): one plan per brand and region, holding candidate locations for a
 * period. A tenant's plan is private to its organisation. An Officer prepares NFR's own working
 * plan for a partner: NFR reads it, the tenant does not, and it reaches the tenant as a proposal.
 */
export default async function PlansPage() {
  const actor = await requireRole([...PAGE_ROLES["/dashboard/plans"]], "/dashboard/plans");
  const t = await getT();
  const plans = (await readable(async () => listPlans(actor, await requestContext()))) ?? [];
  const tenant = actor.role === "tenant";
  const mayCreate = (tenant && actor.isPic) || actor.role === "officer";
  const brands = mayCreate ? await listReaderBrands(actor) : [];
  return (
    <div data-plans>
      <PageHeader title={t("workspace.nav.plans")} description={t.dynamic(tenant ? "plans.intro_tenant" : "plans.intro_nfr")} />
      <div className="grid gap-6">
        {!tenant && <Alert tone="info">{t("plans.nfr_scope")}</Alert>}
        <Card title={t("plans.list_title", { count: plans.length })}>
          {plans.length === 0 ? <EmptyState icon="signpost-split" title={t("plans.empty")}>{t("plans.empty_text")}</EmptyState> : (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[680px] border-collapse" data-plan-list>
                <thead><tr><th className={tableHead}>{t("plans.plan")}</th><th className={tableHead}>{t("plans.brand")}</th><th className={tableHead}>{t("plans.period")}</th><th className={tableHead}>{t("plans.candidates")}</th><th className={tableHead}></th></tr></thead>
                <tbody>
                  {plans.map((p) => (
                    <tr key={p.id} data-plan={p.name}>
                      <td className={tableCell}><span className="font-semibold">{p.name}</span><span className="block text-xs text-abu">{p.region}</span></td>
                      <td className={tableCell}>{p.brand.name}{!tenant && <span className="block text-xs text-abu">{p.organization.name}</span>}</td>
                      <td className={tableCell}>{formatDate(p.from, t.locale)} – {formatDate(p.to, t.locale)}</td>
                      <td className={tableCell}>{p.items} <span className="text-abu">• {t("plans.scenario_count", { count: p.scenarios })}</span> {p.status !== "draft" && <Badge tone="neutral">{p.status}</Badge>}</td>
                      <td className={tableCell}><Link href={`/dashboard/plans/${p.id}`} className="font-semibold text-tautan hover:underline">{t("matching.open")}</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        {mayCreate && (
          <Card title={t("plans.new_title")} description={t("plans.new_text")}>
            {brands.length === 0 ? <p className="text-sm text-abu">{t.dynamic(tenant ? "plans.no_brand_tenant" : "plans.no_brand_nfr")}</p> : (
              <div className="max-w-2xl">
                <SpecForm action={newPlan} idPrefix="plan" submitLabel={t("plans.create")} columns={2}
                  fields={[
                    { name: "brand", label: t("plans.brand"), kind: "select", required: true, value: brands.length === 1 ? brands[0].id : "", options: brands.map((b) => ({ value: b.id, label: tenant ? b.name : `${b.name} • ${b.organization.name}` })), wide: true },
                    { name: "name", label: t("plans.name"), required: true, minLength: 2, maxLength: 120, placeholder: t("plans.name_hint") },
                    { name: "region", label: t("plans.region"), required: true, maxLength: 120, placeholder: t("plans.region_hint") },
                    { name: "periodFrom", label: t("plans.from"), kind: "date", hint: t("plans.period_hint") }, { name: "periodTo", label: t("plans.to"), kind: "date" },
                  ]} />
              </div>
            )}
          </Card>
        )}
      </div>
    </div>
  );
}
