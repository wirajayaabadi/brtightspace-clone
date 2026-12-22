/**
 * Conversations about an opportunity (MSG-01, MSG-02): inbox, thread, participants, messages,
 * read status, notifications, attachments.
 *
 * - A thread is visible to its participants only. Being NFR is not enough; neither is being a
 *   party of the opportunity: one must have been added.
 * - A participant must still be a party of the opportunity at every read and every post. A dealer
 *   whose mandate ended, or a member who left the organisation, no longer opens the thread.
 * - A message is words. It moves no status, makes no hold and approves nothing, whatever it says.
 *   Formal steps are recorded on the opportunity and on the proposal.
 */
import { recordAudit } from "../../../shared/audit.ts";
import { db, type Db, transaction } from "../../../shared/db.ts";
import { AppError } from "../../../shared/errors.ts";
import { parse, uuid, z } from "../../../shared/validation.ts";
import { authorize, notify, type RequestContext, type SessionActor } from "../../platform/index.ts";
import { attachFile } from "./files.ts";
import { addEvent, opportunityAccess, opportunityScope } from "./opportunities.ts";

type Raw = Record<string, unknown>;
const who = (a: SessionActor) => ({ accountId: a.accountId, role: a.role });
export const THREAD_PARTICIPANT_LIMIT = 12;
export const MESSAGE_PAGE = 50;
const MANDATE_OPEN = "md.action = 'station.manage' AND md.revoked_at IS NULL AND md.starts_at <= now() AND (md.ends_at IS NULL OR md.ends_at > now()) AND mb.ends_at IS NULL";

export type PartyAccount = { id: string; name: string; party: "nfr" | "tenant" | "dealer"; organizationName: string | null };

/** Accounts that are a party of the opportunity right now, and may therefore be added to its threads. */
export async function eligibleParticipants(q: Db, opportunityId: string): Promise<PartyAccount[]> {
  const rows = await q.query<Raw>(
    `SELECT a.id, a.name, 'nfr' AS party, NULL::text AS organization_name FROM account a WHERE a.role IN ('officer', 'manager') AND a.state = 'active'
     UNION
     SELECT a.id, a.name, 'tenant', org.name FROM opportunity o JOIN membership mb ON mb.organization_id = o.organization_id AND mb.ends_at IS NULL JOIN account a ON a.id = mb.account_id AND a.state = 'active' AND a.role = 'tenant'
       JOIN organization org ON org.id = o.organization_id WHERE o.id = $1
     UNION
     SELECT a.id, a.name, 'dealer', org.name FROM opportunity_unit ou JOIN mandate md ON md.station_id = ou.station_id JOIN membership mb ON mb.id = md.membership_id JOIN account a ON a.id = mb.account_id AND a.state = 'active'
       JOIN organization org ON org.id = mb.organization_id WHERE ou.opportunity_id = $1 AND ${MANDATE_OPEN}
     ORDER BY party, name`, [opportunityId]);
  return rows.map((r) => ({ id: r.id as string, name: r.name as string, party: r.party as PartyAccount["party"], organizationName: (r.organization_name as string) ?? null }));
}

/** People the caller may invite to a thread of this opportunity. Only for a caller who is a party itself. */
export async function listEligibleParticipants(actor: SessionActor, opportunityId: unknown, ctx: RequestContext = {}): Promise<PartyAccount[]> {
  const id = parse(uuid, opportunityId);
  await opportunityAccess(db, actor, await opportunityScope(db, id), ctx);
  return (await eligibleParticipants(db, id)).filter((p) => p.id !== actor.accountId);
}

const openSchema = z.object({
  opportunity: uuid,
  participants: z.array(uuid, { error: "validation.required" }).min(1, "validation.required").max(THREAD_PARTICIPANT_LIMIT, "validation.too_many"),
  subject: z.string().trim().min(2, "validation.required").max(160, "validation.too_long").optional(),
  body: z.string().trim().max(4000, "validation.too_long").optional(),
});

