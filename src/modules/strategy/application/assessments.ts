/**
 * Portfolio Optimization (OPT-01, OPT-04 .. OPT-07, ADM-03): rubric versions and assessments.
 *
 * A rubric version holds, per axis, the criteria, the pairwise comparison matrix and the weights
 * and consistency ratio derived from it. A version is never edited: a change is a new version
 * with its reason, and an assessment keeps pointing at the version it was scored with. A matrix
 * whose consistency ratio reaches the limit is stored as 'held' and scores nothing.
 *
 * An assessment scores two axes that are never added together. It starts Preliminary and becomes
 * Validated only when every factor rests on reviewed, non-simulated evidence and a Manager other
 * than its author confirms it. A scenario is always a simulation and never moves the stage.
 *
 * M3 implements the Strategic Partner level. M4 adds the Commercial Opportunity level (OPT-02): the
 * target is an opportunity, the facts it was assessed on are kept as a snapshot (`context`), and an
 * assessment of that level is never rewritten, so every earlier version stays as it was. M5 adds
 * the Commercial Offer level (OPT-03): the target is one version of an actual offer, so an
 * assessment says which terms it was made on and a later version is assessed on its own.
 */
import { recordAudit } from "../../../shared/audit.ts";
import { db, type Db, transaction } from "../../../shared/db.ts";
import { AppError } from "../../../shared/errors.ts";
import { parse, uuid, z } from "../../../shared/validation.ts";
import { activeParameter, publishReason } from "../../intelligence/index.ts";
import { authorize, type RequestContext, type SessionActor } from "../../platform/index.ts";
import { ahp, type Axis, axisScore, type FactorValue, isConsistent, matrixProblem, type Quadrant, quadrantOf, sensitivity, type SensitivityRow, validationBlockers } from "../domain/ahp.ts";
import { type Candidate, type FeeScenario, scenarioTotals, yearsOf } from "../domain/portfolio.ts";

const who = (a: SessionActor) => ({ accountId: a.accountId, role: a.role });
type Raw = Record<string, unknown>;

export const LEVELS = ["partner", "opportunity", "offer"] as const;
export type Level = (typeof LEVELS)[number];
/** Levels whose target objects exist in this release. */
export const AVAILABLE_LEVELS: readonly Level[] = ["partner", "opportunity", "offer"];

export type RubricCriterion = { key: string; label: string; mandatory: boolean };
export type Rubric = {
  id: string; level: Level; versionNo: number; status: "held" | "active" | "retired"; label: "demo" | "approved"; reason: string; effectiveFrom: string;
  criteriaX: RubricCriterion[]; criteriaY: RubricCriterion[]; matrixX: number[][]; matrixY: number[][]; weightsX: number[]; weightsY: number[];
  crX: number | null; crY: number | null; crLimit: number; threshold: number; sensitivityChange: number; createdBy: string | null; createdAt: Date;
};

/** Criteria of the worked example (Paket 2 section 09, item 3). Demo definitions: a Manager approves the rubric before a pilot. */
export const DEMO_CRITERIA: Record<Level, { x: RubricCriterion[]; y: RubricCriterion[] }> = {
  partner: {
    x: [{ key: "net_contribution", label: "Kontribusi bersih periode awal", mandatory: true }, { key: "expansion_value", label: "Nilai ekspansi di luar periode awal", mandatory: false }, { key: "separate_savings", label: "Penghematan terpisah", mandatory: false }],
    y: [{ key: "readiness", label: "Kesiapan", mandatory: true }, { key: "operational_resilience", label: "Ketahanan operasional", mandatory: false }, { key: "strategic_fit", label: "Kesesuaian strategi", mandatory: false }],
  },
  // Commercial Opportunity (M4): value of this format, unit and period against how ready and how safe the partnership is.
  opportunity: {
    x: [{ key: "economic_contribution", label: "Kontribusi ekonomi Grup", mandatory: true }, { key: "strategic_value", label: "Nilai strategis", mandatory: false }, { key: "rental_condition", label: "Kondisi sewa bagi dealer", mandatory: false }],
    y: [{ key: "partnership_viability", label: "Kelayakan kemitraan", mandatory: true }, { key: "unit_readiness", label: "Kesiapan unit dan dealer", mandatory: false }, { key: "risk_control", label: "Risiko terkendali", mandatory: false }],
  },
  // Commercial Offer (M5): what these terms are worth to the Group and to the dealer against how sure and how ready the deal is.
  // The rent itself is not a criterion: a higher rent is the dealer's income and says nothing by itself about the Group's contribution.
  offer: {
    x: [{ key: "pertamina_contribution", label: "Kontribusi ekonomi Pertamina", mandatory: true }, { key: "strategic_value", label: "Nilai strategis", mandatory: false }, { key: "dealer_benefit", label: "Manfaat ekonomi dealer", mandatory: false }],
    y: [{ key: "partnership_viability", label: "Kelayakan kemitraan", mandatory: true }, { key: "operational_readiness", label: "Kesiapan operasional", mandatory: false }, { key: "terms_certainty", label: "Kepastian syarat dan pembayaran", mandatory: false }],
  },
};
/** The matrix of the worked example (Paket 2 section 10), used for both axes there. */
export const DEMO_MATRIX = [[1, 2, 4], [1 / 2, 1, 2], [1 / 4, 1 / 2, 1]];
export const DEMO_RUBRIC_NUMBERS = { crLimit: 0.1, threshold: 70, sensitivityChange: 0.1 };
const DEMO_REASON = "Rubrik contoh Paket 2 (matriks 4:2:1, ambang 70, CR < 0,10). Status usulan, bukan kebijakan resmi; berlaku sampai Manager menyetujui rubrik per tingkat.";

