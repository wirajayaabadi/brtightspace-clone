"use client";
import { useActionState } from "react";
import { useT } from "@/components/I18nProvider";
import { Field, FormMessage, SubmitButton, TextAreaField } from "@/components/ui/form";
import { EMPTY_FORM, type FormState } from "@/lib/form-state";

type Action = (previous: FormState, form: FormData) => Promise<FormState>;
type Option = { value: string; label: string };

/** One criterion of a brief as the form draws it. Texts arrive translated from the server page. */
export type CriterionField = {
  key: string; label: string; hint?: string;
  /** `range`: lowest and highest. `single`: one number. `choice`: one of the options. `list`: names separated by commas. */
  input: "range" | "single" | "choice" | "list";
  unit?: string; options?: Option[]; kinds: Option[];
  values: { value?: string; min?: string; max?: string; kind?: string };
  isPrivate?: boolean;
};

/**
 * Draft of a requirement brief. Every criterion is optional: an empty one is "not stated" and is
 * never read as zero or as "no preference". A criterion that is not drawn is not sent, so the
 * server keeps what the tenant wrote there.
 */
export function BriefForm({ action, formatId, title, scopeNote, conveyed, criteria, labels }: {
  action: Action; formatId: string; title: string; scopeNote: string;
  /** Present for an Officer writing down what the tenant conveyed. */
  conveyed?: { by: string; on: string };
  criteria: CriterionField[];
  labels: { title: string; titleHint: string; scopeNote: string; scopeHint: string; conveyedBy: string; conveyedOn: string; conveyedHint: string; lowest: string; highest: string; kind: string; notStated: string; privateNote: string; submit: string; criteriaTitle: string; criteriaText: string };
}) {
  const t = useT();
  const [state, formAction] = useActionState(action, EMPTY_FORM);
  const v = (name: string, fallback = "") => state.values[name] ?? fallback;
  const input = "isian";

  return (
    <form action={formAction} data-brief-form>
      <FormMessage state={state} />
      <input type="hidden" name="formatId" value={formatId} />
      <Field id="brief-title" name="title" label={labels.title} hint={labels.titleHint} error={state.fieldErrors.title} required minLength={2} maxLength={120} defaultValue={v("title", title)} />
      {conveyed && (
        <div className="grid gap-x-4 sm:grid-cols-2">
          <Field id="brief-conveyedBy" name="conveyedBy" label={labels.conveyedBy} hint={labels.conveyedHint} error={state.fieldErrors.conveyedBy} maxLength={120} defaultValue={v("conveyedBy", conveyed.by)} />
          <Field id="brief-conveyedOn" name="conveyedOn" type="date" label={labels.conveyedOn} error={state.fieldErrors.conveyedOn} defaultValue={v("conveyedOn", conveyed.on)} />
        </div>
      )}

      <h3 className="mt-2 font-semibold text-malam">{labels.criteriaTitle}</h3>
      <p className="mb-3 text-sm text-abu">{labels.criteriaText}</p>
      <div className="grid gap-3">
        {criteria.map((c) => {
          const id = `brief-${c.key}`;
          const error = state.fieldErrors[c.key];
          return (
            <fieldset key={c.key} className="rounded-md border border-garis p-3" data-criterion={c.key} aria-describedby={error ? `${id}-error` : undefined}>
              <legend className="px-1 text-sm font-semibold text-malam">{c.label}{c.unit ? ` (${c.unit})` : ""}</legend>
              {(c.hint || c.isPrivate) && <p className="mb-2 text-xs text-abu">{c.isPrivate ? `${labels.privateNote} ` : ""}{c.hint}</p>}
              <div className="grid gap-3 sm:grid-cols-3">
                {c.input === "range" && (
                  <>
                    <div><label htmlFor={`${id}-min`} className="mb-1 block text-xs font-semibold text-malam">{labels.lowest}</label>
                      <input id={`${id}-min`} name={`${c.key}.min`} className={input} inputMode="decimal" defaultValue={v(`${c.key}.min`, c.values.min)} /></div>
                    <div><label htmlFor={`${id}-max`} className="mb-1 block text-xs font-semibold text-malam">{labels.highest}</label>
                      <input id={`${id}-max`} name={`${c.key}.max`} className={input} inputMode="decimal" defaultValue={v(`${c.key}.max`, c.values.max)} /></div>
                  </>
                )}
                {c.input === "single" && (
                  <div className="sm:col-span-2"><label htmlFor={`${id}-value`} className="mb-1 block text-xs font-semibold text-malam">{labels.lowest}</label>
                    <input id={`${id}-value`} name={`${c.key}.value`} className={input} inputMode="decimal" defaultValue={v(`${c.key}.value`, c.values.value)} /></div>
                )}
                {c.input === "choice" && (
                  <div className="sm:col-span-2"><label htmlFor={`${id}-value`} className="mb-1 block text-xs font-semibold text-malam">{c.label}</label>
                    <select id={`${id}-value`} name={`${c.key}.value`} className={input} defaultValue={v(`${c.key}.value`, c.values.value)}>
                      <option value="">{labels.notStated}</option>
                      {(c.options ?? []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select></div>
                )}
                {c.input === "list" && (
                  <div className="sm:col-span-2"><label htmlFor={`${id}-value`} className="mb-1 block text-xs font-semibold text-malam">{c.label}</label>
                    <input id={`${id}-value`} name={`${c.key}.value`} className={input} maxLength={600} defaultValue={v(`${c.key}.value`, c.values.value)} /></div>
                )}
                <div><label htmlFor={`${id}-kind`} className="mb-1 block text-xs font-semibold text-malam">{labels.kind}</label>
                  <select id={`${id}-kind`} name={`${c.key}.kind`} className={input} defaultValue={v(`${c.key}.kind`, c.values.kind ?? "preference")}>
                    {c.kinds.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select></div>
              </div>
              {error && <p id={`${id}-error`} className="mt-2 text-sm text-bahaya" role="alert">{error}</p>}
            </fieldset>
          );
        })}
      </div>

      <div className="mt-4">
        <TextAreaField id="brief-scopeNote" name="scopeNote" label={labels.scopeNote} hint={labels.scopeHint} error={state.fieldErrors.scopeNote} maxLength={1000} rows={3} defaultValue={v("scopeNote", scopeNote)} />
      </div>
      <SubmitButton pendingLabel={t("common.saving")}>{labels.submit}</SubmitButton>
    </form>
  );
}
