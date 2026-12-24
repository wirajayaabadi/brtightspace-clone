"use server";
import { redirect } from "next/navigation";
import { runMonitoringClock } from "@/modules/monitoring/index";
import { runTransactionClock } from "@/modules/pipeline/index";
import { field, formVersion, runAction } from "@/lib/actions";
import type { FormState } from "@/lib/form-state";
import { reportIssue, resolveIssue } from "@/modules/governance/index";
import {
  acknowledgeTariff, addToShortlist, createArea, createStation, createUnit, parseCellLines, publishTariff, recordEntitlement, recordOccupancy, removeFromShortlist,
  runExpiryCheck, setAvailability, updateStation, updateUnit, verifyUnit,
} from "@/modules/inventory/index";
import {
  archiveBrand, confirmBrief, recordBrief, createBrand, createFormat, createProspect, CRITERION_KEYS, decideStrategic, importPartners, mergePartners, proposeStrategic,
  requirementFromForm, revertMerge, revokeBrief, saveBriefDraft, setPartnerLifecycle, updateBrand, updateFormat,
} from "@/modules/partner/index";

/**
 * Server Actions of M2: commercial assets, data quality, partners, brands, briefs, shortlist.
 * Each one resolves the session again and calls a use case; the use case holds the authorisation
 * rule, so a hidden button is never the only protection.
 */

// ------------------------------------------------------------------ stations, areas, units

export async function addStation(_p: FormState, form: FormData): Promise<FormState> {
  let created = "";
  const state = await runAction(form, ["number", "name", "address", "city", "latitude", "longitude", "reason"], async (actor, v, ctx) => {
    created = (await createStation(actor, v, ctx)).stationId;
  });
  if (state.ok && created) redirect(`/dashboard/stations/${created}`);
  return state;
}

export async function editStation(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["name", "address", "latitude", "longitude", "networkStatus", "effectiveDate", "reason"], async (actor, v, ctx, t) => {
    const r = await updateStation(actor, field(form, "stationId"), v, ctx, formVersion(form));
    return r.changed.length ? t("assets.station_saved") : t("assets.nothing_changed");
  });
}

export async function addArea(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["label", "floor", "position", "cells"], async (actor, v, ctx, t) => {
    await createArea(actor, field(form, "stationId"), { label: v.label, floor: v.floor, position: v.position, cells: parseCellLines(v.cells) }, ctx);
    return t("assets.area_saved");
  });
}

export async function addUnit(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["spaceCode", "label", "description", "sizeM2", "electricityW", "heightM", "floor", "position", "rentPeriod"], async (actor, v, ctx, t) => {
    await createUnit(actor, field(form, "stationId"), { ...v, cellIds: form.getAll("cellIds").map(String) }, ctx);
    return t("assets.unit_saved");
  });
}

export async function editUnit(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["label", "description", "sizeM2", "electricityW", "heightM", "lengthM", "widthM", "floor", "position", "effectiveDate", "reason"], async (actor, v, ctx, t) => {
    // A unit whose size follows its cells sends no size field: the figure is not typed in.
    const input: Record<string, unknown> = { ...v };
    if (!form.has("sizeM2")) delete input.sizeM2;
    const r = await updateUnit(actor, field(form, "unitId"), input, ctx, formVersion(form));
    return r.state === "review" ? t("units.sent_to_review") : r.state === "updated" ? t("units.saved") : t("assets.nothing_changed");
  });
}

export async function setTariff(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["mode", "amount", "upperAmount", "period", "effectiveFrom", "note"], async (actor, v, ctx, t) => {
    const money = (x: string) => x.replace(/[.\s]/g, "");
    await publishTariff(actor, field(form, "unitId"), { ...v, amount: money(v.amount), upperAmount: money(v.upperAmount) }, ctx);
    return t("units.tariff_saved");
  });
}

export async function changeAvailability(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["availability", "availableFrom", "note"], async (actor, v, ctx, t) => {
    const r = await setAvailability(actor, field(form, "unitId"), v, ctx, formVersion(form));
    return t("units.availability_saved", { label: t.dynamic(`units.label.${r.publicLabel}`) });
  });
}

export async function noteOccupancy(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["state", "occupantLabel", "observedOn", "note"], async (actor, v, ctx, t) => {
    await recordOccupancy(actor, field(form, "unitId"), v, ctx);
    return t("units.occupancy_saved");
  });
}