const toRubric = (r: Raw): Rubric => ({
  id: r.id as string, level: r.level as Level, versionNo: r.version_no as number, status: r.status as Rubric["status"], label: r.label as Rubric["label"], reason: r.reason as string, effectiveFrom: r.effective_day as string,
  criteriaX: r.criteria_x as RubricCriterion[], criteriaY: r.criteria_y as RubricCriterion[], matrixX: r.matrix_x as number[][], matrixY: r.matrix_y as number[][], weightsX: r.weights_x as number[], weightsY: r.weights_y as number[],
  crX: (r.cr_x as number) ?? null, crY: (r.cr_y as number) ?? null, crLimit: r.cr_limit as number, threshold: r.threshold as number, sensitivityChange: r.sensitivity_change as number,
  createdBy: (r.created_by_name as string) ?? null, createdAt: r.created_at as Date,
});
const RUBRIC_SELECT = "SELECT r.*, to_char(r.effective_from, 'YYYY-MM-DD') AS effective_day, a.name AS created_by_name FROM rubric r LEFT JOIN account a ON a.id = r.created_by";

async function insertRubric(q: Db, v: { level: Level; criteriaX: RubricCriterion[]; criteriaY: RubricCriterion[]; matrixX: number[][]; matrixY: number[][]; crLimit: number; threshold: number; sensitivityChange: number; reason: string; label: "demo" | "approved"; createdBy: string | null }): Promise<{ id: string; status: "held" | "active"; versionNo: number }> {
  const x = ahp(v.matrixX), y = ahp(v.matrixY);
  const status = isConsistent(x.consistencyRatio, v.crLimit) && isConsistent(y.consistencyRatio, v.crLimit) ? "active" : "held";
  const [last] = await q.query<{ version_no: number }>("SELECT version_no FROM rubric WHERE level = $1 ORDER BY version_no DESC LIMIT 1 FOR UPDATE", [v.level]);
  const versionNo = (last?.version_no ?? 0) + 1;
  // An inconsistent matrix replaces nothing: the version in force stays in force.
  if (status === "active") await q.query("UPDATE rubric SET status = 'retired' WHERE level = $1 AND status = 'active'", [v.level]);
  const [row] = await q.query<{ id: string }>(
    `INSERT INTO rubric (level, version_no, criteria_x, criteria_y, matrix_x, matrix_y, weights_x, weights_y, cr_x, cr_y, cr_limit, threshold, sensitivity_change, status, label, reason, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17) RETURNING id`,
    [v.level, versionNo, JSON.stringify(v.criteriaX), JSON.stringify(v.criteriaY), JSON.stringify(v.matrixX), JSON.stringify(v.matrixY), JSON.stringify(x.weights), JSON.stringify(y.weights),
      x.consistencyRatio, y.consistencyRatio, v.crLimit, v.threshold, v.sensitivityChange, status, v.label, v.reason, v.createdBy]);
  return { id: row.id, status, versionNo };
}

/** Writes the demo rubric of every available level that has no rubric yet. */
export async function ensureDemoRubric(q: Db = db): Promise<number> {
  let written = 0;
  for (const level of AVAILABLE_LEVELS) {
    const [existing] = await q.query("SELECT 1 FROM rubric WHERE level = $1 LIMIT 1", [level]);
    if (existing) continue;
    await insertRubric(q, { level, criteriaX: DEMO_CRITERIA[level].x, criteriaY: DEMO_CRITERIA[level].y, matrixX: DEMO_MATRIX, matrixY: DEMO_MATRIX, ...DEMO_RUBRIC_NUMBERS, reason: DEMO_REASON, label: "demo", createdBy: null });
    written += 1;
  }
  return written;
}

export async function listRubrics(actor: SessionActor, ctx: RequestContext = {}): Promise<{ rubrics: Rubric[]; canPublish: boolean }> {
  await authorize(db, actor, "parameter.read", {}, ctx, { type: "rubric" });
  return { rubrics: (await db.query<Raw>(`${RUBRIC_SELECT} ORDER BY r.level, r.version_no DESC`)).map(toRubric), canPublish: actor.role === "manager" };
}

const criterion = z.object({ key: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/, "validation.invalid"), label: z.string().trim().min(2, "validation.required").max(120, "validation.too_long"), mandatory: z.boolean().default(false) });
const rubricSchema = z.object({
  level: z.enum(LEVELS, { error: "validation.invalid" }),
  matrixX: z.unknown(), matrixY: z.unknown(),
  criteriaX: z.array(criterion).min(2).max(10).optional(), criteriaY: z.array(criterion).min(2).max(10).optional(),
  crLimit: z.coerce.number().gt(0, "validation.invalid").max(1, "validation.invalid").optional(),
  threshold: z.coerce.number().min(0, "validation.threshold").max(100, "validation.threshold").optional(),
  sensitivityChange: z.coerce.number().gt(0, "validation.invalid").lt(1, "validation.invalid").optional(),
  reason: publishReason, label: z.enum(["demo", "approved"]).optional(),
});

/**
 * Publishes a rubric version (OPT-05, ADM-03). Weights and consistency ratios are computed here,
 * never typed in. Consistent matrices: the version becomes active and the previous one is retired.
 * An inconsistent matrix: the version is stored as 'held' for review and the active one stays.
 */
