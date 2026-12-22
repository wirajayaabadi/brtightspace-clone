import type { Metadata } from "next";
import { redirect } from "next/navigation";
import AuthShell from "@/components/auth/AuthShell";
import { RegisterForm } from "@/components/auth/AuthForms";
import { Card } from "@/components/ui/basics";
import { getActor } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { config } from "@/shared/config";

export const metadata: Metadata = { title: "Daftar" };

/** Integrated Registration Wizard, step 1. Corporate Tenant and Dealer Owner register themselves; internal accounts are invited. */
async function Content() {
  const actor = await getActor();
  if (actor) redirect(actor.onboardingCompleted ? "/dashboard" : "/onboarding");
  const t = await getT();
  return (
    <Card title={t("register.title")} description={t("register.intro")}>
      <ol className="mb-5 flex flex-wrap gap-x-4 gap-y-1 text-xs font-semibold text-abu" aria-label={t("register.steps")}>
        {[t("register.step_account"), t("register.step_verify"), t("register.step_profile")].map((label, i) => (
          <li key={label} className={i === 0 ? "text-biru" : ""} aria-current={i === 0 ? "step" : undefined}>{i + 1}. {label}</li>
        ))}
      </ol>
      <RegisterForm mailboxEnabled={config().sandboxMailboxEnabled} />
    </Card>
  );
}

export default function RegisterPage() {
  return <AuthShell><Content /></AuthShell>;
}
