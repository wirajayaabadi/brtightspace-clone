import Link from "next/link";
import { Badge, tableCell, tableHead, type Tone } from "@/components/ui/basics";
import { cx } from "@/lib/gaya";
import type { OfferComparison } from "@/modules/pipeline/index";
import { formatCurrency, formatNumber } from "@/shared/i18n/index";
import type { Translate } from "@/shared/i18n/translate";

/** Read-only pieces shared by the M5 pages: negotiation, bidding, reservation, contracts. No data access here. */

const OFFER_TONES: Record<string, Tone> = { open: "warning", agreed: "success", rejected: "danger", withdrawn: "neutral", expired: "neutral", void: "neutral" };
export function OfferStateBadge({ state, t }: { state: string; t: Translate }) {
  return <Badge tone={OFFER_TONES[state] ?? "neutral"}>{t.dynamic(`offers.state.${state}`)}</Badge>;
}

const VERSION_TONES: Record<string, Tone> = { current: "info", agreed: "success", rejected: "danger", superseded: "neutral", withdrawn: "neutral", expired: "neutral" };
export function VersionStateBadge({ state, t }: { state: string; t: Translate }) {
  return <Badge tone={VERSION_TONES[state] ?? "neutral"}>{t.dynamic(`offers.version_state.${state}`)}</Badge>;
}

const ROUND_TONES: Record<string, Tone> = { draft: "neutral", open: "warning", closed: "info", evaluated: "info", awarded: "success", no_award: "neutral", cancelled: "danger" };
export function RoundStateBadge({ state, t }: { state: string; t: Translate }) {
  return <Badge tone={ROUND_TONES[state] ?? "neutral"}>{t.dynamic(`bidding.state.${state}`)}</Badge>;
}

const CONTRACT_TONES: Record<string, Tone> = { draft: "neutral", in_review: "warning", approved: "info", signed: "info", active: "success", expired: "neutral", terminated: "danger", cancelled: "neutral" };
export function ContractStateBadge({ state, t }: { state: string; t: Translate }) {
  return <Badge tone={CONTRACT_TONES[state] ?? "neutral"}>{t.dynamic(`contracts.state.${state}`)}</Badge>;
}

/** Says whether a rule (hold duration, validity, tie-break, template) rests on demonstration values or on an approved policy. */
export function ParameterBadge({ label, t }: { label: "demo" | "approved"; t: Translate }) {
  return label === "approved" ? null : <Badge tone="warning" icon="sliders">{t("offers.parameter.demo")}</Badge>;
}

/**
 * Offers side by side for NFR (OPT-03): the rental rate, the dealer's benefit, Pertamina's simulated
 * contribution per fee scenario and the assessment. The recommendation follows the assessment, never
 * the rent alone, and the reasons are listed under the table.
 */
export function OfferComparisonTable({ comparison, t }: { comparison: OfferComparison; t: Translate }) {
  const round = comparison.subject.kind === "round";
  const money = (v: number | null) => (v === null ? <span className="text-abu italic">{t("common.unknown")}</span> : <span className="tabular-nums">{formatCurrency(v, t.locale)}</span>);
  return (
    <>
      <div className="relative overflow-x-auto">
        <table className="w-full min-w-[980px] border-collapse" data-offer-comparison data-recommended={comparison.recommended ?? ""}>
          <thead><tr><th className={tableHead}>{t.dynamic(round ? "offers.cmp_bidder" : "offers.col_version")}</th><th className={tableHead}>{t("offers.cmp_rent")}</th><th className={tableHead}>{t("offers.cmp_dealer")}</th>
            {comparison.basis.scenarios.map((s) => <th key={s.key} className={tableHead}>{t("offers.cmp_group", { scenario: s.label })}</th>)}
            <th className={tableHead}>{t("offers.cmp_assessment")}</th></tr></thead>
          <tbody>
            {comparison.rows.map((r) => (
              <tr key={r.versionId} data-compare-version={r.versionNo} data-compare-organization={r.organizationName} data-compare-current={r.current} data-recommended={r.flags.recommended} data-highest-rent={r.flags.highestRent} className={cx(!r.current && "text-abu")}>
                <td className={tableCell}>{round && <span className="block font-semibold">{r.organizationName}</span>}<span className={cx(!round && "font-semibold")}>{t("offers.version", { version: r.versionNo })}</span> <VersionStateBadge state={r.state} t={t} />{r.flags.recommended && <> <Badge tone="success">{t("offers.cmp_recommended")}</Badge></>}
                  {!r.current && <span className="block text-xs">{t("offers.cmp_comparator")}</span>}</td>
                <td className={tableCell}>{money(r.annualRent)}{r.flags.highestRent && <span className="block text-xs text-abu">{t("offers.cmp_highest_rent")}</span>}</td>
                <td className={tableCell}>{money(r.dealerRentalIncome)}</td>
                {comparison.basis.scenarios.map((s) => <td key={s.key} className={tableCell} data-contribution={s.key}>{money(r.contributions[s.key] ?? null)}{r.flags.highestContribution.includes(s.key) && <span className="block text-xs text-abu">{t("offers.cmp_highest_contribution")}</span>}</td>)}
                <td className={tableCell}>{r.assessment ? (
                  <span data-assessment={r.assessment.quadrant}><Link href={`/dashboard/portfolio/${r.assessment.id}`} className="font-semibold text-tautan hover:underline">{t.dynamic(`portfolio.quadrant.${r.assessment.quadrant}`)}</Link>
                    <span className="block text-xs text-abu">X {r.assessment.x === null ? "–" : formatNumber(r.assessment.x, t.locale, 2)} • Y {r.assessment.y === null ? "–" : formatNumber(r.assessment.y, t.locale, 2)}</span>
                    <span className="block text-xs text-abu">{t("offers.cmp_judgements", { viability: r.assessment.partnershipViability ?? "–", readiness: r.assessment.operationalReadiness ?? "–", strategic: r.assessment.strategicValue ?? "–" })}</span>
                    {r.assessment.note && <span className="block text-xs">{r.assessment.note}</span>}</span>
                ) : <span className="text-abu italic">{t("offers.cmp_not_assessed")}</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3 className="mt-4 text-sm font-semibold text-malam">{t("offers.cmp_reasons")}</h3>
      <ul className="mt-1 list-disc pl-4 text-sm" data-comparison-reasons={comparison.reasons.join(",")}>
        {comparison.reasons.map((r) => { const [code, scenario] = r.split(":"); return <li key={r}>{t.dynamic(`offers.reason.${code}`, { scenario: comparison.basis.scenarios.find((s) => s.key === scenario)?.label ?? "" })}</li>; })}
      </ul>
      <p className="mt-2 text-xs text-abu">{t("offers.cmp_basis", { ref: comparison.basis.feeParameters.ref })} {t.dynamic(`offers.parameter.${comparison.basis.feeParameters.label}`)}</p>
    </>
  );
}
