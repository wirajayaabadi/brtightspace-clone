import Link from "next/link";
import type { ReactNode } from "react";
import { Alert, Badge, type Tone } from "@/components/ui/basics";
import { tombol } from "@/lib/gaya";
import type { TariffView, UnitView } from "@/modules/inventory/index";
import { formatCurrency, formatDate, formatNumber } from "@/shared/i18n/index";
import type { Translate } from "@/shared/i18n/translate";

/** Read-only pieces shared by the M2 workspace pages: assets, data quality, partners, briefs. No data access here. */

/** An unknown value. Shown as words, never as 0 or an empty cell that could be read as zero. */
export function Missing({ t }: { t: Translate }) {
  return <span className="text-abu italic">{t("common.unknown")}</span>;
}

export const quantity = (value: number | null, unit: string, t: Translate): ReactNode => (value === null ? <Missing t={t} /> : `${formatNumber(value, t.locale)} ${unit}`);

export const LIFECYCLE_TONES: Record<string, Tone> = { prospect: "info", registered: "warning", active: "success", inactive: "neutral", merged: "neutral" };
const LABEL_TONES: Record<string, Tone> = { available: "success", occupied: "danger", upcoming: "info", needs_confirmation: "warning", not_offered: "neutral" };

/** What a visitor is told about the unit, computed from the four facts. */
export function PublicLabelBadge({ label, t }: { label: string; t: Translate }) {
  return <Badge tone={LABEL_TONES[label] ?? "neutral"}>{t.dynamic(`units.label.${label}`)}</Badge>;
}

/** The four facts of a unit, each named, so that none is mistaken for another. */
export function UnitFacts({ unit, t }: { unit: UnitView; t: Translate }) {
  const rows: [string, string, Tone][] = [
    [t("units.fact_occupancy"), t.dynamic(`units.occupancy.${unit.occupancy}`), unit.occupancy === "occupied" ? "danger" : unit.occupancy === "vacant" ? "success" : "neutral"],
    [t("units.fact_contract"), t.dynamic(`units.contract.${unit.contract}`), unit.contract === "active" ? "danger" : unit.contract === "none" ? "neutral" : "info"],
    [t("units.fact_availability"), t.dynamic(`units.availability.${unit.availability}`), LABEL_TONES[unit.availability] ?? "neutral"],
    [t("units.fact_reservation"), t.dynamic(`units.reservation.${unit.reservation}`), unit.reservation === "held" ? "warning" : "neutral"],
  ];
  return (
    <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs" data-unit-facts={`${unit.occupancy}|${unit.contract}|${unit.availability}|${unit.reservation}`}>
      {rows.map(([name, value, tone]) => (
        <div key={name} className="contents">
          <dt className="text-abu">{name}</dt>
          <dd><Badge tone={tone}>{value}</Badge></dd>
        </div>
      ))}
    </dl>
  );
}

/** A tariff with its mode, period and yearly equivalent. "On request" and "not on record" are words, not numbers. */
export function TariffText({ tariff, t }: { tariff: TariffView | null; t: Translate }) {
  if (!tariff) return <Missing t={t} />;
  if (tariff.mode === "on_request") return <span>{t("tariffs.mode.on_request")}</span>;
  const period = t.dynamic(`tariffs.per.${tariff.period}`);
  const amount = `${formatCurrency(tariff.amount, t.locale)}${tariff.upperAmount !== null ? ` – ${formatCurrency(tariff.upperAmount, t.locale)}` : ""} ${period}`;
  return (
    <span>
      {tariff.mode !== "fixed" && tariff.mode !== "range" && <span className="text-abu">{t.dynamic(`tariffs.mode.${tariff.mode}`)} </span>}
      <span className="font-semibold">{amount}</span>
      {tariff.period === "month" && <span className="block text-xs text-abu">{t("tariffs.per_year_equivalent", { amount: formatCurrency(tariff.annualAmount, t.locale) })}</span>}
    </span>
  );
}

/** Where a value comes from and how far it can be trusted: kind, source, date. Words, not a score. */
export function Provenance({ kind, verification, source, date, t }: { kind: string; verification: string; source: string; date: string | Date | null; t: Translate }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1 text-xs text-abu">
      <Badge tone={verification === "verified" ? "success" : "warning"}>{t.dynamic(`verification.${verification}`)}</Badge>
      <Badge tone={kind === "simulated" ? "neutral" : "info"}>{t.dynamic(`quality.kind.${kind}`)}</Badge>
      <span>{source}{date ? ` · ${formatDate(date, t.locale)}` : ""}</span>
    </span>
  );
}

/**
 * Shown when the signed-in account may not open the object, or it does not exist. The two cases
 * read the same and carry no detail of the object (CORE-03).
 */
export function NoAccess({ t, back, backLabel }: { t: Translate; back: string; backLabel: string }) {
  return (
    <div data-no-access>
      <Alert tone="warning" title={t("workspace.no_access_title")}>{t("workspace.no_access_text")}</Alert>
      <Link href={back} className={`${tombol.garis} mt-4 inline-block`}>{backLabel}</Link>
    </div>
  );
}

/** Previous and next links for a paged list. `href` builds the address of a page number. */
export function Pager({ page, pageSize, total, href, t }: { page: number; pageSize: number; total: number; href: (page: number) => string; t: Translate }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <nav className="mt-4 flex items-center justify-between gap-3 text-sm" aria-label={t("common.pages")}>
      {page > 1 ? <Link href={href(page - 1)} className="font-semibold text-tautan hover:underline">{t("common.previous")}</Link> : <span />}
      <span className="text-abu">{t("common.page_of", { page, pages })}</span>
      {page < pages ? <Link href={href(page + 1)} className="font-semibold text-tautan hover:underline">{t("common.next")}</Link> : <span />}
    </nav>
  );
}

/** Raw value of a history or evidence entry, made readable without interpreting it. */
export function plainValue(value: unknown, t: Translate): string {
  if (value === null || value === undefined || value === "") return t("common.unknown");
  if (typeof value === "object") return Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => `${k}: ${String(v)}`).join(", ") || t("common.unknown");
  return String(value);
}
