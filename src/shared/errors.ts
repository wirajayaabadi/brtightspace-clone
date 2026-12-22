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
  | "successor_invalid" | "not_pic" | "csrf";

const STATUS: Record<ErrorCode, number> = {
  invalid_input: 422, unauthenticated: 401, forbidden: 403, not_found: 404, conflict: 409, version_mismatch: 412,
  rate_limited: 429, unavailable: 503,
  invalid_credentials: 401, account_inactive: 403, email_taken: 409, link_invalid: 422, invitation_mismatch: 403,
  role_not_allowed: 403, weak_password: 422, wrong_password: 422, last_admin: 409, self_action: 409,
  onboarding_incomplete: 403, already_member: 409, claim_open: 409, claim_decided: 409, self_review: 403,
  station_conflict: 409, mandate_exists: 409, mandate_invalid: 403, transfer_open: 409, transfer_state: 409,
  successor_invalid: 422, not_pic: 403, csrf: 403,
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
