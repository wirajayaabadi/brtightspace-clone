"use server";
import { redirect } from "next/navigation";
import { field, formVersion, runAction } from "@/lib/actions";
import type { FormState } from "@/lib/form-state";
import {
  activateEnrichment, addFeedback, declareOutlet, evaluateBriefs, isParameterKey, publishParameter, publishWeightSet, removeOutlet, runMatching, saveStation, unsaveStation,
} from "@/modules/intelligence/index";
import {
  addAssessmentScenario, addPlanItems, createAssessment, createPlan, publishRubric, removePlanItem, savePlanScenario, selectPlanItem, selectPlanScenario, updateAssessmentFactors, validateAssessment,
} from "@/modules/strategy/index";
import { AppError } from "@/shared/errors";

/**
 * Server Actions of M3: geospatial workspace, matching, analysis configuration, Portfolio
 * Optimization and expansion plans. Each one resolves the session again and calls a use case;
 * the use case holds the authorisation rule.
 */

const number = (text: string): number | undefined => (text.trim() === "" ? undefined : Number(text.trim().replace(/\s/g, "").replace(",", ".")));
/** Whole amounts typed with thousands separators, e.g. "70.000.000". */
const amount = (text: string): number | undefined => (text.trim() === "" ? undefined : Number(text.replace(/[.\s]/g, "").replace(",", ".")));

// ------------------------------------------------------------------ geographic shortlist and outlets

export async function keepStation(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["note"], async (actor, v, ctx, t) => {
    await saveStation(actor, field(form, "station"), { note: v.note }, ctx);
    return t("geo.saved_done");
  });
}

export async function dropStation(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, [], async (actor, _v, ctx, t) => {
    await unsaveStation(actor, field(form, "station"), ctx);
    return t("geo.unsaved_done");
  });
}

export async function addOutlet(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["name", "address", "latitude", "longitude"], async (actor, v, ctx, t) => {
    await declareOutlet(actor, field(form, "brandId"), { name: v.name, address: v.address, latitude: number(v.latitude), longitude: number(v.longitude) }, ctx);
    return t("outlets.added");
  });
}

export async function dropOutlet(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, [], async (actor, _v, ctx, t) => {
    await removeOutlet(actor, field(form, "outletId"), ctx);
    return t("outlets.removed");
  });
}

// ------------------------------------------------------------------ matching

export async function startMatching(_p: FormState, form: FormData): Promise<FormState> {
  let run = "";
  const state = await runAction(form, [], async (actor, _v, ctx) => {
    run = (await runMatching(actor, { brief: field(form, "briefId"), mode: "official" }, ctx)).runId;
  });
  if (state.ok && run) redirect(`/dashboard/matching/runs/${run}`);
  return state;
}

/** What-if: the brief's rules with some of them replaced for this run only. The brief is not changed. */
export async function startWhatIf(_p: FormState, form: FormData): Promise<FormState> {
  let run = "";
  const state = await runAction(form, ["maxAnnualRent", "minSize", "cities"], async (actor, v, ctx) => {
    const overrides: Record<string, unknown>[] = [];
    const rent = amount(v.maxAnnualRent), size = number(v.minSize);
    const cities = v.cities.split(",").map((x) => x.trim()).filter(Boolean);
    if (rent !== undefined) overrides.push({ criterion: "annual_rent", operator: "max", kind: "mandatory", value: { value: rent } });
    if (size !== undefined) overrides.push({ criterion: "size_m2", operator: "min", kind: "mandatory", value: { value: size } });
    if (cities.length > 0) overrides.push({ criterion: "city", operator: "one_of", kind: "mandatory", value: { values: cities } });
    if (overrides.length === 0) throw new AppError("invalid_input", { fieldErrors: { minSize: "validation.what_if_empty" } });
    run = (await runMatching(actor, { brief: field(form, "briefId"), mode: "what_if", overrides }, ctx)).runId;
  });
  if (state.ok && run) redirect(`/dashboard/matching/runs/${run}`);
  return state;
}

export async function sendFeedback(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["reason"], async (actor, v, ctx, t) => {
    await addFeedback(actor, field(form, "resultId"), { useful: field(form, "useful"), reason: v.reason }, ctx);
    return t("matching.feedback_saved");
  });
}

