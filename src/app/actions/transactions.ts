"use server";
import { redirect } from "next/navigation";
import { field, formVersion, runAction } from "@/lib/actions";
import type { FormState } from "@/lib/form-state";
import {
  acceptAward, activateContract, assessOffer, awardRound, cancelContract, cancelRound, completeFile, convertToNegotiation, createReservation, createRound, decideContract, decideOfferVersion,
  declineInvitation, DEMO_OFFER_CRITERIA, draftContract, endContract, endRoundWithoutAward, evaluateRound, FILE_MAX_BYTES, getOpportunity, inviteToRound, openAdditionalRound, openOffer, openRound,
  publishTemplate, receiveContent, recordOutletOpening, recordSignature, registerFile, releaseReservation, removeInvitation, renewContract, reviseContract, reviseOffer, secureAllocation,
  submitBid, submitContract, withdrawAward, withdrawBid, withdrawContractDocument, withdrawOffer,
} from "@/modules/pipeline/index";
import type { RequestContext, SessionActor } from "@/modules/platform/index";
import { AppError, isAppError } from "@/shared/errors";

/**
 * Server Actions of M5: commercial transactions. Each one resolves the session again and calls one
 * use case; the use case holds the authorisation rule, the locks and the transaction. A form sends
 * the version of the object it was rendered from, so a decision made on an older state is refused.
 */

/** Whole rupiah from a form field. Empty stays undefined; anything that is not a plain number fails validation in the use case. */
const amount = (text: string): number | undefined => {
  const digits = text.trim().replace(/[.\s]/g, "");
  return digits === "" ? undefined : /^\d+$/.test(digits) ? Number(digits) : Number.NaN;
};
const whole = (text: string): number | undefined => (text.trim() === "" ? undefined : /^\d+$/.test(text.trim()) ? Number(text.trim()) : Number.NaN);
/** The rent lines of a form: one field `rent.<unit id>` per unit. */
const rentNames = (form: FormData): string[] => [...form.keys()].filter((k) => k.startsWith("rent."));
const rentLines = (form: FormData): { unit: string; annualRent: number | undefined }[] => rentNames(form).map((k) => ({ unit: k.slice(5), annualRent: amount(field(form, k)) }));
/** A refusal of the rent lines (`units`) is shown at the first rent field of the form: the fields are named per unit. */
async function atRentFields<T>(form: FormData, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (e) {
    const first = rentNames(form)[0];
    if (isAppError(e) && e.fieldErrors.units && first) throw new AppError(e.code, { detail: e.message, fieldErrors: { ...e.fieldErrors, [first]: e.fieldErrors.units } });
    throw e;
  }
}
/** A date and time typed as Indonesian western time, which is how every time is shown in the workspace. */
const wib = (text: string): string | undefined => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(text.trim()) ? `${text.trim()}:00+07:00` : text.trim() || undefined);

/** Stores an uploaded file the way the API does: announce, content, confirm. Returns its id, or undefined when the form carries none. */
async function uploaded(actor: SessionActor, form: FormData, name: string, purpose: "contract_document" | "contract_signed", ctx: RequestContext): Promise<string | undefined> {
  const upload = form.get(name);
  if (!(upload instanceof File) || upload.size === 0) return undefined;
  if (upload.size > FILE_MAX_BYTES) throw new AppError("file_rejected", { detail: "size", fieldErrors: { [name]: "validation.file_size" } });
  try {
    const announced = await registerFile(actor, { name: upload.name.slice(0, 200), mediaType: upload.type || "application/octet-stream", size: upload.size, purpose }, ctx);
    await receiveContent(actor, announced.id, Buffer.from(await upload.arrayBuffer()), ctx);
    await completeFile(actor, announced.id, ctx);
    return announced.id;
  } catch (e) {
    // The refusal is shown next to the file control of this form, whatever the use case called the field.
    if (isAppError(e) && e.code === "file_rejected") throw new AppError("file_rejected", { detail: e.message, fieldErrors: { [name]: Object.values(e.fieldErrors)[0] ?? "validation.file_type" } });
    throw e;
  }
}

// ------------------------------------------------------------------ direct negotiation

const TERM_FIELDS = ["start", "end", "paymentSchedule", "deposit", "includedServices", "conditions", "validDays", "note"] as const;

