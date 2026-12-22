"use server";
import { redirect } from "next/navigation";
import { field, formVersion, runAction } from "@/lib/actions";
import type { FormState } from "@/lib/form-state";
import { addActivity, assignOwner, completeActivity, decideUnit, promote, setNextAction, transitionOpportunity } from "@/modules/pipeline/index";

/**
 * Server Actions of M4: the commercial pipeline. Each one resolves the session again and calls a
 * use case; the use case holds the authorisation rule.
 */

const decimal = (text: string): number | undefined => (text.trim() === "" ? undefined : Number(text.trim().replace(/\s/g, "").replace(",", ".")));

// ------------------------------------------------------------------ opportunities

export async function promoteCandidates(_p: FormState, form: FormData): Promise<FormState> {
  let id = "";
  const state = await runAction(form, ["start", "end", "owner", "action", "actionDue"], async (actor, v, ctx) => {
    const units = form.getAll("units").map(String).filter(Boolean);
    id = (await promote(actor, { brief: field(form, "brief"), units, start: v.start, end: v.end, owner: v.owner || actor.accountId, action: v.action, actionDue: v.actionDue }, ctx)).id;
  });
  if (state.ok && id) redirect(`/dashboard/pipeline/${id}`);
  return state;
}

export async function decideOpportunityUnit(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["reason"], async (actor, v, ctx, t) => {
    const decision = field(form, "decision");
    await decideUnit(actor, field(form, "opportunityId"), field(form, "unitId"), { decision, reason: v.reason }, ctx);
    return t(decision === "confirm" ? "pipeline.unit_confirmed_done" : "pipeline.unit_declined_done");
  });
}

export async function changeOpportunityOwner(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["owner", "reason"], async (actor, v, ctx, t) => {
    await assignOwner(actor, field(form, "opportunityId"), { owner: v.owner, reason: v.reason }, ctx, formVersion(form));
    return t("pipeline.owner_saved");
  });
}

export async function saveNextAction(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["action", "due"], async (actor, v, ctx, t) => {
    await setNextAction(actor, field(form, "opportunityId"), { action: v.action, due: v.due }, ctx);
    return t("pipeline.next_saved");
  });
}

export async function newActivity(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["kind", "title", "detail", "dueOn", "assignee", "unit", "shared"], async (actor, v, ctx, t) => {
    await addActivity(actor, field(form, "opportunityId"), { kind: v.kind, title: v.title, detail: v.detail, dueOn: v.dueOn, assignee: v.assignee, unit: v.unit, shared: v.shared === "true" }, ctx);
    return t("pipeline.activity_saved");
  });
}

export async function finishActivity(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["outcome", "surveyResult", "access", "visibility", "utilities", "condition", "measuredSizeM2"], async (actor, v, ctx, t) => {
    await completeActivity(actor, field(form, "activityId"), {
      outcome: v.outcome, status: field(form, "status") || "done", surveyResult: v.surveyResult, access: v.access, visibility: v.visibility, utilities: v.utilities, condition: v.condition, measuredSizeM2: decimal(v.measuredSizeM2),
    }, ctx, formVersion(form));
    return t("pipeline.activity_closed");
  });
}

export async function moveOpportunity(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["reason", "reasonCode"], async (actor, v, ctx, t) => {
    const r = await transitionOpportunity(actor, field(form, "opportunityId"), { target: field(form, "target"), reason: v.reason, reasonCode: v.reasonCode }, ctx, formVersion(form));
    return t("pipeline.moved", { state: t.dynamic(`pipeline.state.${r.state}`) });
  });
}
