import type { ReactNode } from "react";
import { Badge, type Tone } from "@/components/ui/basics";
import { formatCurrency } from "@/shared/i18n/index";
import type { Translate } from "@/shared/i18n/translate";

/** Read-only pieces shared by the M4 pages: pipeline, feasibility, proposals, inbox. No data access here. */

const STATE_TONES: Record<string, Tone> = { qualified: "info", proposed: "info", negotiating: "warning", selected: "success", reserved: "success", won: "success", lost: "danger", cancelled: "neutral" };
export function OpportunityStateBadge({ state, t }: { state: string; t: Translate }) {
  return <Badge tone={STATE_TONES[state] ?? "neutral"}>{t.dynamic(`pipeline.state.${state}`)}</Badge>;
}

const DEALER_TONES: Record<string, Tone> = { pending: "warning", confirmed: "success", declined: "danger" };
export function DealerStateBadge({ state, t }: { state: string; t: Translate }) {
  return <Badge tone={DEALER_TONES[state] ?? "neutral"}>{t.dynamic(`pipeline.dealer_state.${state}`)}</Badge>;
}

/** Rent of several units: what is known is summed, what is unknown is counted, never taken as zero. */
export function RentSum({ sum, t }: { sum: { known: number; unknown: number }; t: Translate }): ReactNode {
  if (sum.known === 0 && sum.unknown > 0) return <span className="text-abu italic" data-known={0} data-unknown={sum.unknown}>{t("pipeline.rent_unknown")}</span>;
  return <span data-known={sum.known} data-unknown={sum.unknown}>{formatCurrency(sum.known, t.locale)}{sum.unknown > 0 && <span className="text-abu"> + {t("pipeline.rent_unknown_count", { count: sum.unknown })}</span>}</span>;
}

/** A value produced by a simulation or resting on demonstration parameters is always marked as such. */
export function SimulationBadge({ t }: { t: Translate }) {
  return <Badge tone="warning" icon="calculator">{t("finance.simulation_label")}</Badge>;
}

const VIABILITY_TONES: Record<string, Tone> = { meets_criteria: "success", does_not_meet: "danger", not_computable: "neutral" };
/** The tenant's own verdict on its own criteria. Not an approval by anybody. */
export function ViabilityBadge({ status, t }: { status: string | null; t: Translate }) {
  return <Badge tone={VIABILITY_TONES[status ?? "not_computable"] ?? "neutral"}>{t.dynamic(`finance.viability.${status ?? "not_computable"}`)}</Badge>;
}

const PROPOSAL_TONES: Record<string, Tone> = { draft: "neutral", sent: "info", superseded: "neutral", withdrawn: "danger" };
export function ProposalStateBadge({ state, t }: { state: string; t: Translate }) {
  return <Badge tone={PROPOSAL_TONES[state] ?? "neutral"}>{t.dynamic(`proposals.state.${state}`)}</Badge>;
}

const RESPONSE_TONES: Record<string, Tone> = { pending: "warning", accepted: "success", rejected: "danger", revision_requested: "info" };
export function ResponseBadge({ response, t }: { response: string; t: Translate }) {
  return <Badge tone={RESPONSE_TONES[response] ?? "neutral"}>{t.dynamic(`proposals.response.${response}`)}</Badge>;
}

/** A figure of a simulation: the number in its unit, or the reason why there is none. Never a silent zero. */
export function MetricValue({ metric, t }: { metric: { key: string; unit: string; value: number | null; text: string | null; reason: string | null }; t: Translate }): ReactNode {
  if (metric.unit === "status") return <ViabilityBadge status={metric.text} t={t} />;
  if (metric.value === null) return <span className="text-abu italic" data-reason={metric.reason ?? ""}>{t.dynamic(`finance.reason.${(metric.reason ?? "not_available").split(":")[0]}`, undefined, t("finance.reason.not_available"))}</span>;
  const text = metric.unit === "idr" ? formatCurrency(metric.value, t.locale) : metric.unit === "percent" ? `${metric.value.toLocaleString(t.locale === "en" ? "en-US" : "id-ID", { maximumFractionDigits: 2 })}%` : t("finance.years", { count: metric.value.toLocaleString(t.locale === "en" ? "en-US" : "id-ID", { maximumFractionDigits: 2 }) });
  return <span className="tabular-nums" data-value={metric.value}>{text}</span>;
}

type DocView = {
  version: number; sentAt: string | null; validUntil: string | null; recipient: { name: string }; brand: { name: string; category: string }; formats: string[];
  partnerOverview: string | null; businessOpportunity: string | null; commercialTerms: string | null; supportingEvidence: string | null; nextAction: string | null; synthetic: boolean;
  locations: {
    itemId: string; station: { number: string; name: string; city: string | null; lat: number | null; lng: number | null }; unit: { code: string; label: string | null; sizeM2: number | null }; period: { from: string; to: string };
    rent: { annual: number | null; kind: string }; note: string | null; response: string; responseReason: string | null;
    analysis: { state: string; radiusM: number | null; population: { total: number | null; coverage: string } | null; poi: { total: number | null; coverage: string } | null; competition: { direct: number | null; substitute: number | null; complementary: number | null } | null; source: string | null } | null;
  }[];
};

