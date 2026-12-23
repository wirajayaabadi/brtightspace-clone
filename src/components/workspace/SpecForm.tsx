"use client";
import { useActionState, type ReactNode } from "react";
import { useT } from "@/components/I18nProvider";
import { Field, FormMessage, SelectField, SubmitButton, TextAreaField } from "@/components/ui/form";
import { EMPTY_FORM, type FormState } from "@/lib/form-state";
import { cx, tombol } from "@/lib/gaya";

type Action = (previous: FormState, form: FormData) => Promise<FormState>;
type Option = { value: string; label: string };

/** One control of a form, described as data so that a page can declare a form without a new client component. */
export type FieldSpec = {
  name: string; label: string; hint?: string; required?: boolean;
  kind?: "text" | "number" | "date" | "datetime" | "textarea" | "select" | "check" | "checks" | "file";
  /** For `file`: the media types the control offers. The server checks the content again. */
  accept?: string;
  /** Current value. For `checks`: the values ticked. */
  value?: string; values?: string[];
  options?: Option[]; placeholder?: string; minLength?: number; maxLength?: number; rows?: number;
  /** Takes the whole row in a two-column form. */
  wide?: boolean;
};

/**
 * Form built from field specifications. Labels and hints arrive translated from the server page;
 * validation messages come back per field from the Server Action. With `summary` the form stays
 * folded until opened, which keeps long pages readable.
 */
export function SpecForm({ action, fields, hidden, submitLabel, idPrefix, summary, variant = "utama", columns = 1, intro }: {
  action: Action; fields: FieldSpec[]; hidden?: Record<string, string | number>; submitLabel: string; idPrefix: string;
  summary?: ReactNode; variant?: keyof typeof tombol; columns?: 1 | 2; intro?: ReactNode;
}) {
  const t = useT();
  const [state, formAction] = useActionState(action, EMPTY_FORM);
  const form = (
    <form action={formAction} className={cx(summary ? "mt-3 rounded-md border border-garis bg-[#f9fafc] p-3" : "")}>
      <FormMessage state={state} />
      {intro && <p className="mb-3 text-sm text-abu">{intro}</p>}
      {Object.entries(hidden ?? {}).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      <div className={cx(columns === 2 && "grid gap-x-4 sm:grid-cols-2")}>
        {fields.map((f) => {
          const id = `${idPrefix}-${f.name}`;
          const error = state.fieldErrors[f.name];
          const value = state.values[f.name] ?? f.value ?? "";
          const span = cx(f.wide && columns === 2 && "sm:col-span-2");
          if (f.kind === "textarea") return <TextAreaField key={f.name} id={id} name={f.name} label={f.label} hint={f.hint} error={error} className={span} required={f.required} minLength={f.minLength} maxLength={f.maxLength} rows={f.rows ?? 3} placeholder={f.placeholder} defaultValue={value} />;
          if (f.kind === "select") return <SelectField key={f.name} id={id} name={f.name} label={f.label} hint={f.hint} error={error} className={span} required={f.required} options={f.options ?? []} placeholder={f.placeholder} defaultValue={value} />;
          if (f.kind === "check") return (
            <div key={f.name} className={cx("mb-4", span)}>
              <label htmlFor={id} className="flex items-start gap-2 text-sm">
                <input id={id} type="checkbox" name={f.name} value="true" defaultChecked={value === "true"} className="mt-1 size-4" aria-describedby={error ? `${id}-error` : undefined} />
                <span><span className="font-semibold text-malam">{f.label}</span>{f.hint && <span className="block text-xs text-abu">{f.hint}</span>}</span>
              </label>
              {error && <p id={`${id}-error`} className="mt-1 text-sm text-bahaya" role="alert">{error}</p>}
            </div>
          );
          if (f.kind === "file") return (
            <div key={f.name} className={cx("mb-4", span)}>
              <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-malam">{f.label}</label>
              <input id={id} name={f.name} type="file" accept={f.accept} required={f.required} className="block text-sm" aria-describedby={error ? `${id}-error` : undefined} />
              {f.hint && <p className="mt-1 text-xs text-abu">{f.hint}</p>}
              {error && <p id={`${id}-error`} className="mt-1 text-sm text-bahaya" role="alert">{error}</p>}
            </div>
          );
          if (f.kind === "checks") return (
            <fieldset key={f.name} className={cx("mb-4", span)}>
              <legend className="mb-1.5 text-sm font-semibold text-malam">{f.label}</legend>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {(f.options ?? []).map((o) => (
                  <label key={o.value} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name={f.name} value={o.value} defaultChecked={(f.values ?? []).includes(o.value)} className="size-4" />{o.label}
                  </label>
                ))}
              </div>
              {f.hint && <p className="mt-1 text-xs text-abu">{f.hint}</p>}
              {error && <p className="mt-1 text-sm text-bahaya" role="alert">{error}</p>}
            </fieldset>
          );
          return <Field key={f.name} id={id} name={f.name} label={f.label} hint={f.hint} error={error} className={span} required={f.required} minLength={f.minLength} maxLength={f.maxLength}
            type={f.kind === "date" ? "date" : f.kind === "datetime" ? "datetime-local" : "text"} inputMode={f.kind === "number" ? "decimal" : undefined} placeholder={f.placeholder} defaultValue={value} />;
        })}
      </div>
      <SubmitButton pendingLabel={t("common.saving")} variant={variant} className={summary ? "px-3 py-1.5 text-sm" : undefined}>{submitLabel}</SubmitButton>
    </form>
  );
  if (!summary) return form;
  return (
    <details className="w-full" open={state.message && !state.ok ? true : undefined}>
      <summary className="cursor-pointer text-sm font-semibold text-tautan hover:underline">{summary}</summary>
      {form}
    </details>
  );
}
