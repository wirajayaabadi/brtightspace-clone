/**
 * Commercial Opportunity Optimization (OPT-02): an opportunity is assessed with the Portfolio
 * Optimization rubric of the opportunity level.
 *
 * - The assessment is NFR's internal work. The tenant and the dealer do not read it, and it never
 *   travels with a proposal.
 * - What the dealer earns (rent) and what the Group would earn (a fee, simulated under a named
 *   scenario) are two lines, per unit and in total. They are never added together.
 * - Each assessment keeps a snapshot of the facts it was made on. Assessing again makes a new
 *   version; earlier versions stay as they were.
 */
import { db } from "../../../shared/db.ts";
import { AppError } from "../../../shared/errors.ts";
import { parse, uuid, z } from "../../../shared/validation.ts";
import { activeParameter } from "../../intelligence/index.ts";
import { isFinalTariff } from "../../inventory/index.ts";
import { type RequestContext, type SessionActor } from "../../platform/index.ts";
import { createAssessment, DEMO_CRITERIA, type FeeScenario, listOpportunityAssessments, type OpportunityAssessmentRow, partialSum, type PartialSum, simulatedFee, yearsOf } from "../../strategy/index.ts";
import { addEvent, opportunityAccess, opportunityScope } from "./opportunities.ts";

type Raw = Record<string, unknown>;
/** Criteria of the demo rubric of the opportunity level, in form order. A published rubric may differ; the form then follows the rubric in force. */
export const DEMO_OPPORTUNITY_CRITERIA = (["x", "y"] as const).flatMap((axis) => DEMO_CRITERIA.opportunity[axis].map((c) => ({ axis, key: c.key, label: c.label, mandatory: c.mandatory })));

export type UnitEconomics = {
  unitId: string; unitCode: string; stationNumber: string; stationName: string; state: string; dealerState: string;
  /** The dealer's line: published rent per year and over the period. Null: no amount is published. */
  annualRent: number | null; rentKind: "final" | "indicative" | "unknown"; dealerRentalIncome: number | null;
  /** The Group's line: the fee under the named scenario. Always a simulation. */
  pertaminaContribution: number | null;
};
export type OpportunityEconomics = {
  valueKind: "simulated";
  opportunity: { id: string; status: string; briefVersion: number };
  brand: { id: string; name: string; category: string }; format: { id: string; name: string };
  period: { from: string; to: string; years: number };
  feeScenario: { key: string; label: string; basis: string; amount: number; parameters: string; parametersLabel: string };
  units: UnitEconomics[];
  /** Totals over the units still in the case. `unknown` counts units whose amount is not on record. */
  dealerRentalIncome: PartialSum; pertaminaContribution: PartialSum;
};

/**
 * The economics of an opportunity as they stand now, for NFR. Rent is read from the dealer's
 * published tariff; the fee from the chosen fee scenario (the first one when none is named).
 */
