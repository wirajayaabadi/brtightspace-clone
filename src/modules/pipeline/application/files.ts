/**
 * Private files (closes G08 for documents of the pipeline): proposal PDFs, attachments of
 * messages, evidence of surveys and opportunities, and since M5 the documents of a contract.
 *
 * There is no link that works on its own. A file is read through the application, by a signed-in
 * account, and the right to read is decided again at every request from the object the file is
 * attached to: a proposal's recipient, a thread's present participants, the parties of an
 * opportunity, the parties of a contract (its tenant organisation, the present mandate holder of
 * its station, NFR). A right that ended a moment ago no longer opens the file, whatever address the
 * reader kept. Every read and every refusal is logged per file.
 *
 * Content is kept on local disk under FILE_STORAGE_DIR (default var/files), outside the web root
 * and outside the repository. Object storage is a deployment matter (see TECHNICAL_DEBT).
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { recordAudit } from "../../../shared/audit.ts";
import { db, type Db, transaction, type Tx } from "../../../shared/db.ts";
import { AppError } from "../../../shared/errors.ts";
import { parse, uuid, z } from "../../../shared/validation.ts";
import { authorize, type RequestContext, type SessionActor } from "../../platform/index.ts";
import { opportunityAccess, opportunityScope } from "./opportunities.ts";

type Raw = Record<string, unknown>;
const isNfr = (a: SessionActor): boolean => a.role === "officer" || a.role === "manager";

export const FILE_MAX_BYTES = 10 * 1024 * 1024;
export const FILE_UPLOAD_MINUTES = 15;
/** Kinds a person may upload. Each is checked against the first bytes of the content. */
export const FILE_MEDIA_TYPES: Record<string, (b: Buffer) => boolean> = {
  "application/pdf": (b) => b.subarray(0, 5).toString("latin1") === "%PDF-",
  "image/png": (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  "image/jpeg": (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  // Text must be text: no NUL byte in the first kilobyte.
  "text/plain": (b) => !b.subarray(0, 1024).includes(0),
  "text/csv": (b) => !b.subarray(0, 1024).includes(0),
};
/** Purposes a person may upload for. The others are written by the system only. */
export const UPLOAD_PURPOSES = ["message_attachment", "survey_evidence", "opportunity_evidence", "contract_document", "contract_signed"] as const;
/** Documents of a contract are uploaded by NFR only, and only in these kinds: a contract text is a PDF, a signed copy a PDF or a scan. */
export const CONTRACT_UPLOADS: Record<string, readonly string[]> = { contract_document: ["application/pdf"], contract_signed: ["application/pdf", "image/png", "image/jpeg"] };

const storageDir = (): string => path.resolve(/* turbopackIgnore: true */ process.env.FILE_STORAGE_DIR ?? "var/files");
// The folder is chosen at run time. The `turbopackIgnore` marks below tell the bundler not to trace the project for it.
const pathOf = (id: string): string => path.join(/* turbopackIgnore: true */ storageDir(), id.slice(0, 2), id);
function writeBytes(id: string, bytes: Buffer): void {
  fs.mkdirSync(path.dirname(pathOf(id)), { recursive: true, mode: 0o700 });
  fs.writeFileSync(pathOf(id), bytes, { mode: 0o600 });
}
const sha256 = (bytes: Buffer): string => crypto.createHash("sha256").update(bytes).digest("hex");

const registerSchema = z.object({
  name: z.string({ error: "validation.required" }).trim().min(1, "validation.required").max(200, "validation.too_long").regex(/^[^\\/\u0000-\u001f]+$/, "validation.invalid"),
  mediaType: z.string({ error: "validation.required" }).trim().toLowerCase().min(3, "validation.required").max(120, "validation.too_long"),
  size: z.number({ error: "validation.number" }).int("validation.number").min(1, "validation.number"),
  purpose: z.enum(UPLOAD_PURPOSES, { error: "validation.invalid" }),
});

/**
 * Announces a file (POST /files). Nothing is readable yet: the content must arrive at the returned
 * address within the upload window and be confirmed with `completeFile`.
 */
export async function registerFile(actor: SessionActor, input: unknown, ctx: RequestContext = {}): Promise<{ id: string; uploadPath: string; expires: Date }> {
  await authorize(db, actor, "file.upload", {}, ctx, { type: "file" });
  const v = parse(registerSchema, input);
  if (!(v.mediaType in FILE_MEDIA_TYPES)) throw new AppError("file_rejected", { detail: "media_type", fieldErrors: { mediaType: "validation.file_type" } });
  if (v.purpose in CONTRACT_UPLOADS) {
    await authorize(db, actor, "contract.draft", {}, ctx, { type: "file" });
    if (!CONTRACT_UPLOADS[v.purpose].includes(v.mediaType)) throw new AppError("file_rejected", { detail: "media_type", fieldErrors: { mediaType: "validation.file_type" } });
  }
  if (v.size > FILE_MAX_BYTES) throw new AppError("file_rejected", { detail: "size", fieldErrors: { size: "validation.file_size" } });
  const [row] = await db.query<{ id: string; upload_expires: Date }>(
    `INSERT INTO file_object (purpose, name, media_type, size_bytes, owner_account, organization_id, upload_expires) VALUES ($1, $2, $3, $4, $5, $6, now() + make_interval(mins => $7)) RETURNING id, upload_expires`,
    [v.purpose, v.name, v.mediaType, v.size, actor.accountId, actor.organizationId, FILE_UPLOAD_MINUTES]);
  return { id: row.id, uploadPath: `/api/v1/files/${row.id}/content`, expires: row.upload_expires };
}

/** Receives the content of an announced file. Only its owner, only while pending, only inside the window. */
export async function receiveContent(actor: SessionActor, fileId: unknown, bytes: Buffer, ctx: RequestContext = {}): Promise<void> {
  const id = parse(uuid, fileId);
  await authorize(db, actor, "file.upload", {}, ctx, { type: "file", id });
  const [f] = await db.query<Raw>("SELECT * FROM file_object WHERE id = $1", [id]);
  if (!f || f.owner_account !== actor.accountId) throw new AppError("not_found");
  if (f.state !== "pending" || (f.upload_expires as Date).getTime() <= Date.now()) throw new AppError("file_state");
  if (bytes.length !== Number(f.size_bytes)) throw new AppError("file_rejected", { detail: "size_mismatch" });
  if (!FILE_MEDIA_TYPES[f.media_type as string]?.(bytes)) throw new AppError("file_rejected", { detail: "content_mismatch" });
  writeBytes(id, bytes);
}

/** Confirms that the content arrived whole (POST /files/{id}/complete). From now on the file can be attached. */
export async function completeFile(actor: SessionActor, fileId: unknown, ctx: RequestContext = {}): Promise<{ state: "ready" }> {
  const id = parse(uuid, fileId);
  await authorize(db, actor, "file.upload", {}, ctx, { type: "file", id });
  const [f] = await db.query<Raw>("SELECT * FROM file_object WHERE id = $1", [id]);
  if (!f || f.owner_account !== actor.accountId) throw new AppError("not_found");
  if (f.state === "ready") return { state: "ready" };
  if (f.state !== "pending") throw new AppError("file_state");
  if (!fs.existsSync(/* turbopackIgnore: true */ pathOf(id))) throw new AppError("file_state", { detail: "no_content" });
  const bytes = fs.readFileSync(/* turbopackIgnore: true */ pathOf(id));
  if (bytes.length !== Number(f.size_bytes)) throw new AppError("file_rejected", { detail: "size_mismatch" });
  await db.query("UPDATE file_object SET state = 'ready', sha256 = $2, completed_at = now() WHERE id = $1 AND state = 'pending'", [id, sha256(bytes)]);
  await recordAudit(db, { action: "file.complete", objectType: "file", objectId: id, actor: { accountId: actor.accountId, role: actor.role }, organizationId: actor.organizationId, outcome: "success", requestId: ctx.requestId, metadata: { purpose: f.purpose as string, size: bytes.length } });
  return { state: "ready" };
}

/** Stores a file the system produced (a proposal PDF), already attached to its object. */
export async function storeSystemFile(tx: Tx, f: { purpose: "proposal_snapshot" | "simulation_export" | "contract_document"; name: string; mediaType: string; bytes: Buffer; objectType: "proposal" | "simulation" | "contract"; objectId: string; owner: string; organizationId: string | null }): Promise<string> {
  const [row] = await tx.query<{ id: string }>(
    `INSERT INTO file_object (purpose, name, media_type, size_bytes, sha256, state, object_type, object_id, owner_account, organization_id, upload_expires, completed_at)
     VALUES ($1, $2, $3, $4, $5, 'ready', $6, $7, $8, $9, now(), now()) RETURNING id`,
    [f.purpose, f.name, f.mediaType, f.bytes.length, sha256(f.bytes), f.objectType, f.objectId, f.owner, f.organizationId]);
  writeBytes(row.id, f.bytes);
  return row.id;
}

/** Attaches a ready, still unattached file of the actor to an object. One file, one object. */
export async function attachFile(tx: Tx, actor: SessionActor, fileId: string, purpose: (typeof UPLOAD_PURPOSES)[number], objectType: "message" | "opportunity" | "activity" | "contract", objectId: string): Promise<void> {
  const [f] = await tx.query<Raw>("SELECT * FROM file_object WHERE id = $1 FOR UPDATE", [fileId]);
  if (!f || f.owner_account !== actor.accountId) throw new AppError("invalid_input", { fieldErrors: { file: "validation.file_unknown" } });
  if (f.state !== "ready" || f.object_id !== null || f.purpose !== purpose) throw new AppError("file_state");
  await tx.query("UPDATE file_object SET object_type = $2, object_id = $3 WHERE id = $1", [fileId, objectType, objectId]);
}

/** Why the reader may read the file, or null. Decided from the present state of the object the file hangs on. */
async function readingRight(q: Db, actor: SessionActor, f: Raw, ctx: RequestContext): Promise<string | null> {
  if (actor.role === "admin") return null;
  if (f.object_type === null) return f.owner_account === actor.accountId ? "owner" : null;
  const objectId = f.object_id as string;
  if (f.object_type === "proposal") {
    const [p] = await q.query<Raw>("SELECT recipient_org, status, pdf_file FROM proposal WHERE id = $1", [objectId]);
    if (!p) return null;
    if (isNfr(actor)) return "nfr";
    // The recipient reads the document of a version that was sent to it and has not been withdrawn.
    return actor.role === "tenant" && actor.organizationId === p.recipient_org && (p.status === "sent" || p.status === "superseded") && p.pdf_file === f.id ? "recipient" : null;
  }
  if (f.object_type === "message") {
    const [m] = await q.query<Raw>(
      `SELECT t.opportunity_id FROM message m JOIN thread t ON t.id = m.thread_id JOIN thread_participant p ON p.thread_id = t.id AND p.account_id = $2 AND p.removed_at IS NULL WHERE m.id = $1`, [objectId, actor.accountId]);
    if (!m) return null;
    try { await opportunityAccess(q, actor, await opportunityScope(q, m.opportunity_id as string), ctx); } catch { return null; }
    return "participant";
  }
  if (f.object_type === "opportunity" || f.object_type === "activity") {
    const [o] = f.object_type === "opportunity" ? [{ opportunity_id: objectId, audience: "parties" }] : await q.query<Raw>("SELECT opportunity_id, audience FROM opportunity_activity WHERE id = $1", [objectId]);
    if (!o) return null;
    try {
      const access = await opportunityAccess(q, actor, await opportunityScope(q, o.opportunity_id as string), ctx);
      return o.audience === "internal" && access.party !== "nfr" ? null : "party";
    } catch { return null; }
  }
  if (f.object_type === "contract") {
    // Decided from what is true now: the organisation the reader belongs to, the mandate it holds at this moment,
    // and whether NFR took the document version back. Nothing is remembered from an earlier request.
    const [c] = await q.query<Raw>(
      `SELECT c.organization_id, c.station_id, (SELECT d.state FROM contract_document d WHERE d.file_id = $2) AS document_state FROM contract c WHERE c.id = $1`, [objectId, f.id]);
    if (!c) return null;
    if (isNfr(actor)) return "nfr";
    if (c.document_state === "withdrawn" || c.document_state === null) return null;
    if (actor.role === "tenant") return actor.organizationId === c.organization_id ? "tenant_party" : null;
    if (actor.role === "dealer" && actor.membershipId && actor.isPic) {
      const [m] = await q.query(
        `SELECT 1 FROM mandate md JOIN membership mb ON mb.id = md.membership_id
         WHERE md.station_id = $1 AND md.membership_id = $2 AND md.action = 'station.manage' AND md.revoked_at IS NULL AND md.starts_at <= now() AND (md.ends_at IS NULL OR md.ends_at > now()) AND mb.ends_at IS NULL`, [c.station_id, actor.membershipId]);
      return m ? "mandate_holder" : null;
    }
    return null;
  }
  if (f.object_type === "simulation") {
    const [s] = await q.query<Raw>("SELECT organization_id FROM simulation WHERE id = $1", [objectId]);
    return s && actor.role === "tenant" && actor.organizationId === s.organization_id ? "owner_organization" : null;
  }
  return null;
}

export type FileMeta = { id: string; name: string; mediaType: string; size: number; purpose: string; sha256: string };

async function decide(actor: SessionActor, fileId: unknown, ctx: RequestContext): Promise<FileMeta> {
  const id = parse(uuid, fileId);
  const [f] = await db.query<Raw>("SELECT * FROM file_object WHERE id = $1", [id]);
  if (!f) throw new AppError("not_found");
  const right = f.state === "ready" ? await readingRight(db, actor, f, ctx) : null;
  await db.query("INSERT INTO file_access (file_id, account_id, account_role, outcome, reason) VALUES ($1, $2, $3, $4, $5)", [id, actor.accountId, actor.role, right ? "granted" : "denied", right ?? (f.state === "ready" ? "no_right" : `state_${f.state as string}`)]);
  // Not readable and not existing look the same from outside.
  if (!right) throw new AppError("not_found");
  return { id, name: f.name as string, mediaType: f.media_type as string, size: Number(f.size_bytes), purpose: f.purpose as string, sha256: f.sha256 as string };
}

/**
 * GET /files/{id}/access. Answers where to read the file. The address is not a key: it is the
 * application's own content route, which decides the right again when it is opened.
 */
export async function fileAccess(actor: SessionActor, fileId: unknown, ctx: RequestContext = {}): Promise<{ downloadPath: string; expires: Date; file: FileMeta }> {
  const file = await decide(actor, fileId, ctx);
  return { downloadPath: `/api/v1/files/${file.id}/content`, expires: new Date(Date.now() + 5 * 60_000), file };
}

/** The content, for a reader who has the right at this moment. */
export async function readFile(actor: SessionActor, fileId: unknown, ctx: RequestContext = {}): Promise<{ file: FileMeta; bytes: Buffer }> {
  const file = await decide(actor, fileId, ctx);
  if (!fs.existsSync(/* turbopackIgnore: true */ pathOf(file.id))) throw new AppError("file_state", { detail: "content_missing" });
  const bytes = fs.readFileSync(/* turbopackIgnore: true */ pathOf(file.id));
  // What is handed out is what was stored.
  if (sha256(bytes) !== file.sha256) throw new AppError("file_state", { detail: "content_changed" });
  return { file, bytes };
}

/** Who read a file and who was refused, for NFR on a proposal or contract document and for the owner of an upload. */
export async function fileHistory(actor: SessionActor, fileId: unknown, ctx: RequestContext = {}): Promise<{ at: Date; accountName: string | null; role: string | null; outcome: string; reason: string | null }[]> {
  const id = parse(uuid, fileId);
  const [f] = await db.query<Raw>("SELECT owner_account, object_type FROM file_object WHERE id = $1", [id]);
  if (!f) throw new AppError("not_found");
  void ctx;
  if (!(f.owner_account === actor.accountId || (isNfr(actor) && (f.object_type === "proposal" || f.object_type === "contract")))) throw new AppError("not_found");
  return (await db.query<Raw>("SELECT a.at, a.account_role, a.outcome, a.reason, c.name FROM file_access a LEFT JOIN account c ON c.id = a.account_id WHERE a.file_id = $1 ORDER BY a.at DESC, a.id DESC LIMIT 100", [id]))
    .map((r) => ({ at: r.at as Date, accountName: (r.name as string) ?? null, role: (r.account_role as string) ?? null, outcome: r.outcome as string, reason: (r.reason as string) ?? null }));
}

/** Removes an upload that was never attached. Attached files stay with their object. */
export async function removeFile(actor: SessionActor, fileId: unknown, ctx: RequestContext = {}): Promise<void> {
  const id = parse(uuid, fileId);
  await transaction(async (tx) => {
    const [f] = await tx.query<Raw>("SELECT * FROM file_object WHERE id = $1 FOR UPDATE", [id]);
    if (!f || f.owner_account !== actor.accountId) throw new AppError("not_found");
    if (f.object_id !== null || f.state === "removed") throw new AppError("file_state");
    await tx.query("UPDATE file_object SET state = 'removed', removed_at = now() WHERE id = $1", [id]);
    await recordAudit(tx, { action: "file.remove", objectType: "file", objectId: id, actor: { accountId: actor.accountId, role: actor.role }, organizationId: actor.organizationId, outcome: "success", requestId: ctx.requestId });
  });
  fs.rmSync(pathOf(id), { force: true });
}
