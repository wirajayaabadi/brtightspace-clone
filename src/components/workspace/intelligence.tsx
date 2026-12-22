import type { ReactNode } from "react";
import { Badge, type Tone } from "@/components/ui/basics";
import type { SourceNote } from "@/modules/intelligence/index";
import { formatDate, formatNumber } from "@/shared/i18n/index";
import type { Translate } from "@/shared/i18n/translate";

/** Shared presentation of M3 readings. Server components: texts come from the dictionary of the request. */

export const distanceText = (m: number): string => (m >= 1000 ? `${Math.round(m / 100) / 10} km` : `${Math.round(m)} m`);
export const radiusText = (m: number): string => (m >= 1000 ? `${m / 1000} km` : `${m} m`);

/** Market quadrant colours, the same as on the map. Text stays in text ink; the dot carries identity. */
export const MARKET_COLOR: Record<string, string> = { white_space: "#00b894", competitive: "#257de0", saturation_risk: "#f47230", uncertain: "#8a8f98" };

/**
 * A machine-readable reason in words. Some codes carry values after colons
 * ("dominant_generator:office:12"); the values go into the sentence as {a} and {b}.
 * `family` is a key prefix and ends with a dot.
 */
export function reasonText(code: string, t: Translate, family = "geo.reason."): string {
  const [head, a, b] = code.split(":");
  const params: Record<string, string> = {};
  if (a !== undefined) params.a = head === "dominant_generator" ? t.dynamic(`geo.archetype.${a}`, undefined, a) : a;
  if (b !== undefined) params.b = b;
  return t.dynamic(`${family}${head}`, params, code);
}

export function ReasonList({ codes, t, family, empty }: { codes: string[]; t: Translate; family?: string; empty?: ReactNode }) {
  if (codes.length === 0) return empty ? <span className="text-abu">{empty}</span> : null;
  return <ul className="list-disc space-y-0.5 pl-4 text-sm">{[...new Set(codes)].map((c) => <li key={c} data-reason={c.split(":")[0]}>{reasonText(c, t, family)}</li>)}</ul>;
}

export function MarketQuadrant({ quadrant, t }: { quadrant: string; t: Translate }) {
  const none = quadrant === "insufficient_data";
  return (
    <span className="inline-flex items-center gap-1.5 text-sm font-semibold whitespace-nowrap text-malam" data-quadrant={quadrant}>
      <span aria-hidden className="inline-block size-3 rounded-full" style={none ? { border: "2px dashed #6b7280" } : { background: MARKET_COLOR[quadrant], boxShadow: "0 0 0 1px #cbd2d9" }} />
      {t.dynamic(`geo.quadrant.${quadrant}`)}
    </span>
  );
}

const COVERAGE_TONE: Record<string, Tone> = { covered: "success", partial: "warning", unknown: "neutral" };
export function CoverageBadge({ coverage, share, t }: { coverage: string; share?: number; t: Translate }) {
  return <Badge tone={COVERAGE_TONE[coverage] ?? "neutral"}>{t.dynamic(`geo.coverage.${coverage}`)}{coverage === "partial" && share !== undefined ? ` ${formatNumber(share * 100, t.locale, 0)}%` : ""}</Badge>;
}

/** "demo" marks a value taken from the worked examples: usable to try the method, not an approved policy. */
export function PolicyLabel({ label, t }: { label: string; t: Translate }) {
  return <span data-policy-label={label}><Badge tone={label === "approved" ? "success" : "warning"} icon={label === "approved" ? "patch-check" : "cone-striped"}>{t.dynamic(`analysis.label.${label}`)}</Badge></span>;
}

const ELIGIBILITY_TONE: Record<string, Tone> = { eligible: "success", conditionally_eligible: "warning", ineligible: "danger", insufficient_data: "neutral" };
export function EligibilityBadge({ eligibility, t }: { eligibility: string; t: Translate }) {
  return <Badge tone={ELIGIBILITY_TONE[eligibility] ?? "neutral"}>{t.dynamic(`matching.eligibility.${eligibility}`)}</Badge>;
}

/** A 0–100 value as a thin bar with its number. A missing value is said to be missing and draws no bar. */
export function ScoreBar({ value, t, color = "#257de0", digits = 1 }: { value: number | null; t: Translate; color?: string; digits?: number }) {
  if (value === null) return <span className="text-sm text-abu italic">{t("common.unknown")}</span>;
  return (
    <span className="inline-flex items-center gap-2 align-middle">
      <span className="inline-block h-2 w-20 rounded-full bg-[#e6eaf0]" aria-hidden><span className="block h-2 rounded-full" style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: color }} /></span>
      <span className="text-sm tabular-nums">{formatNumber(value, t.locale, digits)}</span>
    </span>
  );
}

/** Where a reading comes from: sources with their release and licence, the enrichment version and when it became active. */
export function SourceLines({ source, t }: { source: SourceNote | null; t: Translate }) {
  if (!source) return <p className="text-sm text-abu">{t("geo.source_none")}</p>;
  return (
    <ul className="space-y-1 text-sm" data-source-version={source.versionId} data-source-synthetic={source.synthetic}>
      <li><span className="font-semibold">{t("geo.source_version")}:</span> {source.label}{source.activatedAt ? ` • ${t("geo.source_active_since", { date: formatDate(source.activatedAt, t.locale) })}` : ""}
        {source.synthetic && <> <Badge tone="neutral" icon="flask">{t("common.synthetic")}</Badge></>}</li>
      <li><span className="font-semibold">{t("geo.source_places")}:</span> {source.places ? [source.places.name, source.places.release, source.places.licence, source.places.attribution].filter(Boolean).join(" • ") : t("geo.source_none")}</li>
      <li><span className="font-semibold">{t("geo.source_population")}:</span> {source.population ? [source.population.name, source.population.product, source.population.licence, source.population.attribution].filter(Boolean).join(" • ") : t("geo.source_none")}</li>
    </ul>
  );
}

/** Parameter versions a result used, each with its demo or approved label. */
export function ParameterRefs({ refs, labels, t }: { refs: Record<string, string>; labels?: Record<string, string>; t: Translate }) {
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-abu" data-parameters={Object.values(refs).join(",")}>
      <span className="font-semibold">{t("analysis.parameters_used")}:</span>
      {Object.entries(refs).map(([k, ref]) => <span key={k} className="inline-flex items-center gap-1"><code>{ref}</code>{labels?.[k] && <PolicyLabel label={labels[k]} t={t} />}</span>)}
    </p>
  );
}