export async function publishRubric(actor: SessionActor, input: unknown, ctx: RequestContext = {}): Promise<Rubric> {
  await authorize(db, actor, "rubric.publish", {}, ctx, { type: "rubric" });
  const v = parse(rubricSchema, input);
  if (!AVAILABLE_LEVELS.includes(v.level)) throw new AppError("level_unavailable", { detail: v.level });
  const fieldErrors: Record<string, string> = {};
  const px = matrixProblem(v.matrixX), py = matrixProblem(v.matrixY);
  if (px) fieldErrors.matrixX = px;
  if (py) fieldErrors.matrixY = py;
  if (Object.keys(fieldErrors).length > 0) throw new AppError("matrix_invalid", { fieldErrors });
  const matrixX = v.matrixX as number[][], matrixY = v.matrixY as number[][];
  return transaction(async (tx) => {
    const [current] = await tx.query<Raw>(`${RUBRIC_SELECT} WHERE r.level = $1 AND r.status = 'active'`, [v.level]);
    const base = current ? toRubric(current) : null;
    const criteriaX = v.criteriaX ?? base?.criteriaX ?? DEMO_CRITERIA[v.level].x, criteriaY = v.criteriaY ?? base?.criteriaY ?? DEMO_CRITERIA[v.level].y;
    if (criteriaX.length !== matrixX.length) throw new AppError("matrix_invalid", { fieldErrors: { matrixX: "validation.matrix_criteria" } });
    if (criteriaY.length !== matrixY.length) throw new AppError("matrix_invalid", { fieldErrors: { matrixY: "validation.matrix_criteria" } });
    if (new Set(criteriaX.map((c) => c.key)).size !== criteriaX.length || new Set(criteriaY.map((c) => c.key)).size !== criteriaY.length) throw new AppError("matrix_invalid", { fieldErrors: { criteriaX: "validation.duplicate" } });
    const created = await insertRubric(tx, { level: v.level, criteriaX, criteriaY, matrixX, matrixY, crLimit: v.crLimit ?? base?.crLimit ?? DEMO_RUBRIC_NUMBERS.crLimit, threshold: v.threshold ?? base?.threshold ?? DEMO_RUBRIC_NUMBERS.threshold,
      sensitivityChange: v.sensitivityChange ?? base?.sensitivityChange ?? DEMO_RUBRIC_NUMBERS.sensitivityChange, reason: v.reason, label: v.label ?? "demo", createdBy: actor.accountId });
    await recordAudit(tx, { action: created.status === "held" ? "rubric.hold" : "rubric.publish", objectType: "rubric", objectId: created.id, actor: who(actor), outcome: "success", reason: v.reason, requestId: ctx.requestId,
      metadata: { level: v.level, version: created.versionNo, status: created.status } });
    const [row] = await tx.query<Raw>(`${RUBRIC_SELECT} WHERE r.id = $1`, [created.id]);
    return toRubric(row);
  });
}

// ------------------------------------------------------------------ assessments

export type FactorView = { axis: Axis; criterion: string; label: string; mandatory: boolean; weight: number; value: number | null; valueKind: "reported" | "derived" | "estimated" | "simulated"; evidence: string | null; evidenceReviewed: boolean; contribution: number | null };
export type ScenarioView = { id: string; name: string; assumptions: Record<string, unknown>; output: Record<string, unknown>; createdAt: Date };
export type AssessmentView = {
  id: string; level: Level; stage: "preliminary" | "validated"; horizonMonths: number; note: string | null; version: number;
  target: { brandId: string; brandName: string; category: string; organizationId: string; organizationName: string; prospect: boolean; opportunityId: string | null };
  /** Commercial Opportunity level: the facts of the opportunity as they stood when it was assessed. Null at the partner level. */
  context: Record<string, unknown> | null;
  rubric: { id: string; versionNo: number; label: "demo" | "approved"; status: string; threshold: number; crX: number | null; crY: number | null; sensitivityChange: number };
  x: { score: number | null; low: number; high: number }; y: { score: number | null; low: number; high: number };
  quadrant: Quadrant; reasons: string[]; sensitivity: SensitivityRow[]; shifts: number;
  factors: FactorView[]; scenarios: ScenarioView[];
  /** Why the assessment may not be called Validated yet. Empty: the evidence gate is passed and a Manager other than the author may confirm. */
  blockers: string[];
  createdBy: { id: string; name: string | null }; createdAt: Date; validatedBy: string | null; validatedAt: Date | null;
  can: { edit: boolean; validate: boolean };
};

const factorInput = z.array(z.object({
  axis: z.enum(["x", "y"], { error: "validation.invalid" }), criterion: z.string().min(1).max(40),
  value: z.union([z.number(), z.null(), z.literal("")]).optional().transform((v) => (v === "" || v === undefined ? null : v)),
  valueKind: z.enum(["reported", "derived", "estimated", "simulated"]).optional(),
  evidence: z.string().trim().max(1000, "validation.too_long").nullish().transform((v) => (v ? v : null)),
})).max(20, "validation.invalid");
const assessmentSchema = z.object({
  target: uuid, level: z.enum(LEVELS, { error: "validation.invalid" }), rubric: uuid.optional(), factors: factorInput,
  horizonMonths: z.coerce.number({ error: "validation.number" }).int("validation.number").min(1, "validation.horizon").max(240, "validation.horizon"),
  note: z.string().trim().max(1000, "validation.too_long").optional().transform((v) => (v ? v : null)),
});

type Stored = { axis: Axis; criterion: string; position: number; value: number | null; valueKind: FactorView["valueKind"]; evidence: string | null; reviewed: boolean };

