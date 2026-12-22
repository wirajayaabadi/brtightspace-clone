"use client";
import { useActionState, useState } from "react";
import { finishOnboarding, goToStep, saveOrganization, saveProfile } from "@/app/actions/onboarding";
import { useT } from "@/components/I18nProvider";
import { Badge } from "@/components/ui/basics";
import { Field, FormMessage, SelectField, SubmitButton, TextAreaField } from "@/components/ui/form";
import { EMPTY_FORM } from "@/lib/form-state";
import { cx, tombol } from "@/lib/gaya";

export type Candidate = { id: string; name: string; verification: "unverified" | "verified" };

function VerificationBadge({ status }: { status: "unverified" | "verified" }) {
  const t = useT();
  return <Badge tone={status === "verified" ? "success" : "warning"} icon={status === "verified" ? "patch-check-fill" : "hourglass-split"}>{t.dynamic(`verification.${status}`)}</Badge>;
}

/**
 * Step 1. Progressive disclosure: only the fields of the chosen path are shown.
 * The search is a plain GET form so the result list is rendered on the server with the safe projection.
 */
export function OrganizationStepForm({ role, draft, search, candidates }: { role: "tenant" | "dealer"; draft: { mode?: string; organizationName?: string; organizationId?: string; evidenceNote?: string }; search: string; candidates: Candidate[] }) {
  const t = useT();
  const [state, action] = useActionState(saveOrganization, EMPTY_FORM);
  const [mode, setMode] = useState(state.values.mode || (search ? "existing" : draft.mode) || "new");
  const options = [
    { value: "new", title: t("onboarding.org_new"), text: t.dynamic(`onboarding.org_new_text_${role}`) },
    { value: "existing", title: t("onboarding.org_existing"), text: t("onboarding.org_existing_text") },
  ];
  return (
    <>
      <fieldset className="mb-5">
        <legend className="mb-2 text-sm font-semibold text-malam">{t("onboarding.org_question")}</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {options.map((o) => (
            <label key={o.value} className={cx("flex cursor-pointer gap-3 rounded-lg border p-3", mode === o.value ? "border-biru bg-[#eef6fc]" : "border-garis bg-white")}>
              <input type="radio" name="mode-choice" value={o.value} checked={mode === o.value} onChange={() => setMode(o.value)} className="mt-1" />
              <span><span className="block font-semibold text-malam">{o.title}</span><span className="block text-sm text-abu">{o.text}</span></span>
            </label>
          ))}
        </div>
      </fieldset>

      {mode === "existing" && (
        <form method="get" action="/onboarding" className="mb-4 flex flex-wrap items-end gap-2" role="search">
          <div className="min-w-0 flex-1">
            <label htmlFor="cari" className="mb-1.5 block text-sm font-semibold text-malam">{t("onboarding.org_search")}</label>
            <input id="cari" name="cari" className="isian" defaultValue={search} minLength={2} maxLength={120} required />
          </div>
          <button type="submit" className={tombol.gelap}>{t("common.search")}</button>
        </form>
      )}

      <form action={action}>
        <FormMessage state={state} />
        <input type="hidden" name="mode" value={mode} />
        {mode === "new" ? (
          <Field name="organizationName" label={t.dynamic(`onboarding.org_name_${role}`)} hint={t("onboarding.org_name_hint")} required minLength={2} maxLength={120} defaultValue={state.values.organizationName ?? draft.organizationName ?? ""} error={state.fieldErrors.organizationName} />
        ) : (
          <>
            {search && candidates.length === 0 && <p className="mb-4 rounded-md bg-[#f6f8fb] px-4 py-3 text-sm text-abu" role="status">{t("onboarding.org_none", { search })}</p>}
            {candidates.length > 0 && (
              <fieldset className="mb-4">
                <legend className="mb-2 text-sm font-semibold text-malam">{t("onboarding.org_pick")}</legend>
                <ul className="space-y-2">
                  {candidates.map((c) => (
                    <li key={c.id}>
                      <label className="flex cursor-pointer items-center gap-3 rounded-md border border-garis bg-white px-3 py-2">
                        <input type="radio" name="organizationId" value={c.id} defaultChecked={(state.values.organizationId || draft.organizationId) === c.id} required />
                        <span className="min-w-0 flex-1 font-medium">{c.name}</span>
                        <VerificationBadge status={c.verification} />
                      </label>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-abu">{t("onboarding.org_pick_note")}</p>
              </fieldset>
            )}
            {state.fieldErrors.organizationId && <p className="mb-4 text-sm text-bahaya" role="alert">{state.fieldErrors.organizationId}</p>}
            <TextAreaField name="evidenceNote" label={t("onboarding.evidence")} hint={t("onboarding.evidence_hint")} required minLength={10} maxLength={2000} defaultValue={state.values.evidenceNote ?? draft.evidenceNote ?? ""} error={state.fieldErrors.evidenceNote} />
          </>
        )}
        <div className="flex justify-end"><SubmitButton pendingLabel={t("common.saving")}>{t("onboarding.save_continue")}</SubmitButton></div>
      </form>
    </>
  );
}

/** Step 2. Level 1 profile. The fields adapt to the capacity chosen at registration. */
export function ProfileStepForm({ role, draft, businessTypes, scales, dealerModels }: { role: "tenant" | "dealer"; draft: Record<string, string>; businessTypes: string[]; scales: string[]; dealerModels: string[] }) {
  const t = useT();
  const [state, action] = useActionState(saveProfile, EMPTY_FORM);
  const value = (name: string) => state.values[name] ?? draft[name] ?? "";
  return (
    <form action={action}>
      <FormMessage state={state} />
      <SelectField name="businessType" label={t.dynamic(`profile.business_type_${role}`)} required placeholder={t("common.choose")} defaultValue={value("businessType")} error={state.fieldErrors.businessType}
        options={businessTypes.map((v) => ({ value: v, label: t.dynamic(`business_type.${v}`) }))} />
      <SelectField name="scale" label={t("profile.scale")} required placeholder={t("common.choose")} defaultValue={value("scale")} error={state.fieldErrors.scale}
        options={scales.map((v) => ({ value: v, label: t.dynamic(`scale.${v}`) }))} />
      {role === "tenant" ? (
        <Field name="primaryBrand" label={t("profile.primary_brand")} hint={t("profile.primary_brand_hint")} required maxLength={80} defaultValue={value("primaryBrand")} error={state.fieldErrors.primaryBrand} />
      ) : (
        <SelectField name="dealerModel" label={t("profile.dealer_model")} hint={t("profile.dealer_model_hint")} required placeholder={t("common.choose")} defaultValue={value("dealerModel")} error={state.fieldErrors.dealerModel}
          options={dealerModels.map((v) => ({ value: v, label: t.dynamic(`dealer_model.${v}`) }))} />
      )}
      <Field name="contactPhone" type="tel" label={t("profile.contact_phone")} hint={t("profile.contact_phone_hint")} required autoComplete="tel" defaultValue={value("contactPhone")} error={state.fieldErrors.contactPhone} />
      <p className="mb-4 text-xs text-abu">{t("profile.level2_later")}</p>
      <div className="flex flex-wrap justify-between gap-2">
        <BackButton step="organization" />
        <SubmitButton pendingLabel={t("common.saving")}>{t("onboarding.save_continue")}</SubmitButton>
      </div>
    </form>
  );
}

export function BackButton({ step }: { step: "organization" | "profile" }) {
  const t = useT();
  return <button type="submit" formAction={goToStep} formNoValidate name="step" value={step} className={tombol.garis}>{t("onboarding.back")}</button>;
}

/** Step 3. Nothing is created until this is confirmed. */
export function FinishForm({ backTo }: { backTo: "organization" | "profile" }) {
  const t = useT();
  const [state, action] = useActionState(finishOnboarding, EMPTY_FORM);
  return (
    <form action={action}>
      <FormMessage state={state} />
      <div className="flex flex-wrap justify-between gap-2">
        <BackButton step={backTo} />
        <SubmitButton pendingLabel={t("common.saving")} variant="merah">{t("onboarding.finish")}</SubmitButton>
      </div>
    </form>
  );
}
