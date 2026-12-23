/**
 * Reports and attribution (BI-02, BI-04, BI-06 • closes G07 with working definitions). Pure rules.
 *
 * Every ratio is returned with its numerator, its denominator, what was left out of the denominator
 * and the day it is read on. A ratio with an empty denominator is null, never 0%.
 */

// ------------------------------------------------------------------ occupancy (BI-02)

export type UnitFact = {
  id: string; stationId: string; verified: boolean; onHold: boolean;
  /** Physical cells the unit is made of. A unit with no cell on record stands alone. */
  cells: string[];
  occupancy: "occupied" | "vacant" | "unknown";
  /** A contract allocation covers the reference day. */
  covered: boolean;
};
export type UnitClass = "eligible" | "conflict" | "unverified" | "parent";

/**
 * Which units enter the denominator.
 *  - conflict: an open data issue holds the unit back from aggregation. Shown beside the figure, never inside it.
 *  - unverified: nobody with authority has confirmed the unit.
 *  - parent: a combined unit whose smaller units are counted. Counting both would count the same floor twice.
 * Everything else is eligible.
 */
export function classifyUnits(units: readonly UnitFact[]): Map<string, UnitClass> {
  const out = new Map<string, UnitClass>();
  const candidates: UnitFact[] = [];
  for (const u of units) {
    if (u.onHold) out.set(u.id, "conflict");
    else if (!u.verified) out.set(u.id, "unverified");
    else candidates.push(u);
  }
  const byCell = new Map<string, UnitFact[]>();
  for (const u of candidates) for (const c of u.cells) {
    const sharing = byCell.get(c);
    if (sharing) sharing.push(u); else byCell.set(c, [u]);
  }
  for (const u of candidates) {
    let parent = false;
    if (u.cells.length > 1) {
      const mine = new Set(u.cells);
      const others = new Set<UnitFact>();
      for (const c of u.cells) for (const v of byCell.get(c) ?? []) if (v.id !== u.id) others.add(v);
      parent = [...others].some((v) => v.cells.length < u.cells.length && v.cells.every((c) => mine.has(c)));
    }
    out.set(u.id, parent ? "parent" : "eligible");
  }
  return out;
}

export type Occupancy = {
  /** Verified units that enter the denominator on the reference day. */
  eligible: number; occupied: number; vacant: number;
  /** Eligible units nobody has observed on or before the day. In the denominator, and shown, so the ratio is not read as certain. */
  unknown: number;
  excluded: { conflict: number; unverified: number; parent: number; total: number };
  /** occupied / eligible. Null when nothing is eligible. */
  rate: number | null;
  /** Eligible units under a contract in force on the day, and the same as a ratio. */
  covered: number; coverageRate: number | null;
  /** Units under a contract that are outside the denominator (on hold, unverified or a parent). */
  coveredOutside: number;
};

export const ratio = (part: number, whole: number): number | null => (whole > 0 ? part / whole : null);

export function occupancyOf(units: readonly UnitFact[], classes: ReadonlyMap<string, UnitClass> = classifyUnits(units)): Occupancy {
  const o: Occupancy = { eligible: 0, occupied: 0, vacant: 0, unknown: 0, excluded: { conflict: 0, unverified: 0, parent: 0, total: 0 }, rate: null, covered: 0, coverageRate: null, coveredOutside: 0 };
  for (const u of units) {
    const k = classes.get(u.id) ?? "unverified";
    if (k !== "eligible") {
      o.excluded[k] += 1;
      o.excluded.total += 1;
      if (u.covered) o.coveredOutside += 1;
      continue;
    }
    o.eligible += 1;
    o[u.occupancy] += 1;
    if (u.covered) o.covered += 1;
  }
  o.rate = ratio(o.occupied, o.eligible);
  o.coverageRate = ratio(o.covered, o.eligible);
  return o;
}

/** The sentence a figure is read with. Stable text: it travels with the number through the API. */
export const OCCUPANCY_BASIS = "occupied_units / verified_eligible_units_on_reference_date; outside the denominator: units_on_hold (conflict), unverified_units, combined_units_whose_parts_are_counted";

