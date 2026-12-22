"use server";
import { redirect } from "next/navigation";
import { failure, field } from "@/lib/actions";
import { requestContext, requireActor } from "@/lib/auth";
import type { FormState } from "@/lib/form-state";
import { completeOnboarding, goToOnboardingStep, saveOrganizationStep, saveProfileStep } from "@/modules/platform/index";
import { AppError } from "@/shared/errors";

/** Onboarding wizard. Every step is saved on the server, so the user can leave and resume (BR-005). */

export async function saveOrganization(_previous: FormState, form: FormData): Promise<FormState> {
  const values = { mode: field(form, "mode"), organizationName: field(form, "organizationName"), organizationId: field(form, "organizationId"), evidenceNote: field(form, "evidenceNote") };
  try {
    const actor = await requireActor("/onboarding");
    if (values.mode === "existing") {
      if (!values.organizationId) throw new AppError("invalid_input", { fieldErrors: { organizationId: "validation.organization_choice" } });
      await saveOrganizationStep(actor, { mode: "existing", organizationId: values.organizationId, evidenceNote: values.evidenceNote });
    } else {
      await saveOrganizationStep(actor, { mode: "new", organizationName: values.organizationName });
    }
  } catch (e) {
    return failure(e, values);
  }
  redirect("/onboarding");
}

const PROFILE_FIELDS = ["businessType", "scale", "contactPhone", "primaryBrand", "dealerModel"] as const;

export async function saveProfile(_previous: FormState, form: FormData): Promise<FormState> {
  const values = Object.fromEntries(PROFILE_FIELDS.filter((name) => form.has(name)).map((name) => [name, field(form, name)]));
  try {
    const actor = await requireActor("/onboarding");
    await saveProfileStep(actor, values);
  } catch (e) {
    return failure(e, values);
  }
  redirect("/onboarding");
}

/** Goes back to an earlier step. The saved answers stay. */
export async function goToStep(form: FormData): Promise<void> {
  const actor = await requireActor("/onboarding");
  try {
    await goToOnboardingStep(actor, field(form, "step"));
  } catch (e) {
    if (!(e instanceof AppError)) throw e;
  }
  redirect("/onboarding");
}

export async function finishOnboarding(_previous: FormState, _form: FormData): Promise<FormState> {
  try {
    const actor = await requireActor("/onboarding");
    await completeOnboarding(actor, await requestContext());
  } catch (e) {
    return failure(e);
  }
  redirect("/dashboard");
}
