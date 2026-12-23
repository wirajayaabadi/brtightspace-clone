/**
 * Private financial feasibility (FIN-01 .. FIN-04).
 *
 * - A simulation, its inputs and its yearly table belong to the tenant organisation. Members of the
 *   organisation read them; nobody else does, whatever their role.
 * - The tenant's PIC may grant single metrics to one NFR account until a moment, and revoke the
 *   grant. What an NFR reader gets is decided per metric, per reader, at every request: a revoked
 *   or expired grant returns nothing from that request on, exports included.
 * - A dealer and the administrator have no way in. Their attempts are refused and recorded.
 * - Nothing financial is written to the audit trail or to a notification: only that something happened.
 */
import crypto from "node:crypto";
import { recordAudit } from "../../../shared/audit.ts";
import { db, type Db, transaction } from "../../../shared/db.ts";
import { AppError } from "../../../shared/errors.ts";
import { parse, uuid, z } from "../../../shared/validation.ts";
import { authorize, notify, type RequestContext, type SessionActor } from "../../platform/index.ts";
import {
  canonical, type Criteria, type FinanceInputs, FORMULA_VERSION, INPUT_LIMITS, type InputKey, invalidInputs, type Metric, METRIC_KEYS, type MetricKey, metricsOf, project, projectFlows,
  type Projection, type ScenarioSummary, scenariosOf, type SensitivityRow, sensitivityOf,
} from "../domain/finance.ts";

type Raw = Record<string, unknown>;
const who = (a: SessionActor) => ({ accountId: a.accountId, role: a.role });
const isNfr = (a: SessionActor): boolean => a.role === "officer" || a.role === "manager";
export const CONSENT_MAX_DAYS = 365;
export const SCENARIO_KINDS = ["base", "downside", "upside", "custom"] as const;

const optionalNumber = z.number({ error: "validation.finance_number" }).finite("validation.finance_number").nullable().optional();
const inputShape = Object.fromEntries((Object.keys(INPUT_LIMITS) as InputKey[]).map((k) => [k, optionalNumber])) as Record<InputKey, typeof optionalNumber>;
const createSchema = z.object({
  brief: uuid,
  name: z.string().trim().min(2, "validation.required").max(120, "validation.too_long").optional(),
  scenarioKind: z.enum(SCENARIO_KINDS, { error: "validation.invalid" }).optional(),
  opportunity: uuid.optional().or(z.literal("")),
  unit: uuid.optional().or(z.literal("")),
  basedOn: uuid.optional().or(z.literal("")),
  inputs: z.object(inputShape).partial().optional(),
  criteria: z.object({ minNpv: optionalNumber, maxPaybackYears: optionalNumber, minIrr: optionalNumber }).partial().optional(),
  // Published contract: flows typed by hand.
  initial: z.number({ error: "validation.finance_number" }).int("validation.finance_number").min(0, "validation.finance_range").max(1e13, "validation.finance_range").optional(),
  flows: z.array(z.number({ error: "validation.finance_number" }).finite("validation.finance_number"), { error: "validation.finance_number" }).min(1, "validation.required").max(20, "validation.too_many").optional(),
  discount: z.number({ error: "validation.finance_number" }).min(0, "validation.finance_range").max(100, "validation.finance_range").optional(),
});

/** Drops empty entries, so that "not filled in" is stored as absent and can never be read back as zero. */
function clean<T extends Record<string, number | null | undefined>>(o: T | undefined): Record<string, number> {
  return Object.fromEntries(Object.entries(o ?? {}).filter((e): e is [string, number] => typeof e[1] === "number" && Number.isFinite(e[1])));
}

type Computed = { mode: "components" | "flows"; inputs: Record<string, unknown>; criteria: Criteria; projection: Projection; scenarios: ScenarioSummary[]; sensitivity: SensitivityRow[]; metrics: Metric[]; digest: string };

