import Link from "next/link";
import { Badge, Card, type Tone } from "@/components/ui/basics";
import type { RoleDashboard, Tile } from "@/modules/monitoring/index";
import { formatCurrency, formatNumber } from "@/shared/i18n/index";
import type { Translate } from "@/shared/i18n/translate";

/** Read-only pieces shared by the M6 pages: outlets, economic records, reports and the role dashboards. No data access here. */

const OUTLET_TONES: Record<string, Tone> = { onboarding: "warning", operating: "success", paused: "info", closed: "neutral", not_open: "neutral" };
export function OutletStateBadge({ state, t }: { state: string; t: Translate }) {
  return <Badge tone={OUTLET_TONES[state] ?? "neutral"}>{t.dynamic(`outlets.state.${state}`)}</Badge>;
}

const ISSUE_TONES: Record<string, Tone> = { open: "warning", in_progress: "info", resolved: "success" };
export function IssueStateBadge({ state, t }: { state: string; t: Translate }) {
  return <Badge tone={ISSUE_TONES[state] ?? "neutral"}>{t.dynamic(`issues.state.${state}`)}</Badge>;
}
const SEVERITY_TONES: Record<string, Tone> = { low: "neutral", medium: "warning", high: "danger" };
export function SeverityBadge({ severity, t }: { severity: string; t: Translate }) {
  return <Badge tone={SEVERITY_TONES[severity] ?? "neutral"}>{t.dynamic(`issues.severity.${severity}`)}</Badge>;
}

const RENEWAL_TONES: Record<string, Tone> = { not_due: "neutral", pending: "warning", in_progress: "info", renewed: "success", declined: "neutral", lapsed: "danger" };
export function RenewalBadge({ state, t }: { state: string; t: Translate }) {
  return <Badge tone={RENEWAL_TONES[state] ?? "neutral"}>{t.dynamic(`renewal.state.${state}`)}</Badge>;
}

const CHANNEL_TONES: Record<string, Tone> = { generated: "success", assisted: "info", organic: "neutral", unknown: "warning", unclassified: "warning" };
export function ChannelBadge({ channel, t }: { channel: string; t: Translate }) {
  return <Badge tone={CHANNEL_TONES[channel] ?? "neutral"}>{t.dynamic(`attribution.channel.${channel}`)}</Badge>;
}

const EVENT_TONES: Record<string, Tone> = { confirmed: "success", held: "warning", void: "neutral" };
export function EventStateBadge({ state, t }: { state: string; t: Translate }) {
  return <Badge tone={EVENT_TONES[state] ?? "neutral"}>{t.dynamic(`economics.state.${state}`)}</Badge>;
}

/** The kind of a money figure. The four kinds are never added up, so each figure carries its label. */
const CLASS_TONES: Record<string, Tone> = { estimated: "neutral", simulated: "warning", contracted: "info", realized: "success" };
export function ValueClassBadge({ kind, t }: { kind: "estimated" | "simulated" | "contracted" | "realized"; t: Translate }) {
  return <Badge tone={CLASS_TONES[kind]}>{t.dynamic(`economics.class.${kind}`)}</Badge>;
}

/** A ratio as a percentage. A ratio without a denominator is said to be unmeasurable: it is never shown as 0%. */
export const percentText = (value: number | null | undefined, t: Translate): string => (value === null || value === undefined ? t("bi.not_measurable") : `${formatNumber(value * 100, t.locale, 1)}%`);

const tileText = (tile: Tile, t: Translate): string =>
  tile.value === null ? "–" : tile.kind === "money" ? formatCurrency(tile.value, t.locale) : tile.kind === "percent" ? `${formatNumber(tile.value * 100, t.locale, 1)}%` : formatNumber(tile.value, t.locale, 0);

/**
 * The dashboard of a role: one card per subject, figures with their denominators and the notes a
 * figure must be read with. A dash means nothing is on record to measure it; it is not a zero.
 */
export function DashboardSections({ dashboard, t }: { dashboard: RoleDashboard; t: Translate }) {
  return (
    <div className="grid gap-6 lg:grid-cols-2" data-role-dashboard={dashboard.role} data-as-of={dashboard.asOf}>
      {dashboard.sections.map((s) => (
        <Card key={s.key} title={t.dynamic(`bi.section.${s.key}`)}
          actions={s.href ? <Link href={s.href} className="text-sm font-semibold text-tautan hover:underline" aria-label={`${t("bi.open")}: ${t.dynamic(`bi.section.${s.key}`)}`}>{t("bi.open")}</Link> : undefined}>
          <div data-bi-section={s.key}>
            {s.tiles.length > 0 && (
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
                {s.tiles.map((tile) => (
                  <div key={tile.key} className="min-w-0" data-tile={tile.key} data-tile-value={tile.value ?? ""} data-tile-kind={tile.kind}>
                    <dt className="text-xs text-abu">{t.dynamic(tile.label ?? `bi.tile.${tile.key}`)}</dt>
                    <dd className="mt-0.5 text-lg leading-tight font-bold break-words text-malam tabular-nums">
                      {tile.value === null ? <span className="font-normal text-abu" title={t("bi.no_value")}>–<span className="sr-only"> {t("bi.no_value")}</span></span> : tileText(tile, t)}
                      {tile.of !== undefined && tile.of !== null && tile.value !== null && <span className="ml-1 text-xs font-normal text-abu">{t("bi.of", { count: formatNumber(tile.of, t.locale, 0) })}</span>}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            {s.notes.length > 0 && (
              <ul className="mt-3 grid gap-1 text-xs text-abu" data-bi-notes>
                {s.notes.map((n) => <li key={n} data-bi-note={n}>{t.dynamic(`bi.note.${n}`)}</li>)}
              </ul>
            )}
          </div>
        </Card>
      ))}
    </div>
  );
}
