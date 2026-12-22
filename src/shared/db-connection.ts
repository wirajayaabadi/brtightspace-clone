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
};

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]", ""]);
const IDENTIFIER = /^[a-z_][a-z0-9_]{0,62}$/;

export function isLocalHost(hostname: string): boolean {
  return LOCAL_HOSTS.has(hostname);
}

export function connectionPlan(url: string): ConnectionPlan {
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

  const changed = rawPath !== null || remote;
  return { connectionString: changed ? u.toString() : url, searchPath, remote, host: u.hostname, tls };
}

export function searchPathSql(searchPath: string[]): string {
  return `SET search_path TO ${searchPath.map((s) => `"${s}"`).join(", ")}`;
}

/** Pool options shared by the application and the scripts. */
export function poolConfig(plan: ConnectionPlan): pg.PoolConfig {
  return {
    connectionString: plan.connectionString,
    max: 10,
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
  const client = new pg.Client({ connectionString: plan.connectionString, connectionTimeoutMillis: plan.remote ? 20_000 : 5_000, keepAlive: plan.remote });
  await client.connect();
  if (plan.searchPath) await client.query(searchPathSql(plan.searchPath));
  return client;
}
