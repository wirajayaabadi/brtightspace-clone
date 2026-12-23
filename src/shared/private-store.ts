/**
 * Where the content of private files is kept (TD-66, TD-81): contract documents, signed copies,
 * proposal PDFs, attachments and evidence. Two stores with one shape:
 *
 * - `disk`: a folder of the server (FILE_STORAGE_DIR, default var/files). The default, and what every
 *   test run uses.
 * - `r2`: a private Cloudflare R2 bucket reached through the S3 API with server-side credentials.
 *   Needed where the server has no lasting disk (a serverless deployment).
 *
 * The store only keeps bytes under the id of the file. It decides nothing about who may read: that
 * stays in the file service, at every request. No address of the bucket is ever handed to a browser,
 * and nothing here makes a link that works on its own.
 *
 * Rules that protect the content:
 * - The private bucket is never the bucket of the public photos (R2_BUCKET).
 * - Files follow the database: a local database never writes to a remote bucket, so a test run or a
 *   local copy cannot leave its files among those of the shared development database.
 * - A store that is asked for but not fully configured refuses to work. It does not fall back to
 *   disk, where the content would be lost without notice.
 * Credential values are never logged.
 */
import fs from "node:fs";
import path from "node:path";
import { AwsClient } from "aws4fetch";
import { isLocalHost } from "./db-connection.ts";
import { AppError } from "./errors.ts";

export type PrivateStore = {
  kind: "disk" | "r2";
  /** Keeps the bytes under the id, replacing what was there. */
  put(id: string, bytes: Buffer): Promise<void>;
  /** The bytes, or null when nothing is kept under the id. A store that does not answer throws. */
  get(id: string): Promise<Buffer | null>;
  remove(id: string): Promise<void>;
};

export type R2Settings = { endpoint: string; bucket: string; accessKeyId: string; secretAccessKey: string };
export type StoragePlan = { kind: "disk"; dir: string; reason: "default" | "local_database" } | { kind: "r2"; r2: R2Settings } | { kind: "refused"; missing: string[] };

const unavailable = (detail: string): AppError => new AppError("unavailable", { detail });

export function diskStore(dir: string): PrivateStore {
  // The folder is chosen at run time. The `turbopackIgnore` marks tell the bundler not to trace the project for it.
  const pathOf = (id: string): string => path.join(/* turbopackIgnore: true */ dir, id.slice(0, 2), id);
  return {
    kind: "disk",
    async put(id, bytes) {
      fs.mkdirSync(path.dirname(pathOf(id)), { recursive: true, mode: 0o700 });
      fs.writeFileSync(pathOf(id), bytes, { mode: 0o600 });
    },
    async get(id) {
      return fs.existsSync(/* turbopackIgnore: true */ pathOf(id)) ? fs.readFileSync(/* turbopackIgnore: true */ pathOf(id)) : null;
    },
    async remove(id) {
      fs.rmSync(pathOf(id), { force: true });
    },
  };
}

/** Object key of a private file: two characters of the id as a folder, like the disk layout. */
export const privateKey = (id: string): string => `brightspace/files/${id.slice(0, 2)}/${id}`;

export function r2Store(s: R2Settings): PrivateStore {
  const aws = new AwsClient({ accessKeyId: s.accessKeyId, secretAccessKey: s.secretAccessKey, service: "s3", region: "auto", retries: 2 });
  const address = (id: string): string => `${s.endpoint.replace(/\/+$/, "")}/${s.bucket}/${privateKey(id)}`;
  // An error answer is a small XML document. It is read to the end: cancelling it stalled the request inside the Next server.
  const drain = async (res: Response): Promise<void> => { await res.arrayBuffer().catch(() => undefined); };
  const call = async (id: string, init: RequestInit): Promise<Response> => {
    try {
      return await aws.fetch(address(id), { ...init, signal: AbortSignal.timeout(20_000) });
    } catch {
      throw unavailable("file_storage");
    }
  };
  return {
    kind: "r2",
    async put(id, bytes) {
      const res = await call(id, { method: "PUT", body: new Uint8Array(bytes), headers: { "Content-Type": "application/octet-stream" } });
      await drain(res);
      if (!res.ok) throw unavailable("file_storage");
    },
    async get(id) {
      const res = await call(id, { method: "GET" });
      if (res.status === 404) { await drain(res); return null; }
      if (!res.ok) { await drain(res); throw unavailable("file_storage"); }
      return Buffer.from(await res.arrayBuffer());
    },
    async remove(id) {
      const res = await call(id, { method: "DELETE" });
      await drain(res);
      if (!res.ok && res.status !== 404) throw unavailable("file_storage");
    },
  };
}