export async function confirmUnit(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["note"], async (actor, v, ctx, t) => {
    await verifyUnit(actor, field(form, "unitId"), v, ctx);
    return t("units.verified_saved");
  });
}

export async function addEntitlement(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["beneficiaryId", "basis", "note", "startsOn", "endsOn"], async (actor, v, ctx, t) => {
    await recordEntitlement(actor, field(form, "stationId"), v, ctx);
    return t("assets.entitlement_saved");
  });
}

// ------------------------------------------------------------------ data quality

export async function reportDataIssue(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["note"], async (actor, v, ctx, t) => {
    await reportIssue(actor, { stationId: field(form, "stationId"), unitId: field(form, "unitId") || undefined, note: v.note }, ctx);
    return t("issues.reported");
  });
}

export async function decideIssue(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["resolution", "reason"], async (actor, v, ctx, t) => {
    const r = await resolveIssue(actor, field(form, "issueId"), { ...v, retireUnitIds: form.getAll("retireUnitIds").map(String) }, ctx, formVersion(form));
    return t.dynamic(`issues.closed_${r.state}`);
  });
}

/** Closes commitments whose period is over and opens a physical check where the space is still occupied (AST-04). */
export async function checkExpiries(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, [], async (actor, _v, ctx, t) => {
    const r = await runExpiryCheck(actor, ctx);
    // The same run settles what the commercial transactions leave to the clock: bidding deadlines, holds and contract dates (M5).
    const c = await runTransactionClock(ctx);
    // And the reminders of contracts that near their end (M6): once per threshold, whoever runs the check.
    const m = await runMonitoringClock();
    return `${t("quality.expiry_done", { contracts: r.contractsEnded, holds: r.holdsEnded, tasks: r.verificationTasks + c.verificationTasks })} ${t("quality.expiry_done_m5", { rounds: c.roundsClosed, reservations: c.holdsExpired, expired: c.contractsExpired, escalated: c.contractsEscalated })} ${t("quality.expiry_done_m6", { reminders: m.reminders })}`;
  });
}

// ------------------------------------------------------------------ partners

export async function addProspect(_p: FormState, form: FormData): Promise<FormState> {
  let created = "";
  const state = await runAction(form, ["name", "kind", "note", "confirmDistinct"], async (actor, v, ctx, t) => {
    const r = await createProspect(actor, v, ctx);
    if (r.created) { created = r.id; return null; }
    // Nothing was created: the look-alikes are named so the Officer can open them or confirm a different company.
    return t("partners.candidates_found", { count: r.candidates.length, names: r.candidates.map((c) => c.name).join("; ") });
  });
  if (state.ok && created) redirect(`/dashboard/partners/${created}`);
  // Not created is not a success: keep the typed values and show the notice as a warning.
  return state.ok && !created ? { ok: false, message: state.message, fieldErrors: {}, values: { name: field(form, "name"), kind: field(form, "kind"), note: field(form, "note") } } : state;
}

export async function importProspects(_p: FormState, form: FormData): Promise<FormState> {
  let batch = "";
  const state = await runAction(form, ["versionLabel", "csv"], async (actor, v, ctx) => {
    batch = (await importPartners(actor, { ...v, isSynthetic: field(form, "isSynthetic") === "true" }, ctx)).batchId;
  });
  if (state.ok && batch) redirect(`/dashboard/partners?impor=${batch}`);
  return state;
}

export async function changeLifecycle(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["lifecycle", "reason"], async (actor, v, ctx, t) => {
    await setPartnerLifecycle(actor, field(form, "partnerId"), v, ctx);
    return t("partners.lifecycle_saved");
  });
}

export async function mergePartner(_p: FormState, form: FormData): Promise<FormState> {
  const survivor = field(form, "survivorId");
  const state = await runAction(form, ["reason"], async (actor, v, ctx) => {
    await mergePartners(actor, { survivorId: survivor, mergedId: field(form, "mergedId"), reason: v.reason }, ctx);
  });
  if (state.ok) redirect(`/dashboard/partners/${survivor}`);
  return state;
}

export async function undoMerge(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["reason", "impactReviewed"], async (actor, v, ctx, t) => {
    await revertMerge(actor, field(form, "mergeId"), v, ctx);
    return t("partners.merge_reverted");
  });
}

// ------------------------------------------------------------------ brands, formats, strategic review

export async function addBrand(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["name", "category", "description"], async (actor, v, ctx, t) => {
    await createBrand(actor, field(form, "organizationId"), v, ctx);
    return t("brands.saved");
  });
}

