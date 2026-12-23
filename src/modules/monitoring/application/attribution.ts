/**
 * Business attribution (M6-4 • BI-04, BR-088).
 *
 * Each opened outlet gets one classification with its reason: BrightMatch Generated, BrightMatch
 * Assisted, Organic or Unknown. The classification is decided by NFR, and only one the recorded
 * trail supports is accepted; without a sufficient trail the answer is Unknown. The evidence the
 * decision was taken on is stored with it. A classification describes how the lead arrived: it is
 * not proof that the platform caused the opening.
 */
import { recordAudit } from "../../../shared/audit.ts";
import { db, type Db, transaction } from "../../../shared/db.ts";
import { AppError } from "../../../shared/errors.ts";
import { parse, uuid, z } from "../../../shared/validation.ts";
import { authorize, type RequestContext, type SessionActor } from "../../platform/index.ts";
import { type AttributionEvidence, type Channel, CHANNELS, missingFor, suggestedChannel, supportedChannels } from "../domain/reports.ts";
import { who } from "./scope.ts";

type Raw = Record<string, unknown>;

const EVIDENCE = `
  SELECT op.id, op.outlet_id, op.contract_id, to_char(op.opened_on, 'YYYY-MM-DD') AS opened, c.number, c.organization_id, to_char(c.signed_on, 'YYYY-MM-DD') AS signed,
         ot.name AS outlet_name, b.name AS brand, org.name AS tenant, s.number AS station_number, s.name AS station_name,
         o.id AS opportunity_id, o.lead_source, to_char(o.created_at::date, 'YYYY-MM-DD') AS lead_on, o.created_role,
         EXISTS (SELECT 1 FROM opportunity_unit ou JOIN match_result m ON m.id = ou.result_id JOIN match_run r ON r.id = m.run_id WHERE ou.opportunity_id = o.id AND r.mode = 'official' AND r.created_at <= o.created_at) AS from_reco,
         EXISTS (SELECT 1 FROM plan p WHERE p.brand_id = o.brand_id AND p.created_at <= o.created_at) AS plan_before,
         (SELECT to_char(min(pr.sent_at)::date, 'YYYY-MM-DD') FROM proposal_item pi JOIN proposal pr ON pr.id = pi.proposal_id WHERE pi.opportunity_id = o.id AND pr.sent_at IS NOT NULL AND (c.signed_at IS NULL OR pr.sent_at <= c.signed_at)) AS proposal_on,
         EXISTS (SELECT 1 FROM proposal_item pi JOIN proposal pr ON pr.id = pi.proposal_id WHERE pi.opportunity_id = o.id AND pr.sent_at IS NOT NULL AND pi.response = 'accepted' AND (c.signed_at IS NULL OR pi.responded_at <= c.signed_at)) AS proposal_accepted,
         EXISTS (SELECT 1 FROM award aw WHERE aw.opportunity_id = o.id AND aw.status IN ('selected', 'accepted')) AS bid_awarded,
         (SELECT count(*)::int FROM attribution a WHERE a.opening_id = op.id) AS decisions,
         cur.channel, cur.reason, cur.created_at AS decided_at, acc.name AS decided_by
  FROM opening op JOIN contract c ON c.id = op.contract_id JOIN opportunity o ON o.id = c.opportunity_id JOIN outlet ot ON ot.id = op.outlet_id
  JOIN brand b ON b.id = o.brand_id JOIN organization org ON org.id = c.organization_id JOIN station s ON s.id = c.station_id
  LEFT JOIN attribution cur ON cur.opening_id = op.id AND cur.status = 'current' LEFT JOIN account acc ON acc.id = cur.decided_by`;

const toEvidence = (r: Raw): AttributionEvidence => ({
  leadSource: r.lead_source as string, leadRecordedOn: r.lead_on as string, leadRecordedRole: r.created_role as string, fromRecommendation: r.from_reco as boolean, planBeforeLead: r.plan_before as boolean,
  proposalSentOn: (r.proposal_on as string) ?? null, proposalAccepted: r.proposal_accepted as boolean, bidAwarded: r.bid_awarded as boolean, signedOn: (r.signed as string) ?? null, openedOn: r.opened as string,
});

export type AttributionView = {
  openingId: string; outletId: string; outletName: string; contractId: string; contractNumber: string; brandName: string; tenantName: string; stationNumber: string; stationName: string; openedOn: string;
  evidence: AttributionEvidence;
  /** What the trail supports, and the first of them. "Unknown" is always open. */
  supported: Channel[]; suggested: Channel;
  /** Per classification the trail does not support: what is missing. */
  missing: Partial<Record<Channel, string>>;
  current: { channel: Channel; reason: string; decidedBy: string | null; decidedAt: Date } | null;
  /** One more than the number of decisions on record: the version a new decision is checked against. */
  version: number;
};

const toView = (r: Raw): AttributionView => {
  const evidence = toEvidence(r);
  const missing: Partial<Record<Channel, string>> = {};
  for (const c of CHANNELS) { const m = missingFor(evidence, c); if (m) missing[c] = m; }
  return {
    openingId: r.id as string, outletId: r.outlet_id as string, outletName: r.outlet_name as string, contractId: r.contract_id as string, contractNumber: r.number as string, brandName: r.brand as string, tenantName: r.tenant as string,
    stationNumber: r.station_number as string, stationName: r.station_name as string, openedOn: r.opened as string, evidence, supported: supportedChannels(evidence), suggested: suggestedChannel(evidence), missing,
    current: r.channel ? { channel: r.channel as Channel, reason: r.reason as string, decidedBy: (r.decided_by as string) ?? null, decidedAt: r.decided_at as Date } : null, version: (r.decisions as number) + 1,
  };
};

