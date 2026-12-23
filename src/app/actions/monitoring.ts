"use server";
import { field, formVersion, runAction } from "@/lib/actions";
import type { FormState } from "@/lib/form-state";
import {
  decideAttribution, handleIssue, onboardOutlet, raiseIssue, recordEconomicEvent, recordEntitlement, recordObservation, recordOpening, recordOutletStep, resolveEconomicEvent, stateRenewalIntent,
} from "@/modules/monitoring/index";
import { AppError, isAppError } from "@/shared/errors";

/**
 * Server Actions of M6: outlet monitoring, economic records and attribution. Each one resolves the
 * session again and calls one use case; the use case holds the authorisation rule and the
 * transaction. A form that decides on a record sends the version it was rendered from.
 */

/** Whole rupiah from a form field. Empty stays undefined (not given is not zero); anything that is not a plain number fails validation in the use case. */
const amount = (text: string): number | undefined => {
  const digits = text.trim().replace(/[.\s]/g, "");
  return digits === "" ? undefined : /^\d+$/.test(digits) ? Number(digits) : Number.NaN;
};
/** A percentage typed with a comma or a point. */
const percent = (text: string): number | undefined => {
  const v = text.trim().replace(",", ".");
  return v === "" ? undefined : /^\d+(\.\d+)?$/.test(v) ? Number(v) : Number.NaN;
};
const optional = (text: string): string | undefined => text.trim() || undefined;
/** Shows a refusal next to the control of this form when the use case names the field differently. */
async function atForm<T>(names: Record<string, string>, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (e) {
    if (isAppError(e) && Object.keys(e.fieldErrors).some((k) => k in names)) throw new AppError(e.code, { detail: e.message, fieldErrors: Object.fromEntries(Object.entries(e.fieldErrors).map(([k, m]) => [names[k] ?? k, m])) });
    throw e;
  }
}

// ------------------------------------------------------------------ outlet

export async function onboardOutletAction(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["name", "plannedOpenOn"], async (actor, v, ctx, t) => {
    await onboardOutlet(actor, field(form, "contractId"), { name: v.name, plannedOpenOn: v.plannedOpenOn }, ctx);
    return t("outlets.done.onboard");
  });
}

export async function recordStepAction(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["step", "doneOn", "note"], async (actor, v, ctx, t) => {
    await recordOutletStep(actor, field(form, "outletId"), { step: v.step, doneOn: v.doneOn, note: v.note }, ctx);
    return t("outlets.done.step");
  });
}

export async function openOutletAction(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["opened", "note"], async (actor, v, ctx, t) => {
    await atForm({ openedOn: "opened" }, () => recordOpening(actor, field(form, "contractId"), { opened: v.opened, outlet: optional(field(form, "outletId")), note: v.note }, ctx));
    return t("outlets.done.opening");
  });
}

export async function recordObservationAction(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["observed", "status", "note", "turnoverPeriod"], async (actor, v, ctx, t) => {
    // The turnover is never put back into the form after a failure: it is the tenant's private figure.
    const r = await atForm({ observedOn: "observed" }, () => recordObservation(actor, field(form, "outletId"),
      { observed: v.observed, status: v.status, note: v.note, turnover: amount(field(form, "turnover")), turnoverPeriod: v.turnoverPeriod, shareTurnover: field(form, "shareTurnover") === "true" }, ctx));
    return t("outlets.done.observation", { status: t.dynamic(`outlets.state.${r.outletStatus}`) });
  });
}

// ------------------------------------------------------------------ issues and renewal

export async function raiseIssueAction(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["kind", "severity", "title", "description"], async (actor, v, ctx, t) => {
    await raiseIssue(actor, field(form, "contractId"), v, ctx);
    return t("issues.done.raised");
  });
}

export async function handleIssueAction(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["resolution"], async (actor, v, ctx, t) => {
    const r = await handleIssue(actor, field(form, "issueId"), { status: field(form, "status"), resolution: v.resolution }, ctx, formVersion(form));
    return t.dynamic(`issues.done.${r.status}`);
  });
}

export async function renewalIntentAction(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["reason"], async (actor, v, ctx, t) => {
    const r = await stateRenewalIntent(actor, field(form, "contractId"), { intent: field(form, "intent"), reason: v.reason }, ctx);
    return t.dynamic(`renewal.done.${r.intent}`);
  });
}

// ------------------------------------------------------------------ economics (NFR)

export async function recordEntitlementAction(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["kind", "basis", "amount", "percent", "beneficiary", "evidence"], async (actor, v, ctx, t) => {
    await recordEntitlement(actor, field(form, "contractId"), { kind: v.kind, basis: v.basis, amount: amount(v.amount), percent: percent(v.percent), beneficiary: v.beneficiary, evidence: v.evidence }, ctx);
    return t("economics.done.entitlement");
  });
}

export async function recordEconomicEventAction(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["kind", "amount", "source", "reference", "booked"], async (actor, v, ctx, t) => {
    const r = await recordEconomicEvent(actor, field(form, "contractId"), { kind: v.kind, amount: amount(v.amount), source: v.source, reference: v.reference, booked: v.booked }, ctx);
    return r.state === "held" ? t("economics.done.held") : t.dynamic(`economics.done.${r.outcome}`);
  });
}

export async function resolveEconomicEventAction(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["resolution", "amount", "reason"], async (actor, v, ctx, t) => {
    const r = await resolveEconomicEvent(actor, field(form, "eventId"), { resolution: v.resolution, amount: amount(v.amount), reason: v.reason }, ctx, formVersion(form));
    return t.dynamic(`economics.done.resolved_${r.state}`);
  });
}

// ------------------------------------------------------------------ attribution (NFR)

export async function decideAttributionAction(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["channel", "reason"], async (actor, v, ctx, t) => {
    const r = await decideAttribution(actor, field(form, "openingId"), { channel: v.channel, reason: v.reason }, ctx, formVersion(form));
    return t("attribution.done", { channel: t.dynamic(`attribution.channel.${r.state}`) });
  });
}
