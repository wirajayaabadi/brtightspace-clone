import "server-only";
import { AppError } from "@/shared/errors";

/**
 * Small readers shared by the M5 routes. The contract names a period as one string and a rent as
 * one amount; the use cases work with a start, an end and one line per unit.
 */

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** `2027-01-01/2028-01-01`, start inclusive, end exclusive. Absent stays absent: the use case then takes the period of the opportunity. */
export function period(value: unknown): { start?: string; end?: string } {
  if (value === undefined || value === null || value === "") return {};
  const parts = typeof value === "string" ? value.split("/") : [];
  if (parts.length !== 2 || !parts.every((p) => DAY.test(p))) throw new AppError("invalid_input", { fieldErrors: { period: "validation.period_format" } });
  return { start: parts[0], end: parts[1] };
}

/** The contract says accept, the use cases say approve. Anything else is passed on and refused by the use case. */
export const decision = (value: unknown, no: "reject" | "return"): unknown => (value === "accept" ? "approve" : value === "reject" ? no : value);

/** The commercial terms a request may carry besides rent and period. All optional; what is absent is decided by the use case. */
export const terms = (body: Record<string, unknown>): Record<string, unknown> => ({
  paymentSchedule: body.paymentSchedule, deposit: body.deposit, includedServices: body.includedServices, conditions: body.conditions, validDays: body.validDays, note: body.note,
});

type Line = { unit: string; annualRent: unknown };
type VersionTerms = { id: string; from: string; to: string; paymentSchedule: string; deposit: number | null; includedServices: string | null; conditions: string | null; units: { unitId: string }[] };

/**
 * The input of a new version from a request that may name the rent and the period only: what the
 * request leaves out is carried over from the version it answers, so a counter-offer on the rent
 * does not silently drop the deposit or the conditions. One amount prices a single unit; a case
 * with several units needs its lines.
 */
export function revisionInput(body: Record<string, unknown>, answered: VersionTerms | undefined, basedOn: string | undefined): Record<string, unknown> {
  const p = period(body.period);
  const units: Line[] | unknown = Array.isArray(body.units) ? body.units : answered?.units.length === 1 ? [{ unit: answered.units[0].unitId, annualRent: body.rent }] : [];
  return {
    units, start: p.start ?? answered?.from, end: p.end ?? answered?.to, paymentSchedule: body.paymentSchedule ?? answered?.paymentSchedule,
    deposit: body.deposit !== undefined ? body.deposit : answered?.deposit, includedServices: body.includedServices ?? answered?.includedServices ?? undefined, conditions: body.conditions ?? answered?.conditions ?? undefined,
    validDays: body.validDays, note: body.note, basedOn,
  };
}
