import "server-only";
import { unstable_rethrow } from "next/navigation";
import { isAppError } from "@/shared/errors";
import { log } from "@/shared/logger";
import type { FormState } from "./form-state";
import { getT } from "./i18n";

/** Reads a text field from a form. */
export const field = (form: FormData, name: string): string => {
  const v = form.get(name);
  return typeof v === "string" ? v : "";
};

/**
 * Central error handling for Server Actions. Turns an AppError into a translated, safe message.
 * Anything else is logged with a reference and shown as a generic message, so no internal detail
 * reaches the browser. Redirects and other framework signals pass through untouched.
 */
export async function failure(error: unknown, values: Record<string, string> = {}): Promise<FormState> {
  unstable_rethrow(error);
  const t = await getT();
  if (isAppError(error)) {
    const fieldErrors = Object.fromEntries(Object.entries(error.fieldErrors).map(([name, key]) => [name, t.dynamic(key, undefined, t("validation.invalid"))]));
    const message = error.code === "invalid_input" && fieldErrors._ ? fieldErrors._ : t.dynamic(`error.${error.code}`, undefined, t("error.unexpected"));
    return { ok: false, message, fieldErrors, values };
  }
  log.error("server action failed", { error });
  return { ok: false, message: t("error.unexpected"), fieldErrors: {}, values };
}

export const success = (message: string | null = null, values: Record<string, string> = {}): FormState => ({ ok: true, message, fieldErrors: {}, values });