export async function opportunityEconomics(actor: SessionActor, opportunityId: unknown, feeScenarioKey?: string, ctx: RequestContext = {}): Promise<OpportunityEconomics> {
  const id = parse(uuid, opportunityId);
  const scope = await opportunityScope(db, id);
  const access = await opportunityAccess(db, actor, scope, ctx);
  // The Group's contribution and NFR's comparison are internal: a party of the case is not enough.
  if (access.party !== "nfr") throw new AppError("forbidden");
  const fees = await activeParameter("fee_scenarios");
  const fee = (feeScenarioKey ? fees.params.scenarios.find((s) => s.key === feeScenarioKey) : fees.params.scenarios[0]) as FeeScenario | undefined;
  if (!fee) throw new AppError(feeScenarioKey ? "invalid_input" : "not_configured", feeScenarioKey ? { fieldErrors: { feeScenario: "validation.invalid" } } : { detail: "fee_scenarios" });
  const [head] = await db.query<Raw>("SELECT br.name AS brand_name, br.category, f.name AS format_name FROM opportunity o JOIN brand br ON br.id = o.brand_id JOIN business_format f ON f.id = o.format_id WHERE o.id = $1", [id]);
  const rows = await db.query<Raw>(
    `SELECT ou.unit_id, ou.state, ou.dealer_state, u.space_code, s.number, s.name, t.mode, t.annual_amount::float8 AS annual
     FROM opportunity_unit ou JOIN unit u ON u.id = ou.unit_id JOIN station s ON s.id = ou.station_id LEFT JOIN tariff t ON t.unit_id = u.id AND t.effective_to IS NULL
     WHERE ou.opportunity_id = $1 ORDER BY ou.position`, [id]);
  const period = { from: scope.from, to: scope.to };
  const years = yearsOf(period);
  const units: UnitEconomics[] = rows.map((r) => {
    const annual = r.annual === null || r.annual === undefined ? null : Number(r.annual);
    return {
      unitId: r.unit_id as string, unitCode: r.space_code as string, stationNumber: r.number as string, stationName: r.name as string, state: r.state as string, dealerState: r.dealer_state as string,
      annualRent: annual, rentKind: annual === null ? "unknown" : isFinalTariff(r.mode as never) ? "final" : "indicative", dealerRentalIncome: annual === null ? null : annual * years,
      pertaminaContribution: simulatedFee(fee, annual, period),
    };
  });
  const live = units.filter((u) => u.state === "active");
  return {
    valueKind: "simulated", opportunity: { id, status: scope.status, briefVersion: scope.briefVersion }, brand: { id: scope.brandId, name: head.brand_name as string, category: head.category as string }, format: { id: scope.formatId, name: head.format_name as string },
    period: { ...period, years }, feeScenario: { key: fee.key, label: fee.label, basis: fee.basis, amount: fee.amount, parameters: fees.ref, parametersLabel: fees.label }, units,
    dealerRentalIncome: partialSum(live.map((u) => u.dealerRentalIncome)), pertaminaContribution: partialSum(live.map((u) => u.pertaminaContribution)),
  };
}

const assessSchema = z.object({
  factors: z.unknown(),
  feeScenario: z.string().max(40).optional().or(z.literal("")),
  note: z.string().trim().max(1000, "validation.too_long").optional(),
  rubric: uuid.optional(),
});

/**
 * Records an assessment of an opportunity (POST /assessments with level "opportunity"). Officer or
 * Manager. The economics of this moment are stored with it, and the timeline of the case notes,
 * for NFR only, that an assessment was made.
 */
export async function assessOpportunity(actor: SessionActor, opportunityId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ id: string; stage: "preliminary"; quadrant: string }> {
  const id = parse(uuid, opportunityId);
  const v = parse(assessSchema, input);
  const economics = await opportunityEconomics(actor, id, v.feeScenario || undefined, ctx);
  const horizonMonths = Math.min(Math.max(Math.round(economics.period.years * 12), 1), 240);
  return createAssessment(actor, { target: id, level: "opportunity", rubric: v.rubric, factors: v.factors ?? [], horizonMonths, note: v.note }, ctx, {
    id, organizationId: (await opportunityScope(db, id)).organizationId, context: economics as unknown as Record<string, unknown>,
    onCreated: async (tx, assessmentId, quadrant) => {
      await addEvent(tx, { opportunityId: id, kind: "assessment_recorded", actor, audience: "internal", payload: { assessment: assessmentId, quadrant } });
    },
  });
}

/** Every assessment of the opportunity, newest first, each with the facts it was made on. NFR only. */
export async function opportunityAssessments(actor: SessionActor, opportunityId: unknown, ctx: RequestContext = {}): Promise<OpportunityAssessmentRow[]> {
  const id = parse(uuid, opportunityId);
  const access = await opportunityAccess(db, actor, await opportunityScope(db, id), ctx);
  if (access.party !== "nfr") throw new AppError("forbidden");
  return listOpportunityAssessments(actor, id, ctx);
}