export async function evaluateNow(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, [], async (actor, _v, ctx, t) => {
    const r = await evaluateBriefs(actor, ctx);
    return t("analysis.evaluated", { briefs: r.briefs, evaluated: r.evaluated, unchanged: r.unchanged, candidates: r.newCandidates });
  });
}

// ------------------------------------------------------------------ analysis configuration

export async function publishWeights(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["space", "commercial", "location", "competition", "preference", "reason"], async (actor, v, ctx, t) => {
    const set = await publishWeightSet(actor, { category: field(form, "category"), weights: [v.space, v.commercial, v.location, v.competition, v.preference].map((x) => number(x) ?? Number.NaN), reason: v.reason, label: field(form, "label") }, ctx);
    return t("analysis.weights_published", { version: set.versionNo });
  });
}

export async function publishParam(_p: FormState, form: FormData): Promise<FormState> {
  const names = ["populationWeight", "demandHigh", "supplyHigh", "minGroup", "minPlaces", "minShare", "residentialPercentile", "transitMinPlaces", "spaceFullFitRatio", "spaceFloorRatio", "spaceFloorScore",
    "minConfidence", "analysisRadius", "archetypeRadius", "json", "reason"];
  return runAction(form, names, async (actor, v, ctx, t) => {
    const key = field(form, "key");
    if (!isParameterKey(key)) throw new AppError("invalid_input", { fieldErrors: { key: "validation.invalid" } });
    let params: unknown;
    if (key === "market") {
      const w = number(v.populationWeight) ?? Number.NaN;
      params = { demandWeights: { population: w, generators: Math.round((1 - w) * 1e9) / 1e9 }, demandHigh: number(v.demandHigh), supplyHigh: number(v.supplyHigh), minGroup: number(v.minGroup) };
    } else if (key === "archetype") params = { minPlaces: number(v.minPlaces), minShare: number(v.minShare), residentialPercentile: number(v.residentialPercentile), transitMinPlaces: number(v.transitMinPlaces) };
    else if (key === "matching_rubric") params = { spaceFullFitRatio: number(v.spaceFullFitRatio), spaceFloorRatio: number(v.spaceFloorRatio), spaceFloorScore: number(v.spaceFloorScore) };
    else if (key === "geo") params = { minConfidence: number(v.minConfidence), analysisRadius: number(v.analysisRadius), archetypeRadius: number(v.archetypeRadius) };
    else {
      try { params = JSON.parse(v.json); } catch { throw new AppError("invalid_input", { fieldErrors: { json: "validation.json" } }); }
    }
    const version = await publishParameter(actor, { key, params, reason: v.reason, label: field(form, "label") }, ctx);
    return t("analysis.parameter_published", { version: version.versionNo });
  });
}

/** Reads a pairwise matrix typed as rows of numbers; "1/2" is read as a fraction. */
function readMatrix(text: string): number[][] {
  return text.split("\n").map((line) => line.trim()).filter(Boolean).map((line) => line.split(/[\s;]+/).filter(Boolean).map((token) => {
    const [a, b] = token.replace(",", ".").split("/");
    return b === undefined ? Number(a) : Number(a) / Number(b);
  }));
}

export async function publishRubricVersion(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["matrixX", "matrixY", "threshold", "crLimit", "sensitivityChange", "reason"], async (actor, v, ctx, t) => {
    const r = await publishRubric(actor, { level: field(form, "level"), matrixX: readMatrix(v.matrixX), matrixY: readMatrix(v.matrixY), threshold: number(v.threshold), crLimit: number(v.crLimit),
      sensitivityChange: number(v.sensitivityChange), reason: v.reason, label: field(form, "label") === "approved" ? "approved" : "demo" }, ctx);
    return r.status === "held" ? t("analysis.rubric_held", { version: r.versionNo }) : t("analysis.rubric_published", { version: r.versionNo });
  });
}

export async function activateVersion(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, [], async (actor, _v, ctx, t) => {
    const v = await activateEnrichment(actor, field(form, "versionId"), ctx);
    return t("analysis.enrichment_activated", { label: v.label });
  });
}

// ------------------------------------------------------------------ Portfolio Optimization

/** Factor fields are named `x.<criterion>` / `y.<criterion>` with companions `.kind` and `.evidence`. */
function readFactors(form: FormData): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const [name, raw] of form.entries()) {
    const m = /^([xy])\.([a-z0-9_]+)$/.exec(name);
    if (!m || typeof raw !== "string") continue;
    const value = number(raw);
    out.push({ axis: m[1], criterion: m[2], value: value === undefined ? null : value, valueKind: field(form, `${name}.kind`) || undefined, evidence: field(form, `${name}.evidence`) });
  }
  return out;
}