/** Opens a thread on an opportunity (POST /threads). The caller and everybody it names must be parties of that opportunity. */
export async function openThread(actor: SessionActor, input: unknown, ctx: RequestContext = {}): Promise<{ id: string }> {
  const v = parse(openSchema, input);
  await authorize(db, actor, "thread.participate", {}, ctx, { type: "thread" });
  const scope = await opportunityScope(db, v.opportunity);
  await opportunityAccess(db, actor, scope, ctx);
  return transaction(async (tx) => {
    const eligible = new Map((await eligibleParticipants(tx, v.opportunity)).map((p) => [p.id, p]));
    const me = eligible.get(actor.accountId);
    if (!me) throw new AppError("not_participant");
    const others = [...new Set(v.participants.map((p) => p.toLowerCase()))].filter((p) => p !== actor.accountId);
    if (others.length === 0) throw new AppError("invalid_input", { fieldErrors: { participants: "validation.required" } });
    if (others.some((p) => !eligible.has(p))) throw new AppError("invalid_input", { fieldErrors: { participants: "validation.participant" } });
    const [brand] = await tx.query<{ name: string }>("SELECT br.name FROM opportunity o JOIN brand br ON br.id = o.brand_id WHERE o.id = $1", [v.opportunity]);
    const [row] = await tx.query<{ id: string }>("INSERT INTO thread (opportunity_id, subject, created_by) VALUES ($1, $2, $3) RETURNING id", [v.opportunity, v.subject ?? `Diskusi ${brand.name}`, actor.accountId]);
    await tx.query("INSERT INTO thread_participant (thread_id, account_id, party, added_by, last_read_at) VALUES ($1, $2, $3, $2, now())", [row.id, actor.accountId, me.party]);
    for (const p of others) await tx.query("INSERT INTO thread_participant (thread_id, account_id, party, added_by) VALUES ($1, $2, $3, $4)", [row.id, p, eligible.get(p)?.party, actor.accountId]);
    if (v.body) {
      await tx.query("INSERT INTO message (thread_id, author_account, body) VALUES ($1, $2, $3)", [row.id, actor.accountId, v.body]);
      await tx.query("UPDATE thread SET last_message_at = now() WHERE id = $1", [row.id]);
    }
    // The timeline of the case records that a conversation exists, to its participants' side only: nothing of its content.
    await addEvent(tx, { opportunityId: v.opportunity, kind: "thread_opened", actor, audience: "internal", payload: { thread: row.id, participants: others.length + 1 } });
    await recordAudit(tx, { action: "thread.open", objectType: "thread", objectId: row.id, actor: who(actor), organizationId: scope.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { opportunity: v.opportunity, participants: others.length + 1 } });
    for (const p of others) await notify(tx, p, "notification.thread_opened", {}, `/dashboard/inbox/${row.id}`);
    return row;
  });
}

type Membership = { thread: Raw; party: string; lastReadAt: Date | null };

/**
 * The caller's place in a thread, or "not found". Two things must hold now: the caller is a
 * present participant, and the caller is still a party of the opportunity.
 */
async function membership(q: Db, actor: SessionActor, threadId: string, ctx: RequestContext): Promise<Membership> {
  const [t] = await q.query<Raw>("SELECT * FROM thread WHERE id = $1", [threadId]);
  if (!t) throw new AppError("not_found");
  const [p] = await q.query<Raw>("SELECT party, last_read_at FROM thread_participant WHERE thread_id = $1 AND account_id = $2 AND removed_at IS NULL", [threadId, actor.accountId]);
  const refuse = async (reason: string): Promise<never> => {
    await recordAudit(db, { action: "thread.read", objectType: "thread", objectId: threadId, actor: who(actor), organizationId: actor.organizationId, outcome: "denied", reason, requestId: ctx.requestId });
    throw new AppError("not_found");
  };
  if (!p || actor.role === "admin") return refuse("not_participant");
  if (!(await eligibleParticipants(q, t.opportunity_id as string)).some((e) => e.id === actor.accountId)) return refuse("no_longer_a_party");
  return { thread: t, party: p.party as string, lastReadAt: (p.last_read_at as Date) ?? null };
}

export type ThreadSummary = { id: string; subject: string; opportunityId: string; opportunityLabel: string; lastMessageAt: Date | null; lastAuthor: string | null; lastBody: string | null; unread: number; participants: number; closed: boolean };

