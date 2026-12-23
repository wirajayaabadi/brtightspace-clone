/**
 * Commercial Opportunity Optimization (OPT-02): an opportunity is assessed with the Portfolio
 * Optimization rubric of the opportunity level. Commercial Offer Optimization (OPT-03): one version
 * of an actual offer is assessed with the rubric of the offer level, and offers are compared.
 *
 * - The assessment is NFR's internal work. The tenant and the dealer do not read it, and it never
 *   travels with a proposal.
 * - What the dealer earns (rent) and what the Group would earn (a fee, simulated under a named
 *   scenario) are two lines, per unit and in total. They are never added together.
 * - Each assessment keeps a snapshot of the facts it was made on. Assessing again makes a new
 *   version; earlier versions stay as they were.
 */
import { db, type Db } from "../../../shared/db.ts";
import { AppError } from "../../../shared/errors.ts";
import { parse, uuid, z } from "../../../shared/validation.ts";
import { activeParameter } from "../../intelligence/index.ts";
import { isFinalTariff } from "../../inventory/index.ts";
import { authorize, type RequestContext, type SessionActor } from "../../platform/index.ts";
import { createAssessment, DEMO_CRITERIA, type FeeScenario, listOfferAssessments, listOpportunityAssessments, type OfferAssessmentRow, type OpportunityAssessmentRow, partialSum, type PartialSum, simulatedFee, yearsOf } from "../../strategy/index.ts";
import { compareOffers } from "../domain/offer-optimization.ts";
import { closeDueRounds } from "./bidding.ts";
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

// ------------------------------------------------------------------ Commercial Offer Optimization (OPT-03)

/** Criteria of the demo rubric of the offer level, in form order. */
export const DEMO_OFFER_CRITERIA = (["x", "y"] as const).flatMap((axis) => DEMO_CRITERIA.offer[axis].map((c) => ({ axis, key: c.key, label: c.label, mandatory: c.mandatory })));
/** Round states in which the amounts of its bids may be read by an evaluator. Before the deadline, and after a cancellation, they are sealed. */
const UNSEALED = ["closed", "evaluated", "awarded", "no_award"];

type VersionHead = { versionId: string; versionNo: number; state: string; offerId: string; kind: "direct" | "bid"; offerStatus: string; opportunityId: string; roundId: string | null; from: string; to: string; annualRent: number };
async function versionHead(q: Db, versionId: string): Promise<VersionHead> {
  const [r] = await q.query<Raw>(
    `SELECT v.id, v.version_no, v.state, v.annual_rent::float8 AS annual_rent, to_char(v.period_from, 'YYYY-MM-DD') AS d_from, to_char(v.period_to, 'YYYY-MM-DD') AS d_to, f.id AS offer_id, f.kind, f.status, f.opportunity_id, f.round_id, r.status AS round_status
     FROM offer_version v JOIN offer f ON f.id = v.offer_id LEFT JOIN bid_round r ON r.id = f.round_id WHERE v.id = $1`, [versionId]);
  if (!r) throw new AppError("not_found");
  // A round whose deadline has just passed may still be stored as open: bring it in line with the clock first.
  if (r.kind === "bid" && r.round_status === "open" && (await closeDueRounds()) > 0) return versionHead(q, versionId);
  // A sealed bid is read by nobody but its author: not for an assessment either.
  if (r.kind === "bid" && !UNSEALED.includes(r.round_status as string)) throw new AppError("round_state", { detail: "sealed" });
  return { versionId: r.id as string, versionNo: r.version_no as number, state: r.state as string, offerId: r.offer_id as string, kind: r.kind as "direct" | "bid", offerStatus: r.status as string, opportunityId: r.opportunity_id as string,
    roundId: (r.round_id as string) ?? null, from: r.d_from as string, to: r.d_to as string, annualRent: r.annual_rent as number };
}

export type OfferUnitEconomics = {
  unitId: string; unitCode: string; stationNumber: string; stationName: string;
  /** The rent this offer version states for the unit, per year. An actual offer, not a published tariff. */
  annualRent: number;
  /** The dealer's published tariff, for reference. Null: none is published. */
  publishedRent: number | null;
  /** The dealer's line: the offered rent over the period. */
  dealerRentalIncome: number;
  /** The Group's line under the named scenario. Always a simulation. */
  pertaminaContribution: number | null;
};
export type OfferEconomics = {
  valueKind: "simulated";
  offer: { id: string; kind: "direct" | "bid"; status: string; versionId: string; versionNo: number; versionState: string; roundId: string | null };
  opportunity: { id: string; status: string };
  brand: { id: string; name: string; category: string }; format: { id: string; name: string };
  period: { from: string; to: string; years: number };
  feeScenario: { key: string; label: string; basis: string; amount: number; parameters: string; parametersLabel: string };
  units: OfferUnitEconomics[];
  annualRent: number; dealerRentalIncome: number; pertaminaContribution: PartialSum;
  /** The same offer under every fee scenario on record: the contribution depends on the scenario, the rent does not. */
  scenarios: { key: string; label: string; basis: string; contribution: number | null }[];
};