/** Everything derived from stored inputs. Used when saving and again when a stored result is checked. */
export function compute(mode: "components" | "flows", inputs: Record<string, unknown>, criteria: Criteria): Computed {
  const digest = crypto.createHash("sha256").update(canonical({ formula: FORMULA_VERSION, mode, inputs, criteria })).digest("hex");
  if (mode === "flows") {
    const f = inputs as { initial: number; flows: number[]; discount: number };
    const projection = projectFlows(f.initial, f.flows, f.discount, criteria);
    return { mode, inputs, criteria, projection, scenarios: [], sensitivity: [], metrics: metricsOf(projection, null), digest };
  }
  const projection = project(inputs as FinanceInputs, criteria);
  return { mode, inputs, criteria, projection, scenarios: scenariosOf(inputs as FinanceInputs, criteria), sensitivity: sensitivityOf(inputs as FinanceInputs), metrics: metricsOf(projection, inputs as FinanceInputs), digest };
}

export type MetricView = { id: string; key: MetricKey; unit: Metric["unit"]; value: number | null; text: string | null; reason: string | null };
const metricRow = (r: Raw): MetricView => ({ id: r.id as string, key: r.key as MetricKey, unit: r.unit as Metric["unit"], value: r.value === null ? null : Number(r.value), text: (r.text_value as string) ?? null, reason: (r.reason as string) ?? null });
const metricOrder = (a: MetricView, b: MetricView): number => METRIC_KEYS.indexOf(a.key) - METRIC_KEYS.indexOf(b.key);

/**
 * Creates a private simulation for a brief of the caller's organisation, optionally for one unit
 * of an opportunity. Two modes, never mixed: cost and sales components, or yearly flows typed by
 * hand. A required input left empty is allowed: the result then says which input is missing.
 */