/** The caller's inbox: threads it takes part in and is still a party to, latest activity first. */
export async function listThreads(actor: SessionActor, filter: { opportunityId?: string } = {}, ctx: RequestContext = {}): Promise<ThreadSummary[]> {
  await authorize(db, actor, "thread.participate", {}, ctx, { type: "thread" });
  const rows = await db.query<Raw>(
    `SELECT t.id, t.subject, t.opportunity_id, t.last_message_at, t.closed_at, br.name AS brand_name, f.name AS format_name,
            (SELECT count(*)::int FROM thread_participant x WHERE x.thread_id = t.id AND x.removed_at IS NULL) AS participants,
            (SELECT count(*)::int FROM message m WHERE m.thread_id = t.id AND m.author_account <> $1 AND (p.last_read_at IS NULL OR m.sent_at > p.last_read_at)) AS unread,
            last.body AS last_body, last.name AS last_author
     FROM thread_participant p JOIN thread t ON t.id = p.thread_id JOIN opportunity o ON o.id = t.opportunity_id JOIN brand br ON br.id = o.brand_id JOIN business_format f ON f.id = o.format_id
     LEFT JOIN LATERAL (SELECT m.body, a.name FROM message m JOIN account a ON a.id = m.author_account WHERE m.thread_id = t.id ORDER BY m.sent_at DESC, m.id DESC LIMIT 1) last ON true
     WHERE p.account_id = $1 AND p.removed_at IS NULL AND ($2::uuid IS NULL OR t.opportunity_id = $2)
     ORDER BY coalesce(t.last_message_at, t.created_at) DESC LIMIT 200`, [actor.accountId, filter.opportunityId ?? null]);
  const out: ThreadSummary[] = [];
  const party = new Map<string, boolean>();
  for (const r of rows) {
    const opp = r.opportunity_id as string;
    if (!party.has(opp)) party.set(opp, (await eligibleParticipants(db, opp)).some((e) => e.id === actor.accountId));
    if (!party.get(opp)) continue;
    out.push({ id: r.id as string, subject: r.subject as string, opportunityId: opp, opportunityLabel: `${r.brand_name as string} • ${r.format_name as string}`, lastMessageAt: (r.last_message_at as Date) ?? null, lastAuthor: (r.last_author as string) ?? null,
      lastBody: r.last_body ? String(r.last_body).slice(0, 140) : null, unread: r.unread as number, participants: r.participants as number, closed: r.closed_at !== null });
  }
  return out;
}

/** Number of unread messages over all threads of the caller. For the menu badge and the overview. */
export async function unreadCount(actor: SessionActor): Promise<number> {
  if (actor.role === "admin") return 0;
  return (await listThreads(actor)).reduce((sum, t) => sum + t.unread, 0);
}

export type MessageView = { id: string; author: { id: string; name: string; party: string | null }; body: string; sentAt: Date; mine: boolean; file: { id: string; name: string; size: number } | null; unread: boolean };
export type ParticipantView = { id: string; name: string; party: string; organizationName: string | null; lastReadAt: Date | null; active: boolean; stillParty: boolean };
export type ThreadView = {
  id: string; subject: string; opportunityId: string; opportunityLabel: string; closed: boolean;
  participants: ParticipantView[]; messages: MessageView[]; nextCursor: string | null;
  can: { post: boolean; manage: boolean };
};

/**
 * A thread with its messages, oldest first (GET /threads/{id}/messages). `cursor` is the id of the
 * last message already held. Reading does not mark anything as read: `markRead` does.
 */
