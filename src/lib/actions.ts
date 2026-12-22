import "server-only";
import { refresh } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { touchCatalog } from "@/modules/inventory/index";
import type { RequestContext } from "@/modules/platform/index";
import type { Translate } from "@/shared/i18n/translate";
import { requestContext, requireWorkspaceActor, type SessionActor } from "./auth";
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

/**
 * Shape shared by most workspace actions: read the named fields, resolve the session again, run
 * the use case, refresh the page, return a translated message. `names` are the fields put back
 * into the form after a failure (never a password).
 */
export async function runAction(
  form: FormData, names: readonly string[],
  work: (actor: SessionActor, values: Record<string, string>, ctx: RequestContext, t: Translate) => Promise<string | null | void>,
): Promise<FormState> {
  const values = Object.fromEntries(names.map((n) => [n, field(form, n)]));
  try {
    const actor = await requireWorkspaceActor();
    const message = await work(actor, values, await requestContext(), await getT());
    touchCatalog();
    refresh();
    return success(message ?? null);
  } catch (e) {
    return failure(e, values);
  }
}

/** Optimistic-lock version sent by a form, when it has one. */
export const formVersion = (form: FormData): number | undefined => {
  const v = Number(field(form, "version"));
  return Number.isInteger(v) && v > 0 ? v : undefined;
};
