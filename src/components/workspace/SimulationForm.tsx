"use client";
import { useActionState } from "react";
import { useT } from "@/components/I18nProvider";
import { Field, FormMessage, SelectField, SubmitButton, TextAreaField } from "@/components/ui/form";
import { EMPTY_FORM, type FormState } from "@/lib/form-state";

type Action = (previous: FormState, form: FormData) => Promise<FormState>;
type Option = { value: string; label: string };
export type InputSpec = { name: string; label: string; hint: string; unit: string };

/**
 * The simulation form, opened step by step (FIN-01): the ten figures every simulation needs come
 * first; further assumptions, the tenant's own criteria and the yearly-flows form stay folded.
 * No box has a default number: an empty box is stored as "not filled in", never as zero.
 */
export function SimulationForm({ action, briefs, kinds, required, advanced, criteria, hidden, defaults }: {
  action: Action; briefs: Option[]; kinds: Option[]; required: InputSpec[]; advanced: InputSpec[]; criteria: InputSpec[]; hidden?: Record<string, string>; defaults?: Record<string, string>;
}) {
  const t = useT();
  const [state, formAction] = useActionState(action, EMPTY_FORM);
  const value = (name: string): string => state.values[name] ?? defaults?.[name] ?? "";
  const box = (f: InputSpec, prefix = "") => (
    <Field key={f.name} name={f.name} id={`sim-${prefix}${f.name}`} label={<>{f.label} <span className="font-normal text-abu">({f.unit})</span></>} hint={f.hint} inputMode="decimal" autoComplete="off" defaultValue={value(f.name)} error={state.fieldErrors[f.name] ?? undefined} />
  );
  return (
    <form action={formAction} data-simulation-form>
      <FormMessage state={state} />
      {Object.entries(hidden ?? {}).map(([name, v]) => <input key={name} type="hidden" name={name} value={v} />)}
      {state.fieldErrors.inputs && <p className="mb-3 text-sm text-bahaya" role="alert">{state.fieldErrors.inputs}</p>}
      <div className="grid gap-x-4 sm:grid-cols-2">
        <SelectField name="brief" id="sim-brief" label={t("finance.brief")} hint={t("finance.brief_hint")} required options={briefs} defaultValue={value("brief") || briefs[0]?.value} error={state.fieldErrors.brief} />
        <Field name="name" id="sim-name" label={t("finance.name")} hint={t("finance.name_hint")} maxLength={120} defaultValue={value("name")} error={state.fieldErrors.name} />
        <SelectField name="scenarioKind" id="sim-kind" label={t("finance.scenario_kind")} options={kinds} defaultValue={value("scenarioKind") || "base"} error={state.fieldErrors.scenarioKind} />
      </div>
      <fieldset className="mt-2">
        <legend className="mb-1 text-sm font-semibold text-malam">{t("finance.step_basic")}</legend>
        <p className="mb-3 text-xs text-abu">{t("finance.step_basic_text")}</p>
        <div className="grid gap-x-4 sm:grid-cols-2" data-basic-inputs>{required.map((f) => box(f))}</div>
      </fieldset>
      <details className="mb-3 rounded-md border border-garis p-3" data-advanced>
        <summary className="cursor-pointer text-sm font-semibold text-tautan">{t("finance.step_advanced")}</summary>
        <p className="my-2 text-xs text-abu">{t("finance.step_advanced_text")}</p>
        <div className="grid gap-x-4 sm:grid-cols-2">{advanced.map((f) => box(f))}</div>
      </details>
      <details className="mb-3 rounded-md border border-garis p-3" data-criteria>
        <summary className="cursor-pointer text-sm font-semibold text-tautan">{t("finance.step_criteria")}</summary>
        <p className="my-2 text-xs text-abu">{t("finance.step_criteria_text")}</p>
        <div className="grid gap-x-4 sm:grid-cols-3">{criteria.map((f) => box(f))}</div>
      </details>
      <details className="mb-4 rounded-md border border-garis p-3" data-flows>
        <summary className="cursor-pointer text-sm font-semibold text-tautan">{t("finance.step_flows")}</summary>
        <p className="my-2 text-xs text-abu">{t("finance.step_flows_text")}</p>
        <TextAreaField name="flows" id="sim-flows" label={t("finance.flows")} hint={t("finance.flows_hint")} rows={3} defaultValue={value("flows")} error={state.fieldErrors.flows} />
      </details>
      <SubmitButton pendingLabel={t("common.saving")}>{t("finance.compute")}</SubmitButton>
      <p className="mt-2 text-xs text-abu">{t("finance.private_note")}</p>
    </form>
  );
}

/** Message box of a thread: text and one optional attachment. */
export function MessageForm({ action, threadId, accept }: { action: Action; threadId: string; accept: string }) {
  const t = useT();
  const [state, formAction] = useActionState(action, EMPTY_FORM);
  return (
    <form action={formAction} data-message-form key={state.ok ? "sent" : "draft"}>
      <FormMessage state={state} />
      <input type="hidden" name="threadId" value={threadId} />
      <TextAreaField name="body" id="message-body" label={t("inbox.message")} hint={t("inbox.message_hint")} required maxLength={4000} rows={3} defaultValue={state.values.body ?? ""} error={state.fieldErrors.body} />
      <div className="mb-4">
        <label htmlFor="message-attachment" className="mb-1.5 block text-sm font-semibold text-malam">{t("inbox.attachment")}</label>
        <input id="message-attachment" name="attachment" type="file" accept={accept} className="block text-sm" />
        <p className="mt-1 text-xs text-abu">{t("inbox.attachment_hint")}</p>
        {(state.fieldErrors.attachment ?? state.fieldErrors.mediaType ?? state.fieldErrors.size ?? state.fieldErrors.file) && <p className="mt-1 text-sm text-bahaya" role="alert">{state.fieldErrors.attachment ?? state.fieldErrors.mediaType ?? state.fieldErrors.size ?? state.fieldErrors.file}</p>}
      </div>
      <SubmitButton pendingLabel={t("common.saving")}>{t("inbox.send")}</SubmitButton>
    </form>
  );
}