/** A first offer, or a new version that answers the one in force (revision by the same side, counter-offer by the other). */
export async function submitOffer(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, [...TERM_FIELDS, ...rentNames(form)], async (actor, v, ctx, t) => {
    const terms = { units: rentLines(form), start: v.start, end: v.end, paymentSchedule: v.paymentSchedule, deposit: amount(v.deposit), includedServices: v.includedServices, conditions: v.conditions, validDays: whole(v.validDays), note: v.note };
    const offerId = field(form, "offerId");
    if (!offerId) {
      await atRentFields(form, () => openOffer(actor, field(form, "opportunityId"), terms, ctx));
      return t("offers.done.opened");
    }
    const made = await atRentFields(form, () => reviseOffer(actor, offerId, { ...terms, basedOn: field(form, "basedOn") }, ctx, formVersion(form)));
    return t.dynamic(`offers.done.${made.kind}`, { version: made.versionNo });
  });
}

export async function decideOffer(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["reason"], async (actor, v, ctx, t) => {
    const r = await decideOfferVersion(actor, field(form, "versionId"), { decision: field(form, "decision"), reason: v.reason }, ctx, formVersion(form));
    return t.dynamic(r.agreed ? "offers.done.agreed" : r.versionState === "rejected" ? "offers.done.rejected" : "offers.done.approved");
  });
}

export async function withdrawOfferAction(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["reason"], async (actor, v, ctx, t) => {
    await withdrawOffer(actor, field(form, "offerId"), { basedOn: field(form, "basedOn"), reason: v.reason }, ctx, formVersion(form));
    return t("offers.done.withdrawn");
  });
}

/** NFR's assessment of one version of an actual offer (OPT-03). The rent is not a criterion. */
export async function assessOfferAction(_p: FormState, form: FormData): Promise<FormState> {
  const names = DEMO_OFFER_CRITERIA.map((c) => `${c.axis}.${c.key}`);
  return runAction(form, ["note", ...names], async (actor, v, ctx, t) => {
    const factors = DEMO_OFFER_CRITERIA.filter((c) => v[`${c.axis}.${c.key}`].trim() !== "").map((c) => ({ axis: c.axis, criterion: c.key, value: Number(v[`${c.axis}.${c.key}`].replace(",", ".")), valueKind: "estimated" }));
    const r = await assessOffer(actor, field(form, "versionId"), { factors, note: v.note || undefined }, ctx);
    return t("pipeline.assessed_done", { quadrant: t.dynamic(`portfolio.quadrant.${r.quadrant}`) });
  });
}

// ------------------------------------------------------------------ reservation

export async function holdSpace(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, [], async (actor, _v, ctx, t) => {
    const r = await createReservation(actor, field(form, "opportunityId"), ctx);
    return t(r.replayed ? "reservation.done.exists" : "reservation.done.held", { hours: r.holdHours });
  });
}

export async function releaseHold(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["reason"], async (actor, v, ctx, t) => {
    await releaseReservation(actor, field(form, "reservationId"), { reason: v.reason }, ctx, formVersion(form));
    return t("reservation.done.released");
  });
}

// ------------------------------------------------------------------ invitation-based bidding

const ROUND_FIELDS = ["title", "paymentSchedule", "deposit", "includedServices", "conditions", "selectionCriteria", "minAnnualRent", "deadline", "bidValidDays"] as const;

/** Prepares a round on the object of an opportunity: its units on one station and its period. The round is a draft; nobody is invited yet. */
export async function prepareRound(_p: FormState, form: FormData): Promise<FormState> {
  let id = "";
  const state = await runAction(form, ROUND_FIELDS, async (actor, v, ctx) => {
    const view = await getOpportunity(actor, field(form, "opportunityId"), ctx);
    const units = view.units.filter((u) => u.state === "active");
    id = (await createRound(actor, {
      station: units[0]?.station.id, units: units.map((u) => u.unitId), start: view.summary.from, end: view.summary.to, title: v.title, paymentSchedule: v.paymentSchedule, deposit: amount(v.deposit),
      includedServices: v.includedServices, conditions: v.conditions, selectionCriteria: v.selectionCriteria, minAnnualRent: amount(v.minAnnualRent), deadline: wib(v.deadline), bidValidDays: whole(v.bidValidDays),
    }, ctx)).id;
  });
  if (state.ok && id) redirect(`/dashboard/bidding/${id}`);
  return state;
}

