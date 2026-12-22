import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import AuthShell from "@/components/auth/AuthShell";
import { FinishForm, OrganizationStepForm, ProfileStepForm } from "@/components/onboarding/OnboardingForms";
import { Alert, Badge, Card, Facts } from "@/components/ui/basics";
import { requireActor } from "@/lib/auth";
import { satu } from "@/lib/format";
import { cx } from "@/lib/gaya";
import { getT } from "@/lib/i18n";
import { BUSINESS_TYPES, DEALER_MODELS, getOnboarding, getOrganizationCandidate, type OrganizationCandidate, SCALES, searchOrganizations } from "@/modules/platform/index";
import { isAppError } from "@/shared/errors";

export const metadata: Metadata = { title: "Lengkapi profil" };

type OrganizationDraft = { mode?: "new" | "existing"; organizationName?: string; organizationId?: string; evidenceNote?: string };

/**
 * Mandatory basic onboarding for Corporate Tenant and Dealer Owner. The step shown is the one
 * stored on the server, so signing in again resumes where the user stopped (AC-005).
 */
async function Content({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireActor("/onboarding");
  if (actor.onboardingCompleted) redirect("/dashboard");
  const role = actor.role as "tenant" | "dealer";
  const t = await getT();
  const state = await getOnboarding(actor);
  const organization = (state.draft.organization ?? {}) as OrganizationDraft;
  const profile = (state.draft.profile ?? {}) as Record<string, string>;
  const steps = organization.mode === "existing" ? (["organization", "review"] as const) : (["organization", "profile", "review"] as const);
  const search = satu((await searchParams).cari).trim();

  let candidates: OrganizationCandidate[] = [];
  if (state.step === "organization" && search.length >= 2) {
    try {
      candidates = await searchOrganizations(actor, search, 8);
    } catch (e) {
      if (!isAppError(e)) throw e;
    }
  }
  // Review of a new organisation: names that look alike are shown, never merged (BR-010).
  let lookalikes: OrganizationCandidate[] = [];
  if (state.step === "review" && organization.mode === "new" && organization.organizationName) {
    lookalikes = await searchOrganizations(actor, organization.organizationName, 5).catch(() => []);
  }
  const chosen = state.step === "review" && organization.mode === "existing" ? await getOrganizationCandidate(actor, organization.organizationId) : null;
  const percent = Math.round(((state.stepNumber - 1) / state.totalSteps) * 100);

  return (
    <Card title={t("onboarding.title")} description={t.dynamic(`onboarding.intro_${role}`, { name: actor.name })}>
      <div className="mb-6">
        <div className="mb-2 flex items-center justify-between text-xs font-semibold text-abu">
          <span data-onboarding-step={state.step}>{t("onboarding.progress", { current: state.stepNumber, total: state.totalSteps })}</span>
          <span>{percent}%</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-[#e6ebf2]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={t("onboarding.progress_label")}>
          <div className="h-full rounded-full bg-biru" style={{ width: `${percent}%` }} />
        </div>
        <ol className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
          {steps.map((step, i) => (
            <li key={step} aria-current={step === state.step ? "step" : undefined} className={cx(step === state.step ? "font-semibold text-biru" : i < state.stepNumber - 1 ? "text-hijau" : "text-abu")}>
              {i + 1}. {t.dynamic(`onboarding.step_${step}`)}
            </li>
          ))}
        </ol>
      </div>

      {state.step === "organization" && <OrganizationStepForm role={role} draft={organization} search={search} candidates={candidates.map(({ id, name, verification }) => ({ id, name, verification }))} />}

      {state.step === "profile" && <ProfileStepForm role={role} draft={profile} businessTypes={[...BUSINESS_TYPES]} scales={[...SCALES]} dealerModels={[...DEALER_MODELS]} />}

      {state.step === "review" && (
        <>
          {organization.mode === "new" ? (
            <>
              <Facts items={[
                { label: t.dynamic(`onboarding.org_name_${role}`), value: organization.organizationName },
                { label: t("verification.label"), value: <Badge tone="warning" icon="hourglass-split">{t("verification.unverified")}</Badge> },
                { label: t.dynamic(`profile.business_type_${role}`), value: t.dynamic(`business_type.${profile.businessType}`) },
                { label: t("profile.scale"), value: t.dynamic(`scale.${profile.scale}`) },
                role === "tenant" ? { label: t("profile.primary_brand"), value: profile.primaryBrand } : { label: t("profile.dealer_model"), value: t.dynamic(`dealer_model.${profile.dealerModel}`) },
                { label: t("profile.contact_phone"), value: profile.contactPhone },
              ]} />
              <div className="my-4"><Alert tone="info" title={t("onboarding.review_new_title")}>{t("onboarding.review_new_text")}</Alert></div>
              {lookalikes.length > 0 && (
                <div className="mb-4">
                  <Alert tone="warning" title={t("onboarding.lookalike_title")}>
                    {t("onboarding.lookalike_text")}
                    <ul className="mt-2 list-disc pl-5">{lookalikes.map((c) => <li key={c.id}>{c.name} ({t.dynamic(`verification.${c.verification}`)})</li>)}</ul>
                  </Alert>
                </div>
              )}
            </>
          ) : (
            <>
              <Facts items={[
                { label: t("onboarding.org_existing"), value: chosen?.name ?? "-" },
                { label: t("verification.label"), value: chosen ? t.dynamic(`verification.${chosen.verification}`) : "-" },
                { label: t("onboarding.evidence"), value: organization.evidenceNote },
              ]} />
              <div className="my-4"><Alert tone="info" title={t("onboarding.review_existing_title")}>{t("onboarding.review_existing_text")}</Alert></div>
            </>
          )}
          <FinishForm backTo={organization.mode === "existing" ? "organization" : "profile"} />
        </>
      )}

      <p className="mt-6 border-t border-garis pt-4 text-sm text-abu">
        {t("onboarding.resume_note")} <Link href="/" className="text-tautan hover:underline">{t("onboarding.resume_link")}</Link>
      </p>
    </Card>
  );
}

export default function OnboardingPage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <AuthShell wide><Content searchParams={props.searchParams} /></AuthShell>;
}