const contributionOf = (fee: FeeScenario, rents: readonly number[], period: { from: string; to: string }): number | null => {
  const parts = rents.map((r) => simulatedFee(fee, r, period));
  return parts.some((x) => x === null) ? null : parts.reduce<number>((a, b) => a + (b as number), 0);
};

/**
 * The economics of one version of an actual offer, for NFR (OPT-03). The rent is the one the offer
 * states, unit by unit; the Group's contribution is simulated from it under the chosen fee scenario.
 */
export async function offerEconomics(actor: SessionActor, versionId: unknown, feeScenarioKey?: string, ctx: RequestContext = {}): Promise<OfferEconomics> {
  const vid = parse(uuid, versionId);
  const head = await versionHead(db, vid);
  const scope = await opportunityScope(db, head.opportunityId);
  const access = await opportunityAccess(db, actor, scope, ctx);
  if (access.party !== "nfr") throw new AppError("forbidden");
  const fees = await activeParameter("fee_scenarios");
  const all = fees.params.scenarios as FeeScenario[];
  const fee = feeScenarioKey ? all.find((x) => x.key === feeScenarioKey) : all[0];
  if (!fee) throw new AppError(feeScenarioKey ? "invalid_input" : "not_configured", feeScenarioKey ? { fieldErrors: { feeScenario: "validation.invalid" } } : { detail: "fee_scenarios" });
  const [names] = await db.query<Raw>("SELECT br.name AS brand_name, br.category, f.name AS format_name FROM opportunity o JOIN brand br ON br.id = o.brand_id JOIN business_format f ON f.id = o.format_id WHERE o.id = $1", [scope.id]);
  const rows = await db.query<Raw>(
    `SELECT l.unit_id, l.annual_rent::float8 AS annual_rent, u.space_code, s.number, s.name, t.annual_amount::float8 AS published
     FROM offer_version_unit l JOIN unit u ON u.id = l.unit_id JOIN station s ON s.id = l.station_id LEFT JOIN tariff t ON t.unit_id = u.id AND t.effective_to IS NULL WHERE l.version_id = $1 ORDER BY s.number, u.space_code`, [vid]);
  const period = { from: head.from, to: head.to };
  const years = yearsOf(period);
  const units: OfferUnitEconomics[] = rows.map((r) => ({
    unitId: r.unit_id as string, unitCode: r.space_code as string, stationNumber: r.number as string, stationName: r.name as string, annualRent: r.annual_rent as number,
    publishedRent: r.published === null || r.published === undefined ? null : Number(r.published), dealerRentalIncome: (r.annual_rent as number) * years, pertaminaContribution: simulatedFee(fee, r.annual_rent as number, period),
  }));
  const rents = units.map((u) => u.annualRent);
  return {
    valueKind: "simulated", offer: { id: head.offerId, kind: head.kind, status: head.offerStatus, versionId: vid, versionNo: head.versionNo, versionState: head.state, roundId: head.roundId }, opportunity: { id: scope.id, status: scope.status },
    brand: { id: scope.brandId, name: names.brand_name as string, category: names.category as string }, format: { id: scope.formatId, name: names.format_name as string }, period: { ...period, years },
    feeScenario: { key: fee.key, label: fee.label, basis: fee.basis, amount: fee.amount, parameters: fees.ref, parametersLabel: fees.label }, units,
    annualRent: rents.reduce((a, b) => a + b, 0), dealerRentalIncome: units.reduce((a, u) => a + u.dealerRentalIncome, 0), pertaminaContribution: partialSum(units.map((u) => u.pertaminaContribution)),
    scenarios: all.map((x) => ({ key: x.key, label: x.label, basis: x.basis, contribution: contributionOf(x, rents, period) })),
  };
}

/**
 * Records an assessment of one offer version (POST /assessments with level "offer"). Officer or
 * Manager. The assessment belongs to that version: a counter offer is assessed on its own, and the
 * earlier assessment stays with the earlier version as a comparator (AC-056).
 */
