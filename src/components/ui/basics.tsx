import type { ReactNode } from "react";
import { cx } from "@/lib/gaya";
import Ikon from "../Ikon";

/** Shared presentational components for the workspace, auth and onboarding screens. No data access here. */

export function Card({ title, description, actions, children, className }: { title?: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx("min-w-0 rounded-lg border border-garis/70 bg-white p-4 shadow-kartu sm:p-5", className)}>
      {(title || actions) && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            {title && <h2 className="text-lg font-semibold text-malam">{title}</h2>}
            {description && <p className="mt-1 text-sm text-abu">{description}</p>}
          </div>
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function PageHeader({ title, description, actions }: { title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-[26px] leading-tight font-bold text-malam">{title}</h1>
        {description && <p className="mt-1 max-w-3xl text-base text-abu">{description}</p>}
      </div>
      {actions}
    </header>
  );
}

const TONES = {
  neutral: "bg-[#eef1f5] text-malam",
  success: "bg-[#d1e7dd] text-[#0a3622]",
  warning: "bg-[#fff3cd] text-[#664d03]",
  danger: "bg-[#f8d7da] text-[#58151c]",
  info: "bg-[#dbeafe] text-[#0b3a67]",
} as const;
export type Tone = keyof typeof TONES;

export function Badge({ tone = "neutral", icon, children }: { tone?: Tone; icon?: string; children: ReactNode }) {
  return (
    <span className={cx("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs leading-5 font-semibold whitespace-nowrap", TONES[tone])}>
      {icon && <Ikon nama={icon} />}
      {children}
    </span>
  );
}

export function Alert({ tone = "info", title, children, role }: { tone?: Tone; title?: ReactNode; children?: ReactNode; role?: "alert" | "status" }) {
  return (
    <div role={role ?? (tone === "danger" ? "alert" : "status")} className={cx("rounded-md px-4 py-3 text-sm", TONES[tone])}>
      {title && <p className="text-sm font-semibold">{title}</p>}
      {children}
    </div>
  );
}

export function EmptyState({ icon = "inbox", title, children }: { icon?: string; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="rounded-md border border-dashed border-garis px-4 py-8 text-center">
      <Ikon nama={icon} className="text-3xl text-abu" />
      <p className="mt-2 text-base font-semibold text-malam">{title}</p>
      {children && <div className="mx-auto mt-1 max-w-md text-sm text-abu">{children}</div>}
    </div>
  );
}

/** Definition list used for read-only facts. */
export function Facts({ items }: { items: { label: ReactNode; value: ReactNode }[] }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 text-base sm:grid-cols-[minmax(140px,max-content)_1fr]">
      {items.map((item, i) => (
        <div key={i} className="contents">
          <dt className="text-sm text-abu sm:pt-0.5">{item.label}</dt>
          <dd className="min-w-0 break-words">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export const tableCell = "border-b border-garis px-3 py-2.5 text-left align-top text-sm";
export const tableHead = "border-b border-garis bg-[#f6f8fb] px-3 py-2 text-left text-xs font-semibold tracking-wide text-abu uppercase";