export async function createSimulation(actor: SessionActor, input: unknown, ctx: RequestContext = {}): Promise<{ id: string; metrics: MetricView[] }> {
  const v = parse(createSchema, input);
  const [b] = await db.query<Raw>(
    `SELECT b.id, b.title, br.organization_id, br.is_synthetic, f.name AS format_name FROM brief b JOIN business_format f ON f.id = b.format_id JOIN brand br ON br.id = f.brand_id WHERE b.id = $1`, [v.brief]);
  if (!b) throw new AppError("not_found");
  try {
    await authorize(db, actor, "simulation.manage", { organizationId: b.organization_id as string }, ctx, { type: "brief", id: v.brief });
  } catch (e) {
    if (e instanceof AppError && e.code === "forbidden" && actor.role === "tenant") throw new AppError("not_found");
    throw e;
  }
  const flowsMode = v.flows !== undefined || v.initial !== undefined || v.discount !== undefined;
  const components = clean(v.inputs);
  // One mode per simulation: mixing them would count the same money twice.
  if (flowsMode && Object.keys(components).length > 0) throw new AppError("invalid_input", { fieldErrors: { flows: "validation.finance_mode" } });
  let mode: "components" | "flows" = "components";
  let inputs: Record<string, unknown> = components;
  if (flowsMode) {
    const missing = (["initial", "flows", "discount"] as const).filter((k) => v[k] === undefined);
    if (missing.length) throw new AppError("invalid_input", { fieldErrors: Object.fromEntries(missing.map((k) => [k, "validation.required"])) });
    mode = "flows";
    inputs = { initial: v.initial, flows: v.flows, discount: v.discount };
  } else {
    const bad = invalidInputs(components as FinanceInputs);
    if (bad.length) throw new AppError("invalid_input", { fieldErrors: Object.fromEntries(bad.map((k) => [k, "validation.finance_range"])) });
  }
  const criteria = clean(v.criteria) as Criteria;
  if ((criteria.maxPaybackYears ?? 1) <= 0 || (criteria.minIrr ?? 0) < -100) throw new AppError("invalid_input", { fieldErrors: { criteria: "validation.finance_range" } });

  if (v.unit && !v.opportunity) throw new AppError("invalid_input", { fieldErrors: { unit: "validation.invalid" } });
  if (v.opportunity) {
    const [o] = await db.query<Raw>("SELECT organization_id, brief_id FROM opportunity WHERE id = $1", [v.opportunity]);
    if (!o || o.organization_id !== b.organization_id) throw new AppError("invalid_input", { fieldErrors: { opportunity: "validation.invalid" } });
    if (v.unit && !(await db.query("SELECT 1 FROM opportunity_unit WHERE opportunity_id = $1 AND unit_id = $2", [v.opportunity, v.unit])).length) throw new AppError("invalid_input", { fieldErrors: { unit: "validation.unit_unknown" } });
  }
  if (v.basedOn && !(await db.query("SELECT 1 FROM simulation WHERE id = $1 AND organization_id = $2", [v.basedOn, b.organization_id])).length) throw new AppError("invalid_input", { fieldErrors: { basedOn: "validation.invalid" } });

  const c = compute(mode, inputs, criteria);
  return transaction(async (tx) => {
    const [row] = await tx.query<{ id: string }>(
      `INSERT INTO simulation (organization_id, brief_id, opportunity_id, unit_id, name, scenario_kind, mode, inputs, criteria, formula_version, result, result_digest, based_on, is_synthetic, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING id`,
      [b.organization_id, v.brief, v.opportunity || null, v.unit || null, v.name ?? `${b.format_name as string} • ${v.scenarioKind ?? "base"}`, v.scenarioKind ?? "base", mode, JSON.stringify(inputs), JSON.stringify(criteria), FORMULA_VERSION,
        JSON.stringify({ projection: c.projection, scenarios: c.scenarios, sensitivity: c.sensitivity }), c.digest, v.basedOn || null, b.is_synthetic === true, actor.accountId]);
    const metrics: MetricView[] = [];
    for (const m of c.metrics) {
      const [r] = await tx.query<Raw>("INSERT INTO simulation_metric (simulation_id, key, unit, value, text_value, reason) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *", [row.id, m.key, m.unit, m.value, m.text, m.reason ?? (m.value === null && m.text === null ? "missing_input" : null)]);
      metrics.push(metricRow(r));
    }
    // The audit trail records that a simulation was made, never its figures.
    await recordAudit(tx, { action: "simulation.create", objectType: "simulation", objectId: row.id, actor: who(actor), organizationId: b.organization_id as string, outcome: "success", requestId: ctx.requestId, metadata: { mode, formulaVersion: FORMULA_VERSION, complete: c.projection.missing.length === 0 } });
    return { id: row.id, metrics };
  });
}

// ------------------------------------------------------------------ the tenant's own view

export type SimulationSummary = {
  id: string; name: string; scenarioKind: string; mode: string; briefId: string; formatName: string; brandName: string; opportunityId: string | null; unitCode: string | null;
  status: "active" | "archived"; complete: boolean; viability: string | null; npv: number | null; irr: number | null; paybackYears: number | null; cashFlowYear1: number | null; salesYear1: number | null;
  openGrants: number; createdAt: Date; synthetic: boolean;
};

const SUMMARY = `
  SELECT s.id, s.name, s.scenario_kind, s.mode, s.brief_id, s.opportunity_id, s.status, s.created_at, s.is_synthetic, f.name AS format_name, br.name AS brand_name, u.space_code,
         (s.result->'projection'->'missing' = '[]'::jsonb) AS complete,
         (SELECT jsonb_object_agg(m.key, jsonb_build_object('value', m.value, 'text', m.text_value)) FROM simulation_metric m WHERE m.simulation_id = s.id) AS metrics,
         (SELECT count(*)::int FROM consent c WHERE c.simulation_id = s.id AND c.revoked_at IS NULL AND c.expires_at > now()) AS open_grants
  FROM simulation s JOIN brief b ON b.id = s.brief_id JOIN business_format f ON f.id = b.format_id JOIN brand br ON br.id = f.brand_id LEFT JOIN unit u ON u.id = s.unit_id`;
