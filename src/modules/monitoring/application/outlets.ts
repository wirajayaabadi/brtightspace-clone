/**
 * Outlet performance monitoring (M6-1 • BI-01, BI-05).
 *
 * After the signature the outlet is prepared, opens on a day a person records, and is looked at
 * from time to time. Each of these is a fact with its author and its day. The opening is written
 * by the contract module (`recordOpeningIn`), in the same transaction as the copy on the contract,
 * so the five milestones never disagree. Observations are append-only. The tenant's turnover is
 * optional and private: the tenant sees its own figure, NFR only one the tenant shared, the dealer none.
 *
 * Contracts that approach their end are reminded once per threshold, each side may say whether it
 * means to renew, and a renewal counts only when its contract is signed (CTR-03).
 */
import { recordAudit } from "../../../shared/audit.ts";
import { db, type Db, transaction } from "../../../shared/db.ts";
import { AppError, isUniqueViolation } from "../../../shared/errors.ts";
import { parse, uuid, z } from "../../../shared/validation.ts";
import { activeParameter } from "../../intelligence/index.ts";
import { MANDATE_OPEN, recordOpeningIn } from "../../pipeline/index.ts";
import { notify, notifyRole, type RequestContext, type SessionActor } from "../../platform/index.ts";
import {
  canOnboard, daysBetween, ISSUE_KINDS, ISSUE_SEVERITIES, type IssueState, issueTransitionProblem, OBSERVATION_STATES, type ObservationState, observationProblem, OUTLET_STEPS, type OutletState, type OutletStep,
  reminderDue, type RenewalState, renewalState, type Side, stateAfterObservation, TURNOVER_PERIODS, turnoverVisibility,
} from "../domain/outlet.ts";
import { authorizeScoped, contractRef, dbToday, isNfr, scopeSql, who } from "./scope.ts";

type Raw = Record<string, unknown>;
const day = z.string({ error: "validation.date" }).regex(/^\d{4}-\d{2}-\d{2}$/, "validation.date");
const optionalText = (max: number) => z.string().trim().max(max, "validation.too_long").optional().or(z.literal(""));
const outletLink = (id: string) => `/dashboard/outlets/${id}`;
const contractLink = (id: string) => `/dashboard/contracts/${id}`;
const dayOf = (v: unknown): string | null => (typeof v === "string" ? v : null);

type OutletHead = { id: string; contractId: string; organizationId: string; brandId: string; stationId: string; name: string; status: OutletState; plannedOpenOn: string | null; openedOn: string | null; closedOn: string | null; synthetic: boolean; version: number };

async function outletHead(q: Db, id: string, lock = false): Promise<OutletHead> {
  const [r] = await q.query<Raw>(
    `SELECT o.*, to_char(o.planned_open_on, 'YYYY-MM-DD') AS d_planned, to_char(o.opened_on, 'YYYY-MM-DD') AS d_opened, to_char(o.closed_on, 'YYYY-MM-DD') AS d_closed FROM outlet o WHERE o.id = $1 ${lock ? "FOR UPDATE" : ""}`, [id]);
  if (!r) throw new AppError("not_found");
  return { id: r.id as string, contractId: r.contract_id as string, organizationId: r.organization_id as string, brandId: r.brand_id as string, stationId: r.station_id as string, name: r.name as string, status: r.status as OutletState,
    plannedOpenOn: dayOf(r.d_planned), openedOn: dayOf(r.d_opened), closedOn: dayOf(r.d_closed), synthetic: r.is_synthetic as boolean, version: r.row_version as number };
}

/** The people of a contract: the tenant's PIC and the mandate holder of the station. */
async function parties(q: Db, organizationId: string, stationId: string): Promise<string[]> {
  const rows = await q.query<{ account_id: string }>(
    `SELECT account_id FROM membership WHERE organization_id = $1 AND is_pic AND ends_at IS NULL
     UNION SELECT mb.account_id FROM mandate md JOIN membership mb ON mb.id = md.membership_id WHERE md.station_id = $2 AND ${MANDATE_OPEN}`, [organizationId, stationId]);
  return rows.map((r) => r.account_id);
}

// ------------------------------------------------------------------ onboarding and opening

const onboardSchema = z.object({ name: z.string().trim().min(3, "validation.too_short").max(160, "validation.too_long").optional().or(z.literal("")), plannedOpenOn: day.optional().or(z.literal("")) });

/**
 * Starts the preparation of an outlet under a signed or active contract. One outlet per contract
 * chain: a renewal continues the outlet of the first contract and starts none.
 */
