/**
 * Business measures (M6-4): what the workspace can say about its own effect, and what it cannot.
 *
 * Each measure carries its denominator. Nothing here is a trend: the workspace has no earlier
 * period to compare with, and no comparison group of stations outside the platform. Where a
 * measure needs one of those, the answer is a stated limitation, not a number.
 */
import { db } from "../../../shared/db.ts";
import { AppError } from "../../../shared/errors.ts";
import { authorize, type RequestContext, type SessionActor } from "../../platform/index.ts";
import { type Channel, ratio } from "../domain/reports.ts";
import { listContractWatch, type Retention, retentionOf } from "./outlets.ts";
import { type PipelineReport, pipelineReport, type PortfolioReport, portfolioReport } from "./reports.ts";
import { dbToday } from "./scope.ts";

type Raw = Record<string, unknown>;

/** A report, or null when the records do not reach the days asked for. Every other failure is raised. */
export async function whenAvailable<T>(work: Promise<T>): Promise<T | null> {
  try {
    return await work;
  } catch (e) {
    if (e instanceof AppError && e.code === "history_unavailable") return null;
    throw e;
  }
}

export type ChannelValue = {
  outlets: number;
  /** Rent per year of the contracts in force behind these outlets. The mandate holder's income unless an entitlement says otherwise. */
  contractedRentPerYear: number;
  /** Confirmed receipts of Pertamina on these contracts. Held and void events are not in it. */
  realizedPertamina: number;
  /** Confirmed rent receipts of the mandate holder on these contracts. */
  realizedMandateHolder: number;
};

export type BusinessMeasures = {
  asOf: string;
  /**
   * Incremental economic contribution. `estimable` is false: an increment is a difference from what
   * would have happened without the platform, and no comparison group or earlier baseline is on
   * record. What can be shown is the contribution of the outlets by classification, which is an
   * attribution of the trail and not an increment.
   */
  incremental: { estimable: false; reason: "no_comparator"; byChannel: Record<Channel | "unclassified", ChannelValue> };
  /** Null while no opportunity is on record. */
  timeToOffer: PipelineReport["timeToOffer"] | null;
  qualifiedInterest: PipelineReport["interest"] | null;
  /** Strategic partnership conversion: brands a Manager marked strategic, and how far each got. */
  strategic: { partners: number; withOpportunity: number; withSignedContract: number; withOperatingOutlet: number; rate: number | null };
  /** Expansion: brands that signed here, and those that signed for a second location. Retention: renewed over ended and eligible. */
  expansion: { brandsSigned: number; brandsExpanded: number; contractsSigned: number; outletsOpened: number; rate: number | null };
  retention: Retention;
  /** Commercial occupancy on the day: eligible units under a contract in force. */
  commercialOccupancy: { covered: number; eligible: number; rate: number | null; excluded: number; asOf: string } | null;
  conversion: PipelineReport["conversion"] | null;
  /** Why no trend is shown: the first days the records reach (null: nothing on record yet). */
  history: { inventoryFrom: string | null; pipelineFrom: string | null; trend: "not_available" };
};