function toSummary(r: Raw): SimulationSummary {
  const m = (r.metrics ?? {}) as Record<string, { value: number | null; text: string | null }>;
  const num = (k: string): number | null => (m[k]?.value === null || m[k]?.value === undefined ? null : Number(m[k].value));
  return {
    id: r.id as string, name: r.name as string, scenarioKind: r.scenario_kind as string, mode: r.mode as string, briefId: r.brief_id as string, formatName: r.format_name as string, brandName: r.brand_name as string,
    opportunityId: (r.opportunity_id as string) ?? null, unitCode: (r.space_code as string) ?? null, status: r.status as "active" | "archived", complete: r.complete === true,
    viability: m.viability_status?.text ?? null, npv: num("npv"), irr: num("irr"), paybackYears: num("payback_years"), cashFlowYear1: num("cash_flow_year1"), salesYear1: num("sales_year1"),
    openGrants: r.open_grants as number, createdAt: r.created_at as Date, synthetic: r.is_synthetic as boolean,
  };
}

/** Simulations of the caller's organisation. Only a tenant has any. */
export async function listSimulations(actor: SessionActor, filter: { opportunityId?: string } = {}, ctx: RequestContext = {}): Promise<SimulationSummary[]> {
  await authorize(db, actor, "simulation.manage", { organizationId: actor.organizationId }, ctx, { type: "simulation" });
  const rows = await db.query<Raw>(`${SUMMARY} WHERE s.organization_id = $1 AND ($2::uuid IS NULL OR s.opportunity_id = $2) ORDER BY s.status, s.created_at DESC LIMIT 200`, [actor.organizationId, filter.opportunityId ?? null]);
  return rows.map(toSummary);
}

async function ownSimulation(actor: SessionActor, id: string, ctx: RequestContext): Promise<Raw> {
  const [s] = await db.query<Raw>("SELECT * FROM simulation WHERE id = $1", [id]);
  if (!s) throw new AppError("not_found");
  try {
    await authorize(db, actor, "simulation.manage", { organizationId: s.organization_id as string }, ctx, { type: "simulation", id });
  } catch (e) {
    // Whoever is not a member learns nothing, not even that the simulation exists. The refusal is in the audit trail.
    if (e instanceof AppError && e.code === "forbidden") throw new AppError("not_found");
    throw e;
  }
  return s;
}

export type ConsentView = { id: string; metricId: string; metricKey: MetricKey; recipient: { id: string; name: string; role: string }; grantedAt: Date; expiresAt: Date; revokedAt: Date | null; revokeReason: string | null; state: "active" | "expired" | "revoked" };
export type AccessEntry = { at: Date; accountName: string; role: string; channel: string; outcome: "granted" | "denied"; metrics: string[] };
export type SimulationView = {
  summary: SimulationSummary; inputs: Record<string, unknown>; criteria: Criteria; formulaVersion: string;
  projection: Projection; scenarios: ScenarioSummary[]; sensitivity: SensitivityRow[]; metrics: MetricView[];
  /** The stored result recomputed from the stored inputs gives the same digest and the same metrics. */
  reproduced: boolean;
  consents: ConsentView[]; access: AccessEntry[]; canShare: boolean;
};

