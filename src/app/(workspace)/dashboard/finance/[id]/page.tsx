import Link from "next/link";
import { archiveSim, revokeShare, shareMetrics } from "@/app/actions/finance";
import { Alert, Badge, Card, EmptyState, Facts, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { NoAccess } from "@/components/workspace/commercial";
import { InlineAction, ReasonAction } from "@/components/workspace/forms";
import { MetricValue, SimulationBadge, ViabilityBadge } from "@/components/workspace/pipeline";
import { SpecForm } from "@/components/workspace/SpecForm";
import { readable } from "@/lib/access";
import { requestContext, requireRole } from "@/lib/auth";
import { cx } from "@/lib/gaya";
import { getT } from "@/lib/i18n";
import { ADVANCED_FIELDS, CONSENT_MAX_DAYS, getSimulation, listRecipients, readMetrics, REQUIRED_INPUTS } from "@/modules/pipeline/index";
import { PAGE_ROLES } from "@/modules/platform/index";
import { formatCurrency, formatDateTime, formatNumber } from "@/shared/i18n/index";

/**
 * One simulation. Its organisation reads all of it: inputs, the yearly table, scenarios,
 * sensitivity, the formulas, who may see which result and who looked. An NFR account reads the
 * results shared with it and nothing else; that read is written to the access history.
 */
export default async function SimulationPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireRole([...PAGE_ROLES["/dashboard/finance"]], "/dashboard/finance");
  const t = await getT();
  const { id } = await params;
  const ctx = await requestContext();
  const back = <Link href="/dashboard/finance" className="text-sm font-semibold text-tautan hover:underline">{t("workspace.nav.finance")}</Link>;
  const money = (v: number | null) => (v === null ? <span className="text-abu italic">{t("finance.not_computed")}</span> : <span className="tabular-nums">{formatCurrency(v, t.locale)}</span>);

  if (actor.role !== "tenant") {
    const shared = await readable(async () => readMetrics(actor, id, "view", ctx));
    if (!shared || !shared.context) return <NoAccess t={t} back="/dashboard/finance" backLabel={t("workspace.nav.finance")} />;
    return (
      <div data-simulation-page={id} data-own="false">
        <PageHeader title={shared.context.simulationName} description={t("finance.shared_detail_text")} actions={<span className="flex flex-wrap items-center gap-2"><SimulationBadge t={t} />{back}</span>} />
        <div className="grid gap-6">
          <Alert tone="info">{t("finance.shared_scope", { organization: shared.context.organizationName })}</Alert>
          <Card title={t("finance.shared_metrics_title", { count: shared.metrics.length })} description={`${shared.context.brandName} • ${shared.context.formatName} • ${t("finance.formula_version", { version: shared.context.formulaVersion })}`}
            actions={<a href={`/dashboard/finance/${id}/export`} className="text-sm font-semibold text-tautan hover:underline" data-export>{t("finance.export_csv")}</a>}>
            <div className="relative overflow-x-auto"><table className="w-full min-w-[520px] border-collapse" data-shared-metrics>
              <thead><tr><th className={tableHead}>{t("finance.col_metric")}</th><th className={tableHead}>{t("finance.col_value")}</th><th className={tableHead}>{t("finance.col_expires")}</th></tr></thead>
              <tbody>{shared.metrics.map((m) => (
                <tr key={m.id} data-metric={m.key} data-value={m.value ?? ""} data-text={m.text ?? ""}><td className={tableCell}>{t.dynamic(`finance.metric.${m.key}`)}</td><td className={tableCell}><MetricValue metric={m} t={t} /></td><td className={tableCell}>{m.expiresAt ? formatDateTime(m.expiresAt, t.locale) : ""}</td></tr>
              ))}</tbody>
            </table></div>
            <p className="mt-3 text-xs text-abu">{t("finance.shared_note")}</p>
          </Card>
        </div>
      </div>
    );
  }

  const view = await readable(async () => getSimulation(actor, id, ctx));
  if (!view) return <NoAccess t={t} back="/dashboard/finance" backLabel={t("workspace.nav.finance")} />;
  const s = view.summary;
  const p = view.projection;
  const recipients = view.canShare ? await listRecipients(actor, ctx) : [];
  const inputs = view.inputs as Record<string, number | number[] | undefined>;
  const active = view.consents.filter((c) => c.state === "active");
  const maxDay = new Date(Date.now() + CONSENT_MAX_DAYS * 86_400_000).toISOString().slice(0, 10);
  const defaultDay = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);

  return (
    <div data-simulation-page={id} data-own="true" data-reproduced={String(view.reproduced)}>
      <PageHeader title={s.name} description={`${s.brandName} • ${s.formatName}`} actions={<span className="flex flex-wrap items-center gap-2"><SimulationBadge t={t} /><Badge tone="neutral">{t.dynamic(`finance.kind.${s.scenarioKind}`)}</Badge>{s.status === "archived" && <Badge tone="neutral">{t("finance.archived")}</Badge>}{back}</span>} />
      <div className="grid gap-6">
        {p.missing.length > 0 && <Alert tone="warning" title={t("finance.missing_title")}><span data-missing={p.missing.join(",")}>{t("finance.missing_text")} {p.missing.map((k) => t.dynamic(`finance.input.${k}`)).join(", ")}.</span></Alert>}
        {!view.reproduced && <Alert tone="danger">{t("finance.not_reproduced")}</Alert>}

        <Card title={t("finance.summary_title")} description={t("finance.summary_text")}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-metrics>
            {view.metrics.map((m) => (
              <div key={m.id} className="rounded-md border border-garis p-3" data-metric={m.key} data-value={m.value ?? ""} data-text={m.text ?? ""}>
                <p className="text-xs font-semibold tracking-wide text-abu uppercase">{t.dynamic(`finance.metric.${m.key}`)}</p>
                <p className="mt-1 text-lg font-semibold text-malam"><MetricValue metric={m} t={t} /></p>
                <p className="mt-1 text-xs text-abu">{t.dynamic(`finance.explain.${m.key}`)}</p>
              </div>
            ))}
          </div>
          <div className="mt-4" data-viability>
            <p className="text-sm font-semibold">{t("finance.criteria_title")} <ViabilityBadge status={p.viability.status} t={t} /></p>
            <ul className="mt-1 list-disc pl-5 text-sm">
              {p.viability.criteria.map((c) => <li key={c.key} data-criterion={c.key} data-outcome={c.outcome}>{t.dynamic(`finance.criterion.${c.key}`, { value: formatNumber(c.threshold, t.locale, 2) })}: <strong>{t.dynamic(`finance.outcome.${c.outcome}`)}</strong>{c.isDefault && <span className="text-abu"> ({t("finance.criterion_default")})</span>}</li>)}
            </ul>
            <p className="mt-1 text-xs text-abu">{t("finance.criteria_note")}</p>
          </div>
        </Card>

        <Card title={t("finance.inputs_title")} description={t("finance.inputs_text")}>
          {s.mode === "flows" ? (
            <Facts items={[{ label: t("finance.input.initialInvestment"), value: money(typeof inputs.initial === "number" ? inputs.initial : null) }, { label: t("finance.flows"), value: <span data-flows>{Array.isArray(inputs.flows) ? inputs.flows.map((f) => formatCurrency(f, t.locale)).join("; ") : ""}</span> }, { label: t("finance.input.discountRate"), value: typeof inputs.discount === "number" ? `${inputs.discount}%` : "" }]} />
          ) : (
            <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2" data-inputs>
              {[...REQUIRED_INPUTS, ...ADVANCED_FIELDS].map((k) => (
                <div key={k} className="flex justify-between gap-3 border-b border-garis py-1" data-input={k} data-given={String(typeof inputs[k] === "number")}>
                  <dt className="text-abu">{t.dynamic(`finance.input.${k}`)} <span className="text-xs">({t.dynamic(`finance.unit.${k}`)})</span></dt>
                  <dd className={cx("tabular-nums", typeof inputs[k] !== "number" && "text-abu italic")}>{typeof inputs[k] === "number" ? formatNumber(inputs[k] as number, t.locale, 2) : t("finance.not_filled")}</dd>
                </div>
              ))}
            </dl>
          )}
          {p.notIncluded.length > 0 && <p className="mt-3 text-xs text-abu" data-not-included>{t("finance.not_included")} {p.notIncluded.map((k) => t.dynamic(`finance.input.${k}`)).join(", ")}.</p>}
        </Card>

        {p.years.length > 0 && (
          <Card title={t("finance.projection_title")} description={t("finance.projection_text")}>
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[860px] border-collapse" data-projection>
                <thead><tr>{["year", "sales", "cogs", "opex", "rent", "fee", "tax", "capital", "cash_flow", "cumulative"].map((c) => <th key={c} className={tableHead}>{t.dynamic(`finance.col.${c}`)}</th>)}</tr></thead>
                <tbody>
                  {p.core && <tr data-year={0}><td className={tableCell}>0</td><td className={tableCell} colSpan={7}><span className="text-abu">{t("finance.year_zero")}</span></td><td className={tableCell}>{money(p.core.flows[0])}</td><td className={tableCell}>{money(p.core.flows[0])}</td></tr>}
                  {p.years.map((y) => (
                    <tr key={y.year} data-year={y.year}>
                      <td className={tableCell}>{y.year}</td>{[y.sales, y.cogs, y.operatingExpenses, y.rent, y.managementFee, y.tax, y.capital, y.cashFlow, y.cumulative].map((v, i) => <td key={i} className={tableCell}>{money(v)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-abu">{t("finance.projection_note")}</p>
          </Card>
        )}

        {view.scenarios.length > 0 && (
          <Card title={t("finance.scenarios_title")} description={t("finance.scenarios_text")}>
            <div className="relative overflow-x-auto"><table className="w-full min-w-[520px] border-collapse" data-scenarios>
              <thead><tr><th className={tableHead}>{t("finance.col_scenario")}</th><th className={tableHead}>{t("finance.metric.sales_year1")}</th><th className={tableHead}>{t("finance.metric.cash_flow_year1")}</th><th className={tableHead}>{t("finance.metric.npv")}</th><th className={tableHead}>{t("finance.col_result")}</th></tr></thead>
              <tbody>{view.scenarios.map((x) => (
                <tr key={x.key} data-scenario={x.key}><td className={tableCell}>{t.dynamic(`finance.scenario.${x.key}`)} <span className="text-xs text-abu">({x.salesChange > 0 ? "+" : ""}{x.salesChange}%)</span></td><td className={tableCell}>{money(x.sales)}</td><td className={tableCell}>{money(x.cashFlow)}</td><td className={tableCell}>{money(x.npv)}</td><td className={tableCell}><ViabilityBadge status={x.viability} t={t} /></td></tr>
              ))}</tbody>
            </table></div>
          </Card>
        )}

        {view.sensitivity.length > 0 && (
          <Card title={t("finance.sensitivity_title")} description={t("finance.sensitivity_text")}>
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse" data-sensitivity>
                <thead><tr><th className={tableHead}>{t("finance.col_driver")}</th>{view.sensitivity[0].points.map((pt) => <th key={pt.change} className={tableHead}>{pt.change > 0 ? "+" : ""}{pt.change}%</th>)}<th className={tableHead}>{t("finance.col_range")}</th></tr></thead>
                <tbody>{[...view.sensitivity].sort((a, b) => (b.range ?? 0) - (a.range ?? 0)).map((r) => (
                  <tr key={r.driver} data-driver={r.driver}><td className={tableCell}>{t.dynamic(`finance.input.${r.driver}`)}</td>{r.points.map((pt) => <td key={pt.change} className={tableCell}>{money(pt.npv)}</td>)}<td className={tableCell}>{money(r.range)}</td></tr>
                ))}</tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-abu">{t("finance.sensitivity_note")}</p>
          </Card>
        )}

        <Card title={t("finance.formula_title")} description={t("finance.formula_version", { version: view.formulaVersion })}>
          <details data-formulas><summary className="cursor-pointer text-sm font-semibold text-tautan">{t("finance.formula_open")}</summary>
            <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm">{["sales", "variable", "cash", "break_even", "payback", "npv", "irr", "viability"].map((k) => <li key={k}>{t.dynamic(`finance.formula.${k}`)}</li>)}</ol>
          </details>
        </Card>

        <Card title={t("finance.share_title")} description={t("finance.share_text")}>
          {view.consents.length === 0 ? <EmptyState icon="shield-lock" title={t("finance.share_empty")}>{t("finance.share_empty_text")}</EmptyState> : (
            <div className="relative overflow-x-auto"><table className="w-full min-w-[520px] border-collapse" data-consents>
              <thead><tr><th className={tableHead}>{t("finance.col_metric")}</th><th className={tableHead}>{t("finance.col_recipient")}</th><th className={tableHead}>{t("finance.col_expires")}</th><th className={tableHead}>{t("finance.col_state")}</th><th className={tableHead}></th></tr></thead>
              <tbody>{view.consents.map((c) => (
                <tr key={c.id} data-consent={c.metricKey} data-consent-state={c.state}>
                  <td className={tableCell}>{t.dynamic(`finance.metric.${c.metricKey}`)}</td><td className={tableCell}>{c.recipient.name}<span className="block text-xs text-abu">{t.dynamic(`role.${c.recipient.role}`)}</span></td>
                  <td className={tableCell}>{formatDateTime(c.expiresAt, t.locale)}</td>
                  <td className={tableCell}><Badge tone={c.state === "active" ? "success" : c.state === "revoked" ? "danger" : "neutral"}>{t.dynamic(`finance.consent.${c.state}`)}</Badge>{c.revokeReason && <span className="block text-xs text-abu">{c.revokeReason}</span>}</td>
                  <td className={tableCell}>{view.canShare && c.state === "active" && <ReasonAction action={revokeShare} fields={{ consentId: c.id }} idPrefix={`revoke-${c.id}`} summary={t("finance.revoke")} submitLabel={t("finance.revoke")} />}</td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
          {view.canShare && s.status === "active" && (
            <div className="mt-4 max-w-2xl" data-share-form>
              <SpecForm action={shareMetrics} hidden={{ simulationId: id }} idPrefix="share" summary={t("finance.share_open")} submitLabel={t("finance.share_submit")} intro={t("finance.share_intro", { days: CONSENT_MAX_DAYS })}
                fields={[
                  { name: "metrics", label: t("finance.share_metrics"), kind: "checks", required: true, options: view.metrics.map((m) => ({ value: m.id, label: t.dynamic(`finance.metric.${m.key}`) })) },
                  { name: "recipient", label: t("finance.col_recipient"), kind: "select", required: true, hint: t("finance.recipient_hint"), options: recipients.map((r) => ({ value: r.id, label: `${r.name} • ${t.dynamic(`role.${r.role}`)}` })) },
                  { name: "expires", label: t("finance.col_expires"), kind: "date", required: true, value: defaultDay, hint: t("finance.expires_hint", { date: maxDay }) },
                ]} />
            </div>
          )}
          {!view.canShare && <p className="mt-3 text-xs text-abu">{t("finance.share_pic_only")}</p>}
          <p className="mt-3 text-xs text-abu" data-active-grants={active.length}>{t("finance.share_note")}</p>
        </Card>

        <Card title={t("finance.access_title", { count: view.access.length })} description={t("finance.access_text")}>
          {view.access.length === 0 ? <EmptyState icon="eye-slash" title={t("finance.access_empty")} /> : (
            <div className="relative overflow-x-auto"><table className="w-full min-w-[520px] border-collapse" data-access-history>
              <thead><tr><th className={tableHead}>{t("finance.col_when")}</th><th className={tableHead}>{t("finance.col_who")}</th><th className={tableHead}>{t("finance.col_channel")}</th><th className={tableHead}>{t("finance.col_state")}</th><th className={tableHead}>{t("finance.col_metrics")}</th></tr></thead>
              <tbody>{view.access.map((a, i) => (
                <tr key={i} data-access={a.outcome}><td className={tableCell}>{formatDateTime(a.at, t.locale)}</td><td className={tableCell}>{a.accountName}<span className="block text-xs text-abu">{t.dynamic(`role.${a.role}`)}</span></td><td className={tableCell}>{t.dynamic(`finance.channel.${a.channel}`)}</td>
                  <td className={tableCell}><Badge tone={a.outcome === "granted" ? "success" : "danger"}>{t.dynamic(`finance.access.${a.outcome}`)}</Badge></td><td className={tableCell}>{a.metrics.map((k) => t.dynamic(`finance.metric.${k}`)).join(", ")}</td></tr>
              ))}</tbody>
            </table></div>
          )}
        </Card>

        <div className="flex flex-wrap items-center gap-4">
          <Link href={`/dashboard/finance?brief=${s.briefId}${s.opportunityId ? `&opportunity=${s.opportunityId}` : ""}`} className="text-sm font-semibold text-tautan hover:underline" data-new-version>{t("finance.new_version")}</Link>
          {s.opportunityId && <Link href={`/dashboard/pipeline/${s.opportunityId}`} className="text-sm font-semibold text-tautan hover:underline">{t("finance.to_opportunity")}</Link>}
          {view.canShare && s.status === "active" && <InlineAction action={archiveSim} fields={{ simulationId: id }}>{t("finance.archive")}</InlineAction>}
        </div>
        <p className="text-xs text-abu">{t("finance.immutable_note")}</p>
      </div>
    </div>
  );
}
