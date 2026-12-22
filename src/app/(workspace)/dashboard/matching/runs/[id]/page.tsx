import Link from "next/link";
import { addToPlan, sendFeedback } from "@/app/actions/intelligence";
import { Alert, Badge, Card, EmptyState, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { Missing, NoAccess } from "@/components/workspace/commercial";
import { EligibilityBadge, PolicyLabel, radiusText, ScoreBar } from "@/components/workspace/intelligence";
import { SpecForm } from "@/components/workspace/SpecForm";
import { readable } from "@/lib/access";
import { requestContext, requireRole } from "@/lib/auth";
import { cx } from "@/lib/gaya";
import { getT } from "@/lib/i18n";
import { ELIGIBILITIES, listRunResults, MATCHING_STAGES, type Reason, type ResultView, runCities } from "@/modules/intelligence/index";
import { PAGE_ROLES } from "@/modules/platform/index";
import { listPlans } from "@/modules/strategy/index";
import { formatCurrency, formatDateTime, formatNumber } from "@/shared/i18n/index";
import type { Translate } from "@/shared/i18n/translate";

const first = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] ?? "" : v ?? "");

/** Reasons in the order of the screening stages, each in words, with the next step where one exists. */
function Reasons({ reasons, t }: { reasons: Reason[]; t: Translate }) {
  const stages = MATCHING_STAGES.filter((s) => reasons.some((r) => r.stage === s));
  if (stages.length === 0) return null;
  return (
    <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]" data-reasons>
      {stages.map((s) => (
        <div key={s} className="contents">
          <dt className="text-xs font-semibold text-abu sm:pt-0.5">{t.dynamic(`matching.stage.${s}`)}</dt>
          <dd><ul className="space-y-0.5">
            {reasons.filter((r) => r.stage === s).map((r, i) => (
              <li key={i} data-reason={r.code} data-reason-criterion={r.criterion ?? ""}>
                {t.dynamic(`matching.reason.${r.code}`, { criterion: r.criterion ? t.dynamic(`briefs.criterion.${r.criterion}`) : "" }, t.dynamic(`geo.reason.${r.code}`, undefined, r.code))}
                {r.action && <span className="text-abu"> → {t.dynamic(`matching.action.${r.action}`, undefined, r.action)}</span>}
              </li>
            ))}
          </ul></dd>
        </div>
      ))}
    </dl>
  );
}

function FactsLine({ r, t }: { r: ResultView; t: Translate }) {
  const f = r.facts;
  const parts: string[] = [];
  parts.push(typeof f.sizeM2 === "number" ? `${formatNumber(f.sizeM2, t.locale)} m²` : t("matching.fact_size_unknown"));
  parts.push(f.tariffMode === "on_request" ? t("tariffs.mode.on_request") : typeof f.annualTariff === "number" ? `${formatCurrency(f.annualTariff, t.locale)} ${t("matching.fact_per_year")}${f.tariffFinal === false ? ` (${t("matching.fact_not_final")})` : ""}` : t("matching.fact_tariff_unknown"));
  if (typeof f.electricityW === "number") parts.push(`${formatNumber(f.electricityW, t.locale, 0)} W`);
  if (typeof f.availability === "string") parts.push(t.dynamic(`units.label.${f.availability}`, undefined, f.availability));
  if (typeof f.ownOutletDistanceM === "number") parts.push(t("matching.fact_own_outlet", { distance: f.ownOutletDistanceM >= 1000 ? `${Math.round(f.ownOutletDistanceM / 100) / 10} km` : `${f.ownOutletDistanceM} m` }));
  return <p className="text-sm text-abu">{parts.join(" • ")}{f.synthetic === true && <> <Badge tone="neutral" icon="flask">{t("common.synthetic")}</Badge></>}{f.verified === false && <> <Badge tone="warning">{t("verification.unverified")}</Badge></>}</p>;
}

