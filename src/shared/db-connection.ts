/**
 * Turns a database URL into what the driver needs, and enforces the rules for a database that is
 * not on this machine (DEC-391):
 *
 * - a remote host is only reached over verified TLS. Without `sslmode` the plan adds
 *   `sslmode=verify-full`; `disable`, `allow` and `prefer` are refused. `no-verify` (encrypted, server
 *   not verified) is accepted only when written explicitly in the URL;
 * - the transaction pooler of Supabase (port 6543) is refused: the application relies on session
 *   state (search_path) and on multi-statement transactions on one connection;
 * - `search_path=a,b` is not a server parameter of the URL but ours: it names the schema that holds
 *   the tables (first entry) and the schemas that hold extensions. It is applied on every connection.
 *
 * - the CA certificate that verifies the server comes from a file named in the URL (`sslrootcert`,
 *   the way of a developer's machine) or from the environment (`DATABASE_CA_CERT`, the way of a host
 *   that has no such file, for example a serverless deployment). When the variable is set it wins:
 *   `sslrootcert` is dropped from the URL and the certificate is handed to the driver directly, with
 *   the server name still verified.
 *
 * A local URL without parameters passes through unchanged.
 */
import pg from "pg";

export type ConnectionPlan = {
  /** The URL for the driver: without `search_path`, with an explicit `sslmode` when remote. */
  connectionString: string;
  /** Schemas to put on the search path of every connection; null keeps the server default. */
  searchPath: string[] | null;
  remote: boolean;
  host: string;
  /** "none" (local), "verified" or "unverified" (sslmode=no-verify). */
  tls: "none" | "verified" | "unverified";
  /** CA certificate (PEM) taken from the environment for a remote host; null when the URL names its own or none is needed. */
  ca: string | null;
};

/**
 * The CA certificate given through the environment: PEM text (line breaks may be written as `\n`)
 * or the same text in base64. Returns null when the variable is empty. The certificate is public
 * material, not a secret, but it is never logged.
 */
export function caFromEnvironment(value: string | undefined = process.env.DATABASE_CA_CERT): string | null {
  const raw = (value ?? "").trim();
  if (!raw) return null;
  const pem = raw.includes("BEGIN CERTIFICATE") ? raw.replace(/\\n/g, "\n") : Buffer.from(raw, "base64").toString("utf8");
  if (!/-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----/.test(pem)) {
    throw new Error("DATABASE_CA_CERT must hold a PEM certificate, as text or in base64.");
  }
  return pem.trim() + "\n";
}

/** Largest number of connections of the pool: `DATABASE_POOL_MAX` (1 to 50), 10 when not set. */
export function poolMax(value: string | undefined = process.env.DATABASE_POOL_MAX): number {
  if (!value?.trim()) return 10;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 50) throw new Error("DATABASE_POOL_MAX must be a whole number from 1 to 50.");
  return n;
}

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]", ""]);
const IDENTIFIER = /^[a-z_][a-z0-9_]{0,62}$/;

export function isLocalHost(hostname: string): boolean {
  return LOCAL_HOSTS.has(hostname);
}

export function connectionPlan(url: string, environmentCa: string | null = caFromEnvironment()): ConnectionPlan {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new Error("Database URL is not a valid URL. Percent-encode special characters in the password.");
  }
  if (!/^postgres(ql)?:$/.test(u.protocol)) throw new Error("Database URL must start with postgresql://");
  if (/YOUR-PASSWORD/i.test(url)) throw new Error("Database URL still holds the [YOUR-PASSWORD] placeholder.");

  let searchPath: string[] | null = null;
  const rawPath = u.searchParams.get("search_path");
  if (rawPath !== null) {
    searchPath = rawPath.split(",").map((s) => s.trim()).filter(Boolean);
    if (!searchPath.length || searchPath.some((s) => !IDENTIFIER.test(s))) {
      throw new Error("search_path in the database URL must be a comma-separated list of lower-case schema names.");
    }
    u.searchParams.delete("search_path");
  }

  const remote = !isLocalHost(u.hostname);
  let tls: ConnectionPlan["tls"] = "none";
  if (remote) {
    if (u.port === "6543") {
      throw new Error("Port 6543 is the transaction pooler. Use the direct connection or the session pooler (port 5432).");
    }
    const mode = u.searchParams.get("sslmode");
    if (mode === null) u.searchParams.set("sslmode", "verify-full");
    else if (mode === "disable" || mode === "allow" || mode === "prefer") {
      throw new Error(`sslmode=${mode} is not allowed for a remote database. Use sslmode=verify-full with sslrootcert.`);
    } else if (mode === "require" || mode === "verify-ca") {
      // The driver already treats both as verify-full; say so explicitly to keep it that way.
      u.searchParams.set("sslmode", "verify-full");
    }
    tls = u.searchParams.get("sslmode") === "no-verify" ? "unverified" : "verified";
  }
  // A certificate from the environment replaces the file of the URL. The driver lets URL parameters override
  // its options, so both TLS parameters leave the URL and the options carry them (see `tlsOptions`).
  const ca = remote && tls === "verified" ? environmentCa : null;
  if (ca) {
    u.searchParams.delete("sslrootcert");
    u.searchParams.delete("sslmode");
  }

  const changed = rawPath !== null || remote;
  return { connectionString: changed ? u.toString() : url, searchPath, remote, host: u.hostname, tls, ca };
}

export function searchPathSql(searchPath: string[]): string {
  return `SET search_path TO ${searchPath.map((s) => `"${s}"`).join(", ")}`;
}

/** TLS options for a plan whose certificate came from the environment: verified chain and verified server name. */
export function tlsOptions(plan: ConnectionPlan): { ssl?: { ca: string; rejectUnauthorized: true } } {
  return plan.ca ? { ssl: { ca: plan.ca, rejectUnauthorized: true } } : {};
}

/** Pool options shared by the application and the scripts. */
export function poolConfig(plan: ConnectionPlan): pg.PoolConfig {
  return {
    connectionString: plan.connectionString,
    ...tlsOptions(plan),
    max: poolMax(),
    idleTimeoutMillis: 30_000,
    // A remote database can be slow to accept a connection; a local one never needs this long.
    connectionTimeoutMillis: plan.remote ? 20_000 : 5_000,
    keepAlive: plan.remote,
  };
}

/** Every new pooled connection gets the search path before it is handed out (queries queue in order). */
export function applySearchPathOnConnect(pool: pg.Pool, plan: ConnectionPlan): void {
  const path = plan.searchPath;
  if (!path) return;
  pool.on("connect", (client) => {
    client.query(searchPathSql(path)).catch(() => { /* surfaces as "relation does not exist" on first use */ });
  });
}

/** One connected client for a script, with the search path applied. The caller ends it. */
export async function openClient(url: string): Promise<pg.Client> {
  const plan = connectionPlan(url);
  const client = new pg.Client({ connectionString: plan.connectionString, ...tlsOptions(plan), connectionTimeoutMillis: plan.remote ? 20_000 : 5_000, keepAlive: plan.remote });
  await client.connect();
  if (plan.searchPath) await client.query(searchPathSql(plan.searchPath));
  return client;
}