// ------------------------------------------------------------------ history (BI-06)

/** Why a report for these days cannot be given, or null. A day before the first record has no data: it is not zero. */
export function historyProblem(day: string, historyStart: string | null, today: string): "future" | "before_history" | "no_history" | null {
  if (day > today) return "future";
  if (historyStart === null) return "no_history";
  return day < historyStart ? "before_history" : null;
}

// ------------------------------------------------------------------ small statistics

/** The median, or null for an empty list. Half-way between the two middle values of an even list. */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// ------------------------------------------------------------------ attribution (BI-04)

export const CHANNELS = ["generated", "assisted", "organic", "unknown"] as const;
export type Channel = (typeof CHANNELS)[number];

/** Lead sources whose first record is the platform's own work or an interest stated on the platform. */
export const PLATFORM_LEADS = ["matching", "expansion_plan", "tenant_interest"] as const;
/** Lead sources that say the lead existed before the platform recorded it. */
export const EXTERNAL_LEADS = ["nfr_outbound", "dealer_referral", "renewal"] as const;

export type AttributionEvidence = {
  leadSource: string;
  /** The day and the role that recorded the lead on the platform. */
  leadRecordedOn: string; leadRecordedRole: string;
  /**
   * The units of the case were evaluated by an official recommendation run before the lead was recorded.
   * Every promoted case has such a run (promotion needs one), so this alone is a gate that was passed,
   * not a step the platform took for a lead that came from elsewhere.
   */
  fromRecommendation: boolean;
  /** An expansion plan of the brand existed on the platform before the lead was recorded. */
  planBeforeLead: boolean;
  /** A proposal for the case was sent through the platform before the signature, and the tenant accepted it there. */
  proposalSentOn: string | null; proposalAccepted: boolean;
  /** The space was awarded through an invitation-based round on the platform. */
  bidAwarded: boolean;
  signedOn: string | null; openedOn: string;
};

/**
 * A material step the platform took in a case that came from elsewhere: a proposal sent through it
 * and accepted there by the tenant, or a round awarded on it. Passing the eligibility check and
 * keeping the paperwork are not material steps.
 */
export const materialStep = (e: AttributionEvidence): boolean => (e.proposalSentOn !== null && e.proposalAccepted) || e.bidAwarded;

/** The first record of the lead is the platform's, with the trail to show it. */
function platformFirst(e: AttributionEvidence): boolean {
  if (e.leadSource === "matching") return e.fromRecommendation;
  if (e.leadSource === "expansion_plan") return e.planBeforeLead;
  if (e.leadSource === "tenant_interest") return e.leadRecordedRole === "tenant";
  return false;
}

/**
 * The classifications the evidence supports. "Unknown" is always open: it is what is recorded when
 * the trail is not enough for anything else (BR-088).
 *  - generated: the first record of the lead was made through the platform.
 *  - assisted: the lead existed before, and the platform took a material step in it.
 *  - organic: the lead existed before, and the platform took no material step.
 */
export function supportedChannels(e: AttributionEvidence): Channel[] {
  const out: Channel[] = [];
  const external = (EXTERNAL_LEADS as readonly string[]).includes(e.leadSource);
  if (platformFirst(e)) out.push("generated");
  if (external && materialStep(e)) out.push("assisted");
  if (external && !materialStep(e)) out.push("organic");
  out.push("unknown");
  return out;
}

/** What the evidence points to: the first supported classification. */
export const suggestedChannel = (e: AttributionEvidence): Channel => supportedChannels(e)[0];

/** What each classification still lacks, for the person deciding. Keys of translations. */
export function missingFor(e: AttributionEvidence, channel: Channel): string | null {
  if (supportedChannels(e).includes(channel)) return null;
  const external = (EXTERNAL_LEADS as readonly string[]).includes(e.leadSource);
  if (channel === "generated") return (PLATFORM_LEADS as readonly string[]).includes(e.leadSource) ? "trail_missing" : "lead_not_platform";
  if (channel === "assisted") return external ? "no_material_step" : "lead_not_external";
  return external ? "material_step_on_record" : "lead_not_external";
}