export async function onboardOutlet(actor: SessionActor, contractId: unknown, input: unknown = {}, ctx: RequestContext = {}): Promise<{ id: string }> {
  const id = parse(uuid, contractId).toLowerCase();
  const v = parse(onboardSchema, input);
  const seen = await contractRef(db, id);
  await authorizeScoped(db, actor, "monitoring.record", seen, ctx, { type: "contract", id });
  return transaction(async (tx) => {
    const c = await contractRef(tx, id, true);
    if (c.predecessorId) throw new AppError("contract_state", { detail: "renewal_continues_outlet" });
    if (!canOnboard(c.status)) throw new AppError("contract_state", { detail: c.status });
    if (v.plannedOpenOn && v.plannedOpenOn < c.from) throw new AppError("invalid_input", { fieldErrors: { plannedOpenOn: "validation.date_before_period" } });
    const [names] = await tx.query<{ brand_id: string; brand: string; number: string }>(
      "SELECT o.brand_id, b.name AS brand, s.number FROM opportunity o JOIN brand b ON b.id = o.brand_id, station s WHERE o.id = $1 AND s.id = $2", [c.opportunityId, c.stationId]);
    try {
      const [row] = await tx.query<{ id: string }>(
        "INSERT INTO outlet (contract_id, organization_id, brand_id, station_id, name, planned_open_on, is_synthetic, created_by, created_role) VALUES ($1, $2, $3, $4, $5, $6::date, $7, $8, $9) RETURNING id",
        [id, c.organizationId, names.brand_id, c.stationId, v.name || `${names.brand} • SPBU ${names.number}`.slice(0, 160), v.plannedOpenOn || null, c.synthetic, actor.accountId, actor.role]);
      await recordAudit(tx, { action: "outlet.onboard", objectType: "outlet", objectId: row.id, actor: who(actor), organizationId: c.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { contract: id, plannedOpenOn: v.plannedOpenOn || null } });
      for (const a of (await parties(tx, c.organizationId, c.stationId)).filter((x) => x !== actor.accountId)) await notify(tx, a, "notification.outlet_onboarding", { number: c.number }, outletLink(row.id));
      return { id: row.id };
    } catch (e) {
      if (isUniqueViolation(e)) throw new AppError("conflict", { detail: "outlet_exists" });
      throw e;
    }
  });
}

const stepSchema = z.object({ step: z.enum(OUTLET_STEPS, { error: "validation.invalid" }), doneOn: day, note: optionalText(500) });