/** The whole simulation, for members of the organisation that owns it. */
export async function getSimulation(actor: SessionActor, simulationId: unknown, ctx: RequestContext = {}): Promise<SimulationView> {
  const id = parse(uuid, simulationId);
  const s = await ownSimulation(actor, id, ctx);
  const [summary] = await db.query<Raw>(`${SUMMARY} WHERE s.id = $1`, [id]);
  const metrics = (await db.query<Raw>("SELECT * FROM simulation_metric WHERE simulation_id = $1", [id])).map(metricRow).sort(metricOrder);
  const stored = s.result as { projection: Projection; scenarios: ScenarioSummary[]; sensitivity: SensitivityRow[] };
  const again = compute(s.mode as "components" | "flows", s.inputs as Record<string, unknown>, s.criteria as Criteria);
  const reproduced = s.formula_version === FORMULA_VERSION && again.digest === s.result_digest
    && again.metrics.every((m) => { const k = metrics.find((x) => x.key === m.key); return !!k && k.value === m.value && k.text === m.text; });
  const consents = await db.query<Raw>(
    `SELECT c.*, m.key, a.name, a.role FROM consent c JOIN simulation_metric m ON m.id = c.metric_id JOIN account a ON a.id = c.recipient_account WHERE c.simulation_id = $1 ORDER BY c.granted_at DESC, m.key`, [id]);
  const access = await db.query<Raw>("SELECT l.*, a.name FROM financial_access_log l JOIN account a ON a.id = l.account_id WHERE l.simulation_id = $1 ORDER BY l.at DESC, l.id DESC LIMIT 100", [id]);
  const now = Date.now();
  return {
    summary: toSummary(summary), inputs: s.inputs as Record<string, unknown>, criteria: s.criteria as Criteria, formulaVersion: s.formula_version as string,
    projection: stored.projection, scenarios: stored.scenarios, sensitivity: stored.sensitivity, metrics, reproduced,
    consents: consents.map((c) => ({
      id: c.id as string, metricId: c.metric_id as string, metricKey: c.key as MetricKey, recipient: { id: c.recipient_account as string, name: c.name as string, role: c.role as string }, grantedAt: c.granted_at as Date, expiresAt: c.expires_at as Date,
      revokedAt: (c.revoked_at as Date) ?? null, revokeReason: (c.revoke_reason as string) ?? null, state: c.revoked_at ? "revoked" : (c.expires_at as Date).getTime() <= now ? "expired" : "active",
    })),
    access: access.map((l) => ({ at: l.at as Date, accountName: l.name as string, role: l.account_role as string, channel: l.channel as string, outcome: l.outcome as "granted" | "denied", metrics: l.metrics as string[] })),
    canShare: actor.role === "tenant" && actor.isPic && s.status === "active",
  };
}

export async function archiveSimulation(actor: SessionActor, simulationId: unknown, ctx: RequestContext = {}): Promise<void> {
  const id = parse(uuid, simulationId);
  const s = await ownSimulation(actor, id, ctx);
  if (s.status !== "active") throw new AppError("simulation_state");
  await transaction(async (tx) => {
    await tx.query("UPDATE simulation SET status = 'archived', archived_at = now() WHERE id = $1", [id]);
    // An archived simulation is shared with nobody.
    await tx.query("UPDATE consent SET revoked_at = now(), revoked_by = $2, revoke_reason = 'simulation_archived' WHERE simulation_id = $1 AND revoked_at IS NULL", [id, actor.accountId]);
    await recordAudit(tx, { action: "simulation.archive", objectType: "simulation", objectId: id, actor: who(actor), organizationId: s.organization_id as string, outcome: "success", requestId: ctx.requestId });
  });
}

/** NFR accounts a tenant may share with. Names and roles only. */
export async function listRecipients(actor: SessionActor, ctx: RequestContext = {}): Promise<{ id: string; name: string; role: string }[]> {
  await authorize(db, actor, "simulation.manage", { organizationId: actor.organizationId }, ctx, { type: "simulation" });
  return db.query<{ id: string; name: string; role: string }>("SELECT id, name, role FROM account WHERE role IN ('officer', 'manager') AND state = 'active' ORDER BY role DESC, name");
}

// ------------------------------------------------------------------ consent

const consentSchema = z.object({
  metrics: z.array(uuid, { error: "validation.required" }).min(1, "validation.required").max(METRIC_KEYS.length, "validation.too_many"),
  recipient: uuid,
  expires: z.string({ error: "validation.date" }).min(8, "validation.date"),
});

/**
 * Grants metrics of one simulation to one NFR account until `expires`. Only the PIC of the
 * organisation that owns the simulation may. A metric already granted to that account gets the new
 * expiry: the earlier grant is closed and kept as history.
 */
