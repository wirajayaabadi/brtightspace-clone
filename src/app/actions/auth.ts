"use server";
import { redirect } from "next/navigation";
import { failure, field, success } from "@/lib/actions";
import { clearSessionCookie, getActor, requestContext, safeReturnPath, sessionToken, setSessionCookie } from "@/lib/auth";
import type { FormState } from "@/lib/form-state";
import { getT, setLocaleCookie } from "@/lib/i18n";
import { activate, login, logout, register, requestRecovery, resendVerification, resetPassword, resolveSession, setAccountLocale } from "@/modules/platform/index";
import { AppError } from "@/shared/errors";
import { isLocale } from "@/shared/i18n/translate";

/**
 * Sign in. The failure message is the same for an unknown address and a wrong password.
 * After sign-in the visitor returns to the page they came from when it is a same-site path
 * (BR-001); otherwise to the workspace. The password is never sent back to the form.
 */
export async function signIn(_previous: FormState, form: FormData): Promise<FormState> {
  const email = field(form, "email").trim().toLowerCase();
  try {
    const session = await login({ email, password: field(form, "password") }, await requestContext());
    await setSessionCookie(session.token, session.expiresAt);
    const actor = await resolveSession(session.token);
    if (actor) await setLocaleCookie(actor.locale);
  } catch (e) {
    return failure(e, { email });
  }
  // Back to the page where the visitor opened the form (BR-001). The home page and the account pages
  // (activation, recovery, registration) are not destinations after sign-in: those lead to the workspace.
  const back = safeReturnPath(field(form, "kembali"));
  redirect(back && back !== "/" && !/^\/(auth|register)(\/|\?|$)/.test(back) ? back : "/dashboard");
}

export async function signOut(): Promise<void> {
  await logout(await sessionToken(), await requestContext());
  await clearSessionCookie();
  redirect("/");
}

export async function registerAccount(_previous: FormState, form: FormData): Promise<FormState> {
  const values = { role: field(form, "role"), name: field(form, "name"), email: field(form, "email").trim().toLowerCase() };
  try {
    const t = await getT();
    if (field(form, "password") !== field(form, "passwordConfirm")) throw new AppError("invalid_input", { fieldErrors: { passwordConfirm: "validation.password_mismatch" } });
    if (field(form, "consent") !== "yes") throw new AppError("invalid_input", { fieldErrors: { consent: "validation.consent" } });
    await register({ ...values, password: field(form, "password"), locale: t.locale }, await requestContext());
    return success(t("register.sent", { email: values.email }), { email: values.email });
  } catch (e) {
    return failure(e, values);
  }
}

export async function resendVerificationLink(_previous: FormState, form: FormData): Promise<FormState> {
  try {
    await resendVerification({ email: field(form, "email") }, await requestContext());
    return success((await getT())("register.resent"));
  } catch (e) {
    return failure(e);
  }
}

/** Consumes a verification, invitation or PIC-transfer link. Always a POST: opening the link alone changes nothing. */
export async function activateAccount(_previous: FormState, form: FormData): Promise<FormState> {
  try {
    const password = field(form, "password");
    if (password && password !== field(form, "passwordConfirm")) throw new AppError("invalid_input", { fieldErrors: { passwordConfirm: "validation.password_mismatch" } });
    const actor = await getActor();
    const result = await activate({ token: field(form, "token"), password: password || undefined, name: field(form, "name").trim() || undefined }, actor?.accountId ?? null, await requestContext());
    const t = await getT();
    return success(t(result.kind === "pic_transfer" ? "activate.done_transfer" : "activate.done"));
  } catch (e) {
    return failure(e, { name: field(form, "name") });
  }
}

export async function startRecovery(_previous: FormState, form: FormData): Promise<FormState> {
  try {
    await requestRecovery({ email: field(form, "email") }, await requestContext());
    return success((await getT())("recovery.sent"));
  } catch (e) {
    return failure(e, { email: field(form, "email") });
  }
}

export async function finishReset(_previous: FormState, form: FormData): Promise<FormState> {
  try {
    if (field(form, "password") !== field(form, "passwordConfirm")) throw new AppError("invalid_input", { fieldErrors: { passwordConfirm: "validation.password_mismatch" } });
    await resetPassword({ token: field(form, "token"), password: field(form, "password") }, await requestContext());
    await clearSessionCookie();
    return success((await getT())("reset.done"));
  } catch (e) {
    return failure(e);
  }
}

/** Language switch. Stored in a cookie and, when signed in, in the account profile. Returns to the same page. */
export async function changeLocale(form: FormData): Promise<void> {
  const locale = field(form, "locale");
  if (isLocale(locale)) {
    await setLocaleCookie(locale);
    const actor = await getActor();
    if (actor) await setAccountLocale(actor.accountId, locale);
  }
  redirect(safeReturnPath(field(form, "path")) ?? "/");
}
