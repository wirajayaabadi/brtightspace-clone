"use client";
import { useActionState, type ReactNode } from "react";
import { useT } from "@/components/I18nProvider";
import { Field, FormMessage, SelectField, SubmitButton, TextAreaField } from "@/components/ui/form";
import { EMPTY_FORM, type FormState } from "@/lib/form-state";
import { cx, tombol } from "@/lib/gaya";

type Action = (previous: FormState, form: FormData) => Promise<FormState>;
type Hidden = Record<string, string | number>;

const HiddenFields = ({ fields }: { fields?: Hidden }) => <>{Object.entries(fields ?? {}).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}</>;

/** One-button form for a row action. The outcome is shown next to the button. */
export function InlineAction({ action, fields, children, pendingLabel, variant = "garis" }: { action: Action; fields?: Hidden; children: ReactNode; pendingLabel?: string; variant?: keyof typeof tombol }) {
  const t = useT();
  const [state, formAction] = useActionState(action, EMPTY_FORM);
  return (
    <form action={formAction} className="inline-flex flex-col items-start gap-1">
      <HiddenFields fields={fields} />
      <SubmitButton pendingLabel={pendingLabel ?? t("common.saving")} variant={variant} className="px-3 py-1 text-sm">{children}</SubmitButton>
      {state.message && <span role={state.ok ? "status" : "alert"} className={cx("text-xs", state.ok ? "text-hijau" : "text-bahaya")}>{state.message}</span>}
    </form>
  );
}

/** Action that needs a written reason. The fields stay folded until the user opens them. */
export function ReasonAction({ action, fields, idPrefix, summary, submitLabel, reasonLabel, reasonHint, variant = "merah", children }: { action: Action; fields?: Hidden; idPrefix: string; summary: ReactNode; submitLabel: string; reasonLabel?: string; reasonHint?: string; variant?: keyof typeof tombol; children?: ReactNode }) {
  const t = useT();
  const [state, formAction] = useActionState(action, EMPTY_FORM);
  return (
    <details className="w-full">
      <summary className="cursor-pointer text-sm font-semibold text-tautan hover:underline">{summary}</summary>
      <form action={formAction} className="mt-3 rounded-md border border-garis bg-[#f9fafc] p-3">
        <FormMessage state={state} />
        <HiddenFields fields={fields} />
        {children}
        <TextAreaField name="reason" id={`${idPrefix}-reason`} label={reasonLabel ?? t("field.reason")} hint={reasonHint ?? t("field.reason_hint")} required minLength={5} maxLength={500} defaultValue={state.values.reason ?? ""} error={state.fieldErrors.reason} />
        <SubmitButton pendingLabel={t("common.saving")} variant={variant} className="px-3 py-1.5 text-sm">{submitLabel}</SubmitButton>
      </form>
    </details>
  );
}

export function AccountProfileForm({ action, name, locale }: { action: Action; name: string; locale: string }) {
  const t = useT();
  const [state, formAction] = useActionState(action, EMPTY_FORM);
  return (
    <form action={formAction} className="max-w-lg">
      <FormMessage state={state} />
      <Field name="name" label={t("field.name")} autoComplete="name" required minLength={2} maxLength={80} defaultValue={state.values.name ?? name} error={state.fieldErrors.name} />
      <SelectField name="locale" label={t("language.label")} hint={t("account.language_hint")} defaultValue={state.values.locale ?? locale} error={state.fieldErrors.locale}
        options={[{ value: "id", label: t("language.id") }, { value: "en", label: t("language.en") }]} />
      <SubmitButton pendingLabel={t("common.saving")}>{t("common.save")}</SubmitButton>
    </form>
  );
}

export function PasswordForm({ action, min }: { action: Action; min: number }) {
  const t = useT();
  const [state, formAction] = useActionState(action, EMPTY_FORM);
  return (
    <form action={formAction} className="max-w-lg" key={state.ok ? "done" : "form"}>
      <FormMessage state={state} />
      <Field name="currentPassword" type="password" label={t("field.current_password")} autoComplete="current-password" required error={state.fieldErrors.currentPassword} />
      <Field name="newPassword" type="password" label={t("field.new_password")} hint={t("field.password_hint", { min })} autoComplete="new-password" required minLength={min} error={state.fieldErrors.newPassword} />
      <Field name="passwordConfirm" type="password" label={t("field.password_confirm")} autoComplete="new-password" required error={state.fieldErrors.passwordConfirm} />
      <p className="mb-4 text-xs text-abu">{t("security.password_note")}</p>
      <SubmitButton pendingLabel={t("common.saving")}>{t("security.change_password")}</SubmitButton>
    </form>
  );
}