export async function grantConsent(actor: SessionActor, simulationId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ grants: string[] }> {
  const id = parse(uuid, simulationId);
  const v = parse(consentSchema, input);
  const s = await ownSimulation(actor, id, ctx);
  await authorize(db, actor, "simulation.share", { organizationId: s.organization_id as string }, ctx, { type: "simulation", id });
  if (s.status !== "active") throw new AppError("simulation_state");
  // A date alone means the end of that day in Jakarta.
  const expires = new Date(/^\d{4}-\d{2}-\d{2}$/.test(v.expires) ? `${v.expires}T23:59:59+07:00` : v.expires);
  if (Number.isNaN(expires.getTime())) throw new AppError("invalid_input", { fieldErrors: { expires: "validation.date" } });
  if (expires.getTime() <= Date.now()) throw new AppError("invalid_input", { fieldErrors: { expires: "validation.date_future" } });
  if (expires.getTime() > Date.now() + CONSENT_MAX_DAYS * 86_400_000) throw new AppError("invalid_input", { fieldErrors: { expires: "validation.consent_too_long" } });
  const metricIds = [...new Set(v.metrics.map((m) => m.toLowerCase()))];
  return transaction(async (tx) => {
    const [recipient] = await tx.query<Raw>("SELECT id, role, state FROM account WHERE id = $1", [v.recipient]);
    // Sharing is with a named NFR person. A dealer or an administrator cannot be made a recipient.
    if (!recipient || recipient.state !== "active" || !(recipient.role === "officer" || recipient.role === "manager")) throw new AppError("invalid_input", { fieldErrors: { recipient: "validation.recipient" } });
    const metrics = await tx.query<Raw>("SELECT id, key FROM simulation_metric WHERE simulation_id = $1 AND id = ANY($2::uuid[])", [id, metricIds]);
    if (metrics.length !== metricIds.length) throw new AppError("invalid_input", { fieldErrors: { metrics: "validation.invalid" } });
    const grants: string[] = [];
    for (const m of metrics) {
      await tx.query("UPDATE consent SET revoked_at = now(), revoked_by = $3, revoke_reason = 'replaced' WHERE metric_id = $1 AND recipient_account = $2 AND revoked_at IS NULL", [m.id, v.recipient, actor.accountId]);
      const [g] = await tx.query<{ id: string }>("INSERT INTO consent (simulation_id, metric_id, organization_id, recipient_account, granted_by, expires_at) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id", [id, m.id, s.organization_id, v.recipient, actor.accountId, expires]);
      grants.push(g.id);
    }
    await recordAudit(tx, { action: "consent.grant", objectType: "simulation", objectId: id, actor: who(actor), organizationId: s.organization_id as string, outcome: "success", requestId: ctx.requestId, metadata: { recipient: v.recipient, metrics: metrics.map((m) => m.key as string).sort().join(","), expires: expires.toISOString() } });
    await notify(tx, v.recipient, "notification.consent_granted", {}, `/dashboard/finance/shared/${id}`);
    return { grants };
  });
}

const revokeSchema = z.object({ reason: z.string({ error: "validation.reason" }).trim().min(5, "validation.reason").max(500, "validation.reason") });

/** Revokes one grant. From this moment the recipient's next request, view or export no longer carries the metric. */
export async function revokeConsent(actor: SessionActor, consentId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ state: "revoked" }> {
  const id = parse(uuid, consentId);
  const v = parse(revokeSchema, input);
  const [c] = await db.query<Raw>("SELECT * FROM consent WHERE id = $1", [id]);
  if (!c) throw new AppError("not_found");
  try {
    await authorize(db, actor, "simulation.share", { organizationId: c.organization_id as string }, ctx, { type: "consent", id });
  } catch (e) {
    if (e instanceof AppError && e.code === "forbidden" && actor.organizationId !== c.organization_id) throw new AppError("not_found");
    throw e;
  }
  return transaction(async (tx) => {
    const [row] = await tx.query<Raw>("SELECT revoked_at FROM consent WHERE id = $1 FOR UPDATE", [id]);
    if (row.revoked_at) throw new AppError("consent_state");
    await tx.query("UPDATE consent SET revoked_at = now(), revoked_by = $2, revoke_reason = $3 WHERE id = $1", [id, actor.accountId, v.reason]);
    await recordAudit(tx, { action: "consent.revoke", objectType: "simulation", objectId: c.simulation_id as string, actor: who(actor), organizationId: c.organization_id as string, outcome: "success", requestId: ctx.requestId, metadata: { consent: id, recipient: c.recipient_account as string } });
    await notify(tx, c.recipient_account as string, "notification.consent_revoked", {}, "/dashboard/finance/shared");
    return { state: "revoked" as const };
  });
}