/**
 * One matching run with its results (MAT-03 .. MAT-08): what was read, the eligibility of every
 * candidate with its reasons in screening order, the score with each indicator's value, weight
 * and contribution, and a place to say whether a result was useful. A unit that failed a
 * mandatory requirement carries no score at all.
 */
export default async function RunPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const actor = await requireRole([...PAGE_ROLES["/dashboard/matching"]], `/dashboard/matching/runs/${id}`);
  const t = await getT();
  const sp = await searchParams;
  const ctx = await requestContext();
  const eligibility = (ELIGIBILITIES as readonly string[]).includes(first(sp.eligibility)) ? first(sp.eligibility) : "";
  const city = first(sp.city);
  const page = await readable(() => listRunResults(actor, id, { eligibility, city, cursor: first(sp.cursor), limit: 20 }, ctx));
  if (!page) return <NoAccess t={t} back="/dashboard/matching" backLabel={t("matching.back")} />;
  const { run } = page;
  const cities = (await readable(() => runCities(actor, id, ctx))) ?? [];
  const plans = ((await readable(() => listPlans(actor, ctx))) ?? []).filter((p) => p.brand.id === run.brand.id);
  const self = `/dashboard/matching/runs/${run.id}`;
  const href = (over: Record<string, string>) => { const p = new URLSearchParams({ ...(eligibility ? { eligibility } : {}), ...(city ? { city } : {}), ...over }); for (const [k, v] of [...p.entries()]) if (!v) p.delete(k); const s = p.toString(); return s ? `${self}?${s}` : self; };
  const sum = (k: string) => Number(run.summary[k] ?? 0);
  const inputs = run.inputs as { parameters?: string; enrichment?: { id: string; label: string; scope: string }[]; catalogVersion?: number; analysisRadius?: number; criteria?: string[] };
  const tiles: [string, number, string][] = [["candidates", sum("candidates"), ""], ["eligible", sum("eligible"), "eligible"], ["conditionally_eligible", sum("conditionallyEligible"), "conditionally_eligible"], ["ineligible", sum("ineligible"), "ineligible"], ["insufficient_data", sum("insufficientData"), "insufficient_data"]];

  return (
    <div data-run={run.id} data-run-mode={run.mode} data-run-side={run.side} data-run-stale={run.stale ?? ""} data-run-total={page.total}>
      <PageHeader title={<>{t("matching.result_title")} • {run.brand.name} • {run.format.name} <Badge tone={run.mode === "what_if" ? "warning" : "info"}>{t.dynamic(`matching.mode.${run.mode}`)}</Badge></>}
        description={t("matching.result_intro", { date: formatDateTime(run.createdAt, t.locale), by: run.requestedBy ?? t("matching.by_system"), version: run.brief.version })}
        actions={<Link href={`/dashboard/matching/formats/${run.format.id}`} className="text-sm font-semibold text-tautan hover:underline">{t("matching.back_format")}</Link>} />
      <div className="grid gap-6">
        {run.stale && <Alert tone="warning" title={t("matching.stale_title")}>{t.dynamic(`matching.stale.${run.stale}`)} {t("matching.stale_text")}</Alert>}
        {run.mode === "what_if" && (
          <div data-overrides={(run.overrides ?? []).map((o) => o.criterion).join(",")}><Alert tone="info" title={t("matching.whatif_banner")}>
            {t("matching.whatif_banner_text", { list: (run.overrides ?? []).map((o) => t.dynamic(`briefs.criterion.${o.criterion}`)).join(", ") })}
          </Alert></div>
        )}
        {run.summary.privateRulesExcluded === true && <Alert tone="info">{t("matching.private_excluded_text")}</Alert>}

        <Card title={t("matching.summary_title")}>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-5" data-run-summary>
            {tiles.map(([k, v, filter]) => (
              <li key={k} data-summary={k} data-value={v}>
                <Link href={filter || k === "candidates" ? href({ eligibility: filter, cursor: "" }) : self} className={cx("block rounded-md border px-3 py-2 hover:border-tautan", (eligibility || "") === filter && (filter || !eligibility) ? "border-tautan bg-[#eef5fd]" : "border-garis")}>
                  <span className="block text-2xl font-bold text-malam tabular-nums">{formatNumber(v, t.locale, 0)}</span>
                  <span className="block text-xs text-abu">{t.dynamic(k === "candidates" ? "matching.candidates" : `matching.eligibility.${k}`)}</span>
                </Link>
              </li>
            ))}
          </ul>
          <dl className="mt-4 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]" data-run-inputs data-catalog-version={inputs.catalogVersion ?? ""} data-parameters={inputs.parameters ?? ""}>
            <dt className="text-abu">{t("matching.input_weights")}</dt>
            <dd className="flex flex-wrap items-center gap-2">v{run.weightSet.version} <PolicyLabel label={run.weightSet.label} t={t} /> <span className="text-abu">{Object.entries(run.weightSet.weights).map(([k, w]) => `${t.dynamic(`matching.indicator.${k}`)} ${formatNumber(w, t.locale, 2)}%`).join(" • ")}</span></dd>
            <dt className="text-abu">{t("matching.input_parameters")}</dt><dd><code className="text-xs">{inputs.parameters ?? "–"}</code></dd>
            <dt className="text-abu">{t("matching.input_enrichment")}</dt><dd>{(inputs.enrichment ?? []).map((e) => e.label).join(" • ") || t("geo.source_none")}{inputs.analysisRadius ? ` • ${t("matching.input_radius", { radius: radiusText(inputs.analysisRadius) })}` : ""}</dd>
            <dt className="text-abu">{t("matching.input_catalog")}</dt><dd>{inputs.catalogVersion ?? "–"}</dd>
          </dl>
          <p className="mt-3 text-xs text-abu">{t("matching.score_note")}</p>
        </Card>

        {cities.length > 0 && (
          <Card title={t("matching.cities_title")} description={t("matching.cities_text")}>
            <ul className="flex flex-wrap gap-2" data-run-cities>
              {cities.map((c) => (
                <li key={c.cityKey ?? "-"}><Link href={href({ city: c.cityKey && c.cityKey !== city ? c.cityKey : "", cursor: "" })} data-city={c.cityKey ?? ""} className={cx("inline-block rounded-full border px-3 py-1 text-sm hover:border-tautan", c.cityKey === city && city ? "border-tautan bg-[#eef5fd] font-semibold" : "border-garis")}>
                  {c.city || t("common.unknown")} <span className="text-abu">{c.eligible}{c.conditional ? ` + ${c.conditional}` : ""}</span></Link></li>
              ))}
            </ul>
          </Card>
        )}

        <Card title={t("matching.results_title", { count: page.total })} description={t("matching.results_text")}>
          {page.items.length === 0 ? <EmptyState icon="search" title={t("matching.results_empty")}>{t("matching.results_empty_text")}</EmptyState> : (
            <ol className="divide-y divide-garis/70" data-results>
              {page.items.map((r, i) => (
                <li key={r.id} className="py-4" data-result={r.unit.code} data-result-id={r.id} data-eligibility={r.eligibility} data-score={r.score === null ? "" : r.score.toFixed(2)} data-rank={r.rank ?? ""}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-malam">{r.rank !== null && <span className="mr-2 inline-flex size-6 items-center justify-center rounded-full bg-malam text-xs text-white">{r.rank}</span>}
                        {r.unit.code}{r.unit.name ? ` • ${r.unit.name}` : ""} <EligibilityBadge eligibility={r.eligibility} t={t} />{!r.unit.current && <> <Badge tone="neutral">{t("matching.unit_withdrawn")}</Badge></>}</p>
                      <p className="text-sm">SPBU {r.station.number} • {r.station.name}{r.station.city ? ` • ${r.station.city}` : ""}
                        {r.station.key && <> • <Link href={`/dashboard/geo/stations/${encodeURIComponent(r.station.key)}?category=${encodeURIComponent(run.brand.category)}`} className="text-tautan hover:underline">{t("geo.open_analysis")}</Link></>}</p>
                      <FactsLine r={r} t={t} />
                    </div>
                    <div className="text-right">
                      <p className="text-xs text-abu">{t("matching.score")}</p>
                      <p className="text-2xl font-bold text-malam tabular-nums">{r.score === null ? <span className="text-base font-normal text-abu">{t.dynamic(r.eligibility === "eligible" ? "matching.score_incomplete" : "matching.score_none")}</span> : formatNumber(r.score, t.locale, 2)}</p>
                    </div>
                  </div>
                  {r.breakdown && (
                    <div className="relative mt-3 overflow-x-auto">
                      <table className="w-full max-w-2xl min-w-[480px] border-collapse" data-breakdown>
                        <thead><tr><th className={tableHead}>{t("matching.indicator")}</th><th className={tableHead}>{t("matching.value")}</th><th className={tableHead}>{t("matching.weight")}</th><th className={tableHead}>{t("matching.contribution")}</th></tr></thead>
                        <tbody>{r.breakdown.map((b) => (
                          <tr key={b.indicator} data-indicator={b.indicator} data-value={b.value ?? ""} data-contribution={b.contribution === null ? "" : b.contribution.toFixed(2)}>
                            <td className={tableCell}>{t.dynamic(`matching.indicator.${b.indicator}`)}</td><td className={tableCell}><ScoreBar value={b.value} t={t} /></td>
                            <td className={tableCell}>{formatNumber(b.weight, t.locale, 2)}%</td><td className={tableCell}>{b.contribution === null ? <Missing t={t} /> : formatNumber(b.contribution, t.locale, 2)}</td>
                          </tr>
                        ))}</tbody>
                      </table>
                    </div>
                  )}
                  <div className="mt-3"><Reasons reasons={r.reasons} t={t} /></div>
                  <div className="mt-3 grid gap-2 md:grid-cols-2">
                    <div data-feedback={r.feedback ? String(r.feedback.useful) : ""}>
                      {r.feedback && <p className="text-xs text-abu">{t.dynamic(r.feedback.useful ? "matching.feedback_useful" : "matching.feedback_not_useful")} • {r.feedback.reason}</p>}
                      <SpecForm action={sendFeedback} hidden={{ resultId: r.id }} idPrefix={`fb-${i}`} summary={t("matching.feedback_title")} submitLabel={t("matching.feedback_send")} variant="garis" intro={t("matching.feedback_text")}
                        fields={[{ name: "useful", label: t("matching.feedback_question"), kind: "select", required: true, options: [{ value: "true", label: t("common.yes") }, { value: "false", label: t("common.no") }] },
                          { name: "reason", label: t("field.reason"), kind: "textarea", required: true, minLength: 3, maxLength: 1000, rows: 2 }]} />
                    </div>
                    {plans.length > 0 && run.mode === "official" && !run.stale && r.unit.current && (r.eligibility === "eligible" || r.eligibility === "conditionally_eligible") && (
                      <div data-add-to-plan>
                        <SpecForm action={addToPlan} hidden={{ resultId: r.id }} idPrefix={`plan-${i}`} summary={t("plans.add_from_result")} submitLabel={t("plans.add")} variant="garis"
                          fields={[{ name: "planId", label: t("plans.plan"), kind: "select", required: true, value: plans.length === 1 ? plans[0].id : "", options: plans.map((p) => ({ value: p.id, label: p.name })) }]} />
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}
          {(page.nextCursor || first(sp.cursor)) && (
            <p className="mt-4 flex gap-4 text-sm">
              {first(sp.cursor) && <Link href={href({ cursor: "" })} className="font-semibold text-tautan hover:underline">{t("matching.first_page")}</Link>}
              {page.nextCursor && <Link href={href({ cursor: page.nextCursor })} className="font-semibold text-tautan hover:underline" data-next-page>{t("common.next")}</Link>}
            </p>
          )}
        </Card>
      </div>
    </div>
  );
}