/** The measures of M6.4 over everything on record, read today. NFR only. */
export async function businessMeasures(actor: SessionActor, ctx: RequestContext = {}, parts?: { portfolio: PortfolioReport | null; pipeline: PipelineReport | null }): Promise<BusinessMeasures> {
  await authorize(db, actor, "report.read", {}, ctx, { type: "report" });
  const portfolio = parts ? parts.portfolio : await whenAvailable(portfolioReport(actor, {}, ctx));
  const pipeline = parts ? parts.pipeline : await whenAvailable(pipelineReport(actor, {}, ctx));
  // An outlet belongs to the first contract of a chain; receipts and rent of its renewals count for it too.
  const rows = await db.query<Raw>(
    `WITH RECURSIVE chain AS (
       SELECT op.id AS opening_id, op.contract_id FROM opening op
       UNION ALL SELECT ch.opening_id, n.id FROM contract n JOIN chain ch ON n.predecessor_id = ch.contract_id)
     SELECT coalesce(a.channel, 'unclassified') AS channel, count(DISTINCT ch.opening_id)::int AS outlets,
            coalesce(sum(c.annual_rent) FILTER (WHERE c.status IN ('signed', 'active') AND c.period_from <= current_date AND c.period_to > current_date), 0) AS rent,
            coalesce(sum((SELECT sum(e.amount) FROM economic_event e WHERE e.contract_id = c.id AND e.state = 'confirmed' AND e.beneficiary = 'pertamina')), 0) AS pertamina,
            coalesce(sum((SELECT sum(e.amount) FROM economic_event e WHERE e.contract_id = c.id AND e.state = 'confirmed' AND e.beneficiary = 'mandate_holder')), 0) AS holder
     FROM chain ch JOIN contract c ON c.id = ch.contract_id LEFT JOIN attribution a ON a.opening_id = ch.opening_id AND a.status = 'current'
     GROUP BY 1`);
  const empty = (): ChannelValue => ({ outlets: 0, contractedRentPerYear: 0, realizedPertamina: 0, realizedMandateHolder: 0 });
  const byChannel: BusinessMeasures["incremental"]["byChannel"] = { generated: empty(), assisted: empty(), organic: empty(), unknown: empty(), unclassified: empty() };
  for (const r of rows) byChannel[r.channel as Channel | "unclassified"] = { outlets: r.outlets as number, contractedRentPerYear: Number(r.rent), realizedPertamina: Number(r.pertamina), realizedMandateHolder: Number(r.holder) };
  const [s] = await db.query<Raw>(
    `SELECT count(*)::int AS partners,
            count(*) FILTER (WHERE EXISTS (SELECT 1 FROM opportunity o WHERE o.brand_id = b.id))::int AS with_opportunity,
            count(*) FILTER (WHERE EXISTS (SELECT 1 FROM opportunity o JOIN contract c ON c.opportunity_id = o.id WHERE o.brand_id = b.id AND c.signed_on IS NOT NULL))::int AS with_contract,
            count(*) FILTER (WHERE EXISTS (SELECT 1 FROM outlet ot WHERE ot.brand_id = b.id AND ot.status = 'operating'))::int AS with_outlet
     FROM brand b WHERE b.strategic = 'strategic' AND b.status = 'active'`);
  const [e] = await db.query<Raw>(
    `WITH signed AS (SELECT o.brand_id, count(*)::int AS n, count(DISTINCT c.station_id)::int AS stations FROM contract c JOIN opportunity o ON o.id = c.opportunity_id WHERE c.signed_on IS NOT NULL AND c.predecessor_id IS NULL GROUP BY o.brand_id)
     SELECT count(*)::int AS brands, count(*) FILTER (WHERE n > 1)::int AS expanded, coalesce(sum(n), 0)::int AS contracts, (SELECT count(*)::int FROM opening) AS opened FROM signed`);
  const watch = await listContractWatch(actor);
  return {
    asOf: portfolio?.asOf ?? (await dbToday(db)),
    incremental: { estimable: false, reason: "no_comparator", byChannel },
    timeToOffer: pipeline?.timeToOffer ?? null, qualifiedInterest: pipeline?.interest ?? null,
    strategic: { partners: s.partners as number, withOpportunity: s.with_opportunity as number, withSignedContract: s.with_contract as number, withOperatingOutlet: s.with_outlet as number, rate: ratio(s.with_contract as number, s.partners as number) },
    expansion: { brandsSigned: e.brands as number, brandsExpanded: e.expanded as number, contractsSigned: e.contracts as number, outletsOpened: e.opened as number, rate: ratio(e.expanded as number, e.brands as number) },
    retention: retentionOf(watch.items),
    commercialOccupancy: portfolio ? { covered: portfolio.occupancy.covered, eligible: portfolio.occupancy.eligible, rate: portfolio.occupancy.coverageRate, excluded: portfolio.occupancy.excluded.total, asOf: portfolio.asOf } : null,
    conversion: pipeline?.conversion ?? null,
    history: { inventoryFrom: portfolio?.historyStart ?? null, pipelineFrom: pipeline?.historyStart ?? null, trend: "not_available" },
  };
}