// ------------------------------------------------------------------ what a reader outside the organisation gets

export type SharedMetrics = { simulationId: string; own: boolean; metrics: (MetricView & { expiresAt: Date | null })[]; context: { organizationName: string; brandName: string; formatName: string; opportunityId: string | null; simulationName: string; formulaVersion: string } | null };

async function logAccess(q: Db, simulationId: string, actor: SessionActor, channel: string, outcome: "granted" | "denied", metrics: string[]): Promise<void> {
  await q.query("INSERT INTO financial_access_log (simulation_id, account_id, account_role, channel, outcome, metrics) VALUES ($1, $2, $3, $4, $5, $6)", [simulationId, actor.accountId, actor.role, channel, outcome, metrics]);
}

/**
 * Metrics of a simulation as the reader may see them (GET /simulations/{id}/metrics).
 * A member of the owning organisation gets all of them. An NFR account gets the metrics granted to
 * it that are neither revoked nor expired at this very request, and nothing else: no inputs, no
 * yearly table, no other metric. Without any such grant the answer is "not found". Every request
 * from outside the organisation is logged with the keys that were returned.
 */
export async function readMetrics(actor: SessionActor, simulationId: unknown, channel: "view" | "api" | "export" | "proposal" = "api", ctx: RequestContext = {}): Promise<SharedMetrics> {
  const id = parse(uuid, simulationId);
  const [s] = await db.query<Raw>(
    `SELECT s.id, s.organization_id, s.name, s.status, s.opportunity_id, s.formula_version, o.name AS organization_name, br.name AS brand_name, f.name AS format_name
     FROM simulation s JOIN organization o ON o.id = s.organization_id JOIN brief b ON b.id = s.brief_id JOIN business_format f ON f.id = b.format_id JOIN brand br ON br.id = f.brand_id WHERE s.id = $1`, [id]);
  if (!s) throw new AppError("not_found");
  const context = { organizationName: s.organization_name as string, brandName: s.brand_name as string, formatName: s.format_name as string, opportunityId: (s.opportunity_id as string) ?? null, simulationName: s.name as string, formulaVersion: s.formula_version as string };
  if (actor.role === "tenant" && actor.organizationId === s.organization_id) {
    await authorize(db, actor, "simulation.manage", { organizationId: s.organization_id as string }, ctx, { type: "simulation", id });
    const all = (await db.query<Raw>("SELECT * FROM simulation_metric WHERE simulation_id = $1", [id])).map(metricRow).sort(metricOrder);
    return { simulationId: id, own: true, metrics: all.map((m) => ({ ...m, expiresAt: null })), context };
  }
  try {
    await authorize(db, actor, "simulation.read_shared", { organizationId: s.organization_id as string }, ctx, { type: "simulation", id });
  } catch (e) {
    if (e instanceof AppError && e.code === "forbidden") { await logAccess(db, id, actor, channel, "denied", []); throw new AppError("not_found"); }
    throw e;
  }
  const rows = await db.query<Raw>(
    `SELECT m.*, c.expires_at FROM consent c JOIN simulation_metric m ON m.id = c.metric_id JOIN simulation s ON s.id = c.simulation_id
     WHERE c.simulation_id = $1 AND c.recipient_account = $2 AND c.revoked_at IS NULL AND c.expires_at > now() AND s.status = 'active'`, [id, actor.accountId]);
  if (rows.length === 0) { await logAccess(db, id, actor, channel, "denied", []); throw new AppError("not_found"); }
  const metrics = rows.map((r) => ({ ...metricRow(r), expiresAt: r.expires_at as Date })).sort(metricOrder);
  await logAccess(db, id, actor, channel, "granted", metrics.map((m) => m.key));
  return { simulationId: id, own: false, metrics, context };
}

