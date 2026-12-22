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