function compute(rubric: Rubric, factors: Stored[]) {
  const pick = (axis: Axis, criteria: RubricCriterion[]): FactorValue[] => criteria.map((c) => ({ value: factors.find((f) => f.axis === axis && f.criterion === c.key)?.value ?? null, mandatory: c.mandatory }));
  const fx = pick("x", rubric.criteriaX), fy = pick("y", rubric.criteriaY);
  const x = axisScore(rubric.weightsX, fx), y = axisScore(rubric.weightsY, fy);
  const q = quadrantOf(x, y, rubric.threshold);
  const s = sensitivity({ weightsX: rubric.weightsX, weightsY: rubric.weightsY, factorsX: fx, factorsY: fy, threshold: rubric.threshold, relativeChange: rubric.sensitivityChange });
  return { x, y, quadrant: q.quadrant, reasons: q.reasons, sensitivity: s.rows };
}

function readFactors(rubric: Rubric, input: z.infer<typeof factorInput>): Stored[] {
  const fieldErrors: Record<string, string> = {};
  const out: Stored[] = [];
  for (const axis of ["x", "y"] as const) {
    const criteria = axis === "x" ? rubric.criteriaX : rubric.criteriaY;
    criteria.forEach((c, position) => {
      const given = input.filter((f) => f.axis === axis && f.criterion === c.key);
      if (given.length > 1) fieldErrors[`${axis}.${c.key}`] = "validation.duplicate";
      const f = given[0];
      if (f && f.value !== null && !(f.value >= 0 && f.value <= 100)) fieldErrors[`${axis}.${c.key}`] = "validation.factor_value";
      // A value without a stated kind is an estimate: it can describe, it cannot validate.
      out.push({ axis, criterion: c.key, position, value: f?.value ?? null, valueKind: f?.valueKind ?? "estimated", evidence: f?.evidence ?? null, reviewed: false });
    });
  }
  for (const f of input) if (!(f.axis === "x" ? rubric.criteriaX : rubric.criteriaY).some((c) => c.key === f.criterion)) fieldErrors[`${f.axis}.${f.criterion}`] = "validation.criterion";
  if (Object.keys(fieldErrors).length > 0) throw new AppError("invalid_input", { fieldErrors });
  return out;
}

async function writeFactors(tx: Db, assessmentId: string, factors: Stored[]): Promise<void> {
  await tx.query("DELETE FROM assessment_factor WHERE assessment_id = $1", [assessmentId]);
  for (const f of factors) {
    await tx.query("INSERT INTO assessment_factor (assessment_id, axis, criterion, position, value, value_kind, evidence_note, evidence_reviewed) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
      [assessmentId, f.axis, f.criterion, f.position, f.value, f.valueKind, f.evidence, f.reviewed]);
  }
}

/**
 * What an assessment of the Commercial Opportunity or Commercial Offer level is about, resolved by
 * the pipeline module: an opportunity, or one version of an offer.
 */
export type OpportunityTarget = {
  /** The opportunity (level `opportunity`) or the offer version (level `offer`). */
  id: string; organizationId: string;
  /** Snapshot of what was assessed: brand, format, units, period, rent and the simulated contribution. Kept with the assessment. */
  context: Record<string, unknown>;
  /** Runs in the same transaction after the assessment is stored. */
  onCreated?: (tx: Db, assessmentId: string, quadrant: Quadrant) => Promise<void>;
};

/**
 * Creates a Preliminary assessment (OPT-01, OPT-02). At the Strategic Partner level the target is a
 * brand, which may belong to a prospect nobody has signed in for. At the Commercial Opportunity
 * level the target is an opportunity handed in by the pipeline module with its snapshot. The
 * Matching Score is not an input at either level.
 */
export async function createAssessment(actor: SessionActor, input: unknown, ctx: RequestContext = {}, opportunity?: OpportunityTarget): Promise<{ id: string; stage: "preliminary"; quadrant: Quadrant }> {
  await authorize(db, actor, "assessment.create", {}, ctx, { type: "assessment" });
  const v = parse(assessmentSchema, input);
  if (!AVAILABLE_LEVELS.includes(v.level)) throw new AppError("level_unavailable", { detail: v.level });
  // An opportunity is assessed through the pipeline, which knows its units, period and parties.
  if ((v.level !== "partner") !== (opportunity !== undefined) || (opportunity && opportunity.id !== v.target)) throw new AppError("invalid_input", { fieldErrors: { target: "validation.target" } });
  return transaction(async (tx) => {
    const [brand] = opportunity ? [{ id: null, organization_id: opportunity.organizationId }] : await tx.query<{ id: string | null; organization_id: string }>("SELECT id, organization_id FROM brand WHERE id = $1 AND status = 'active'", [v.target]);
    if (!brand) throw new AppError("invalid_input", { fieldErrors: { target: "validation.target" } });
    const [r] = await tx.query<Raw>(`${RUBRIC_SELECT} WHERE ${v.rubric ? "r.id = $1" : "r.level = $1 AND r.status = 'active'"}`, [v.rubric ?? v.level]);
    if (!r) throw new AppError(v.rubric ? "invalid_input" : "not_configured", v.rubric ? { fieldErrors: { rubric: "validation.invalid" } } : { detail: "rubric" });
    const rubric = toRubric(r);
    if (rubric.level !== v.level) throw new AppError("invalid_input", { fieldErrors: { rubric: "validation.invalid" } });
    if (rubric.status !== "active") throw new AppError("rubric_held", { detail: rubric.status });
    const factors = readFactors(rubric, v.factors);
    const c = compute(rubric, factors);
    const [row] = await tx.query<{ id: string }>(
      `INSERT INTO assessment (level, rubric_id, brand_id, opportunity_ref, offer_ref, context, organization_id, horizon_months, x_score, y_score, x_low, x_high, y_low, y_high, quadrant, reasons, sensitivity, note, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19) RETURNING id`,
      [v.level, rubric.id, brand.id, v.level === "opportunity" ? opportunity!.id : null, v.level === "offer" ? opportunity!.id : null, opportunity ? JSON.stringify({ ...opportunity.context, rubricVersion: rubric.versionNo }) : null, brand.organization_id, v.horizonMonths, c.x.score, c.y.score, c.x.low, c.x.high, c.y.low, c.y.high, c.quadrant,
        JSON.stringify(c.reasons), JSON.stringify(c.sensitivity), v.note, actor.accountId]);
    await writeFactors(tx, row.id, factors);
    await recordAudit(tx, { action: "assessment.create", objectType: "assessment", objectId: row.id, actor: who(actor), organizationId: brand.organization_id, outcome: "success", requestId: ctx.requestId,
      metadata: { level: v.level, brandId: brand.id, opportunityId: v.level === "opportunity" ? opportunity!.id : null, offerVersionId: v.level === "offer" ? opportunity!.id : null, rubricVersion: rubric.versionNo, quadrant: c.quadrant } });
    if (opportunity?.onCreated) await opportunity.onCreated(tx, row.id, c.quadrant);
    return { id: row.id, stage: "preliminary", quadrant: c.quadrant };
  });
}