const hostOf = (address: string | undefined): string | null => {
  try { return new URL(address ?? "").hostname; } catch { return null; }
};

/**
 * Decides the store from the environment. Variables: FILE_STORAGE (`disk`, the default, or `r2`),
 * FILE_STORAGE_DIR, R2_ACCOUNT_ID, R2_PRIVATE_BUCKET, and the credentials R2_PRIVATE_ACCESS_KEY_ID and
 * R2_PRIVATE_SECRET_ACCESS_KEY (when absent, those of the photo bucket: R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY).
 * R2_PRIVATE_ENDPOINT replaces the address derived from the account, for a test double.
 */
export function storagePlan(env: Record<string, string | undefined> = process.env): StoragePlan {
  const dir = path.resolve(/* turbopackIgnore: true */ env.FILE_STORAGE_DIR ?? "var/files");
  const wanted = (env.FILE_STORAGE ?? "disk").trim().toLowerCase();
  if (wanted !== "r2") return { kind: "disk", dir, reason: "default" };
  // R2_ACCOUNT_ID is sometimes filled with the whole endpoint address; only its 32 hex characters are used.
  const account = (env.R2_ACCOUNT_ID ?? "").toLowerCase().match(/[0-9a-f]{32}/)?.[0];
  const endpoint = env.R2_PRIVATE_ENDPOINT?.trim() || (account ? `https://${account}.r2.cloudflarestorage.com` : "");
  const bucket = (env.R2_PRIVATE_BUCKET ?? "").trim();
  const accessKeyId = env.R2_PRIVATE_ACCESS_KEY_ID || env.R2_ACCESS_KEY_ID || "";
  const secretAccessKey = env.R2_PRIVATE_SECRET_ACCESS_KEY || env.R2_SECRET_ACCESS_KEY || "";
  const missing = [
    ...(endpoint ? [] : ["R2_ACCOUNT_ID"]),
    ...(bucket ? [] : ["R2_PRIVATE_BUCKET"]),
    ...(bucket && bucket === (env.R2_BUCKET ?? "").trim() ? ["R2_PRIVATE_BUCKET (must not be the photo bucket R2_BUCKET)"] : []),
    ...(accessKeyId ? [] : ["R2_PRIVATE_ACCESS_KEY_ID"]),
    ...(secretAccessKey ? [] : ["R2_PRIVATE_SECRET_ACCESS_KEY"]),
  ];
  if (missing.length) return { kind: "refused", missing };
  const database = hostOf(env.DATABASE_URL), store = hostOf(endpoint);
  if (database !== null && isLocalHost(database) && !(store !== null && isLocalHost(store))) return { kind: "disk", dir, reason: "local_database" };
  return { kind: "r2", r2: { endpoint, bucket, accessKeyId, secretAccessKey } };
}

let cached: { key: string; store: PrivateStore } | undefined;
let told = "";

/** The store of this process. Throws `unavailable` when R2 is asked for but not fully configured. */
export function privateStore(): PrivateStore {
  const e = process.env;
  const key = [e.FILE_STORAGE, e.FILE_STORAGE_DIR, e.R2_ACCOUNT_ID, e.R2_PRIVATE_ENDPOINT, e.R2_PRIVATE_BUCKET, e.R2_BUCKET, e.R2_PRIVATE_ACCESS_KEY_ID, e.R2_PRIVATE_SECRET_ACCESS_KEY, e.R2_ACCESS_KEY_ID, e.R2_SECRET_ACCESS_KEY, hostOf(e.DATABASE_URL)].join("\u0000");
  if (cached?.key === key) return cached.store;
  const plan = storagePlan(e);
  if (plan.kind === "refused") {
    // Names of variables only, once per configuration.
    if (told !== key) { told = key; console.error(`Private file storage: FILE_STORAGE=r2 but not usable. Check: ${plan.missing.join(", ")}.`); }
    throw unavailable("file_storage_not_configured");
  }
  const store = plan.kind === "r2" ? r2Store(plan.r2) : diskStore(plan.dir);
  cached = { key, store };
  return store;
}