/** Level 1 of the business profile (mandatory basics). */
export function Level1Form({ action, role, values, businessTypes, scales, dealerModels }: { action: Action; role: "tenant" | "dealer"; values: Record<string, string>; businessTypes: string[]; scales: string[]; dealerModels: string[] }) {
  const t = useT();
  const [state, formAction] = useActionState(action, EMPTY_FORM);
  const value = (name: string) => state.values[name] ?? values[name] ?? "";
  return (
    <form action={formAction}>
      <FormMessage state={state} />
      <input type="hidden" name="level" value="1" />
      <div className="grid gap-x-4 sm:grid-cols-2">
        <SelectField name="businessType" label={t.dynamic(`profile.business_type_${role}`)} required defaultValue={value("businessType")} error={state.fieldErrors.businessType} options={businessTypes.map((v) => ({ value: v, label: t.dynamic(`business_type.${v}`) }))} />
        <SelectField name="scale" label={t("profile.scale")} required defaultValue={value("scale")} error={state.fieldErrors.scale} options={scales.map((v) => ({ value: v, label: t.dynamic(`scale.${v}`) }))} />
        {role === "tenant"
          ? <Field name="primaryBrand" label={t("profile.primary_brand")} required maxLength={80} defaultValue={value("primaryBrand")} error={state.fieldErrors.primaryBrand} />
          : <SelectField name="dealerModel" label={t("profile.dealer_model")} required defaultValue={value("dealerModel")} error={state.fieldErrors.dealerModel} options={dealerModels.map((v) => ({ value: v, label: t.dynamic(`dealer_model.${v}`) }))} />}
        <Field name="contactPhone" type="tel" label={t("profile.contact_phone")} required autoComplete="tel" defaultValue={value("contactPhone")} error={state.fieldErrors.contactPhone} />
      </div>
      <SubmitButton pendingLabel={t("common.saving")}>{t("common.save")}</SubmitButton>
    </form>
  );
}

/** Level 2: optional personalisation. An empty field stays "not provided". */
export function Level2Form({ action, role, values }: { action: Action; role: "tenant" | "dealer"; values: Record<string, string> }) {
  const t = useT();
  const [state, formAction] = useActionState(action, EMPTY_FORM);
  const value = (name: string) => state.values[name] ?? values[name] ?? "";
  return (
    <form action={formAction}>
      <FormMessage state={state} />
      <input type="hidden" name="level" value="2" />
      {role === "tenant" ? (
        <div className="grid gap-x-4 sm:grid-cols-2">
          <Field name="outletCount" type="number" min={0} max={100000} inputMode="numeric" label={t("profile.outlet_count")} hint={t("profile.optional_hint")} defaultValue={value("outletCount")} error={state.fieldErrors.outletCount} />
          <Field name="website" label={t("profile.website")} hint={t("profile.optional_hint")} maxLength={200} defaultValue={value("website")} error={state.fieldErrors.website} />
          <Field name="targetCities" label={t("profile.target_cities")} hint={t("profile.target_cities_hint")} maxLength={300} defaultValue={value("targetCities")} error={state.fieldErrors.targetCities} />
          <Field name="preferredFormats" label={t("profile.preferred_formats")} hint={t("profile.preferred_formats_hint")} maxLength={300} defaultValue={value("preferredFormats")} error={state.fieldErrors.preferredFormats} />
        </div>
      ) : (
        <>
          <Field name="stationCount" type="number" min={0} max={100000} inputMode="numeric" label={t("profile.station_count")} hint={t("profile.optional_hint")} defaultValue={value("stationCount")} error={state.fieldErrors.stationCount} className="max-w-xs" />
          <TextAreaField name="serviceNotes" label={t("profile.service_notes")} hint={t("profile.optional_hint")} maxLength={500} defaultValue={value("serviceNotes")} error={state.fieldErrors.serviceNotes} />
        </>
      )}
      <SubmitButton pendingLabel={t("common.saving")}>{t("common.save")}</SubmitButton>
    </form>
  );
}

export function TransferRequestForm({ action }: { action: Action }) {
  const t = useT();
  const [state, formAction] = useActionState(action, EMPTY_FORM);
  if (state.ok) return <FormMessage state={state} />;
  return (
    <form action={formAction} className="max-w-xl">
      <FormMessage state={state} />
      <Field name="successorEmail" type="email" label={t("transfer.successor_email")} hint={t("transfer.successor_hint")} required autoCapitalize="none" spellCheck={false} defaultValue={state.values.successorEmail ?? ""} error={state.fieldErrors.successorEmail} />
      <TextAreaField name="evidenceNote" label={t("transfer.evidence")} hint={t("transfer.evidence_hint")} required minLength={10} maxLength={2000} defaultValue={state.values.evidenceNote ?? ""} error={state.fieldErrors.evidenceNote} />
      <SubmitButton pendingLabel={t("common.sending")} variant="merah">{t("transfer.request")}</SubmitButton>
    </form>
  );
}