async function load(q: Db, id: string, lock = false): Promise<{ a: Raw; rubric: Rubric; factors: Stored[] }> {
  const [a] = await q.query<Raw>(
    `SELECT s.*, b.id AS target_brand_id, b.name AS brand_name, b.category, o.name AS organization_name, o.lifecycle, c.name AS created_by_name, v.name AS validated_by_name
     FROM assessment s LEFT JOIN offer_version ov ON ov.id = s.offer_ref LEFT JOIN offer ofr ON ofr.id = ov.offer_id LEFT JOIN opportunity op ON op.id = coalesce(s.opportunity_ref, ofr.opportunity_id)
     JOIN brand b ON b.id = coalesce(s.brand_id, op.brand_id) JOIN organization o ON o.id = s.organization_id
     LEFT JOIN account c ON c.id = s.created_by LEFT JOIN account v ON v.id = s.validated_by
     WHERE s.id = $1 ${lock ? "FOR UPDATE OF s" : ""}`, [id]);
  if (!a) throw new AppError("not_found");
  const [r] = await q.query<Raw>(`${RUBRIC_SELECT} WHERE r.id = $1`, [a.rubric_id]);
  const factors = (await q.query<Raw>("SELECT * FROM assessment_factor WHERE assessment_id = $1 ORDER BY axis, position", [id]))
    .map((f) => ({ axis: f.axis as Axis, criterion: f.criterion as string, position: f.position as number, value: (f.value as number) ?? null, valueKind: f.value_kind as Stored["valueKind"], evidence: (f.evidence_note as string) ?? null, reviewed: f.evidence_reviewed as boolean }));
  return { a, rubric: toRubric(r), factors };
}

/** Evidence gate: a value must exist, must not come from a scenario or an estimate, and must name its evidence. */
const blockersOf = (factors: Stored[]): string[] => validationBlockers(factors.map((f) => ({ value: f.value, valueKind: f.valueKind, evidenceReviewed: f.reviewed || !!f.evidence })));

function toView(actor: SessionActor, a: Raw, rubric: Rubric, factors: Stored[], scenarios: Raw[]): AssessmentView {
  const view = (axis: Axis, criteria: RubricCriterion[], weights: number[]): FactorView[] => criteria.map((c, i) => {
    const f = factors.find((x) => x.axis === axis && x.criterion === c.key);
    const value = f?.value ?? null;
    return { axis, criterion: c.key, label: c.label, mandatory: c.mandatory, weight: weights[i], value, valueKind: f?.valueKind ?? "estimated", evidence: f?.evidence ?? null, evidenceReviewed: f?.reviewed ?? false, contribution: value === null ? null : weights[i] * value };
  });
  const sens = (a.sensitivity as SensitivityRow[]) ?? [];
  const nfr = actor.role === "officer" || actor.role === "manager";
  const blockers = blockersOf(factors);
  return {
    id: a.id as string, level: a.level as Level, stage: a.stage as AssessmentView["stage"], horizonMonths: a.horizon_months as number, note: (a.note as string) ?? null, version: a.row_version as number,
    target: { brandId: a.target_brand_id as string, brandName: a.brand_name as string, category: a.category as string, organizationId: a.organization_id as string, organizationName: a.organization_name as string, prospect: a.lifecycle === "prospect",
      opportunityId: (a.opportunity_ref as string) ?? null },
    context: (a.context as Record<string, unknown>) ?? null,
    rubric: { id: rubric.id, versionNo: rubric.versionNo, label: rubric.label, status: rubric.status, threshold: rubric.threshold, crX: rubric.crX, crY: rubric.crY, sensitivityChange: rubric.sensitivityChange },
    x: { score: (a.x_score as number) ?? null, low: a.x_low as number, high: a.x_high as number }, y: { score: (a.y_score as number) ?? null, low: a.y_low as number, high: a.y_high as number },
    quadrant: a.quadrant as Quadrant, reasons: (a.reasons as string[]) ?? [], sensitivity: sens, shifts: sens.filter((r) => r.shifted).length,
    factors: [...view("x", rubric.criteriaX, rubric.weightsX), ...view("y", rubric.criteriaY, rubric.weightsY)],
    scenarios: scenarios.map((s) => ({ id: s.id as string, name: s.name as string, assumptions: s.assumptions as Record<string, unknown>, output: s.output as Record<string, unknown>, createdAt: s.created_at as Date })),
    blockers, createdBy: { id: a.created_by as string, name: (a.created_by_name as string) ?? null }, createdAt: a.created_at as Date, validatedBy: (a.validated_by_name as string) ?? null, validatedAt: (a.validated_at as Date) ?? null,
    can: { edit: nfr, validate: actor.role === "manager" && a.created_by !== actor.accountId && a.stage === "preliminary" && blockers.length === 0 },
  };
}