export async function inviteTenant(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, [], async (actor, _v, ctx, t) => {
    await inviteToRound(actor, field(form, "roundId"), { opportunity: field(form, "opportunity") }, ctx);
    return t("bidding.done.invited");
  });
}

export async function uninviteTenant(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, [], async (actor, _v, ctx, t) => {
    await removeInvitation(actor, field(form, "roundId"), field(form, "invitationId"), ctx);
    return t("bidding.done.uninvited");
  });
}

export async function openRoundAction(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, [], async (actor, _v, ctx, t) => {
    const r = await openRound(actor, field(form, "roundId"), ctx, formVersion(form));
    return t("bidding.done.opened", { count: r.participants });
  });
}

export async function sendBid(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["note", ...rentNames(form)], async (actor, v, ctx, t) => {
    const r = await atRentFields(form, () => submitBid(actor, field(form, "roundId"), { units: rentLines(form), note: v.note }, ctx));
    return t(r.replay ? "bidding.done.bid_same" : "bidding.done.bid", { version: r.versionNo });
  });
}

export async function takeBackBid(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["reason"], async (actor, v, ctx, t) => {
    await withdrawBid(actor, field(form, "roundId"), { reason: v.reason }, ctx);
    return t("bidding.done.bid_withdrawn");
  });
}

export async function declineRound(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["reason"], async (actor, v, ctx, t) => {
    await declineInvitation(actor, field(form, "roundId"), { reason: v.reason }, ctx);
    return t("bidding.done.declined");
  });
}

export async function evaluateRoundAction(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, [], async (actor, _v, ctx, t) => {
    const r = await evaluateRound(actor, field(form, "roundId"), ctx);
    return t.dynamic(`bidding.done.evaluated.${r.outcome}`, { count: r.validBids });
  });
}

export async function selectBid(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["reason"], async (actor, v, ctx, t) => {
    const r = await awardRound(actor, field(form, "roundId"), { version: field(form, "bid"), reason: v.reason }, ctx, formVersion(form));
    return t(r.recommended ? "bidding.done.selected" : "bidding.done.selected_other");
  });
}

export async function acceptSelection(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, [], async (actor, _v, ctx, t) => {
    await acceptAward(actor, field(form, "roundId"), ctx, field(form, "bid") || undefined);
    return t("bidding.done.accepted");
  });
}

export async function withdrawSelection(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["reason"], async (actor, v, ctx, t) => {
    const r = await withdrawAward(actor, field(form, "roundId"), { reason: v.reason }, ctx);
    return t.dynamic(`bidding.done.award_withdrawn.${r.side}`);
  });
}

/** A single valid bid is no competition: it becomes the first offer of a direct negotiation on the bidder's case. */
export async function convertRound(_p: FormState, form: FormData): Promise<FormState> {
  let opportunity = "";
  const state = await runAction(form, [], async (actor, _v, ctx) => { opportunity = (await convertToNegotiation(actor, field(form, "roundId"), ctx)).opportunityId; });
  if (state.ok && opportunity) redirect(`/dashboard/pipeline/${opportunity}#negosiasi`);
  return state;
}

export async function additionalRound(_p: FormState, form: FormData): Promise<FormState> {
  let id = "";
  const state = await runAction(form, ["deadline"], async (actor, v, ctx) => { id = (await openAdditionalRound(actor, field(form, "roundId"), { deadline: wib(v.deadline) }, ctx)).id; });
  if (state.ok && id) redirect(`/dashboard/bidding/${id}`);
  return state;
}

export async function closeWithoutAward(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["reason"], async (actor, v, ctx, t) => {
    await endRoundWithoutAward(actor, field(form, "roundId"), { reason: v.reason }, ctx);
    return t("bidding.done.no_award");
  });
}

export async function cancelRoundAction(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["reason"], async (actor, v, ctx, t) => {
    await cancelRound(actor, field(form, "roundId"), { reason: v.reason }, ctx, formVersion(form));
    return t("bidding.done.cancelled");
  });
}

// ------------------------------------------------------------------ contracts

export async function draftContractAction(_p: FormState, form: FormData): Promise<FormState> {
  let id = "";
  const state = await runAction(form, ["clauses"], async (actor, v, ctx) => { id = (await draftContract(actor, field(form, "opportunityId"), { clauses: v.clauses }, ctx)).id; });
  if (state.ok && id) redirect(`/dashboard/contracts/${id}`);
  return state;
}