export type SharedEntry = { simulationId: string; simulationName: string; organizationName: string; brandName: string; formatName: string; opportunityId: string | null; metricKeys: MetricKey[]; expiresAt: Date };

/** Simulations with at least one metric the NFR reader may see right now. Reading this list returns no figure and is not logged. */
export async function listSharedWithMe(actor: SessionActor, filter: { opportunityId?: string } = {}, ctx: RequestContext = {}): Promise<SharedEntry[]> {
  await authorize(db, actor, "simulation.read_shared", {}, ctx, { type: "simulation" });
  const rows = await db.query<Raw>(
    `SELECT s.id, s.name, s.opportunity_id, o.name AS organization_name, br.name AS brand_name, f.name AS format_name, array_agg(m.key ORDER BY m.key) AS keys, min(c.expires_at) AS expires_at
     FROM consent c JOIN simulation_metric m ON m.id = c.metric_id JOIN simulation s ON s.id = c.simulation_id AND s.status = 'active'
     JOIN organization o ON o.id = s.organization_id JOIN brief b ON b.id = s.brief_id JOIN business_format f ON f.id = b.format_id JOIN brand br ON br.id = f.brand_id
     WHERE c.recipient_account = $1 AND c.revoked_at IS NULL AND c.expires_at > now() AND ($2::uuid IS NULL OR s.opportunity_id = $2)
     GROUP BY s.id, o.name, br.name, f.name ORDER BY min(c.granted_at) DESC`, [actor.accountId, filter.opportunityId ?? null]);
  return rows.map((r) => ({ simulationId: r.id as string, simulationName: r.name as string, organizationName: r.organization_name as string, brandName: r.brand_name as string, formatName: r.format_name as string,
    opportunityId: (r.opportunity_id as string) ?? null, metricKeys: (r.keys as MetricKey[]).sort((a, b) => METRIC_KEYS.indexOf(a) - METRIC_KEYS.indexOf(b)), expiresAt: r.expires_at as Date }));
}

/** CSV of the metrics the reader may see at this moment. Built by the same read as the screen, so a revoked metric is not in a new export. */
export async function exportMetricsCsv(actor: SessionActor, simulationId: unknown, ctx: RequestContext = {}): Promise<{ filename: string; csv: string }> {
  const shared = await readMetrics(actor, simulationId, "export", ctx);
  const cell = (v: string | number | null): string => (v === null ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const lines = [["metric", "unit", "value", "status", "reason", "label"].join(",")];
  for (const m of shared.metrics) lines.push([m.key, m.unit, m.value, m.text, m.reason, "simulation"].map(cell).join(","));
  return { filename: `simulation-${shared.simulationId.slice(0, 8)}.csv`, csv: `${lines.join("\n")}\n` };
}

export type BriefOption = { id: string; title: string; version: number; brandName: string; formatName: string };

/** Confirmed briefs of the caller's organisation: what a simulation can be made for. Tenant only. */
export async function listSimulationBriefs(actor: SessionActor, ctx: RequestContext = {}): Promise<BriefOption[]> {
  await authorize(db, actor, "simulation.manage", { organizationId: actor.organizationId }, ctx, { type: "simulation" });
  const rows = await db.query<Raw>(
    `SELECT b.id, b.title, b.version_no, f.name AS format_name, br.name AS brand_name FROM brief b JOIN business_format f ON f.id = b.format_id JOIN brand br ON br.id = f.brand_id
     WHERE br.organization_id = $1 AND b.status = 'confirmed' ORDER BY br.name, f.name`, [actor.organizationId]);
  return rows.map((r) => ({ id: r.id as string, title: (r.title as string) ?? "", version: r.version_no as number, brandName: r.brand_name as string, formatName: r.format_name as string }));
}
