"use server";
import { refresh } from "next/cache";
import { failure, field, success } from "@/lib/actions";
import { requestContext, requireWorkspaceActor } from "@/lib/auth";
import type { FormState } from "@/lib/form-state";
import { getT, setLocaleCookie } from "@/lib/i18n";
import {
  cancelPicTransfer, changePassword, decidePicTransfer, inviteAccount, markNotificationsRead, requestPicTransfer, resendInvitation, reviewClaim,
  revokeMandate, revokeOtherSessions, revokeOwnSession, sendResetLink, setAccountStatus, submitStationClaim, updateAccountProfile, updateBusinessProfile, withdrawClaim,
} from "@/modules/platform/index";
import { AppError } from "@/shared/errors";
import { isLocale } from "@/shared/i18n/translate";

/**
 * Server Actions of the workspace. Each one resolves the session again and calls a use case;
 * the use case holds the authorisation rule, so a hidden button is never the only protection.
 */

const version = (form: FormData): number | undefined => {
  const v = Number(field(form, "version"));
  return Number.isInteger(v) && v > 0 ? v : undefined;
};

// ------------------------------------------------------------------ account and security

export async function saveAccountProfile(_previous: FormState, form: FormData): Promise<FormState> {
  const values = { name: field(form, "name"), locale: field(form, "locale") };
  try {
    const actor = await requireWorkspaceActor();
    await updateAccountProfile(actor, values, await requestContext());
    if (isLocale(values.locale)) await setLocaleCookie(values.locale);
    refresh();
    return success((await getT())("account.saved"), values);
  } catch (e) {
    return failure(e, values);
  }
}

export async function changeMyPassword(_previous: FormState, form: FormData): Promise<FormState> {
  try {
    const actor = await requireWorkspaceActor();
    const newPassword = field(form, "newPassword");
    if (newPassword !== field(form, "passwordConfirm")) throw new AppError("invalid_input", { fieldErrors: { passwordConfirm: "validation.password_mismatch" } });
    await changePassword(actor, { currentPassword: field(form, "currentPassword"), newPassword }, await requestContext());
    refresh();
    return success((await getT())("security.password_changed"));
  } catch (e) {
    return failure(e);
  }
}

export async function endSession(_previous: FormState, form: FormData): Promise<FormState> {
  try {
    const actor = await requireWorkspaceActor();
    await revokeOwnSession(actor, field(form, "sessionId"), await requestContext());
    refresh();
    return success((await getT())("security.session_ended"));
  } catch (e) {
    return failure(e);
  }
}

export async function endOtherSessions(_previous: FormState, _form: FormData): Promise<FormState> {
  try {
    const actor = await requireWorkspaceActor();
    const count = await revokeOtherSessions(actor, await requestContext());
    refresh();
    return success((await getT())("security.others_ended", { count }));
  } catch (e) {
    return failure(e);
  }
}

// ------------------------------------------------------------------ organisation

const LEVEL1 = ["businessType", "scale", "contactPhone", "primaryBrand", "dealerModel"];
const LEVEL2 = ["outletCount", "targetCities", "preferredFormats", "website", "stationCount", "serviceNotes"];
const pick = (form: FormData, names: string[]): Record<string, string> => Object.fromEntries(names.filter((n) => form.has(n)).map((n) => [n, field(form, n)]));

export async function saveBusinessProfile(_previous: FormState, form: FormData): Promise<FormState> {
  const level = field(form, "level") === "2" ? 2 : 1;
  const values = pick(form, level === 2 ? LEVEL2 : LEVEL1);
  try {
    const actor = await requireWorkspaceActor();
    await updateBusinessProfile(actor, level === 2 ? { level2: values } : { level1: values }, await requestContext());
    refresh();
    return success((await getT())("organization.profile_saved"), values);
  } catch (e) {
    return failure(e, values);
  }
}

export async function requestTransfer(_previous: FormState, form: FormData): Promise<FormState> {
  const values = { successorEmail: field(form, "successorEmail"), evidenceNote: field(form, "evidenceNote") };
  try {
    const actor = await requireWorkspaceActor();
    await requestPicTransfer(actor, actor.organizationId, values, await requestContext());
    refresh();
    return success((await getT())("transfer.requested"));
  } catch (e) {
    return failure(e, values);
  }
}

