"use server";
import { redirect } from "next/navigation";
import { field, formVersion, runAction } from "@/lib/actions";
import type { FormState } from "@/lib/form-state";
import { addProposalOpportunity, assessOpportunity, createProposal, DEMO_OPPORTUNITY_CRITERIA, recordProposalResponse, refreshProposal, removeProposalItem, respondProposal, reviseProposal, sendProposal, updateProposal, withdrawProposal } from "@/modules/pipeline/index";

/** Server Actions of M4: proposals and the assessment of an opportunity. */

export async function newProposal(_p: FormState, form: FormData): Promise<FormState> {
  let id = "";
  const state = await runAction(form, ["title"], async (actor, v, ctx) => {
    id = (await createProposal(actor, { opportunities: form.getAll("opportunities").map(String).filter(Boolean), recipient: field(form, "recipient"), title: v.title || undefined }, ctx)).id;
  });
  if (state.ok && id) redirect(`/dashboard/proposals/${id}`);
  return state;
}

const CONTENT = ["partnerOverview", "businessOpportunity", "commercialTerms", "supportingEvidence", "nextAction", "validUntil"] as const;
const INTERNAL = ["assessment", "confidentialFee", "notes"] as const;

export async function saveProposal(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["title", ...CONTENT, ...INTERNAL], async (actor, v, ctx, t) => {
    // One note and one internal note per location, named after the location.
    const items = [...new Set([...form.keys()].filter((k) => k.startsWith("note-")).map((k) => k.slice(5)))].map((id) => ({ id, note: field(form, `note-${id}`), internalNote: field(form, `internal-${id}`) }));
    await updateProposal(actor, field(form, "proposalId"), {
      title: v.title || undefined, content: { ...Object.fromEntries(CONTENT.map((k) => [k, v[k]])), layers: form.getAll("layers").map(String) }, internal: Object.fromEntries(INTERNAL.map((k) => [k, v[k]])), items,
    }, ctx, formVersion(form));
    return t("proposals.saved");
  });
}

export async function sendProposalAction(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, [], async (actor, _v, ctx, t) => {
    const r = await sendProposal(actor, field(form, "proposalId"), ctx, formVersion(form));
    return t(r.repeated ? "proposals.sent_already" : "proposals.sent_done");
  });
}

export async function refreshProposalAction(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, [], async (actor, _v, ctx, t) => {
    const r = await refreshProposal(actor, field(form, "proposalId"), ctx);
    return t(r.flags.length ? "proposals.refreshed_blocked" : "proposals.refreshed");
  });
}

export async function removeProposalLocation(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, [], async (actor, _v, ctx, t) => {
    await removeProposalItem(actor, field(form, "itemId"), ctx);
    return t("proposals.location_removed");
  });
}

export async function reviseProposalAction(_p: FormState, form: FormData): Promise<FormState> {
  let id = "";
  const state = await runAction(form, [], async (actor, _v, ctx) => { id = (await reviseProposal(actor, field(form, "proposalId"), ctx)).id; });
  if (state.ok && id) redirect(`/dashboard/proposals/${id}`);
  return state;
}

export async function withdrawProposalAction(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["reason"], async (actor, v, ctx, t) => {
    await withdrawProposal(actor, field(form, "proposalId"), { reason: v.reason }, ctx);
    return t("proposals.withdrawn_done");
  });
}

export async function answerProposal(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["reason"], async (actor, v, ctx, t) => {
    const decision = field(form, "decision");
    await respondProposal(actor, field(form, "proposalId"), { opportunity: field(form, "opportunity"), unit: field(form, "unit"), decision, reason: v.reason }, ctx);
    return t.dynamic(`proposals.answered.${decision}`);
  });
}

/** An Officer records the answer a recipient without an account gave outside the application (DEC-429). */
export async function recordAnswer(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["decision", "reason", "conveyedBy", "conveyedOn", "channel", "evidence"], async (actor, v, ctx, t) => {
    await recordProposalResponse(actor, field(form, "proposalId"), { opportunity: field(form, "opportunity"), unit: field(form, "unit"), ...v }, ctx);
    return t("proposals.recorded_done");
  });
}

export async function assessOpportunityAction(_p: FormState, form: FormData): Promise<FormState> {
  const names = DEMO_OPPORTUNITY_CRITERIA.map((c) => `${c.axis}.${c.key}`);
  return runAction(form, ["note", ...names], async (actor, v, ctx, t) => {
    const factors = DEMO_OPPORTUNITY_CRITERIA.filter((c) => v[`${c.axis}.${c.key}`].trim() !== "").map((c) => ({ axis: c.axis, criterion: c.key, value: Number(v[`${c.axis}.${c.key}`].replace(",", ".")), valueKind: field(form, `kind.${c.axis}.${c.key}`) || "estimated" }));
    const r = await assessOpportunity(actor, field(form, "opportunityId"), { factors, note: v.note || undefined }, ctx);
    return t("pipeline.assessed_done", { quadrant: t.dynamic(`portfolio.quadrant.${r.quadrant}`) });
  });
}

export async function addProposalOpp(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["opportunity"], async (actor, v, ctx, t) => {
    const r = await addProposalOpportunity(actor, field(form, "proposalId"), v.opportunity, ctx);
    return t("proposals.location_added", { count: r.added });
  });
}