export function StationClaimForm({ action, stationId }: { action: Action; stationId: string }) {
  const t = useT();
  const [state, formAction] = useActionState(action, EMPTY_FORM);
  if (state.ok) return <FormMessage state={state} />;
  return (
    <details className="w-full">
      <summary className="cursor-pointer text-sm font-semibold text-tautan hover:underline">{t("stations.claim")}</summary>
      <form action={formAction} className="mt-3 rounded-md border border-garis bg-[#f9fafc] p-3">
        <FormMessage state={state} />
        <input type="hidden" name="stationId" value={stationId} />
        <TextAreaField name="evidenceNote" id={`claim-${stationId}`} label={t("stations.evidence")} hint={t("stations.evidence_hint")} required minLength={10} maxLength={2000} defaultValue={state.values.evidenceNote ?? ""} error={state.fieldErrors.evidenceNote} />
        <SubmitButton pendingLabel={t("common.sending")} className="px-3 py-1.5 text-sm">{t("stations.claim_submit")}</SubmitButton>
      </form>
    </details>
  );
}

/** Decision on a claim or a PIC transfer: accept or reject, always with a reason. */
export function DecisionForm({ action, fields, idPrefix, acceptValue, acceptLabel, rejectLabel, canAccept = true, withValidity = false, acceptBlockedNote }: { action: Action; fields: Hidden; idPrefix: string; acceptValue: string; acceptLabel: string; rejectLabel: string; canAccept?: boolean; withValidity?: boolean; acceptBlockedNote?: string }) {
  const t = useT();
  const [state, formAction] = useActionState(action, EMPTY_FORM);
  if (state.ok) return <FormMessage state={state} />;
  return (
    <form action={formAction} className="rounded-md border border-garis bg-[#f9fafc] p-3">
      <FormMessage state={state} />
      <HiddenFields fields={fields} />
      {withValidity && <Field name="validUntil" id={`${idPrefix}-valid`} type="date" label={t("reviews.valid_until")} hint={t("reviews.valid_until_hint")} defaultValue={state.values.validUntil ?? ""} error={state.fieldErrors.validUntil} className="max-w-xs" />}
      <TextAreaField name="reason" id={`${idPrefix}-reason`} label={t("field.reason")} hint={t("field.reason_hint")} required minLength={5} maxLength={500} defaultValue={state.values.reason ?? ""} error={state.fieldErrors.reason} />
      {!canAccept && acceptBlockedNote && <p className="mb-3 text-xs text-abu">{acceptBlockedNote}</p>}
      <div className="flex flex-wrap gap-2">
        {canAccept && <SubmitButton name="decision" value={acceptValue} pendingLabel={t("common.saving")} className="px-3 py-1.5 text-sm">{acceptLabel}</SubmitButton>}
        <SubmitButton name="decision" value="reject" pendingLabel={t("common.saving")} variant="garis" className="px-3 py-1.5 text-sm">{rejectLabel}</SubmitButton>
      </div>
    </form>
  );
}

export function InviteForm({ action, roles }: { action: Action; roles: string[] }) {
  const t = useT();
  const [state, formAction] = useActionState(action, EMPTY_FORM);
  return (
    <form action={formAction} key={state.ok ? state.message : "form"}>
      <FormMessage state={state} />
      <div className="grid gap-x-4 sm:grid-cols-3">
        <Field name="email" id="invite-email" type="email" label={t("field.email")} required autoCapitalize="none" spellCheck={false} defaultValue={state.ok ? "" : state.values.email ?? ""} error={state.fieldErrors.email} />
        <SelectField name="role" id="invite-role" label={t("field.role")} required placeholder={t("common.choose")} defaultValue={state.ok ? "" : state.values.role ?? ""} error={state.fieldErrors.role} options={roles.map((r) => ({ value: r, label: t.dynamic(`role.${r}`) }))} />
        <Field name="name" id="invite-name" label={t("accounts.invite_name")} hint={t("profile.optional_hint")} maxLength={80} defaultValue={state.ok ? "" : state.values.name ?? ""} error={state.fieldErrors.name} />
      </div>
      <p className="mb-3 text-xs text-abu">{t("accounts.invite_note")}</p>
      <SubmitButton pendingLabel={t("common.sending")}>{t("accounts.invite")}</SubmitButton>
    </form>
  );
}
