/** Data quality issue catalogue. Pure module. */

export const ISSUE_KINDS = [
  "duplicate_code", "duplicate_station_number", "shared_coordinates", "coordinate_missing", "coordinate_suspect",
  "extreme_value", "source_only", "value_conflict", "material_change_review", "occupancy_after_expiry",
  "possible_duplicate_partner", "merge_review", "manual",
] as const;
export type IssueKind = (typeof ISSUE_KINDS)[number];

export type IssueRisk = "high" | "medium" | "low";
export type IssueStatus = "open" | "resolved" | "dismissed";
/** What an open issue holds back. */
export type IssueBlock = "aggregation" | "availability" | "allocation" | "claim";

/** Default risk and blocked functions per kind. The risk orders the review queue; it is not a score of the data. */
export const ISSUE_DEFAULTS: Record<IssueKind, { risk: IssueRisk; blocks: IssueBlock[] }> = {
  duplicate_code: { risk: "high", blocks: ["aggregation", "availability", "allocation"] },
  duplicate_station_number: { risk: "high", blocks: ["claim"] },
  occupancy_after_expiry: { risk: "high", blocks: ["availability", "allocation"] },
  material_change_review: { risk: "high", blocks: ["allocation"] },
  value_conflict: { risk: "medium", blocks: [] },
  extreme_value: { risk: "medium", blocks: ["aggregation"] },
  coordinate_suspect: { risk: "medium", blocks: [] },
  coordinate_missing: { risk: "medium", blocks: [] },
  source_only: { risk: "medium", blocks: [] },
  possible_duplicate_partner: { risk: "medium", blocks: [] },
  merge_review: { risk: "medium", blocks: [] },
  shared_coordinates: { risk: "low", blocks: [] },
  manual: { risk: "medium", blocks: [] },
};

/** Ways an issue can be closed. `dismissed` means the data was right and nothing changed. */
export const RESOLUTIONS = ["corrected", "kept_separate", "merged", "retired", "accepted_as_is", "dismissed"] as const;
export type Resolution = (typeof RESOLUTIONS)[number];

/** How a value came to be. Shown next to the value; there is no numerical confidence score. */
export const VALUE_KINDS = ["reported", "derived", "estimated", "simulated"] as const;
export type ValueKind = (typeof VALUE_KINDS)[number];

/** Days after which a reported value is shown as possibly outdated. A display rule, not a score. */
export const FRESHNESS_DAYS = { tariff: 180, availability: 30, occupancy: 180, specification: 365 } as const;
export type FreshnessTopic = keyof typeof FRESHNESS_DAYS;

export function freshness(topic: FreshnessTopic, recordedOn: Date | string | null, today: Date = new Date()): "current" | "stale" | "unknown" {
  if (!recordedOn) return "unknown";
  const at = typeof recordedOn === "string" ? new Date(recordedOn) : recordedOn;
  if (Number.isNaN(at.getTime())) return "unknown";
  return (today.getTime() - at.getTime()) / 86_400_000 > FRESHNESS_DAYS[topic] ? "stale" : "current";
}

/**
 * Completeness of a set of attributes: which are filled and which are missing, by name.
 * The caller shows the list. A missing attribute is "not provided"; it is never counted as zero.
 */
export function completeness(values: Record<string, unknown>, fields: readonly string[]): { filled: string[]; missing: string[] } {
  const present = (v: unknown) => v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && v.length === 0);
  return { filled: fields.filter((f) => present(values[f])), missing: fields.filter((f) => !present(values[f])) };
}