export async function getThread(actor: SessionActor, threadId: unknown, query: { cursor?: unknown; limit?: unknown } = {}, ctx: RequestContext = {}): Promise<ThreadView> {
  const id = parse(uuid, threadId);
  const m = await membership(db, actor, id, ctx);
  const limit = Math.min(Math.max(Number(query.limit) || MESSAGE_PAGE, 1), 200);
  // The position is compared inside the database: a timestamp read into the application loses its microseconds.
  const cursor = query.cursor ? parse(uuid, query.cursor) : null;
  const rows = await db.query<Raw>(
    `SELECT m.id, m.body, m.sent_at, m.author_account, a.name, p.party, f.id AS file_id, f.name AS file_name, f.size_bytes
     FROM message m JOIN account a ON a.id = m.author_account LEFT JOIN thread_participant p ON p.thread_id = m.thread_id AND p.account_id = m.author_account LEFT JOIN file_object f ON f.id = m.file_id AND f.state = 'ready'
     WHERE m.thread_id = $1 AND ($2::uuid IS NULL OR (m.sent_at, m.id) > (SELECT c.sent_at, c.id FROM message c WHERE c.id = $2 AND c.thread_id = $1)) ORDER BY m.sent_at, m.id LIMIT $3`, [id, cursor, limit + 1]);
  const eligible = new Set((await eligibleParticipants(db, m.thread.opportunity_id as string)).map((e) => e.id));
  const people = await db.query<Raw>(
    `SELECT p.account_id, p.party, p.last_read_at, p.removed_at, a.name, (SELECT org.name FROM membership mb JOIN organization org ON org.id = mb.organization_id WHERE mb.account_id = a.id AND mb.ends_at IS NULL LIMIT 1) AS organization_name
     FROM thread_participant p JOIN account a ON a.id = p.account_id WHERE p.thread_id = $1 ORDER BY p.added_at, a.name`, [id]);
  const [label] = await db.query<Raw>("SELECT br.name AS brand_name, f.name AS format_name FROM opportunity o JOIN brand br ON br.id = o.brand_id JOIN business_format f ON f.id = o.format_id WHERE o.id = $1", [m.thread.opportunity_id]);
  const page = rows.slice(0, limit);
  return {
    id, subject: m.thread.subject as string, opportunityId: m.thread.opportunity_id as string, opportunityLabel: `${label.brand_name as string} • ${label.format_name as string}`, closed: m.thread.closed_at !== null,
    participants: people.map((p) => ({ id: p.account_id as string, name: p.name as string, party: p.party as string, organizationName: (p.organization_name as string) ?? null, lastReadAt: (p.last_read_at as Date) ?? null, active: p.removed_at === null, stillParty: eligible.has(p.account_id as string) })),
    messages: page.map((r) => ({
      id: r.id as string, author: { id: r.author_account as string, name: r.name as string, party: (r.party as string) ?? null }, body: r.body as string, sentAt: r.sent_at as Date, mine: r.author_account === actor.accountId,
      file: r.file_id ? { id: r.file_id as string, name: r.file_name as string, size: Number(r.size_bytes) } : null,
      unread: r.author_account !== actor.accountId && (m.lastReadAt === null || (r.sent_at as Date).getTime() > m.lastReadAt.getTime()),
    })),
    nextCursor: rows.length > limit ? (page[page.length - 1].id as string) : null,
    can: { post: m.thread.closed_at === null, manage: m.thread.closed_at === null && (m.thread.created_by === actor.accountId || m.party === "nfr") },
  };
}

/** Marks the thread as read up to now for the caller. */
export async function markRead(actor: SessionActor, threadId: unknown, ctx: RequestContext = {}): Promise<void> {
  const id = parse(uuid, threadId);
  await membership(db, actor, id, ctx);
  await db.query("UPDATE thread_participant SET last_read_at = now() WHERE thread_id = $1 AND account_id = $2", [id, actor.accountId]);
}

const postSchema = z.object({
  body: z.string({ error: "validation.required" }).trim().min(1, "validation.required").max(4000, "validation.too_long"),
  file: uuid.optional().or(z.literal("")),
});

/**
 * Posts a message (POST /threads/{id}/messages). The message is stored and the other participants
 * are told that there is one. Nothing else happens: no status of the opportunity, the proposal or
 * the unit depends on what a message says.
 */
export async function postMessage(actor: SessionActor, threadId: unknown, input: unknown, ctx: RequestContext = {}): Promise<{ id: string; sentAt: Date }> {
  const id = parse(uuid, threadId);
  const v = parse(postSchema, input);
  await authorize(db, actor, "thread.participate", {}, ctx, { type: "thread", id });
  const m = await membership(db, actor, id, ctx);
  if (m.thread.closed_at !== null) throw new AppError("thread_state");
  return transaction(async (tx) => {
    const [row] = await tx.query<{ id: string; sent_at: Date }>("INSERT INTO message (thread_id, author_account, body) VALUES ($1, $2, $3) RETURNING id, sent_at", [id, actor.accountId, v.body]);
    if (v.file) {
      await attachFile(tx, actor, v.file, "message_attachment", "message", row.id);
      await tx.query("UPDATE message SET file_id = $2 WHERE id = $1", [row.id, v.file]);
    }
    await tx.query("UPDATE thread SET last_message_at = (SELECT sent_at FROM message WHERE id = $2) WHERE id = $1", [id, row.id]);
    await tx.query("UPDATE thread_participant SET last_read_at = (SELECT sent_at FROM message WHERE id = $3) WHERE thread_id = $1 AND account_id = $2", [id, actor.accountId, row.id]);
    const others = await tx.query<{ account_id: string }>("SELECT account_id FROM thread_participant WHERE thread_id = $1 AND removed_at IS NULL AND account_id <> $2", [id, actor.accountId]);
    // The notice says that a message arrived, not what it says.
    for (const o of others) await notify(tx, o.account_id, "notification.message_new", {}, `/dashboard/inbox/${id}`);
    return { id: row.id, sentAt: row.sent_at };
  });
}