export async function getAssessment(actor: SessionActor, assessmentId: unknown, ctx: RequestContext = {}): Promise<AssessmentView> {
  await authorize(db, actor, "assessment.read", {}, ctx, { type: "assessment" });
  const id = parse(uuid, assessmentId);
  const { a, rubric, factors } = await load(db, id);
  return toView(actor, a, rubric, factors, await db.query<Raw>("SELECT * FROM assessment_scenario WHERE assessment_id = $1 ORDER BY created_at, id", [id]));
}

export type AssessmentRow = { id: string; brandId: string; brandName: string; organizationName: string; category: string; stage: string; quadrant: Quadrant; x: number | null; y: number | null; rubricVersion: number; rubricLabel: string; shifts: number; createdAt: Date };

/** Assessments for the quadrant view, newest first. With `latestPerBrand`, one point per brand. */
export async function listAssessments(actor: SessionActor, options: { brandId?: string; latestPerBrand?: boolean } = {}, ctx: RequestContext = {}): Promise<AssessmentRow[]> {
  await authorize(db, actor, "assessment.read", {}, ctx, { type: "assessment" });
  const rows = await db.query<Raw>(
    `SELECT ${options.latestPerBrand ? "DISTINCT ON (s.brand_id)" : ""} s.id, s.brand_id, b.name AS brand_name, o.name AS organization_name, b.category, s.stage, s.quadrant, s.x_score, s.y_score, s.sensitivity, s.created_at,
            r.version_no, r.label
     FROM assessment s JOIN brand b ON b.id = s.brand_id JOIN organization o ON o.id = s.organization_id JOIN rubric r ON r.id = s.rubric_id
     WHERE s.level = 'partner' AND ($1::uuid IS NULL OR s.brand_id = $1) ORDER BY ${options.latestPerBrand ? "s.brand_id, " : ""}s.created_at DESC LIMIT 200`, [options.brandId ?? null]);
  return rows.map((r) => ({ id: r.id as string, brandId: r.brand_id as string, brandName: r.brand_name as string, organizationName: r.organization_name as string, category: r.category as string, stage: r.stage as string,
    quadrant: r.quadrant as Quadrant, x: (r.x_score as number) ?? null, y: (r.y_score as number) ?? null, rubricVersion: r.version_no as number, rubricLabel: r.label as string,
    shifts: ((r.sensitivity as SensitivityRow[]) ?? []).filter((s) => s.shifted).length, createdAt: r.created_at as Date }));
}

export type OpportunityAssessmentRow = AssessmentRow & { opportunityId: string; context: Record<string, unknown>; createdByName: string | null; note: string | null };

/**
 * Every assessment made of one opportunity, newest first (OPT-02). Nothing is overwritten: an
 * earlier assessment keeps its rubric version, its scores and the facts it was made on.
 */
export async function listOpportunityAssessments(actor: SessionActor, opportunityId: unknown, ctx: RequestContext = {}): Promise<OpportunityAssessmentRow[]> {
  return opportunityRows(actor, parse(uuid, opportunityId), ctx);
}

/** The newest assessment of every assessed opportunity, for the portfolio overview (OPT-02). */
export async function listLatestOpportunityAssessments(actor: SessionActor, ctx: RequestContext = {}): Promise<OpportunityAssessmentRow[]> {
  return opportunityRows(actor, null, ctx);
}

async function opportunityRows(actor: SessionActor, opportunityId: string | null, ctx: RequestContext): Promise<OpportunityAssessmentRow[]> {
  await authorize(db, actor, "assessment.read", {}, ctx, { type: "assessment" });
  const rows = await db.query<Raw>(
    `SELECT s.id, s.opportunity_ref, s.context, s.note, b.id AS brand_id, b.name AS brand_name, o.name AS organization_name, b.category, s.stage, s.quadrant, s.x_score, s.y_score, s.sensitivity, s.created_at, r.version_no, r.label, a.name AS created_by_name
     FROM assessment s JOIN opportunity op ON op.id = s.opportunity_ref JOIN brand b ON b.id = op.brand_id JOIN organization o ON o.id = s.organization_id JOIN rubric r ON r.id = s.rubric_id LEFT JOIN account a ON a.id = s.created_by
     WHERE s.level = 'opportunity' AND ${opportunityId === null ? "$1::uuid IS NULL AND NOT EXISTS (SELECT 1 FROM assessment n WHERE n.level = 'opportunity' AND n.opportunity_ref = s.opportunity_ref AND (n.created_at, n.id) > (s.created_at, s.id))" : "s.opportunity_ref = $1"}
     ORDER BY s.created_at DESC, s.id LIMIT 100`, [opportunityId]);
  return rows.map((r) => ({ id: r.id as string, brandId: r.brand_id as string, brandName: r.brand_name as string, organizationName: r.organization_name as string, category: r.category as string, stage: r.stage as string,
    quadrant: r.quadrant as Quadrant, x: (r.x_score as number) ?? null, y: (r.y_score as number) ?? null, rubricVersion: r.version_no as number, rubricLabel: r.label as string,
    shifts: ((r.sensitivity as SensitivityRow[]) ?? []).filter((x) => x.shifted).length, createdAt: r.created_at as Date,
    opportunityId: r.opportunity_ref as string, context: (r.context as Record<string, unknown>) ?? {}, createdByName: (r.created_by_name as string) ?? null, note: (r.note as string) ?? null }));
}