export async function editBrand(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["name", "category", "description"], async (actor, v, ctx, t) => {
    await updateBrand(actor, field(form, "brandId"), v, ctx, formVersion(form));
    return t("brands.saved");
  });
}

export async function retireBrand(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["reason"], async (actor, v, ctx, t) => {
    await archiveBrand(actor, field(form, "brandId"), v, ctx);
    return t("brands.archived");
  });
}

export async function addFormat(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["name", "description"], async (actor, v, ctx, t) => {
    await createFormat(actor, field(form, "brandId"), v, ctx);
    return t("brands.format_saved");
  });
}

export async function editFormat(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["name", "description"], async (actor, v, ctx, t) => {
    await updateFormat(actor, field(form, "formatId"), { ...v, archive: field(form, "archive") === "true" }, ctx);
    return t("brands.format_saved");
  });
}

export async function proposeStrategicBrand(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["reason"], async (actor, v, ctx, t) => {
    await proposeStrategic(actor, field(form, "brandId"), v, ctx);
    return t("partners.strategic_proposed");
  });
}

export async function decideStrategicBrand(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["reason"], async (actor, v, ctx, t) => {
    const decision = field(form, "decision");
    await decideStrategic(actor, field(form, "reviewId"), { decision, reason: v.reason }, ctx, formVersion(form));
    return t.dynamic(`partners.strategic_${decision === "approve" ? "approved" : "rejected"}`);
  });
}

// ------------------------------------------------------------------ briefs

const BRIEF_FIELDS = ["title", "conveyedBy", "conveyedOn", "scopeNote", ...CRITERION_KEYS.flatMap((c) => [`${c}.operator`, `${c}.value`, `${c}.min`, `${c}.max`, `${c}.kind`])];

export async function saveBrief(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, BRIEF_FIELDS, async (actor, v, ctx, t) => {
    // An empty criterion is "not stated" and creates no requirement. A criterion the form did not show is not sent at all.
    const requirements = CRITERION_KEYS.filter((c) => form.has(`${c}.value`) || form.has(`${c}.min`))
      .map((c) => {
        const [min, max] = [v[`${c}.min`].trim(), v[`${c}.max`].trim()];
        // The form asks for a lowest and a highest figure. One of them alone is a floor or a ceiling, both are a range.
        const range = form.has(`${c}.min`) && !v[`${c}.operator`]
          ? (min && max ? { operator: "between", min, max } : min ? { operator: "min", value: min } : max ? { operator: "max", value: max } : {})
          : { operator: v[`${c}.operator`], value: v[`${c}.value`], min, max };
        return requirementFromForm(c, { ...range, kind: v[`${c}.kind`] });
      })
      .filter((r) => r !== null);
    await saveBriefDraft(actor, field(form, "formatId"), { title: v.title, conveyedBy: v.conveyedBy, conveyedOn: v.conveyedOn, scopeNote: v.scopeNote, requirements }, ctx);
    return t("briefs.draft_saved");
  });
}

export async function confirmBriefDraft(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, [], async (actor, _v, ctx, t) => {
    const r = await confirmBrief(actor, field(form, "briefId"), ctx, formVersion(form));
    return t("briefs.confirmed", { version: r.versionNo });
  });
}

/** An Officer puts a draft in force for a company without an account, with the source of what was conveyed (DEC-429). */
export async function recordBriefOnBehalf(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["conveyedBy", "conveyedOn", "evidence"], async (actor, v, ctx, t) => {
    const r = await recordBrief(actor, field(form, "briefId"), v, ctx, formVersion(form));
    return t("briefs.recorded_done", { version: r.versionNo });
  });
}

export async function withdrawBrief(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["reason"], async (actor, v, ctx, t) => {
    await revokeBrief(actor, field(form, "briefId"), v, ctx);
    return t("briefs.revoked");
  });
}

// ------------------------------------------------------------------ shortlist

export async function saveToShortlist(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, [], async (actor, _v, ctx, t) => {
    const r = await addToShortlist(actor, field(form, "unitId"), ctx);
    return t(r.added ? "shortlist.added" : "shortlist.already");
  });
}

export async function dropFromShortlist(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, [], async (actor, _v, ctx, t) => {
    await removeFromShortlist(actor, field(form, "unitId"), ctx);
    return t("shortlist.removed");
  });
}

export async function seenTariff(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, [], async (actor, _v, ctx) => {
    await acknowledgeTariff(actor, field(form, "unitId"), ctx);
  });
}
