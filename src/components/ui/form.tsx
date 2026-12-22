"use client";
import { useFormStatus } from "react-dom";
import type { ReactNode } from "react";
import { cx, tombol } from "@/lib/gaya";
import type { FormState } from "@/lib/form-state";

/** Form building blocks. Every control has a visible label, a described-by hint and error, and keyboard focus styling. */

/** `id` is only needed when the same field name appears in more than one form on a page. */
type Common = { name: string; id?: string; label: ReactNode; hint?: ReactNode; error?: string; className?: string };
const describedBy = (name: string, hint: unknown, error: unknown) => [hint ? `${name}-hint` : "", error ? `${name}-error` : ""].filter(Boolean).join(" ") || undefined;

function Wrapper({ name, id = name, label, hint, error, className, children }: Common & { children: ReactNode }) {
  return (
    <div className={cx("mb-4", className)}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-malam">{label}</label>
      {children}
      {hint && <p id={`${id}-hint`} className="mt-1 text-xs text-abu">{hint}</p>}
      {error && <p id={`${id}-error`} className="mt-1 text-sm text-bahaya" role="alert">{error}</p>}
    </div>
  );
}

export function Field({ name, id = name, label, hint, error, className, ...input }: Common & Omit<React.InputHTMLAttributes<HTMLInputElement>, "name" | "id" | "className">) {
  return (
    <Wrapper name={name} id={id} label={label} hint={hint} error={error} className={className}>
      <input id={id} name={name} className={cx("isian", error && "border-bahaya")} aria-invalid={error ? true : undefined} aria-describedby={describedBy(id, hint, error)} {...input} />
    </Wrapper>
  );
}

export function TextAreaField({ name, id = name, label, hint, error, className, ...input }: Common & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "name" | "id" | "className">) {
  return (
    <Wrapper name={name} id={id} label={label} hint={hint} error={error} className={className}>
      <textarea id={id} name={name} rows={3} className={cx("isian", error && "border-bahaya")} aria-invalid={error ? true : undefined} aria-describedby={describedBy(id, hint, error)} {...input} />
    </Wrapper>
  );
}

export function SelectField({ name, id = name, label, hint, error, className, options, placeholder, ...input }: Common & { options: { value: string; label: string }[]; placeholder?: string } & Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "name" | "id" | "className">) {
  return (
    <Wrapper name={name} id={id} label={label} hint={hint} error={error} className={className}>
      <select id={id} name={name} className={cx("isian", error && "border-bahaya")} aria-invalid={error ? true : undefined} aria-describedby={describedBy(id, hint, error)} {...input}>
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </Wrapper>
  );
}

/** Submit button that shows a waiting label and cannot be pressed twice while the action runs. */
export function SubmitButton({ children, pendingLabel, variant = "utama", className, ...rest }: { children: ReactNode; pendingLabel: string; variant?: keyof typeof tombol; className?: string } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "type" | "className">) {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} className={cx(tombol[variant], className)} {...rest}>{pending ? pendingLabel : children}</button>;
}

/** Message for the whole form: success or failure. */
export function FormMessage({ state }: { state: FormState }) {
  if (!state.message) return null;
  return (
    <div role={state.ok ? "status" : "alert"} className={cx("mb-4 rounded-md px-4 py-2.5 text-sm", state.ok ? "bg-[#d1e7dd] text-[#0a3622]" : "bg-[#f8d7da] text-[#58151c]")}>
      {state.message}
    </div>
  );
}