async function load(q: Db, openingId: string): Promise<Raw> {
  const [r] = await q.query<Raw>(`${EVIDENCE} WHERE op.id = $1`, [openingId]);
  if (!r) throw new AppError("not_found");
  return r;
}

/** The trail of one opening and where its classification stands. NFR only. */
export async function getAttribution(actor: SessionActor, openingId: unknown, ctx: RequestContext = {}): Promise<AttributionView> {
  const id = parse(uuid, openingId).toLowerCase();
  await authorize(db, actor, "attribution.decide", {}, ctx, { type: "opening", id });
  return toView(await load(db, id));
}

/** Every opened outlet with its classification or the fact that none was decided yet. Newest opening first. */
export async function listAttributions(actor: SessionActor, ctx: RequestContext = {}): Promise<AttributionView[]> {
  await authorize(db, actor, "attribution.decide", {}, ctx, { type: "opening" });
  return (await db.query<Raw>(`${EVIDENCE} ORDER BY op.opened_on DESC, op.created_at DESC LIMIT 500`)).map(toView);
}

const decisionSchema = z.object({
  channel: z.enum(CHANNELS, { error: "validation.invalid" }),
  reason: z.string({ error: "validation.reason" }).trim().min(5, "validation.reason").max(1000, "validation.reason"),
});

/**
 * Records the classification of an opening (POST /openings/{id}/attribution). A classification
 * the trail does not support is refused, naming what is missing; "unknown" is always accepted.
 * The same decision sent again changes nothing.
 */
export async function decideAttribution(actor: SessionActor, openingId: unknown, input: unknown, ctx: RequestContext = {}, expectedVersion?: number): Promise<{ state: Channel; id: string; replayed: boolean }> {
  const id = parse(uuid, openingId).toLowerCase();
  const v = parse(decisionSchema, input);
  await authorize(db, actor, "attribution.decide", {}, ctx, { type: "opening", id });
  const seen = await load(db, id);
  type Outcome = { state: Channel; id: string; replayed: boolean } | { refused: string };
  const out = await transaction(async (tx): Promise<Outcome> => {
    // Decisions on one opening are taken one after another.
    await tx.query("SELECT id FROM contract WHERE id = $1 FOR UPDATE", [seen.contract_id]);
    const r = await load(tx, id);
    const view = toView(r);
    if (view.current && view.current.channel === v.channel && view.current.reason === v.reason) {
      const [cur] = await tx.query<{ id: string }>("SELECT id FROM attribution WHERE opening_id = $1 AND status = 'current'", [id]);
      return { state: v.channel, id: cur.id, replayed: true };
    }
    if (expectedVersion !== undefined && expectedVersion !== view.version) throw new AppError("version_mismatch");
    if (!view.supported.includes(v.channel)) {
      // The refusal is returned, not thrown, so that its audit row is kept.
      const refused = view.missing[v.channel] ?? "unsupported";
      await recordAudit(tx, { action: "attribution.decide", objectType: "opening", objectId: id, actor: who(actor), organizationId: r.organization_id as string, outcome: "denied", reason: refused, requestId: ctx.requestId, metadata: { channel: v.channel, leadSource: view.evidence.leadSource } });
      return { refused };
    }
    await tx.query("UPDATE attribution SET status = 'superseded', superseded_at = now() WHERE opening_id = $1 AND status = 'current'", [id]);
    const [row] = await tx.query<{ id: string }>(
      "INSERT INTO attribution (opening_id, channel, reason, evidence, suggested, decided_by, decided_role) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id",
      [id, v.channel, v.reason, JSON.stringify({ ...view.evidence, supported: view.supported }), view.suggested, actor.accountId, actor.role]);
    await recordAudit(tx, { action: "attribution.decide", objectType: "opening", objectId: id, actor: who(actor), organizationId: r.organization_id as string, outcome: "success", reason: v.reason, requestId: ctx.requestId, metadata: { channel: v.channel, suggested: view.suggested, previous: view.current?.channel ?? null, leadSource: view.evidence.leadSource } });
    return { state: v.channel, id: row.id, replayed: false };
  });
  if ("refused" in out) throw new AppError("invalid_input", { detail: `attribution_${out.refused}`, fieldErrors: { channel: `validation.attribution_${out.refused}` } });
  return out;
}

/** The decisions taken on an opening, newest first. */
export async function attributionHistory(actor: SessionActor, openingId: unknown, ctx: RequestContext = {}): Promise<{ channel: Channel; reason: string; suggested: Channel; status: "current" | "superseded"; decidedBy: string | null; decidedAt: Date }[]> {
  const id = parse(uuid, openingId).toLowerCase();
  await authorize(db, actor, "attribution.decide", {}, ctx, { type: "opening", id });
  const rows = await db.query<Raw>("SELECT a.channel, a.reason, a.suggested, a.status, a.created_at, acc.name FROM attribution a LEFT JOIN account acc ON acc.id = a.decided_by WHERE a.opening_id = $1 ORDER BY a.created_at DESC", [id]);
  return rows.map((r) => ({ channel: r.channel as Channel, reason: r.reason as string, suggested: r.suggested as Channel, status: r.status as "current" | "superseded", decidedBy: (r.name as string) ?? null, decidedAt: r.created_at as Date }));
}