/** Names of the factor fields in the form, so a rejected form comes back with what was typed. */
const factorNames = (form: FormData): string[] => [...new Set([...form.keys()].filter((k) => /^[xy]\.[a-z0-9_]+(\.kind|\.evidence)?$/.test(k)))];

export async function newAssessment(_p: FormState, form: FormData): Promise<FormState> {
  let id = "";
  const state = await runAction(form, ["brandId", "horizonMonths", "note", ...factorNames(form)], async (actor, v, ctx) => {
    id = (await createAssessment(actor, { target: field(form, "brandId"), level: "partner", factors: readFactors(form), horizonMonths: v.horizonMonths, note: v.note }, ctx)).id;
  });
  if (state.ok && id) redirect(`/dashboard/portfolio/${id}`);
  return state;
}

export async function saveFactors(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, factorNames(form), async (actor, _v, ctx, t) => {
    const r = await updateAssessmentFactors(actor, field(form, "assessmentId"), { factors: readFactors(form) }, ctx, formVersion(form));
    return t("portfolio.saved", { quadrant: t.dynamic(`portfolio.quadrant.${r.quadrant}`) });
  });
}

export async function confirmAssessment(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["reason"], async (actor, v, ctx, t) => {
    await validateAssessment(actor, field(form, "assessmentId"), { reason: v.reason }, ctx);
    return t("portfolio.validated");
  });
}

export async function newAssessmentScenario(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["name", "feeScenario", "outlets", "annualRentPerOutlet"], async (actor, v, ctx, t) => {
    await addAssessmentScenario(actor, field(form, "assessmentId"), { name: v.name, feeScenario: v.feeScenario, outlets: number(v.outlets), annualRentPerOutlet: amount(v.annualRentPerOutlet) }, ctx);
    return t("portfolio.scenario_saved");
  });
}

// ------------------------------------------------------------------ expansion plans

export async function newPlan(_p: FormState, form: FormData): Promise<FormState> {
  let id = "";
  const state = await runAction(form, ["name", "region", "brand", "periodFrom", "periodTo"], async (actor, v, ctx) => {
    id = (await createPlan(actor, { name: v.name, region: v.region, brand: v.brand || undefined, periodFrom: v.periodFrom, periodTo: v.periodTo }, ctx)).id;
  });
  if (state.ok && id) redirect(`/dashboard/plans/${id}`);
  return state;
}

export async function addToPlan(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["planId", "unit", "format"], async (actor, v, ctx, t) => {
    const results = form.getAll("resultId").map(String).filter(Boolean);
    const units = v.unit && v.format ? [{ unit: v.unit, format: v.format }] : undefined;
    if (!v.planId) throw new AppError("invalid_input", { fieldErrors: { planId: "validation.required" } });
    const r = await addPlanItems(actor, v.planId, { results: results.length ? results : undefined, units }, ctx);
    return r.added > 0 ? t("plans.items_added", { count: r.added }) : t("plans.items_present");
  });
}

export async function dropPlanItem(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, [], async (actor, _v, ctx, t) => {
    await removePlanItem(actor, field(form, "itemId"), ctx);
    return t("plans.item_removed");
  });
}

export async function choosePlanItem(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["reason"], async (actor, v, ctx, t) => {
    await selectPlanItem(actor, field(form, "itemId"), { selected: field(form, "selected") || "true", reason: v.reason }, ctx);
    return t("plans.item_selected");
  });
}

export async function keepPlanScenario(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["name", "maxAnnualRent", "cities"], async (actor, v, ctx, t) => {
    const cities = v.cities.split(",").map((x) => x.trim()).filter(Boolean);
    await savePlanScenario(actor, field(form, "planId"), { name: v.name, maxAnnualRent: v.maxAnnualRent.trim() === "" ? "" : amount(v.maxAnnualRent), cities: cities.length ? cities : undefined }, ctx);
    return t("plans.scenario_saved");
  });
}

export async function choosePlanScenario(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, [], async (actor, _v, ctx, t) => {
    await selectPlanScenario(actor, field(form, "planId"), field(form, "scenarioId"), ctx);
    return t("plans.scenario_selected");
  });
}
