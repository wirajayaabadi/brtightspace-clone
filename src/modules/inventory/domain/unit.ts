/**
 * Commercial unit rules. Pure module: no I/O, unit tested.
 *
 * Four facts about a unit are kept apart and never derived from one another by a write:
 *   physical occupancy       what is in the space now (observed)
 *   contract status          whether a contract commits the space (from the allocation ledger)
 *   commercial availability  whether the party with authority offers it
 *   reservation status       whether a hold blocks it for a negotiation
 * The public label is computed from the four when a page is rendered.
 */

export type Occupancy = "occupied" | "vacant" | "unknown";
export type Availability = "available" | "upcoming" | "needs_confirmation" | "not_offered";
export type ContractStatus = "none" | "active" | "upcoming" | "expired";
export type ReservationStatus = "none" | "held";
export type PublicLabel = "available" | "upcoming" | "needs_confirmation" | "occupied" | "not_offered";

export type UnitFacts = { occupancy: Occupancy; availability: Availability; contract: ContractStatus; reservation: ReservationStatus };

/**
 * What a visitor is told. The order matters:
 * a running contract or an occupied space is never shown as available, a hold or an unconfirmed
 * state asks for confirmation, and "upcoming" is used only when the party with authority said so.
 */
export function publicLabel(f: UnitFacts): PublicLabel {
  if (f.contract === "active") return f.availability === "upcoming" ? "upcoming" : "occupied";
  if (f.reservation === "held") return "needs_confirmation";
  if (f.availability === "needs_confirmation") return "needs_confirmation";
  if (f.availability === "upcoming") return "upcoming";
  if (f.availability === "not_offered") return f.occupancy === "occupied" ? "occupied" : "not_offered";
  // Offered, but the space is reported as still occupied: nobody may promise it yet.
  if (f.occupancy === "occupied") return "needs_confirmation";
  return "available";
}

/** Indonesian wording of the label on the public pages. "Tersedia" and "Tersewa" are the words the existing site uses. */
export const PUBLIC_LABEL_TEXT: Record<PublicLabel, string> = {
  available: "Tersedia", occupied: "Tersewa", upcoming: "Akan tersedia", needs_confirmation: "Perlu konfirmasi", not_offered: "Tidak ditawarkan",
};

export type Period = { from: string; to: string };

/** Contract status of a unit on a given day, from its contract periods [from, to). */
export function contractStatus(periods: Period[], today: string): ContractStatus {
  if (periods.some((p) => p.from <= today && today < p.to)) return "active";
  if (periods.some((p) => p.from > today)) return "upcoming";
  return periods.length > 0 ? "expired" : "none";
}

export const TARIFF_MODES = ["fixed", "negotiable", "starting_from", "range", "on_request"] as const;
export type TariffMode = (typeof TARIFF_MODES)[number] | "listed";
export type RentPeriod = "year" | "month";
export type TariffInput = { mode: TariffMode; amount: number | null; upperAmount: number | null; period: RentPeriod | null };

/** Returns the field and message key of the first problem, or null when the tariff is consistent. */
export function tariffProblem(t: TariffInput): { field: string; message: string } | null {
  if (t.mode === "on_request") {
    if (t.amount !== null || t.upperAmount !== null) return { field: "amount", message: "validation.tariff_on_request" };
    return null;
  }
  if (t.amount === null || !Number.isFinite(t.amount) || t.amount <= 0) return { field: "amount", message: "validation.tariff_amount" };
  if (!t.period) return { field: "period", message: "validation.tariff_period" };
  if (t.mode === "range") {
    if (t.upperAmount === null || !Number.isFinite(t.upperAmount)) return { field: "upperAmount", message: "validation.tariff_upper" };
    // An inverted range is refused, never swapped silently (BR-019).
    if (t.upperAmount < t.amount) return { field: "upperAmount", message: "validation.tariff_range" };
  } else if (t.upperAmount !== null) return { field: "upperAmount", message: "validation.tariff_upper_unused" };
  return null;
}

/** The same amount per year, so that monthly and yearly tariffs compare on one basis (BR-015). On request has no number. */
export const annualTariff = (amount: number | null, period: RentPeriod | null): number | null =>
  amount === null || period === null ? null : period === "month" ? amount * 12 : amount;

/** A tariff a tenant may read as the price to pay. "Starting from", a range and "negotiable" are openings, not final values. */
export const isFinalTariff = (mode: TariffMode): boolean => mode === "fixed";

/**
 * Attributes whose change alters what a commitment was made about. While an active commitment
 * exists they are not changed directly: the new value waits for a review (BR-018).
 */
export const MATERIAL_FIELDS = ["size_m2", "cells"] as const;

/** Specification attributes shown for completeness. A missing one is "not provided", never zero. */
export const SPEC_FIELDS = ["size_m2", "electricity_w", "height_m", "length_m", "width_m", "floor", "position", "description", "photos"] as const;

/** Area of a set of cells. Unknown when any cell has no size: a partial sum would look like a real figure. */
export function cellArea(sizes: (number | null)[]): number | null {
  if (sizes.length === 0 || sizes.some((s) => s === null)) return null;
  return Math.round(sizes.reduce<number>((sum, s) => sum + (s as number), 0) * 100) / 100;
}

/** Two half-open periods overlap when each starts before the other ends. Touching periods do not. */
export const periodsOverlap = (a: Period, b: Period): boolean => a.from < b.to && b.from < a.to;