export async function assessOffer(actor: SessionActor, versionId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ id: string; stage: "preliminary"; quadrant: string }> {
  const vid = parse(uuid, versionId);
  const v = parse(assessSchema, input);
  const economics = await offerEconomics(actor, vid, v.feeScenario || undefined, ctx);
  const horizonMonths = Math.min(Math.max(Math.round(economics.period.years * 12), 1), 240);
  const scope = await opportunityScope(db, economics.opportunity.id);
  return createAssessment(actor, { target: vid, level: "offer", rubric: v.rubric, factors: v.factors ?? [], horizonMonths, note: v.note }, ctx, {
    id: vid, organizationId: scope.organizationId, context: economics as unknown as Record<string, unknown>,
    onCreated: async (tx, assessmentId, quadrant) => {
      await addEvent(tx, { opportunityId: scope.id, kind: "assessment_recorded", actor, audience: "internal", payload: { assessment: assessmentId, quadrant, offerVersion: economics.offer.versionNo } });
    },
  });
}

export type OfferComparisonRow = {
  versionId: string; offerId: string; kind: "direct" | "bid"; versionNo: number; state: string; organizationName: string;
  /** The version can still be acted on: it is the one in force, or the agreed one. Earlier versions are comparators. */
  current: boolean;
  from: string; to: string; unitCount: number;
  /** The rental rate: what the offer says, per year. */
  annualRent: number;
  /** The dealer's economic benefit: that rent over the period. */
  dealerRentalIncome: number;
  /** Pertamina's economic contribution, simulated, per fee scenario key. */
  contributions: Record<string, number | null>;
  /** The newest assessment of this version: scores, the three judgements asked for, and why. */
  assessment: (Pick<OfferAssessmentRow, "id" | "stage" | "quadrant" | "x" | "y" | "reasons" | "rubricVersion" | "rubricLabel" | "factors" | "createdAt" | "createdByName" | "note"> & {
    partnershipViability: number | null; operationalReadiness: number | null; strategicValue: number | null; /** Earlier assessments of the same version. */ earlier: number;
  }) | null;
  flags: { highestRent: boolean; highestContribution: string[]; recommended: boolean };
};
export type OfferComparison = {
  subject: { kind: "opportunity" | "round"; id: string };
  valueKind: "simulated";
  /** What the comparison rests on, so that it can be reproduced. */
  basis: { feeParameters: { ref: string; label: "demo" | "approved" }; scenarios: { key: string; label: string; basis: string; amount: number }[]; rule: "assessment_decides_not_rent" };
  rows: OfferComparisonRow[];
  recommended: string | null;
  reasons: string[];
};