export type OfferAssessmentRow = {
  id: string; versionId: string; stage: string; quadrant: Quadrant; x: number | null; y: number | null; reasons: string[]; rubricVersion: number; rubricLabel: string; shifts: number;
  /** The values the assessor gave, per criterion of the rubric it was made with. */
  factors: { axis: Axis; criterion: string; label: string; value: number | null; valueKind: string }[];
  context: Record<string, unknown>; note: string | null; createdByName: string | null; createdAt: Date;
};

/**
 * Assessments of the Commercial Offer level for the given offer versions, newest first (OPT-03).
 * Each belongs to one version: the assessment of an earlier version stays with that version when a
 * counter offer replaces it, so the comparison keeps what was judged before.
 */
export async function listOfferAssessments(actor: SessionActor, versionIds: readonly string[], ctx: RequestContext = {}): Promise<OfferAssessmentRow[]> {
  await authorize(db, actor, "assessment.read", {}, ctx, { type: "assessment" });
  if (versionIds.length === 0) return [];
  const rows = await db.query<Raw>(
    `SELECT s.id, s.offer_ref, s.stage, s.quadrant, s.x_score, s.y_score, s.reasons, s.sensitivity, s.context, s.note, s.created_at, r.version_no, r.label, r.criteria_x, r.criteria_y, a.name AS created_by_name
     FROM assessment s JOIN rubric r ON r.id = s.rubric_id LEFT JOIN account a ON a.id = s.created_by WHERE s.level = 'offer' AND s.offer_ref = ANY($1::uuid[]) ORDER BY s.created_at DESC, s.id`, [versionIds]);
  const factors = await db.query<Raw>("SELECT assessment_id, axis, criterion, position, value, value_kind FROM assessment_factor WHERE assessment_id = ANY($1::uuid[]) ORDER BY axis, position", [rows.map((r) => r.id)]);
  return rows.map((r) => {
    const labels = new Map<string, string>([...(r.criteria_x as RubricCriterion[]).map((c) => [`x.${c.key}`, c.label] as const), ...(r.criteria_y as RubricCriterion[]).map((c) => [`y.${c.key}`, c.label] as const)]);
    return {
      id: r.id as string, versionId: r.offer_ref as string, stage: r.stage as string, quadrant: r.quadrant as Quadrant, x: (r.x_score as number) ?? null, y: (r.y_score as number) ?? null, reasons: (r.reasons as string[]) ?? [],
      rubricVersion: r.version_no as number, rubricLabel: r.label as string, shifts: ((r.sensitivity as SensitivityRow[]) ?? []).filter((x) => x.shifted).length,
      factors: factors.filter((f) => f.assessment_id === r.id).map((f) => ({ axis: f.axis as Axis, criterion: f.criterion as string, label: labels.get(`${f.axis}.${f.criterion}`) ?? (f.criterion as string), value: (f.value as number) ?? null, valueKind: f.value_kind as string })),
      context: (r.context as Record<string, unknown>) ?? {}, note: (r.note as string) ?? null, createdByName: (r.created_by_name as string) ?? null, createdAt: r.created_at as Date,
    };
  });
}

/**
 * Replaces the factor values of an assessment and recomputes it with the rubric version it was
 * created with. Changed evidence sends a Validated assessment back to Preliminary.
 * Partner level only: an opportunity is assessed again as a new version, so its history stays.
 */
