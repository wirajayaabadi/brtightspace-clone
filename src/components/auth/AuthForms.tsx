"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { activateAccount, finishReset, registerAccount, resendVerificationLink, startRecovery } from "@/app/actions/auth";
import { useT } from "@/components/I18nProvider";
import Ikon from "@/components/Ikon";
import { Field, FormMessage, SubmitButton } from "@/components/ui/form";
import { EMPTY_FORM } from "@/lib/form-state";
import { cx, tombol } from "@/lib/gaya";

const PASSWORD_MIN = 10;

/** Warning shown wherever a visitor types a password of their own choice. */
function ReplicaWarning() {
  const t = useT();
  return (
    <div className="mb-4 rounded-md border border-[#ffe69c] bg-[#fff3cd] px-4 py-2.5 text-sm text-[#664d03]" role="note">
      <b>{t("login.warning_title")}</b> {t("register.password_warning")}
    </div>
  );
}

function PasswordFields({ errors }: { errors: Record<string, string> }) {
  const t = useT();
  return (
    <>
      <Field name="password" type="password" label={t("field.new_password")} hint={t("field.password_hint", { min: PASSWORD_MIN })} autoComplete="new-password" required minLength={PASSWORD_MIN} error={errors.password} />
      <Field name="passwordConfirm" type="password" label={t("field.password_confirm")} autoComplete="new-password" required error={errors.passwordConfirm} />
    </>
  );
}

function SignInPrompt({ message }: { message: string }) {
  const t = useT();
  return (
    <div className="text-center">
      <Ikon nama="check-circle-fill" className="text-4xl text-hijau" />
      <p className="mt-3 mb-5 text-base" role="status">{message}</p>
      <button type="button" data-buka-login className={tombol.merah}>{t("login.submit")}</button>
    </div>
  );
}

/** Step 1 of the registration wizard: capacity, account and password. Only two capacities are offered. */
export function RegisterForm({ mailboxEnabled }: { mailboxEnabled: boolean }) {
  const t = useT();
  const [state, action] = useActionState(registerAccount, EMPTY_FORM);
  const [role, setRole] = useState(state.values.role || "tenant");
  if (state.ok) {
    return (
      <div className="text-center">
        <Ikon nama="envelope-check" className="text-4xl text-biru" />
        <h2 className="mt-3 mb-2 text-xl font-bold text-malam">{t("register.sent_title")}</h2>
        <p className="mb-4 text-base" role="status">{state.message}</p>
        <p className="mb-5 text-sm text-abu">{t("register.sent_next")}</p>
        {mailboxEnabled && <Link href={`/dev/mailbox?to=${encodeURIComponent(state.values.email ?? "")}`} className={tombol.garis}>{t("mailbox.open")}</Link>}
        <ResendForm email={state.values.email ?? ""} />
      </div>
    );
  }
  const capacities = [
    { value: "tenant", icon: "shop", title: t("role.tenant"), text: t("register.tenant_text") },
    { value: "dealer", icon: "fuel-pump", title: t("role.dealer"), text: t("register.dealer_text") },
  ];
  return (
    <form action={action} noValidate={false}>
      <FormMessage state={state} />
      <fieldset className="mb-5">
        <legend className="mb-2 text-sm font-semibold text-malam">{t("register.capacity")}</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {capacities.map((c) => (
            <label key={c.value} className={cx("flex cursor-pointer gap-3 rounded-lg border p-3", role === c.value ? "border-biru bg-[#eef6fc]" : "border-garis bg-white")}>
              <input type="radio" name="role" value={c.value} checked={role === c.value} onChange={() => setRole(c.value)} className="mt-1" />
              <span><span className="block font-semibold text-malam"><Ikon nama={c.icon} className="mr-1.5" />{c.title}</span><span className="block text-sm text-abu">{c.text}</span></span>
            </label>
          ))}
        </div>
        {state.fieldErrors.role && <p className="mt-1 text-sm text-bahaya" role="alert">{state.fieldErrors.role}</p>}
        <p className="mt-2 text-xs text-abu">{t("register.internal_note")}</p>
      </fieldset>
      <Field name="name" label={t("field.name")} autoComplete="name" required minLength={2} maxLength={80} defaultValue={state.values.name ?? ""} error={state.fieldErrors.name} />
      <Field name="email" type="email" label={t("field.email")} hint={t("register.email_hint")} autoComplete="email" autoCapitalize="none" spellCheck={false} required defaultValue={state.values.email ?? ""} error={state.fieldErrors.email} />
      <ReplicaWarning />
      <PasswordFields errors={state.fieldErrors} />
      <div className="mb-5">
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="consent" value="yes" required className="mt-1" /><span>{t("register.consent")}</span></label>
        {state.fieldErrors.consent && <p className="mt-1 text-sm text-bahaya" role="alert">{state.fieldErrors.consent}</p>}
      </div>
      <SubmitButton pendingLabel={t("common.sending")} variant="merah" className="w-full">{t("register.submit")}</SubmitButton>
      <p className="mt-4 text-center text-sm text-abu">{t("register.have_account")} <button type="button" data-buka-login className="text-tautan hover:underline">{t("login.submit")}</button></p>
    </form>
  );
}

