/**
 * Central error type. Use cases throw AppError; Server Actions and Route Handlers translate it
 * into a safe message for the user. `code` doubles as the translation key "error.<code>".
 */
export type ErrorCode =
  | "invalid_input" | "unauthenticated" | "forbidden" | "not_found" | "conflict" | "version_mismatch"
  | "rate_limited" | "unavailable"
  | "invalid_credentials" | "account_inactive" | "email_taken" | "link_invalid" | "invitation_mismatch"
  | "role_not_allowed" | "weak_password" | "wrong_password" | "last_admin" | "self_action"
  | "onboarding_incomplete" | "already_member" | "claim_open" | "claim_decided" | "self_review"
  | "station_conflict" | "mandate_exists" | "mandate_invalid" | "transfer_open" | "transfer_state"
  | "successor_invalid" | "not_pic" | "csrf"
  | "batch_changed" | "batch_state" | "rollback_blocked" | "issue_closed" | "issue_not_corrected" | "unit_committed"
  | "unit_on_hold" | "allocation_conflict" | "tariff_invalid" | "unit_retired" | "brief_state" | "brief_incomplete"
  | "merge_invalid" | "merge_state" | "review_open" | "name_taken"
  | "not_configured" | "enrichment_state" | "brief_not_confirmed" | "run_state" | "weights_invalid" | "matrix_invalid" | "rubric_held"
  | "assessment_state" | "level_unavailable" | "plan_state" | "not_available"
  | "opportunity_hold" | "opportunity_state" | "transition_invalid" | "unit_not_confirmed" | "simulation_state" | "consent_state"
  | "proposal_state" | "proposal_empty" | "thread_state" | "not_participant" | "file_state" | "file_rejected"
  | "offer_state" | "offer_version_stale" | "offer_expired" | "round_state" | "bid_late" | "not_invited" | "award_state"
  | "reservation_state" | "contract_state" | "contract_not_approved" | "allocation_missing"
  | "history_unavailable";

const STATUS: Record<ErrorCode, number> = {
  invalid_input: 422, unauthenticated: 401, forbidden: 403, not_found: 404, conflict: 409, version_mismatch: 412,
  rate_limited: 429, unavailable: 503,
  invalid_credentials: 401, account_inactive: 403, email_taken: 409, link_invalid: 422, invitation_mismatch: 403,
  role_not_allowed: 403, weak_password: 422, wrong_password: 422, last_admin: 409, self_action: 409,
  onboarding_incomplete: 403, already_member: 409, claim_open: 409, claim_decided: 409, self_review: 403,
  station_conflict: 409, mandate_exists: 409, mandate_invalid: 403, transfer_open: 409, transfer_state: 409,
  successor_invalid: 422, not_pic: 403, csrf: 403,
  batch_changed: 409, batch_state: 409, rollback_blocked: 409, issue_closed: 409, issue_not_corrected: 409, unit_committed: 409,
  unit_on_hold: 409, allocation_conflict: 409, tariff_invalid: 422, unit_retired: 409, brief_state: 409, brief_incomplete: 422,
  merge_invalid: 422, merge_state: 409, review_open: 409, name_taken: 409,
  not_configured: 503, enrichment_state: 409, brief_not_confirmed: 409, run_state: 409, weights_invalid: 422, matrix_invalid: 422, rubric_held: 409,
  assessment_state: 409, level_unavailable: 409, plan_state: 409, not_available: 503,
  opportunity_hold: 409, opportunity_state: 409, transition_invalid: 409, unit_not_confirmed: 409, simulation_state: 409, consent_state: 409,
  proposal_state: 409, proposal_empty: 422, thread_state: 409, not_participant: 403, file_state: 409, file_rejected: 422,
  offer_state: 409, offer_version_stale: 409, offer_expired: 409, round_state: 409, bid_late: 409, not_invited: 403, award_state: 409,
  reservation_state: 409, contract_state: 409, contract_not_approved: 409, allocation_missing: 409,
  // A report was asked for days the records do not reach: the request is understood and cannot be answered (BR-090).
  history_unavailable: 422,
};

export class AppError extends Error {
  code: ErrorCode;
  status: number;
  /** Names of the input fields that failed validation, if any. */
  fields: string[];
  /** Per-field translation keys, e.g. { email: "validation.email" }. */
  fieldErrors: Record<string, string>;

  constructor(code: ErrorCode, options: { fieldErrors?: Record<string, string>; detail?: string } = {}) {
    super(options.detail ?? code);
    this.name = "AppError";
    this.code = code;
    this.status = STATUS[code];
    this.fieldErrors = options.fieldErrors ?? {};
    this.fields = Object.keys(this.fieldErrors);
  }
}

export const isAppError = (e: unknown): e is AppError => e instanceof AppError;

/** PostgreSQL unique violation. */
export const isUniqueViolation = (e: unknown, constraint?: string): boolean =>
  typeof e === "object" && e !== null && (e as { code?: string }).code === "23505" && (!constraint || (e as { constraint?: string }).constraint === constraint);