export async function updateAssessmentFactors(actor: SessionActor, assessmentId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<{ quadrant: Quadrant; stage: "preliminary" }> {
  await authorize(db, actor, "assessment.create", {}, ctx, { type: "assessment" });
  const id = parse(uuid, assessmentId);
  const v = parse(z.object({ factors: factorInput }), input);
  return transaction(async (tx) => {
    const { a, rubric } = await load(tx, id, true);
    if (a.level !== "partner") throw new AppError("assessment_state", { detail: "new_version_required" });
    if (expectedVersion !== undefined && expectedVersion !== a.row_version) throw new AppError("version_mismatch");
    const factors = readFactors(rubric, v.factors);
    const c = compute(rubric, factors);
    await tx.query(
      `UPDATE assessment SET x_score = $2, y_score = $3, x_low = $4, x_high = $5, y_low = $6, y_high = $7, quadrant = $8, reasons = $9, sensitivity = $10, stage = 'preliminary', validated_by = NULL, validated_at = NULL,
              updated_at = now(), row_version = row_version + 1 WHERE id = $1`, [id, c.x.score, c.y.score, c.x.low, c.x.high, c.y.low, c.y.high, c.quadrant, JSON.stringify(c.reasons), JSON.stringify(c.sensitivity)]);
    await writeFactors(tx, id, factors);
    await recordAudit(tx, { action: "assessment.update", objectType: "assessment", objectId: id, actor: who(actor), organizationId: a.organization_id as string, outcome: "success", requestId: ctx.requestId,
      metadata: { quadrant: c.quadrant, wasValidated: a.stage === "validated" } });
    return { quadrant: c.quadrant, stage: "preliminary" };
  });
}

/**
 * A Manager other than the author confirms the assessment as Validated (OPT-04). Refused while any
 * factor lacks a value, rests on a scenario or an estimate, or names no evidence.
 */
export async function validateAssessment(actor: SessionActor, assessmentId: unknown, input: unknown, ctx: RequestContext = {}): Promise<void> {
  const id = parse(uuid, assessmentId);
  const v = parse(z.object({ reason: publishReason }), input);
  await transaction(async (tx) => {
    const { a, factors } = await load(tx, id, true);
    await authorize(tx, actor, "assessment.validate", { accountId: a.created_by as string }, ctx, { type: "assessment", id });
    if (a.stage !== "preliminary") throw new AppError("assessment_state", { detail: a.stage as string });
    const blockers = blockersOf(factors);
    if (blockers.length > 0) throw new AppError("assessment_state", { detail: blockers.join(","), fieldErrors: Object.fromEntries(blockers.map((b) => [b, `validation.blocker_${b}`])) });
    await tx.query("UPDATE assessment_factor SET evidence_reviewed = true WHERE assessment_id = $1", [id]);
    await tx.query("UPDATE assessment SET stage = 'validated', validated_by = $2, validated_at = now(), updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id, actor.accountId]);
    await recordAudit(tx, { action: "assessment.validate", objectType: "assessment", objectId: id, actor: who(actor), organizationId: a.organization_id as string, outcome: "success", reason: v.reason, requestId: ctx.requestId });
  });
}

const scenarioSchema = z.object({
  name: z.string({ error: "validation.required" }).trim().min(2, "validation.required").max(120, "validation.too_long"),
  feeScenario: z.string({ error: "validation.required" }).min(1, "validation.required"),
  /** Planned outlets on distinct units, when no unit list is given. */
  outlets: z.coerce.number().int("validation.number").min(0, "validation.number").max(5000, "validation.number").optional(),
  /** Candidate units. Units that share floor in the same period are counted once. */
  units: z.array(uuid).max(500).optional(),
  /** NFR's own estimate of yearly rent per outlet, for the dealer line. Not a tenant input. */
  annualRentPerOutlet: z.coerce.number().min(0, "validation.number").max(1e12, "validation.number").optional(),
});

/**
 * Adds a named economic scenario (OPT-07). Always a simulation: the fee comes from a labelled fee
 * scenario, dealer rental income is a separate line, and the stage of the assessment is untouched.
 */
export async function addAssessmentScenario(actor: SessionActor, assessmentId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ id: string }> {
  await authorize(db, actor, "assessment.create", {}, ctx, { type: "assessment" });
  const id = parse(uuid, assessmentId);
  const v = parse(scenarioSchema, input);
  if ((v.units?.length ?? 0) === 0 && v.outlets === undefined) throw new AppError("invalid_input", { fieldErrors: { outlets: "validation.required" } });
  const fees = await activeParameter("fee_scenarios");
  const fee = fees.params.scenarios.find((s) => s.key === v.feeScenario) as FeeScenario | undefined;
  if (!fee) throw new AppError("invalid_input", { fieldErrors: { feeScenario: "validation.invalid" } });
  return transaction(async (tx) => {
    const { a } = await load(tx, id, true);
    const from = new Date().toISOString().slice(0, 10);
    const end = new Date(); end.setMonth(end.getMonth() + (a.horizon_months as number));
    const period = { from, to: end.toISOString().slice(0, 10) };
    let projections: (Candidate & { annualRent: number | null })[];
    if (v.units && v.units.length > 0) {
      const rows = await tx.query<{ id: string; cells: string[] | null; annual: number | null }>(
        `SELECT u.id, (SELECT array_agg(c.cell_id::text) FROM unit_cell c WHERE c.unit_id = u.id AND c.valid_to IS NULL) AS cells,
                (SELECT CASE t.period WHEN 'month' THEN t.amount * 12 ELSE t.amount END::float8 FROM tariff t WHERE t.unit_id = u.id AND t.effective_to IS NULL AND t.mode <> 'on_request') AS annual
         FROM unit u WHERE u.id = ANY($1::uuid[]) AND u.lifecycle = 'active'`, [[...new Set(v.units)]]);
      if (rows.length !== new Set(v.units).size) throw new AppError("invalid_input", { fieldErrors: { units: "validation.invalid" } });
      projections = rows.map((r) => ({ id: r.id, unitId: r.id, cells: r.cells ?? [], period, annualRent: v.annualRentPerOutlet ?? r.annual }));
    } else {
      projections = Array.from({ length: v.outlets ?? 0 }, (_, i) => ({ id: `outlet-${String(i + 1).padStart(4, "0")}`, unitId: `outlet-${i + 1}`, cells: [], period, annualRent: v.annualRentPerOutlet ?? null }));
    }
    const totals = scenarioTotals(fee, projections);
    const output = { valueKind: "simulated", feeScenario: { key: fee.key, label: fee.label, basis: fee.basis, amount: fee.amount, parameters: fees.ref, parametersLabel: fees.label }, years: yearsOf(period), period,
      counted: totals.counted.length, excluded: totals.excluded, pertaminaContribution: totals.pertaminaContribution, dealerRentalIncome: totals.dealerRentalIncome };
    const [row] = await tx.query<{ id: string }>("INSERT INTO assessment_scenario (assessment_id, name, assumptions, output, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id",
      [id, v.name, JSON.stringify({ feeScenario: fee.key, outlets: v.units?.length ? null : v.outlets, units: v.units ?? null, annualRentPerOutlet: v.annualRentPerOutlet ?? null }), JSON.stringify(output), actor.accountId]);
    await recordAudit(tx, { action: "assessment.scenario", objectType: "assessment", objectId: id, actor: who(actor), organizationId: a.organization_id as string, outcome: "success", requestId: ctx.requestId, metadata: { scenarioId: row.id, feeScenario: fee.key } });
    return row;
  });
}