async function buildComparison(actor: SessionActor, subject: OfferComparison["subject"], versionIds: string[], ctx: RequestContext): Promise<OfferComparison> {
  const fees = await activeParameter("fee_scenarios");
  const scenarios = fees.params.scenarios as FeeScenario[];
  const versions = await db.query<Raw>(
    `SELECT v.id, v.offer_id, v.version_no, v.state, v.annual_rent::float8 AS annual_rent, to_char(v.period_from, 'YYYY-MM-DD') AS d_from, to_char(v.period_to, 'YYYY-MM-DD') AS d_to, f.kind, f.status, f.created_at, org.name AS org_name
     FROM offer_version v JOIN offer f ON f.id = v.offer_id JOIN organization org ON org.id = f.organization_id WHERE v.id = ANY($1::uuid[])`, [versionIds]);
  const lines = await db.query<{ version_id: string; annual_rent: number }>("SELECT version_id, annual_rent::float8 AS annual_rent FROM offer_version_unit WHERE version_id = ANY($1::uuid[])", [versionIds]);
  const assessments = await listOfferAssessments(actor, versionIds, ctx);
  const value = (a: OfferAssessmentRow, axis: "x" | "y", criterion: string): number | null => a.factors.find((f) => f.axis === axis && f.criterion === criterion)?.value ?? null;
  const rows: OfferComparisonRow[] = versions.map((v) => {
    const period = { from: v.d_from as string, to: v.d_to as string };
    const rents = lines.filter((l) => l.version_id === v.id).map((l) => l.annual_rent);
    const own = assessments.filter((a) => a.versionId === v.id);
    const a = own[0];
    return {
      versionId: v.id as string, offerId: v.offer_id as string, kind: v.kind as "direct" | "bid", versionNo: v.version_no as number, state: v.state as string, organizationName: v.org_name as string,
      current: (v.state === "current" || v.state === "agreed") && (v.status === "open" || v.status === "agreed"), from: period.from, to: period.to, unitCount: rents.length,
      annualRent: v.annual_rent as number, dealerRentalIncome: rents.reduce((s, r) => s + r, 0) * yearsOf(period), contributions: Object.fromEntries(scenarios.map((x) => [x.key, contributionOf(x, rents, period)])),
      assessment: a ? { id: a.id, stage: a.stage, quadrant: a.quadrant, x: a.x, y: a.y, reasons: a.reasons, rubricVersion: a.rubricVersion, rubricLabel: a.rubricLabel, factors: a.factors, createdAt: a.createdAt, createdByName: a.createdByName, note: a.note,
        partnershipViability: value(a, "y", "partnership_viability"), operationalReadiness: value(a, "y", "operational_readiness"), strategicValue: value(a, "x", "strategic_value"), earlier: own.length - 1 } : null,
      flags: { highestRent: false, highestContribution: [], recommended: false },
    };
  });
  const keys = scenarios.map((x) => x.key);
  const compared = (list: OfferComparisonRow[]) => compareOffers(list.map((r) => ({ id: r.versionId, annualRent: r.annualRent, dealerRentalIncome: r.dealerRentalIncome, contributions: r.contributions, assessment: r.assessment && { quadrant: r.assessment.quadrant, x: r.assessment.x, y: r.assessment.y } })), keys);
  // Rent and contribution are compared over everything shown; a recommendation is made only among versions that can still be acted on.
  const all = compared(rows), live = compared(rows.filter((r) => r.current));
  for (const r of rows) r.flags = { highestRent: all.highestRent.includes(r.versionId), highestContribution: keys.filter((k) => all.highestContribution[k].includes(r.versionId)), recommended: live.recommended === r.versionId };
  const isRentReason = (x: string) => x.startsWith("rent_is_not_contribution");
  const reasons = [...all.reasons.filter(isRentReason), ...live.reasons.filter((x) => !isRentReason(x) && x !== "recommended_is_not_highest_rent")];
  // Said against everything shown, as the flags are: the recommended version may rent for less than an earlier one.
  if (live.recommended && !all.highestRent.includes(live.recommended)) reasons.push("recommended_is_not_highest_rent");
  return {
    subject, valueKind: "simulated", basis: { feeParameters: { ref: fees.ref, label: fees.label }, scenarios: scenarios.map((x) => ({ key: x.key, label: x.label, basis: x.basis, amount: x.amount })), rule: "assessment_decides_not_rent" },
    rows: subject.kind === "round" ? rows.sort((a, b) => b.annualRent - a.annualRent || a.versionId.localeCompare(b.versionId)) : rows.sort((a, b) => Number(b.current) - Number(a.current) || b.versionNo - a.versionNo || a.versionId.localeCompare(b.versionId)),
    recommended: live.recommended, reasons,
  };
}

/**
 * Every version of the commercial offers of an opportunity side by side (OPT-03, AC-056): the
 * version in force with its assessment, and the earlier versions with theirs as comparators.
 * NFR only: the Group's contribution and NFR's judgement are internal.
 */
export async function compareOpportunityOffers(actor: SessionActor, opportunityId: unknown, ctx: RequestContext = {}): Promise<OfferComparison> {
  const id = parse(uuid, opportunityId);
  const access = await opportunityAccess(db, actor, await opportunityScope(db, id), ctx);
  if (access.party !== "nfr") throw new AppError("forbidden");
  const versions = await db.query<{ id: string }>("SELECT v.id FROM offer_version v JOIN offer f ON f.id = v.offer_id WHERE f.opportunity_id = $1 AND (f.kind = 'direct' OR f.status = 'agreed')", [id]);
  return buildComparison(actor, { kind: "opportunity", id }, versions.map((v) => v.id), ctx);
}

/**
 * The bids of a round side by side, once they are no longer sealed (OPT-03). The round itself
 * competes on the rental rate; this view tells NFR what each bid would mean for the Group and how
 * it was assessed. It selects nobody: the mandate holder does.
 */
export async function compareRoundOffers(actor: SessionActor, roundId: unknown, ctx: RequestContext = {}): Promise<OfferComparison> {
  const id = parse(uuid, roundId);
  await authorize(db, actor, "assessment.read", {}, ctx, { type: "round", id });
  await closeDueRounds();
  const [round] = await db.query<{ status: string }>("SELECT status FROM bid_round WHERE id = $1", [id]);
  if (!round) throw new AppError("not_found");
  if (!UNSEALED.includes(round.status)) throw new AppError("round_state", { detail: "sealed" });
  const versions = await db.query<{ id: string }>("SELECT f.current_version_id AS id FROM offer f WHERE f.round_id = $1 AND f.kind = 'bid' AND f.status IN ('open', 'agreed') AND f.current_version_id IS NOT NULL", [id]);
  return buildComparison(actor, { kind: "round", id }, versions.map((v) => v.id), ctx);
}