/**
 * The proposal as its recipient reads it. The same component draws NFR's preview and the tenant's
 * page, from the same data: the view built for the recipient, which holds nothing internal.
 */
export function ProposalDocument({ view, t, children }: { view: DocView; t: Translate; children?: (itemId: string) => ReactNode }) {
  const n = (v: number | null): string => (v === null ? t("common.unknown") : Math.round(v).toLocaleString(t.locale === "en" ? "en-US" : "id-ID"));
  const section = (title: string, text: string | null, key: string) => text && <section className="mt-4" data-section={key}><h3 className="text-sm font-semibold text-malam">{title}</h3><p className="mt-1 text-sm whitespace-pre-line">{text}</p></section>;
  return (
    <article className="rounded-md border border-garis bg-white p-4" data-recipient-view data-version={view.version}>
      <p className="text-xs text-abu">{t("proposals.doc_to")}: <strong>{view.recipient.name}</strong> • {view.brand.name} • {view.formats.join(", ")} • {t("proposals.version", { version: view.version })}{view.validUntil && <> • {t("proposals.valid_until", { date: view.validUntil })}</>}</p>
      {view.synthetic && <p className="mt-1 text-xs text-abu">{t("proposals.synthetic_note")}</p>}
      {section(t("proposals.partner_overview"), view.partnerOverview, "partner_overview")}
      {section(t("proposals.business_opportunity"), view.businessOpportunity, "business_opportunity")}
      <h3 className="mt-4 text-sm font-semibold text-malam">{t("proposals.locations", { count: view.locations.length })}</h3>
      <ul className="mt-2 grid gap-3" data-locations>
        {view.locations.map((l) => (
          <li key={l.itemId} className="rounded-md border border-garis p-3" data-location={l.unit.code} data-response={l.response} data-rent-kind={l.rent.kind}>
            <p className="flex flex-wrap items-center gap-2 text-sm"><span className="font-semibold">SPBU {l.station.number} {l.station.name} • {l.unit.code}</span><ResponseBadge response={l.response} t={t} /></p>
            <p className="mt-1 text-xs text-abu">{l.station.city ?? ""}{l.unit.label ? ` • ${l.unit.label}` : ""} • {l.unit.sizeM2 === null ? t("common.unknown") : `${l.unit.sizeM2} m²`} • {l.period.from} – {l.period.to}</p>
            <p className="mt-1 text-sm" data-rent>{l.rent.annual === null ? <span className="text-abu italic">{t("pipeline.rent_unknown")}</span> : <>{formatCurrency(l.rent.annual, t.locale)} {t("proposals.per_year")} <Badge tone={l.rent.kind === "final" ? "success" : "warning"}>{t.dynamic(`proposals.rent.${l.rent.kind}`)}</Badge></>}</p>
            {l.station.lat !== null && l.station.lng !== null && <p className="mt-1 text-xs text-abu" data-map>{t("proposals.map")}: {l.station.lat.toFixed(5)}, {l.station.lng.toFixed(5)}</p>}
            {l.analysis && (l.analysis.state !== "ready" ? <p className="mt-1 text-xs text-abu" data-analysis="not_available">{t("proposals.analysis_unavailable")}</p> : (
              <p className="mt-1 text-xs" data-analysis="ready">
                {l.analysis.population && <span className="mr-3" data-population>{t("proposals.population")}: {n(l.analysis.population.total)}</span>}
                {l.analysis.poi && <span className="mr-3" data-poi>{t("proposals.poi")}: {n(l.analysis.poi.total)}</span>}
                {l.analysis.competition && <span className="mr-3" data-competition>{t("proposals.competition")}: {n(l.analysis.competition.direct)} / {n(l.analysis.competition.substitute)} / {n(l.analysis.competition.complementary)}</span>}
                {l.analysis.radiusM !== null && <span className="text-abu">{t("proposals.radius", { radius: l.analysis.radiusM })}{l.analysis.source ? ` • ${l.analysis.source}` : ""}</span>}
              </p>
            ))}
            {l.note && <p className="mt-1 text-sm" data-note>{l.note}</p>}
            {l.responseReason && l.response !== "accepted" && <p className="mt-1 text-xs" data-response-reason>{t("proposals.reason")}: {l.responseReason}</p>}
            {children?.(l.itemId)}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-abu">{t("proposals.analysis_note")}</p>
      {section(t("proposals.commercial_terms"), view.commercialTerms, "commercial_terms")}
      {section(t("proposals.supporting_evidence"), view.supportingEvidence, "supporting_evidence")}
      {section(t("proposals.next_action"), view.nextAction, "next_action")}
      <p className="mt-4 border-t border-garis pt-2 text-xs text-abu">{t("proposals.footer")}</p>
    </article>
  );
}