function ResendForm({ email }: { email: string }) {
  const t = useT();
  const [state, action] = useActionState(resendVerificationLink, EMPTY_FORM);
  return (
    <form action={action} className="mt-6 border-t border-garis pt-4 text-sm text-abu">
      <input type="hidden" name="email" value={email} />
      {state.message ? <p role="status">{state.message}</p> : <>{t("register.no_mail")} <SubmitButton pendingLabel={t("common.sending")} variant="polos" className="px-1 py-0 text-sm text-tautan underline">{t("register.resend")}</SubmitButton></>}
    </form>
  );
}

/** Confirms a verification, invitation or PIC-transfer link. The link is consumed only when the button is pressed. */
export function ActivateForm({ token, kind, needsPassword, needsName, emailHint, roleLabel }: { token: string; kind: "verify_email" | "invitation" | "pic_transfer"; needsPassword: boolean; needsName: boolean; emailHint: string; roleLabel: string }) {
  const t = useT();
  const [state, action] = useActionState(activateAccount, EMPTY_FORM);
  if (state.ok) return <SignInPrompt message={state.message ?? ""} />;
  return (
    <form action={action}>
      <p className="mb-4 text-base">{t.dynamic(`activate.intro_${kind}`, { email: emailHint, role: roleLabel })}</p>
      <FormMessage state={state} />
      <input type="hidden" name="token" value={token} />
      {needsName && <Field name="name" label={t("field.name")} autoComplete="name" required minLength={2} maxLength={80} defaultValue={state.values.name ?? ""} error={state.fieldErrors.name} />}
      {needsPassword && (
        <>
          <ReplicaWarning />
          <PasswordFields errors={state.fieldErrors} />
        </>
      )}
      <SubmitButton pendingLabel={t("common.sending")} variant="merah" className="w-full">{t.dynamic(`activate.submit_${kind}`)}</SubmitButton>
    </form>
  );
}

export function RecoveryForm({ mailboxEnabled }: { mailboxEnabled: boolean }) {
  const t = useT();
  const [state, action] = useActionState(startRecovery, EMPTY_FORM);
  if (state.ok) {
    return (
      <div className="text-center">
        <Ikon nama="envelope-check" className="text-4xl text-biru" />
        <p className="mt-3 mb-5 text-base" role="status">{state.message}</p>
        {mailboxEnabled && <Link href="/dev/mailbox" className={tombol.garis}>{t("mailbox.open")}</Link>}
      </div>
    );
  }
  return (
    <form action={action}>
      <p className="mb-4 text-base text-abu">{t("recovery.intro")}</p>
      <FormMessage state={state} />
      <Field name="email" type="email" label={t("field.email")} autoComplete="email" autoCapitalize="none" spellCheck={false} required defaultValue={state.values.email ?? ""} error={state.fieldErrors.email} />
      <SubmitButton pendingLabel={t("common.sending")} variant="merah" className="w-full">{t("recovery.submit")}</SubmitButton>
    </form>
  );
}

export function ResetForm({ token }: { token: string }) {
  const t = useT();
  const [state, action] = useActionState(finishReset, EMPTY_FORM);
  if (state.ok) return <SignInPrompt message={state.message ?? ""} />;
  return (
    <form action={action}>
      <p className="mb-4 text-base text-abu">{t("reset.intro")}</p>
      <FormMessage state={state} />
      <input type="hidden" name="token" value={token} />
      <ReplicaWarning />
      <PasswordFields errors={state.fieldErrors} />
      <SubmitButton pendingLabel={t("common.sending")} variant="merah" className="w-full">{t("reset.submit")}</SubmitButton>
    </form>
  );
}