/** A new document version before signature: other clauses on the template, or an uploaded PDF. Approvals do not carry over. */
export async function reviseContractAction(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["clauses", "note"], async (actor, v, ctx, t) => {
    const file = await uploaded(actor, form, "document", "contract_document", ctx);
    const r = await reviseContract(actor, field(form, "contractId"), { clauses: v.clauses, file, note: v.note }, ctx, formVersion(form));
    return t("contracts.done.revised", { version: r.versionNo });
  });
}

export async function submitContractAction(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, [], async (actor, _v, ctx, t) => {
    await submitContract(actor, field(form, "contractId"), ctx);
    return t("contracts.done.submitted");
  });
}

export async function decideContractAction(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["reason"], async (actor, v, ctx, t) => {
    const r = await decideContract(actor, field(form, "contractId"), { document: field(form, "document"), decision: field(form, "decision"), reason: v.reason }, ctx, formVersion(form));
    return t.dynamic(r.status === "approved" ? "contracts.done.approved_all" : field(form, "decision") === "return" ? "contracts.done.returned" : "contracts.done.approved", { missing: r.missing.map((s) => t.dynamic(`contracts.side.${s}`)).join(", ") });
  });
}

export async function cancelContractAction(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["reason"], async (actor, v, ctx, t) => {
    await cancelContract(actor, field(form, "contractId"), { reason: v.reason }, ctx);
    return t("contracts.done.cancelled");
  });
}

export async function withdrawDocumentAction(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["reason"], async (actor, v, ctx, t) => {
    await withdrawContractDocument(actor, field(form, "documentId"), { reason: v.reason }, ctx);
    return t("contracts.done.document_withdrawn");
  });
}

/** Records the signature: the signed copy, its date and the approved version it is a copy of. The allocation follows in the same transaction. */
export async function signContractAction(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["signedOn"], async (actor, v, ctx, t) => {
    const file = await uploaded(actor, form, "signedCopy", "contract_signed", ctx);
    if (!file) throw new AppError("invalid_input", { fieldErrors: { signedCopy: "validation.required" } });
    const r = await recordSignature(actor, field(form, "contractId"), { document: field(form, "document"), signedOn: v.signedOn, file }, ctx, formVersion(form));
    return t(r.allocation === "secured" ? "contracts.done.signed" : "contracts.done.signed_missing");
  });
}

export async function secureContractAction(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, [], async (actor, _v, ctx, t) => {
    await secureAllocation(actor, field(form, "contractId"), ctx);
    return t("contracts.done.secured");
  });
}

export async function activateContractAction(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, [], async (actor, _v, ctx, t) => {
    await activateContract(actor, field(form, "contractId"), ctx, formVersion(form));
    return t("contracts.done.activated");
  });
}

export async function recordOpeningAction(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["openedOn", "note"], async (actor, v, ctx, t) => {
    await recordOutletOpening(actor, field(form, "contractId"), { openedOn: v.openedOn, note: v.note }, ctx);
    return t("contracts.done.opening");
  });
}

export async function endContractAction(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["endsOn", "reason"], async (actor, v, ctx, t) => {
    const evidence = await uploaded(actor, form, "evidence", "contract_document", ctx);
    const r = await endContract(actor, field(form, "contractId"), { endsOn: v.endsOn, reason: v.reason, evidence }, ctx, formVersion(form));
    return t(r.verificationTasks > 0 ? "contracts.done.ended_check" : "contracts.done.ended");
  });
}

export async function renewContractAction(_p: FormState, form: FormData): Promise<FormState> {
  let id = "";
  const state = await runAction(form, ["end", "clauses", ...rentNames(form)], async (actor, v, ctx) => {
    id = (await atRentFields(form, () => renewContract(actor, field(form, "contractId"), { end: v.end, units: rentLines(form), clauses: v.clauses }, ctx, formVersion(form)))).id;
  });
  if (state.ok && id) redirect(`/dashboard/contracts/${id}`);
  return state;
}

export async function publishTemplateAction(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["key", "title", "body", "note"], async (actor, v, ctx, t) => {
    const r = await publishTemplate(actor, { key: v.key, title: v.title, body: v.body, note: v.note }, ctx);
    return t("contracts.done.template", { version: r.version });
  });
}