export async function cancelTransfer(_previous: FormState, form: FormData): Promise<FormState> {
  try {
    const actor = await requireWorkspaceActor();
    await cancelPicTransfer(actor, field(form, "transferId"), await requestContext());
    refresh();
    return success((await getT())("transfer.cancelled"));
  } catch (e) {
    return failure(e);
  }
}

// ------------------------------------------------------------------ stations, claims, mandates

export async function claimStation(_previous: FormState, form: FormData): Promise<FormState> {
  const values = { evidenceNote: field(form, "evidenceNote") };
  try {
    const actor = await requireWorkspaceActor();
    await submitStationClaim(actor, { stationId: field(form, "stationId"), evidenceNote: values.evidenceNote }, await requestContext());
    refresh();
    return success((await getT())("stations.claim_sent"));
  } catch (e) {
    return failure(e, values);
  }
}

export async function withdrawMyClaim(_previous: FormState, form: FormData): Promise<FormState> {
  try {
    const actor = await requireWorkspaceActor();
    await withdrawClaim(actor, field(form, "claimId"), await requestContext());
    refresh();
    return success((await getT())("stations.claim_withdrawn"));
  } catch (e) {
    return failure(e);
  }
}

export async function decideClaim(_previous: FormState, form: FormData): Promise<FormState> {
  const values = { decision: field(form, "decision"), reason: field(form, "reason"), validUntil: field(form, "validUntil") };
  try {
    const actor = await requireWorkspaceActor();
    const result = await reviewClaim(actor, field(form, "claimId"), values, await requestContext(), version(form));
    refresh();
    return success((await getT()).dynamic(`reviews.claim_${result.state}`));
  } catch (e) {
    return failure(e, values);
  }
}

export async function endMandate(_previous: FormState, form: FormData): Promise<FormState> {
  const values = { reason: field(form, "reason") };
  try {
    const actor = await requireWorkspaceActor();
    await revokeMandate(actor, field(form, "mandateId"), values, await requestContext());
    refresh();
    return success((await getT())("mandate.ended"));
  } catch (e) {
    return failure(e, values);
  }
}

export async function decideTransfer(_previous: FormState, form: FormData): Promise<FormState> {
  const values = { decision: field(form, "decision"), reason: field(form, "reason") };
  try {
    const actor = await requireWorkspaceActor();
    const result = await decidePicTransfer(actor, field(form, "transferId"), values, await requestContext(), version(form));
    refresh();
    return success((await getT()).dynamic(`transfer.decided_${result.state}`));
  } catch (e) {
    return failure(e, values);
  }
}

// ------------------------------------------------------------------ technical administration

export async function inviteUser(_previous: FormState, form: FormData): Promise<FormState> {
  const values = { email: field(form, "email"), role: field(form, "role"), name: field(form, "name") };
  try {
    const actor = await requireWorkspaceActor();
    await inviteAccount(actor, { email: values.email, role: values.role, name: values.name.trim() || undefined }, await requestContext());
    refresh();
    return success((await getT())("accounts.invited", { email: values.email.trim().toLowerCase() }));
  } catch (e) {
    return failure(e, values);
  }
}

export async function resendInvite(_previous: FormState, form: FormData): Promise<FormState> {
  try {
    const actor = await requireWorkspaceActor();
    await resendInvitation(actor, field(form, "accountId"), await requestContext());
    refresh();
    return success((await getT())("accounts.invite_resent"));
  } catch (e) {
    return failure(e);
  }
}

export async function changeAccountStatus(_previous: FormState, form: FormData): Promise<FormState> {
  const values = { reason: field(form, "reason") };
  try {
    const actor = await requireWorkspaceActor();
    const result = await setAccountStatus(actor, field(form, "accountId"), { active: field(form, "active") === "true", reason: values.reason }, await requestContext(), version(form));
    refresh();
    return success((await getT()).dynamic(`accounts.status_${result.state}`));
  } catch (e) {
    return failure(e, values);
  }
}

export async function sendAccountReset(_previous: FormState, form: FormData): Promise<FormState> {
  try {
    const actor = await requireWorkspaceActor();
    await sendResetLink(actor, field(form, "accountId"), await requestContext());
    return success((await getT())("accounts.reset_sent"));
  } catch (e) {
    return failure(e);
  }
}

// ------------------------------------------------------------------ notifications

export async function readNotifications(_previous: FormState, form: FormData): Promise<FormState> {
  try {
    const actor = await requireWorkspaceActor();
    await markNotificationsRead(actor, field(form, "notificationId") || undefined);
    refresh();
    return success();
  } catch (e) {
    return failure(e);
  }
}