const participantSchema = z.object({ account: uuid });

/** Adds a party of the opportunity to the thread. By the person who opened it or an NFR participant. */
export async function addParticipant(actor: SessionActor, threadId: unknown, input: unknown, ctx: RequestContext = {}): Promise<void> {
  const id = parse(uuid, threadId);
  const v = parse(participantSchema, input);
  const m = await membership(db, actor, id, ctx);
  if (!(m.thread.created_by === actor.accountId || m.party === "nfr")) throw new AppError("forbidden");
  if (m.thread.closed_at !== null) throw new AppError("thread_state");
  await transaction(async (tx) => {
    const person = (await eligibleParticipants(tx, m.thread.opportunity_id as string)).find((e) => e.id === v.account);
    if (!person) throw new AppError("invalid_input", { fieldErrors: { account: "validation.participant" } });
    if (Number((await tx.query<{ n: number }>("SELECT count(*)::int AS n FROM thread_participant WHERE thread_id = $1 AND removed_at IS NULL", [id]))[0].n) >= THREAD_PARTICIPANT_LIMIT) throw new AppError("invalid_input", { fieldErrors: { account: "validation.too_many" } });
    // Coming back starts a fresh reading point: what was said while away is unread, not hidden.
    await tx.query(
      `INSERT INTO thread_participant (thread_id, account_id, party, added_by) VALUES ($1, $2, $3, $4)
       ON CONFLICT (thread_id, account_id) DO UPDATE SET removed_at = NULL, removed_by = NULL, added_by = EXCLUDED.added_by, added_at = now()`, [id, v.account, person.party, actor.accountId]);
    await recordAudit(tx, { action: "thread.participant_add", objectType: "thread", objectId: id, actor: who(actor), organizationId: actor.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { account: v.account } });
    await notify(tx, v.account, "notification.thread_opened", {}, `/dashboard/inbox/${id}`);
  });
}

/** Removes a participant, or lets the caller leave. From then on the thread and its history are closed to that account. */
export async function removeParticipant(actor: SessionActor, threadId: unknown, input: unknown, ctx: RequestContext = {}): Promise<void> {
  const id = parse(uuid, threadId);
  const v = parse(participantSchema, input);
  const m = await membership(db, actor, id, ctx);
  const self = v.account === actor.accountId;
  if (!self && !(m.thread.created_by === actor.accountId || m.party === "nfr")) throw new AppError("forbidden");
  await transaction(async (tx) => {
    const active = await tx.query<{ account_id: string }>("SELECT account_id FROM thread_participant WHERE thread_id = $1 AND removed_at IS NULL FOR UPDATE", [id]);
    if (!active.some((a) => a.account_id === v.account)) throw new AppError("not_found");
    // A conversation needs two people.
    if (active.length <= 2) throw new AppError("thread_state", { detail: "last_two" });
    await tx.query("UPDATE thread_participant SET removed_at = now(), removed_by = $3 WHERE thread_id = $1 AND account_id = $2", [id, v.account, actor.accountId]);
    await recordAudit(tx, { action: "thread.participant_remove", objectType: "thread", objectId: id, actor: who(actor), organizationId: actor.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { account: v.account, self } });
  });
}

/** Closes a thread to new messages. History stays readable to its participants. */
export async function closeThread(actor: SessionActor, threadId: unknown, ctx: RequestContext = {}): Promise<void> {
  const id = parse(uuid, threadId);
  const m = await membership(db, actor, id, ctx);
  if (!(m.thread.created_by === actor.accountId || m.party === "nfr")) throw new AppError("forbidden");
  if (m.thread.closed_at !== null) throw new AppError("thread_state");
  await db.query("UPDATE thread SET closed_at = now(), closed_by = $2 WHERE id = $1", [id, actor.accountId]);
  await recordAudit(db, { action: "thread.close", objectType: "thread", objectId: id, actor: who(actor), organizationId: actor.organizationId, outcome: "success", requestId: ctx.requestId });
}