/** Records one preparation step as done on a day. A step is recorded once; nothing here opens the outlet. */
export async function recordOutletStep(actor: SessionActor, outletId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ step: OutletStep; remaining: OutletStep[] }> {
  const id = parse(uuid, outletId).toLowerCase();
  const v = parse(stepSchema, input);
  const seen = await outletHead(db, id);
  await authorizeScoped(db, actor, "monitoring.record", seen, ctx, { type: "outlet", id });
  return transaction(async (tx) => {
    const o = await outletHead(tx, id, true);
    if (o.status !== "onboarding") throw new AppError("conflict", { detail: "outlet_already_open" });
    if (v.doneOn > (await dbToday(tx))) throw new AppError("invalid_input", { fieldErrors: { doneOn: "validation.date_not_future" } });
    const done = await tx.query<{ step: OutletStep }>("INSERT INTO outlet_step (outlet_id, step, done_on, note, recorded_by, recorded_role) VALUES ($1, $2, $3::date, $4, $5, $6) ON CONFLICT DO NOTHING RETURNING step", [id, v.step, v.doneOn, v.note || null, actor.accountId, actor.role]);
    if (done.length === 0) throw new AppError("conflict", { detail: "step_already_recorded" });
    await tx.query("UPDATE outlet SET updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id]);
    await recordAudit(tx, { action: "outlet.step", objectType: "outlet", objectId: id, actor: who(actor), organizationId: o.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { step: v.step, doneOn: v.doneOn } });
    const have = (await tx.query<{ step: OutletStep }>("SELECT step FROM outlet_step WHERE outlet_id = $1", [id])).map((r) => r.step);
    return { step: v.step, remaining: OUTLET_STEPS.filter((s) => !have.includes(s)) };
  });
}

const openingSchema = z.object({ opened: day, outlet: uuid.optional(), note: optionalText(1000) });

/**
 * Records the day the outlet opened (POST /contracts/{id}/openings). Open to the people who can see
 * the outlet: NFR, the tenant's organisation, the mandate holder. The contract must be active;
 * a signed or won contract is not an operating outlet (BR-085).
 */
export async function recordOpening(actor: SessionActor, contractId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<{ openingId: string; outletId: string; openedOn: string }> {
  const id = parse(uuid, contractId).toLowerCase();
  const v = parse(openingSchema, input);
  const seen = await contractRef(db, id);
  await authorizeScoped(db, actor, "monitoring.record", seen, ctx, { type: "contract", id });
  return transaction(async (tx) => {
    const made = await recordOpeningIn(tx, actor, id, { openedOn: v.opened, note: v.note || undefined, outlet: v.outlet }, ctx, expectedVersion);
    for (const a of (await parties(tx, seen.organizationId, seen.stationId)).filter((x) => x !== actor.accountId)) await notify(tx, a, "notification.outlet_opened", { number: seen.number }, outletLink(made.outletId));
    if (!isNfr(actor)) await notifyRole(tx, "officer", "notification.outlet_opened", { number: seen.number }, outletLink(made.outletId));
    return { openingId: made.openingId, outletId: made.outletId, openedOn: made.operationalOn };
  });
}

// ------------------------------------------------------------------ observation

const amount = z.number({ error: "validation.number" }).int("validation.number").min(0, "validation.number").max(1_000_000_000_000, "validation.number");
const observationSchema = z.object({
  observed: day, status: z.enum(OBSERVATION_STATES, { error: "validation.invalid" }), note: optionalText(1000),
  turnover: amount.optional(), turnoverPeriod: z.enum(TURNOVER_PERIODS, { error: "validation.invalid" }).optional().or(z.literal("")), shareTurnover: z.boolean().optional(),
});

/**
 * Records what was seen at the outlet on a day (POST /outlets/{id}/observations). The form is
 * complete without a turnover figure: none is ever required, and an absent one is stored as
 * absent (BR-089). Only the tenant states its own turnover, and decides whether NFR may read it.
 */
export async function recordObservation(actor: SessionActor, outletId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<{ id: string; outletStatus: OutletState }> {
  const id = parse(uuid, outletId).toLowerCase();
  const v = parse(observationSchema, input);
  const seen = await outletHead(db, id);
  const side = await authorizeScoped(db, actor, "monitoring.record", seen, ctx, { type: "outlet", id });
  return transaction(async (tx) => {
    const o = await outletHead(tx, id, true);
    if (expectedVersion !== undefined && o.version !== expectedVersion) throw new AppError("version_mismatch");
    const turnover = v.turnover ?? null;
    const problem = observationProblem({ outletStatus: o.status, openedOn: o.openedOn, observedOn: v.observed, today: await dbToday(tx), status: v.status, side, turnover, turnoverPeriod: v.turnoverPeriod || null, shareTurnover: v.shareTurnover === true });
    if (problem) throw new AppError("invalid_input", { fieldErrors: { [problem.field]: problem.message } });
    const [newer] = await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM outlet_observation WHERE outlet_id = $1 AND observed_on > $2::date", [id, v.observed]);
    const [row] = await tx.query<{ id: string }>(
      "INSERT INTO outlet_observation (outlet_id, observed_on, status, note, turnover, turnover_period, turnover_shared, side, recorded_by, recorded_role) VALUES ($1, $2::date, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id",
      [id, v.observed, v.status, v.note || null, turnover, v.turnoverPeriod || null, turnover !== null && v.shareTurnover === true, side, actor.accountId, actor.role]);
    const next = stateAfterObservation(o.status, v.status as ObservationState, newer.n === 0);
    if (next !== o.status) {
      await tx.query("UPDATE outlet SET status = $2::text, closed_on = CASE WHEN $2::text = 'closed' THEN $3::date ELSE NULL END, updated_at = now(), row_version = row_version + 1 WHERE id = $1", [id, next, v.observed]);
      for (const a of (await parties(tx, o.organizationId, o.stationId)).filter((x) => x !== actor.accountId)) await notify(tx, a, "notification.outlet_status", { name: o.name, status: next }, outletLink(id));
      if (!isNfr(actor)) await notifyRole(tx, "officer", "notification.outlet_status", { name: o.name, status: next }, outletLink(id));
    }
    // The audit row says that a figure was given, never the figure itself.
    await recordAudit(tx, { action: "outlet.observation", objectType: "outlet", objectId: id, actor: who(actor), organizationId: o.organizationId, outcome: "success", requestId: ctx.requestId,
      metadata: { observation: row.id, observedOn: v.observed, status: v.status, turnoverGiven: turnover !== null, outletStatus: next } });
    return { id: row.id, outletStatus: next };
  });
}

// ------------------------------------------------------------------ commercial issues

const issueSchema = z.object({
  kind: z.enum(ISSUE_KINDS, { error: "validation.invalid" }), severity: z.enum(ISSUE_SEVERITIES, { error: "validation.invalid" }),
  title: z.string({ error: "validation.required" }).trim().min(5, "validation.too_short").max(160, "validation.too_long"),
  description: z.string({ error: "validation.required" }).trim().min(10, "validation.too_short").max(2000, "validation.too_long"),
});

/** Raises a commercial issue on a contract. Open to its parties and to NFR; everybody on the contract is told. */
export async function raiseIssue(actor: SessionActor, contractId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ id: string }> {
  const id = parse(uuid, contractId).toLowerCase();
  const v = parse(issueSchema, input);
  const c = await contractRef(db, id);
  const side = await authorizeScoped(db, actor, "issue.raise", c, ctx, { type: "contract", id });
  return transaction(async (tx) => {
    const [outlet] = await tx.query<{ id: string }>("SELECT id FROM outlet WHERE contract_id = $1", [c.rootId]);
    const [row] = await tx.query<{ id: string }>(
      "INSERT INTO commercial_issue (contract_id, outlet_id, kind, severity, title, description, side, raised_by, raised_role) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id",
      [id, outlet?.id ?? null, v.kind, v.severity, v.title, v.description, side, actor.accountId, actor.role]);
    await recordAudit(tx, { action: "issue.raise", objectType: "commercial_issue", objectId: row.id, actor: who(actor), organizationId: c.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { contract: id, kind: v.kind, severity: v.severity } });
    for (const a of (await parties(tx, c.organizationId, c.stationId)).filter((x) => x !== actor.accountId)) await notify(tx, a, "notification.issue_raised", { number: c.number }, contractLink(id));
    if (!isNfr(actor)) await notifyRole(tx, "officer", "notification.issue_raised", { number: c.number }, contractLink(id));
    return { id: row.id };
  });
}

const handleSchema = z.object({ status: z.enum(["in_progress", "resolved"], { error: "validation.invalid" }), resolution: optionalText(2000) });

/** Takes up or closes an issue (NFR). Closing states how it was resolved. */
export async function handleIssue(actor: SessionActor, issueId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<{ status: IssueState }> {
  const id = parse(uuid, issueId).toLowerCase();
  const v = parse(handleSchema, input);
  const [seen] = await db.query<{ contract_id: string }>("SELECT contract_id FROM commercial_issue WHERE id = $1", [id]);
  if (!seen) throw new AppError("not_found");
  const c = await contractRef(db, seen.contract_id);
  await authorizeScoped(db, actor, "issue.handle", c, ctx, { type: "commercial_issue", id }, false);
  if (v.status === "resolved" && (v.resolution ?? "").length < 5) throw new AppError("invalid_input", { fieldErrors: { resolution: "validation.reason" } });
  return transaction(async (tx) => {
    const [row] = await tx.query<{ status: IssueState; row_version: number; raised_by: string | null }>("SELECT status, row_version, raised_by FROM commercial_issue WHERE id = $1 FOR UPDATE", [id]);
    if (expectedVersion !== undefined && row.row_version !== expectedVersion) throw new AppError("version_mismatch");
    const problem = issueTransitionProblem(row.status, v.status);
    if (problem) throw new AppError(problem === "issue_closed" ? "issue_closed" : "conflict", { detail: problem });
    await tx.query(
      "UPDATE commercial_issue SET status = $2::text, handled_by = $3::uuid, resolution = CASE WHEN $2::text = 'resolved' THEN $4::text ELSE NULL END, resolved_by = CASE WHEN $2::text = 'resolved' THEN $3::uuid ELSE NULL END, resolved_at = CASE WHEN $2::text = 'resolved' THEN now() ELSE NULL END, updated_at = now(), row_version = row_version + 1 WHERE id = $1",
      [id, v.status, actor.accountId, v.resolution || null]);
    await recordAudit(tx, { action: "issue.handle", objectType: "commercial_issue", objectId: id, actor: who(actor), organizationId: c.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { from: row.status, to: v.status } });
    for (const a of new Set([...(await parties(tx, c.organizationId, c.stationId)), row.raised_by].filter((x): x is string => !!x && x !== actor.accountId))) await notify(tx, a, `notification.issue_${v.status}`, { number: c.number }, contractLink(c.id));
    return { status: v.status };
  });
}

// ------------------------------------------------------------------ renewal intent and reminders

const intentSchema = z.object({ intent: z.enum(["renew", "not_renew"], { error: "validation.invalid" }), reason: optionalText(1000) });

/**
 * A side says whether it means to renew. It commits nothing and can be changed until a renewal is
 * signed: the renewal itself is a new contract on the adjacent period.
 */
export async function stateRenewalIntent(actor: SessionActor, contractId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ side: Side; intent: "renew" | "not_renew" }> {
  const id = parse(uuid, contractId).toLowerCase();
  const v = parse(intentSchema, input);
  const seen = await contractRef(db, id);
  const side = await authorizeScoped(db, actor, "renewal.intent", seen, ctx, { type: "contract", id });
  if (v.intent === "not_renew" && (v.reason ?? "").length < 5) throw new AppError("invalid_input", { fieldErrors: { reason: "validation.reason" } });
  return transaction(async (tx) => {
    const c = await contractRef(tx, id, true);
    if (c.status !== "signed" && c.status !== "active") throw new AppError("contract_state", { detail: c.status });
    await tx.query(
      "INSERT INTO renewal_intent (contract_id, side, intent, reason, account_id) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (contract_id, side) DO UPDATE SET intent = EXCLUDED.intent, reason = EXCLUDED.reason, account_id = EXCLUDED.account_id, decided_at = now()",
      [id, side, v.intent, v.reason || null, actor.accountId]);
    await recordAudit(tx, { action: "renewal.intent", objectType: "contract", objectId: id, actor: who(actor), organizationId: c.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { side, intent: v.intent } });
    for (const a of (await parties(tx, c.organizationId, c.stationId)).filter((x) => x !== actor.accountId)) await notify(tx, a, `notification.renewal_${v.intent}`, { number: c.number }, contractLink(id));
    if (!isNfr(actor)) await notifyRole(tx, "officer", `notification.renewal_${v.intent}`, { number: c.number }, contractLink(id));
    return { side, intent: v.intent };
  });
}

/**
 * The periodic check of monitoring: reminds the parties and NFR of contracts that approach their
 * end. A reminder goes out once per contract and threshold; running it again changes nothing.
 */
export async function runMonitoringClock(): Promise<{ reminders: number }> {
  const p = await activeParameter("monitoring");
  const widest = Math.max(...p.params.reminderDays);
  const due = await db.query<Raw>(
    `SELECT c.id, c.number, c.organization_id, c.station_id, (c.period_to - current_date)::int AS days_left,
            coalesce((SELECT array_agg(r.threshold_days) FROM contract_reminder r WHERE r.contract_id = c.id), '{}') AS sent
     FROM contract c WHERE c.status IN ('signed', 'active') AND c.period_to > current_date AND c.period_to - current_date <= $1
       AND NOT EXISTS (SELECT 1 FROM contract n WHERE n.predecessor_id = c.id AND n.status IN ('signed', 'active'))`, [widest]);
  let reminders = 0;
  for (const c of due) {
    const send = reminderDue(c.days_left as number, p.params.reminderDays, (c.sent as number[]).map(Number));
    if (!send) continue;
    reminders += await transaction(async (tx) => {
      // The row of the threshold being sent decides: whoever inserts it sends the reminder.
      const won = await tx.query("INSERT INTO contract_reminder (contract_id, threshold_days, days_left, parameter_ref) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING threshold_days", [c.id, send.send, c.days_left, p.ref]);
      if (won.length === 0) return 0;
      for (const t of send.cover.filter((x) => x !== send.send)) await tx.query("INSERT INTO contract_reminder (contract_id, threshold_days, days_left, parameter_ref) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING", [c.id, t, c.days_left, p.ref]);
      const params = { number: c.number as string, days: c.days_left as number };
      for (const a of await parties(tx, c.organization_id as string, c.station_id as string)) await notify(tx, a, "notification.contract_expiring", params, contractLink(c.id as string));
      await notifyRole(tx, "officer", "notification.contract_expiring", params, contractLink(c.id as string));
      await recordAudit(tx, { action: "contract.reminder", objectType: "contract", objectId: c.id as string, actor: null, organizationId: c.organization_id as string, outcome: "success", metadata: { threshold: send.send, daysLeft: c.days_left as number, parameter: p.ref } });
      return 1;
    });
  }
  return { reminders };
}

// ------------------------------------------------------------------ reading

export type OutletSummary = {
  id: string; name: string; status: OutletState; tenantName: string; brandName: string; stationId: string; stationNumber: string; stationName: string; contractId: string; contractNumber: string;
  plannedOpenOn: string | null; openedOn: string | null; closedOn: string | null; lastObservedOn: string | null; lastObservedStatus: ObservationState | null;
  /** Operating or paused, and nobody looked for longer than the parameter allows (or ever). */
  stale: boolean; openIssues: number; stepsDone: number; synthetic: boolean;
};
const toSummary = (r: Raw, staleDays: number, today: string): OutletSummary => {
  const last = dayOf(r.d_last);
  const live = r.status === "operating" || r.status === "paused";
  return {
    id: r.id as string, name: r.name as string, status: r.status as OutletState, tenantName: r.tenant as string, brandName: r.brand as string, stationId: r.station_id as string, stationNumber: r.station_number as string, stationName: r.station_name as string,
    contractId: r.contract_id as string, contractNumber: r.contract_number as string, plannedOpenOn: dayOf(r.d_planned), openedOn: dayOf(r.d_opened), closedOn: dayOf(r.d_closed), lastObservedOn: last,
    lastObservedStatus: (r.last_status as ObservationState) ?? null, stale: live && daysBetween(last ?? dayOf(r.d_opened) ?? today, today) > staleDays, openIssues: Number(r.open_issues), stepsDone: Number(r.steps_done), synthetic: r.is_synthetic as boolean,
  };
};
const SUMMARY = `
  SELECT o.id, o.name, o.status, o.station_id, o.contract_id, o.is_synthetic, org.name AS tenant, b.name AS brand, s.number AS station_number, s.name AS station_name, c.number AS contract_number,
         to_char(o.planned_open_on, 'YYYY-MM-DD') AS d_planned, to_char(o.opened_on, 'YYYY-MM-DD') AS d_opened, to_char(o.closed_on, 'YYYY-MM-DD') AS d_closed,
         to_char(lo.observed_on, 'YYYY-MM-DD') AS d_last, lo.status AS last_status,
         (SELECT count(*) FROM commercial_issue i WHERE i.outlet_id = o.id AND i.status <> 'resolved') AS open_issues,
         (SELECT count(*) FROM outlet_step st WHERE st.outlet_id = o.id) AS steps_done
  FROM outlet o JOIN organization org ON org.id = o.organization_id JOIN brand b ON b.id = o.brand_id JOIN station s ON s.id = o.station_id JOIN contract c ON c.id = o.contract_id
  LEFT JOIN LATERAL (SELECT observed_on, status FROM outlet_observation ob WHERE ob.outlet_id = o.id ORDER BY observed_on DESC, recorded_at DESC LIMIT 1) lo ON true`;

/** The outlets of the reader's scope, newest first. */
export async function listOutlets(actor: SessionActor, filter: { status?: string; organization?: string } = {}): Promise<OutletSummary[]> {
  if (actor.role === "admin") return [];
  const scope = scopeSql(actor, "o.organization_id", "o.station_id", 1);
  const params = [...scope.params];
  const conds = [scope.where];
  if (filter.status) { params.push(filter.status); conds.push(`o.status = $${params.length}`); }
  if (filter.organization) { params.push(filter.organization); conds.push(`o.organization_id = $${params.length}`); }
  const [p, today] = [await activeParameter("monitoring"), await dbToday(db)];
  const rows = await db.query<Raw>(`${SUMMARY} WHERE ${conds.join(" AND ")} ORDER BY o.created_at DESC LIMIT 500`, params);
  return rows.map((r) => toSummary(r, p.params.observationStaleDays, today));
}

export type ObservationView = {
  id: string; observedOn: string; status: ObservationState; note: string | null; side: Side; recordedByName: string | null; recordedRole: string; recordedAt: Date;
  /** "value": the reader may see the figure. "given_not_shared": a figure exists, the reader may not see it. "none": no figure was given, which is not zero. "hidden": the reader learns nothing. */
  turnover: { state: "value"; amount: number; period: string; shared: boolean } | { state: "given_not_shared" | "none" | "hidden" };
};
export type IssueView = { id: string; contractId: string; contractNumber: string; kind: string; severity: string; title: string; description: string; status: IssueState; side: string; raisedByName: string | null; resolution: string | null; createdAt: Date; resolvedAt: Date | null; version: number };
export type OutletView = OutletSummary & {
  steps: { step: OutletStep; doneOn: string | null; note: string | null; recordedByName: string | null }[];
  opening: { id: string; openedOn: string; note: string | null; recordedByName: string | null; recordedRole: string; createdAt: Date } | null;
  observations: ObservationView[];
  issues: IssueView[];
  /** The contracts that cover this outlet: the first one and its renewals. */
  contracts: { id: string; number: string; status: string; from: string; to: string }[];
  contractStatus: string; side: Side; today: string; version: number;
  can: { recordStep: boolean; recordOpening: boolean; observe: boolean; stateTurnover: boolean; raiseIssue: boolean; handleIssue: boolean };
};

const ISSUES = `SELECT i.*, c.number AS contract_number, a.name AS raised_by_name FROM commercial_issue i JOIN contract c ON c.id = i.contract_id LEFT JOIN account a ON a.id = i.raised_by`;
const toIssue = (r: Raw): IssueView => ({ id: r.id as string, contractId: r.contract_id as string, contractNumber: r.contract_number as string, kind: r.kind as string, severity: r.severity as string, title: r.title as string, description: r.description as string,
  status: r.status as IssueState, side: r.side as string, raisedByName: (r.raised_by_name as string) ?? null, resolution: (r.resolution as string) ?? null, createdAt: r.created_at as Date, resolvedAt: (r.resolved_at as Date) ?? null, version: r.row_version as number });

export async function getOutlet(actor: SessionActor, outletId: unknown, ctx: RequestContext = {}): Promise<OutletView> {
  const id = parse(uuid, outletId).toLowerCase();
  const o = await outletHead(db, id);
  const side = await authorizeScoped(db, actor, "monitoring.read", o, ctx, { type: "outlet", id });
  const [p, today] = [await activeParameter("monitoring"), await dbToday(db)];
  const [summary] = await db.query<Raw>(`${SUMMARY} WHERE o.id = $1`, [id]);
  const steps = await db.query<Raw>("SELECT st.step, to_char(st.done_on, 'YYYY-MM-DD') AS d_done, st.note, a.name FROM outlet_step st LEFT JOIN account a ON a.id = st.recorded_by WHERE st.outlet_id = $1", [id]);
  const [opening] = await db.query<Raw>("SELECT op.id, to_char(op.opened_on, 'YYYY-MM-DD') AS d_opened, op.note, op.recorded_role, op.created_at, a.name FROM opening op LEFT JOIN account a ON a.id = op.recorded_by WHERE op.outlet_id = $1", [id]);
  const observations = await db.query<Raw>("SELECT ob.*, to_char(ob.observed_on, 'YYYY-MM-DD') AS d_observed, a.name FROM outlet_observation ob LEFT JOIN account a ON a.id = ob.recorded_by WHERE ob.outlet_id = $1 ORDER BY ob.observed_on DESC, ob.recorded_at DESC LIMIT 200", [id]);
  const contracts = await db.query<Raw>(
    `WITH RECURSIVE down AS (SELECT id FROM contract WHERE id = $1 UNION ALL SELECT n.id FROM contract n JOIN down ON n.predecessor_id = down.id WHERE n.status <> 'cancelled')
     SELECT c.id, c.number, c.status, to_char(c.period_from, 'YYYY-MM-DD') AS d_from, to_char(c.period_to, 'YYYY-MM-DD') AS d_to FROM down JOIN contract c ON c.id = down.id ORDER BY c.period_from`, [o.contractId]);
  const issues = await db.query<Raw>(`${ISSUES} WHERE i.outlet_id = $1 OR i.contract_id = ANY($2::uuid[]) ORDER BY (i.status = 'resolved'), i.created_at DESC LIMIT 100`, [id, contracts.map((c) => c.id)]);
  const first = contracts[0];
  const record = side === "nfr" || side === "tenant" || side === "dealer";
  return {
    ...toSummary(summary, p.params.observationStaleDays, today),
    steps: OUTLET_STEPS.map((step) => { const s = steps.find((x) => x.step === step); return { step, doneOn: dayOf(s?.d_done), note: (s?.note as string) ?? null, recordedByName: (s?.name as string) ?? null }; }),
    opening: opening ? { id: opening.id as string, openedOn: opening.d_opened as string, note: (opening.note as string) ?? null, recordedByName: (opening.name as string) ?? null, recordedRole: opening.recorded_role as string, createdAt: opening.created_at as Date } : null,
    observations: observations.map((ob) => {
      const given = ob.turnover !== null && ob.turnover !== undefined;
      const see = turnoverVisibility(side, ob.turnover_shared as boolean);
      return {
        id: ob.id as string, observedOn: ob.d_observed as string, status: ob.status as ObservationState, note: (ob.note as string) ?? null, side: ob.side as Side, recordedByName: (ob.name as string) ?? null, recordedRole: ob.recorded_role as string, recordedAt: ob.recorded_at as Date,
        turnover: see === "hidden" ? { state: "hidden" } : !given ? { state: "none" } : see === "value" ? { state: "value", amount: Number(ob.turnover), period: ob.turnover_period as string, shared: ob.turnover_shared as boolean } : { state: "given_not_shared" },
      };
    }),
    issues: issues.map(toIssue),
    contracts: contracts.map((c) => ({ id: c.id as string, number: c.number as string, status: c.status as string, from: c.d_from as string, to: c.d_to as string })),
    contractStatus: first.status as string, side, today, version: o.version,
    can: {
      recordStep: record && o.status === "onboarding", recordOpening: record && o.status === "onboarding" && first.status === "active", observe: record && o.status !== "closed",
      stateTurnover: side === "tenant", raiseIssue: record, handleIssue: side === "nfr",
    },
  };
}

/** The outlet being prepared or running under a contract chain, if any. */
export async function outletOfContract(actor: SessionActor, contractId: unknown, ctx: RequestContext = {}): Promise<{ id: string; status: OutletState; name: string } | null> {
  const c = await contractRef(db, parse(uuid, contractId).toLowerCase());
  await authorizeScoped(db, actor, "monitoring.read", c, ctx, { type: "contract", id: c.id });
  const [o] = await db.query<{ id: string; status: OutletState; name: string }>("SELECT id, status, name FROM outlet WHERE contract_id = $1", [c.rootId]);
  return o ?? null;
}

/** Commercial issues of the reader's scope, open ones first. */
export async function listIssues(actor: SessionActor, filter: { open?: boolean; contract?: string } = {}): Promise<IssueView[]> {
  if (actor.role === "admin") return [];
  const scope = scopeSql(actor, "c.organization_id", "c.station_id", 1);
  let one = "";
  if (filter.contract) { scope.params.push(filter.contract); one = `AND i.contract_id = $${scope.params.length}`; }
  const rows = await db.query<Raw>(`${ISSUES} WHERE ${scope.where} ${one} ${filter.open ? "AND i.status <> 'resolved'" : ""} ORDER BY (i.status = 'resolved'), CASE i.severity WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, i.created_at DESC LIMIT 300`, scope.params);
  return rows.map(toIssue);
}

export type ContractWatch = {
  id: string; number: string; status: string; tenantName: string; brandName: string; stationNumber: string; stationName: string; from: string; to: string; annualRent: number;
  /** Days to the first day the space is free again; zero or less once the period is over. */
  daysLeft: number;
  renewal: RenewalState; successor: { id: string; number: string; status: string } | null;
  intents: { side: Side; intent: "renew" | "not_renew"; reason: string | null }[];
  remindersSent: number[]; openIssues: number; outlet: { id: string; status: OutletState } | null; isRenewal: boolean; synthetic: boolean;
  can: { stateIntent: boolean; myIntent: "renew" | "not_renew" | null };
};

/**
 * Contract monitoring: every signed, active or ended contract of the reader's scope with the days
 * left, where it stands on renewal and what is open on it. Ended contracts stay listed, so a
 * contract that lapsed without a decision is seen and not silently dropped.
 */
export async function listContractWatch(actor: SessionActor, filter: { withinDays?: number; contract?: string } = {}): Promise<{ items: ContractWatch[]; windowDays: number; reminderDays: number[]; parameter: { ref: string; label: "demo" | "approved" } }> {
  const p = await activeParameter("monitoring");
  const parameter = { ref: p.ref, label: p.label };
  if (actor.role === "admin") return { items: [], windowDays: p.params.renewalWindowDays, reminderDays: p.params.reminderDays, parameter };
  const scope = scopeSql(actor, "c.organization_id", "c.station_id", 1);
  const params = [...scope.params];
  let within = "";
  if (filter.withinDays !== undefined) { params.push(filter.withinDays); within = `AND c.status IN ('signed', 'active') AND c.period_to - current_date BETWEEN 1 AND $${params.length}`; }
  if (filter.contract) { params.push(filter.contract); within += ` AND c.id = $${params.length}`; }
  const rows = await db.query<Raw>(
    `SELECT c.id, c.number, c.status, c.annual_rent, c.predecessor_id, c.is_synthetic, c.organization_id, c.station_id, org.name AS tenant, b.name AS brand, s.number AS station_number, s.name AS station_name,
            to_char(c.period_from, 'YYYY-MM-DD') AS d_from, to_char(c.period_to, 'YYYY-MM-DD') AS d_to, (c.period_to - current_date)::int AS days_left,
            n.id AS next_id, n.number AS next_number, n.status AS next_status,
            coalesce((SELECT json_agg(json_build_object('side', ri.side, 'intent', ri.intent, 'reason', ri.reason) ORDER BY ri.side) FROM renewal_intent ri WHERE ri.contract_id = c.id), '[]') AS intents,
            coalesce((SELECT array_agg(r.threshold_days ORDER BY r.threshold_days DESC) FROM contract_reminder r WHERE r.contract_id = c.id), '{}') AS sent,
            (SELECT count(*) FROM commercial_issue i WHERE i.contract_id = c.id AND i.status <> 'resolved') AS open_issues
     FROM contract c JOIN organization org ON org.id = c.organization_id JOIN station s ON s.id = c.station_id JOIN opportunity op ON op.id = c.opportunity_id JOIN brand b ON b.id = op.brand_id
     LEFT JOIN LATERAL (SELECT id, number, status FROM contract x WHERE x.predecessor_id = c.id AND x.status <> 'cancelled' ORDER BY x.created_at DESC LIMIT 1) n ON true
     WHERE c.status IN ('signed', 'active', 'expired', 'terminated') AND ${scope.where} ${within}
     ORDER BY (c.status IN ('signed', 'active')) DESC, c.period_to LIMIT 500`, params);
  const outlets = await db.query<Raw>(
    `WITH RECURSIVE chain AS (SELECT o.id AS outlet_id, o.status, o.contract_id FROM outlet o UNION ALL SELECT ch.outlet_id, ch.status, n.id FROM contract n JOIN chain ch ON n.predecessor_id = ch.contract_id)
     SELECT contract_id, outlet_id, status FROM chain WHERE contract_id = ANY($1::uuid[])`, [rows.map((r) => r.id)]);
  const side = isNfr(actor) ? "nfr" : actor.role === "tenant" ? "tenant" : "dealer";
  const items = rows.map((r): ContractWatch => {
    const intents = (r.intents as { side: Side; intent: "renew" | "not_renew"; reason: string | null }[]) ?? [];
    const inForce = r.status === "signed" || r.status === "active";
    const o = outlets.find((x) => x.contract_id === r.id);
    const mine = intents.find((x) => x.side === side)?.intent ?? null;
    // Only the tenant's PIC speaks for the tenant; the policy decides again when the intent is stated.
    const maySpeak = inForce && !r.next_id && (isNfr(actor) || (actor.role === "tenant" && actor.isPic) || actor.role === "dealer");
    return {
      id: r.id as string, number: r.number as string, status: r.status as string, tenantName: r.tenant as string, brandName: r.brand as string, stationNumber: r.station_number as string, stationName: r.station_name as string,
      from: r.d_from as string, to: r.d_to as string, annualRent: Number(r.annual_rent), daysLeft: r.days_left as number,
      renewal: renewalState({ inForce, ended: !inForce, daysLeft: r.days_left as number, windowDays: p.params.renewalWindowDays, successor: (r.next_status as string) ?? null, intents: intents.map((x) => x.intent) }),
      successor: r.next_id ? { id: r.next_id as string, number: r.next_number as string, status: r.next_status as string } : null, intents, remindersSent: ((r.sent as number[]) ?? []).map(Number), openIssues: Number(r.open_issues),
      outlet: o ? { id: o.outlet_id as string, status: o.status as OutletState } : null, isRenewal: r.predecessor_id !== null, synthetic: r.is_synthetic as boolean, can: { stateIntent: maySpeak, myIntent: mine },
    };
  });
  return { items, windowDays: p.params.renewalWindowDays, reminderDays: p.params.reminderDays, parameter };
}

export type Retention = {
  /** Contracts whose agreed period ran to its end: the ones that could have been renewed. Ended early by a Manager is not among them. */
  eligible: number; renewed: number; declined: number; lapsed: number;
  /** Still running inside the renewal window with nothing decided. */
  pending: number; inProgress: number;
  /** renewed / eligible, or null when nothing has reached its end yet. Never shown as 0%. */
  rate: number | null; endedEarly: number;
};

/** Tenant retention over the reader's scope, from the same rows as the contract watch. */
export function retentionOf(items: readonly ContractWatch[]): Retention {
  const reached = items.filter((c) => c.status === "expired" || (c.renewal === "renewed" && c.status !== "terminated"));
  const renewed = reached.filter((c) => c.renewal === "renewed").length;
  return {
    eligible: reached.length, renewed, declined: reached.filter((c) => c.renewal === "declined").length, lapsed: reached.filter((c) => c.renewal === "lapsed").length,
    pending: items.filter((c) => c.renewal === "pending").length, inProgress: items.filter((c) => c.renewal === "in_progress").length,
    rate: reached.length === 0 ? null : renewed / reached.length, endedEarly: items.filter((c) => c.status === "terminated").length,
  };
}

export type ExpansionEntry = { at: string; kind: "contract_signed" | "outlet_opened" | "renewal_signed" | "outlet_closed"; contractNumber: string; stationNumber: string; stationName: string; brandName: string; tenantName: string };

/**
 * Expansion history made in this workspace: signatures, openings, renewals and closures in the
 * reader's scope, oldest first. It starts with the first contract recorded here: outlets a brand
 * ran before that are the tenant's own outlet list, not a history of this platform.
 */
export async function expansionHistory(actor: SessionActor, filter: { organization?: string } = {}): Promise<{ entries: ExpansionEntry[]; since: string | null; ownNetwork: number }> {
  if (actor.role === "admin") return { entries: [], since: null, ownNetwork: 0 };
  const scope = scopeSql(actor, "c.organization_id", "c.station_id", 1);
  const params = [...scope.params];
  let org = "";
  if (filter.organization) { params.push(filter.organization); org = `AND c.organization_id = $${params.length}`; }
  const rows = await db.query<Raw>(
    `SELECT * FROM (
       SELECT to_char(c.signed_on, 'YYYY-MM-DD') AS at, CASE WHEN c.predecessor_id IS NULL THEN 'contract_signed' ELSE 'renewal_signed' END AS kind, c.number, c.organization_id, c.station_id, c.opportunity_id FROM contract c WHERE c.signed_on IS NOT NULL AND ${scope.where} ${org}
       UNION ALL SELECT to_char(op.opened_on, 'YYYY-MM-DD'), 'outlet_opened', c.number, c.organization_id, c.station_id, c.opportunity_id FROM opening op JOIN contract c ON c.id = op.contract_id WHERE ${scope.where} ${org}
       UNION ALL SELECT to_char(o.closed_on, 'YYYY-MM-DD'), 'outlet_closed', c.number, c.organization_id, c.station_id, c.opportunity_id FROM outlet o JOIN contract c ON c.id = o.contract_id WHERE o.closed_on IS NOT NULL AND ${scope.where} ${org}
     ) e
     ORDER BY e.at, e.kind LIMIT 1000`, params);
  // The tenant's own outlet list (M3) is a separate thing: it is counted, never merged into the history.
  const own = actor.role === "tenant" && actor.organizationId
    ? Number((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM brand_outlet bo JOIN brand b ON b.id = bo.brand_id WHERE b.organization_id = $1 AND bo.status = 'active'", [actor.organizationId]))[0].n) : 0;
  const entries = rows.map((r): ExpansionEntry => ({ at: r.at as string, kind: r.kind as ExpansionEntry["kind"], contractNumber: r.number as string, stationNumber: "", stationName: "", brandName: "", tenantName: "" }));
  return { entries: await named(rows, entries), since: entries[0]?.at ?? null, ownNetwork: own };
}

/** Fills the station, tenant and brand names of an expansion history. */
async function named(rows: Raw[], entries: ExpansionEntry[]): Promise<ExpansionEntry[]> {
  if (rows.length === 0) return entries;
  const stations = await db.query<{ id: string; number: string; name: string }>("SELECT id, number, name FROM station WHERE id = ANY($1::uuid[])", [[...new Set(rows.map((r) => r.station_id as string))]]);
  const orgs = await db.query<{ id: string; name: string }>("SELECT id, name FROM organization WHERE id = ANY($1::uuid[])", [[...new Set(rows.map((r) => r.organization_id as string))]]);
  const brands = await db.query<{ id: string; name: string }>("SELECT o.id, b.name FROM opportunity o JOIN brand b ON b.id = o.brand_id WHERE o.id = ANY($1::uuid[])", [[...new Set(rows.map((r) => r.opportunity_id as string))]]);
  return entries.map((e, i) => {
    const s = stations.find((x) => x.id === rows[i].station_id);
    return { ...e, stationNumber: s?.number ?? "", stationName: s?.name ?? "", tenantName: orgs.find((x) => x.id === rows[i].organization_id)?.name ?? "", brandName: brands.find((x) => x.id === rows[i].opportunity_id)?.name ?? "" };
  });
}
