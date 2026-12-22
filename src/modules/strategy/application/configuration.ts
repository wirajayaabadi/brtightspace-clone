/**
 * Demo configuration of the analysis: parameters, category weights, the partner rubric and the
 * synthetic enrichment. Every row written here is labelled 'demo' or synthetic and none is policy.
 * Idempotent: an existing version is never overwritten.
 */
import { db, type Db } from "../../../shared/db.ts";
import { ensureDemoParameters, ensureDemoWeightSets, ensureFixtureEnrichment } from "../../intelligence/index.ts";
import { ensureDemoRubric } from "./assessments.ts";

export async function ensureDemoConfiguration(q: Db = db): Promise<{ parameters: number; weightSets: number; rubrics: number; fixtureVersion: string | null }> {
  const parameters = await ensureDemoParameters(q);
  const weightSets = await ensureDemoWeightSets(q);
  const rubrics = await ensureDemoRubric(q);
  const fixtureVersion = await ensureFixtureEnrichment(q);
  return { parameters, weightSets, rubrics, fixtureVersion };
}
