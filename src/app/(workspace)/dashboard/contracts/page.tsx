import Link from "next/link";
import { publishTemplateAction } from "@/app/actions/transactions";
import { Badge, Card, EmptyState, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { Pager } from "@/components/workspace/commercial";
import { SyntheticBadge } from "@/components/workspace/parts";
import { SpecForm } from "@/components/workspace/SpecForm";
import { ContractStateBadge, ParameterBadge } from "@/components/workspace/transactions";
import { readable } from "@/lib/access";
import { requestContext, requireRole } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { pageHref, pageOf } from "@/lib/paging";
import { listContracts, listTemplates, REQUIRED_TEMPLATE_FIELDS, TEMPLATE_FIELDS } from "@/modules/pipeline/index";
import { PAGE_ROLES } from "@/modules/platform/index";
import { formatCurrency, formatDate, formatDateTime } from "@/shared/i18n/index";

/**
 * Contracts the reader is a party to (CTR-01 .. CTR-04). NFR reads all of them and the templates;
 * a tenant reads its organisation's, a dealer those of the stations it holds the mandate for.
 * A contract here is made in this workspace: contracts of the source data stay under Contract health.
 */
export default async function ContractsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireRole([...PAGE_ROLES["/dashboard/contracts"]], "/dashboard/contracts");
  const t = await getT();
  const ctx = await requestContext();
  const contracts = (await readable(async () => listContracts(actor, {}, ctx))) ?? [];
  const nfr = actor.role === "officer" || actor.role === "manager";
  const sp = await searchParams;
  // Fifty contracts a page (M6.5). The count in the title is that of the whole list.
  const shown = pageOf(contracts, Array.isArray(sp.hal) ? sp.hal[0] : sp.hal);
  const templates = nfr ? ((await readable(async () => listTemplates(actor, ctx))) ?? []) : [];
  const published = templates.find((x) => x.status === "published") ?? null;

  return (
    <div data-contracts>
      <PageHeader title={t("workspace.nav.contracts")} description={t.dynamic(nfr ? "contracts.intro_nfr" : "contracts.intro_party")} />
      <div className="grid gap-6">
        <Card title={t("contracts.list_title", { count: contracts.length })} description={nfr ? t("contracts.list_text") : undefined}>
          {contracts.length === 0 ? <EmptyState icon="file-earmark-text" title={t("contracts.empty")}>{t("contracts.empty_text")}</EmptyState> : (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[860px] border-collapse" data-contract-list data-total={contracts.length} data-page={shown.page}>
                <thead><tr><th className={tableHead}>{t("contracts.col_number")}</th><th className={tableHead}>{t("contracts.col_parties")}</th><th className={tableHead}>{t("reservation.period")}</th><th className={tableHead}>{t("offers.cmp_rent")}</th><th className={tableHead}>{t("contracts.col_state")}</th></tr></thead>
                <tbody>
                  {shown.rows.map((c) => (
                    <tr key={c.id} data-contract={c.number} data-contract-state={c.status} data-allocation={c.allocationState}>
                      <td className={tableCell}><Link href={`/dashboard/contracts/${c.id}`} className="font-semibold text-tautan hover:underline">{c.number}</Link>{c.synthetic && <> <SyntheticBadge t={t} /></>}
                        {c.renewalOf && <span className="block text-xs text-abu">{t("contracts.renewal_of", { number: c.renewalOf })}</span>}</td>
                      <td className={tableCell}>{c.tenantName}<span className="block text-xs text-abu">{c.brandName} • SPBU {c.stationNumber} {c.stationName}</span></td>
                      <td className={tableCell}>{formatDate(c.from, t.locale)} – {formatDate(c.to, t.locale)}</td>
                      <td className={tableCell}><span className="tabular-nums">{formatCurrency(c.annualRent, t.locale)}</span> <span className="text-xs text-abu">{t("offers.per_year")}</span></td>
                      <td className={tableCell}><ContractStateBadge state={c.status} t={t} />{c.allocationState === "missing" && <> <Badge tone="danger" icon="exclamation-triangle">{t("contracts.allocation.missing")}</Badge></>}
                        <span className="block text-xs text-abu">{formatDateTime(c.updatedAt, t.locale)}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pager page={shown.page} pageSize={shown.pageSize} total={shown.total} t={t} href={pageHref("/dashboard/contracts", sp, "hal")} />
        </Card>

        {nfr && (
          <Card title={t("contracts.templates_title")} description={t("contracts.templates_text")}>
            {templates.length === 0 ? <EmptyState icon="file-earmark-text" title={t("contracts.no_template")} /> : (
              <ul className="grid gap-2 text-sm" data-templates>
                {templates.map((x) => (
                  <li key={x.id} className="flex flex-wrap items-center gap-2" data-template={x.key} data-template-version={x.version} data-template-state={x.status}>
                    <span className="font-semibold">{x.title}</span><span className="text-abu">{x.key} • {t("offers.version", { version: x.version })}</span>
                    <Badge tone={x.status === "published" ? "success" : "neutral"}>{t.dynamic(`contracts.template_state.${x.status}`)}</Badge><ParameterBadge label={x.label} t={t} />
                    <span className="text-xs text-abu">{formatDateTime(x.createdAt, t.locale)}</span>
                  </li>
                ))}
              </ul>
            )}
            {actor.role === "manager" && (
              <div className="mt-4 max-w-3xl" data-publish-template>
                <SpecForm action={publishTemplateAction} idPrefix="template" variant="garis" summary={t("contracts.publish_template")} submitLabel={t("contracts.publish_template")}
                  intro={t("contracts.publish_template_intro", { fields: TEMPLATE_FIELDS.map((f) => `{{${f}}}`).join(" "), required: REQUIRED_TEMPLATE_FIELDS.join(", ") })}
                  fields={[
                    { name: "key", label: t("contracts.field_template_key"), required: true, value: published?.key ?? "lease_standard", maxLength: 41, hint: t("contracts.field_template_key_hint") },
                    { name: "title", label: t("contracts.field_template_title"), required: true, value: published?.title ?? "", minLength: 3, maxLength: 200 },
                    { name: "body", label: t("contracts.field_template_body"), kind: "textarea", required: true, rows: 14, value: published?.body ?? "", minLength: 50, maxLength: 40000 },
                    { name: "note", label: t("pipeline.note"), kind: "textarea", maxLength: 1000 },
                  ]} />
              </div>
            )}
          </Card>
        )}
      </div>
    </div>
  );
}
