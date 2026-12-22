import { activateVersion, evaluateNow, publishParam, publishRubricVersion, publishWeights } from "@/app/actions/intelligence";
import { Alert, Badge, Card, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { InlineAction } from "@/components/workspace/forms";
import { PolicyLabel } from "@/components/workspace/intelligence";
import { type FieldSpec, SpecForm } from "@/components/workspace/SpecForm";
import { requestContext, requireRole } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { INDICATORS, listEnrichmentVersions, listParameters, listWeightSets, type ParameterVersion } from "@/modules/intelligence/index";
import { PAGE_ROLES } from "@/modules/platform/index";
import { listRubrics, type Rubric } from "@/modules/strategy/index";
import { formatDate, formatDateTime, formatNumber } from "@/shared/i18n/index";
import type { Translate } from "@/shared/i18n/translate";

const matrixText = (m: number[][]): string => m.map((row) => row.map((v) => String(Math.round(v * 10000) / 10000)).join(" ")).join("\n");

/** Fields of the publish form of one parameter. Simple parameters get one field per number; lists are edited as JSON. */
function parameterFields(p: ParameterVersion, t: Translate): FieldSpec[] {
  const num = (name: string, value: unknown): FieldSpec => ({ name, label: t.dynamic(`analysis.field.${name}`), hint: t.dynamic(`analysis.hint.${name}`, undefined, ""), value: String(value), required: true });
  const v = p.params as unknown as Record<string, unknown>;
  const reason: FieldSpec = { name: "reason", label: t("field.reason"), hint: t("analysis.reason_hint"), kind: "textarea", required: true, minLength: 10, maxLength: 1000, rows: 2, wide: true };
  const status: FieldSpec = { name: "label", label: t("analysis.field.label"), hint: t("analysis.hint.label"), kind: "select", required: true, value: "demo", options: [{ value: "demo", label: t("analysis.label.demo") }, { value: "approved", label: t("analysis.label.approved_option") }] };
  if (p.key === "market") return [num("populationWeight", (v.demandWeights as { population: number }).population), num("demandHigh", v.demandHigh), num("supplyHigh", v.supplyHigh), num("minGroup", v.minGroup), status, reason];
  if (p.key === "archetype") return [num("minPlaces", v.minPlaces), num("minShare", v.minShare), num("residentialPercentile", v.residentialPercentile), num("transitMinPlaces", v.transitMinPlaces), status, reason];
  if (p.key === "matching_rubric") return [num("spaceFullFitRatio", v.spaceFullFitRatio), num("spaceFloorRatio", v.spaceFloorRatio), num("spaceFloorScore", v.spaceFloorScore), status, reason];
  if (p.key === "geo") return [num("minConfidence", v.minConfidence), num("analysisRadius", v.analysisRadius), num("archetypeRadius", v.archetypeRadius), status, reason];
  return [{ name: "json", label: t("analysis.field.json"), hint: t("analysis.hint.json"), kind: "textarea", rows: 8, required: true, value: JSON.stringify(p.params, null, 2), wide: true }, status, reason];
}

function ParameterValuesList({ p, t }: { p: ParameterVersion; t: Translate }) {
  const flat: [string, string][] = [];
  const walk = (prefix: string, value: unknown) => {
    if (Array.isArray(value)) value.forEach((x, i) => walk(`${prefix}[${i + 1}]`, x));
    else if (value && typeof value === "object") for (const [k, x] of Object.entries(value)) walk(prefix ? `${prefix}.${k}` : k, x);
    else flat.push([prefix, value === null ? "–" : typeof value === "number" ? formatNumber(value, t.locale, 4) : String(value)]);
  };
  walk("", p.params);
  return <dl className="grid gap-x-4 gap-y-0.5 text-sm sm:grid-cols-[max-content_1fr]">{flat.map(([k, v]) => <div key={k} className="contents"><dt className="text-abu"><code className="text-xs">{k}</code></dt><dd data-param={k}>{v}</dd></div>)}</dl>;
}

function RubricBlock({ r, t }: { r: Rubric; t: Translate }) {
  const axis = (name: "x" | "y", criteria: Rubric["criteriaX"], weights: number[], cr: number | null) => (
    <div data-axis={name} data-cr={cr === null ? "" : cr.toFixed(4)}>
      <p className="mb-1 text-sm font-semibold text-malam">{t.dynamic(`portfolio.axis.${name}`)} <span className="font-normal text-abu">• CR {cr === null ? "–" : formatNumber(cr, t.locale, 4)} ({t("analysis.cr_limit", { limit: formatNumber(r.crLimit, t.locale, 2) })})</span></p>
      <table className="w-full border-collapse">
        <thead><tr><th className={tableHead}>{t("portfolio.criterion")}</th><th className={tableHead}>{t("matching.weight")}</th></tr></thead>
        <tbody>{criteria.map((c, i) => <tr key={c.key} data-criterion={c.key} data-weight={weights[i]?.toFixed(6)}><td className={tableCell}>{c.label}{c.mandatory && <> <Badge tone="danger">{t("briefs.kind.mandatory")}</Badge></>}</td><td className={tableCell}>{formatNumber((weights[i] ?? 0) * 100, t.locale, 2)}%</td></tr>)}</tbody>
      </table>
    </div>
  );
  return <div className="grid gap-6 lg:grid-cols-2">{axis("x", r.criteriaX, r.weightsX, r.crX)}{axis("y", r.criteriaY, r.weightsY, r.crY)}</div>;
}

/**
 * Analysis configuration (ADM-03, MAT-03, OPT-05): every weight, threshold, rubric and fee
 * scenario the analyses use, as versions with a reason and an effective date. Values labelled
 * "demo" come from the worked examples of the documentation and are not an approved policy;
 * a Manager publishes the versions that replace them. Earlier results keep the version they used.
 */
export default async function AnalysisPage() {
  const actor = await requireRole([...PAGE_ROLES["/dashboard/analysis"]], "/dashboard/analysis");
  const t = await getT();
  const ctx = await requestContext();
  const [parameters, weights, rubrics, versions] = await Promise.all([listParameters(actor, ctx), listWeightSets(actor, ctx), listRubrics(actor, ctx), listEnrichmentVersions(actor, ctx)]);
  const manager = actor.role === "manager", officer = actor.role === "officer";
  const activeRubrics = rubrics.rubrics.filter((r) => r.status === "active");
  const held = rubrics.rubrics.filter((r) => r.status === "held");
  const anyDemo = parameters.active.some((p) => p.label === "demo") || weights.active.some((w) => w.label === "demo") || activeRubrics.some((r) => r.label === "demo");
  const reason: FieldSpec = { name: "reason", label: t("field.reason"), hint: t("analysis.reason_hint"), kind: "textarea", required: true, minLength: 10, maxLength: 1000, rows: 2, wide: true };
  const status: FieldSpec = { name: "label", label: t("analysis.field.label"), hint: t("analysis.hint.label"), kind: "select", required: true, value: "demo", options: [{ value: "demo", label: t("analysis.label.demo") }, { value: "approved", label: t("analysis.label.approved_option") }] };

  return (
    <div data-analysis data-can-publish={manager}>
      <PageHeader title={t("workspace.nav.analysis")} description={t("analysis.intro")} />
      <div className="grid gap-6">
        {anyDemo && <Alert tone="warning" title={t("analysis.demo_title")}>{t("analysis.demo_text")}</Alert>}
        {!manager && <Alert tone="info">{t("analysis.publish_manager_only")}</Alert>}

        <Card title={t("analysis.enrichment_title")} description={t("analysis.enrichment_text")}
          actions={officer ? <InlineAction action={evaluateNow} pendingLabel={t("matching.running")}>{t("analysis.evaluate_now")}</InlineAction> : undefined}>
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse" data-enrichment-versions>
              <thead><tr><th className={tableHead}>{t("analysis.col_version")}</th><th className={tableHead}>{t("analysis.col_scope")}</th><th className={tableHead}>{t("analysis.col_status")}</th><th className={tableHead}>{t("analysis.col_stations")}</th><th className={tableHead}>{t("analysis.col_places")}</th><th className={tableHead}>{t("analysis.col_time")}</th><th className={tableHead}></th></tr></thead>
              <tbody>
                {versions.map((v) => (
                  <tr key={v.id} data-version={v.id} data-scope={v.scope} data-status={v.status}>
                    <td className={tableCell}><span className="font-semibold">{v.label}</span>{v.isSynthetic && <> <Badge tone="neutral" icon="flask">{t("common.synthetic")}</Badge></>}<span className="block text-xs text-abu">{formatDateTime(v.createdAt, t.locale)}</span></td>
                    <td className={tableCell}>{t.dynamic(`analysis.scope.${v.scope}`)}</td>
                    <td className={tableCell}><Badge tone={v.status === "active" ? "success" : v.status === "failed" ? "danger" : "neutral"}>{t.dynamic(`analysis.version_status.${v.status}`)}</Badge></td>
                    <td className={tableCell}>{v.stats.stations === undefined ? "–" : formatNumber(v.stats.stations, t.locale, 0)}</td>
                    <td className={tableCell}>{v.stats.placesKept === undefined ? "–" : formatNumber(v.stats.placesKept, t.locale, 0)}</td>
                    <td className={tableCell}>{v.stats.seconds?.total === undefined ? "–" : t("analysis.seconds", { value: formatNumber(v.stats.seconds.total, t.locale, 1) })}</td>
                    <td className={tableCell}>{officer && v.status === "ready" && <InlineAction action={activateVersion} fields={{ versionId: v.id }}>{t("analysis.activate")}</InlineAction>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-abu">{t("analysis.enrichment_note")}</p>
        </Card>

        <Card title={t("analysis.parameters_title")} description={t("analysis.parameters_text")}>
          <ul className="divide-y divide-garis/70" data-parameters-list>
            {parameters.active.map((p) => (
              <li key={p.id} className="py-4" data-parameter={p.key} data-parameter-version={p.versionNo} data-parameter-label={p.label}>
                <p className="mb-2 flex flex-wrap items-center gap-2 font-semibold text-malam">{t.dynamic(`analysis.parameter.${p.key}`)} <code className="text-xs font-normal text-abu">{p.ref}</code> <PolicyLabel label={p.label} t={t} /></p>
                <p className="mb-2 text-sm text-abu">{t.dynamic(`analysis.parameter_text.${p.key}`)}</p>
                <ParameterValuesList p={p} t={t} />
                <p className="mt-2 text-xs text-abu">{t("analysis.published_line", { date: formatDate(p.publishedAt, t.locale), by: p.publishedBy ?? t("matching.by_system"), from: p.effectiveFrom })} • {p.reason}</p>
                {manager && <div className="mt-2 max-w-3xl"><SpecForm action={publishParam} fields={parameterFields(p, t)} hidden={{ key: p.key }} idPrefix={`param-${p.key}`} summary={t("analysis.publish_new")} submitLabel={t("analysis.publish")} columns={2} intro={t("analysis.publish_text")} /></div>}
              </li>
            ))}
          </ul>
          {parameters.history.length > 0 && (
            <details className="mt-2"><summary className="cursor-pointer text-sm font-semibold text-tautan hover:underline">{t("analysis.history", { count: parameters.history.length })}</summary>
              <ul className="mt-2 space-y-1 text-sm" data-parameter-history>{parameters.history.map((p) => <li key={p.id} data-history={p.ref}><code className="text-xs">{p.ref}</code> • {formatDate(p.publishedAt, t.locale)} • {p.publishedBy ?? t("matching.by_system")} • {p.reason}</li>)}</ul>
            </details>
          )}
        </Card>

        <Card title={t("analysis.weights_title")} description={t("analysis.weights_text")}>
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse" data-weight-sets>
              <thead><tr><th className={tableHead}>{t("matching.col_category")}</th>{INDICATORS.map((k) => <th key={k} className={tableHead}>{t.dynamic(`matching.indicator.${k}`)}</th>)}<th className={tableHead}>{t("analysis.col_version")}</th></tr></thead>
              <tbody>
                {weights.active.map((w) => (
                  <tr key={w.id} data-weight-category={w.category} data-weight-version={w.versionNo} data-weight-label={w.label}>
                    <td className={tableCell}>{t.dynamic(`business_type.${w.category}`, undefined, w.category)}</td>
                    {INDICATORS.map((k) => <td key={k} className={tableCell} data-weight={k}>{formatNumber(w.weights[k], t.locale, 2)}</td>)}
                    <td className={tableCell}>v{w.versionNo} <PolicyLabel label={w.label} t={t} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-abu">{t("analysis.weights_note")}</p>
          {manager && (
            <div className="mt-3 max-w-3xl">
              <SpecForm action={publishWeights} idPrefix="weights" summary={t("analysis.publish_weights")} submitLabel={t("analysis.publish")} columns={2} intro={t("analysis.publish_weights_text")}
                fields={[{ name: "category", label: t("matching.col_category"), kind: "select", required: true, wide: true, options: weights.active.map((w) => ({ value: w.category, label: t.dynamic(`business_type.${w.category}`, undefined, w.category) })) },
                  ...INDICATORS.map((k): FieldSpec => ({ name: k, label: t.dynamic(`matching.indicator.${k}`), required: true, placeholder: "0–100" })), status, reason]} />
            </div>
          )}
          {weights.history.length > 0 && (
            <details className="mt-2"><summary className="cursor-pointer text-sm font-semibold text-tautan hover:underline">{t("analysis.history", { count: weights.history.length })}</summary>
              <ul className="mt-2 space-y-1 text-sm" data-weight-history>{weights.history.map((w) => <li key={w.id}>{t.dynamic(`business_type.${w.category}`, undefined, w.category)} v{w.versionNo} • {INDICATORS.map((k) => formatNumber(w.weights[k], t.locale, 2)).join(" / ")} • {formatDate(w.publishedAt, t.locale)} • {w.reason}</li>)}</ul>
            </details>
          )}
        </Card>

        <Card title={t("analysis.rubric_title")} description={t("analysis.rubric_text")}>
          {held.length > 0 && <div className="mb-3" data-rubric-held={held.length}><Alert tone="warning" title={t("analysis.rubric_held_title")}>{t("analysis.rubric_held_text", { list: held.map((r) => `v${r.versionNo}`).join(", ") })}</Alert></div>}
          {activeRubrics.map((r) => (
            <div key={r.id} data-rubric={r.level} data-rubric-version={r.versionNo} data-threshold={r.threshold}>
              <p className="mb-2 flex flex-wrap items-center gap-2 font-semibold text-malam">{t.dynamic(`portfolio.level.${r.level}`)} v{r.versionNo} <PolicyLabel label={r.label} t={t} />
                <span className="text-sm font-normal text-abu">{t("analysis.rubric_numbers", { threshold: formatNumber(r.threshold, t.locale, 2), change: formatNumber(r.sensitivityChange * 100, t.locale, 0) })}</span></p>
              <RubricBlock r={r} t={t} />
              {manager && (
                <div className="mt-3 max-w-3xl">
                  <SpecForm action={publishRubricVersion} hidden={{ level: r.level }} idPrefix={`rubric-${r.level}`} summary={t("analysis.publish_rubric")} submitLabel={t("analysis.publish")} columns={2} intro={t("analysis.publish_rubric_text")}
                    fields={[{ name: "matrixX", label: t("analysis.field.matrixX"), hint: t("analysis.hint.matrix"), kind: "textarea", rows: 4, required: true, value: matrixText(r.matrixX) },
                      { name: "matrixY", label: t("analysis.field.matrixY"), hint: t("analysis.hint.matrix"), kind: "textarea", rows: 4, required: true, value: matrixText(r.matrixY) },
                      { name: "threshold", label: t("analysis.field.threshold"), value: String(r.threshold), required: true }, { name: "crLimit", label: t("analysis.field.crLimit"), value: String(r.crLimit), required: true },
                      { name: "sensitivityChange", label: t("analysis.field.sensitivityChange"), value: String(r.sensitivityChange), required: true }, status, reason]} />
                </div>
              )}
            </div>
          ))}
          <p className="mt-3 text-xs text-abu">{t("analysis.rubric_note")}</p>
        </Card>
      </div>
    </div>
  );
}
