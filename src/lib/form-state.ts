/** Result of a form Server Action, shared by server and client code. */
export type FormState = {
  ok: boolean;
  /** Translated message for the whole form, or null. */
  message: string | null;
  /** Translated message per field name. */
  fieldErrors: Record<string, string>;
  /** Values to put back into the form after a failure. Never contains a password. */
  values: Record<string, string>;
};

export const EMPTY_FORM: FormState = { ok: false, message: null, fieldErrors: {}, values: {} };
