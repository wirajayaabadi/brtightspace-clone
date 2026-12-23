/**
 * PostgreSQL access. One pool per process. Use cases receive a `Db` (the pool or a transaction),
 * so the same code runs inside or outside a transaction.
 */
import pg from "pg";
import { config } from "./config.ts";
import { applySearchPathOnConnect, connectionPlan, explainCertificateError, explainMissingRelation, poolConfig, type ConnectionPlan } from "./db-connection.ts";

export type Row = Record<string, unknown>;
export type Db = { query: <T extends Row = Row>(text: string, params?: unknown[]) => Promise<T[]> };
export type Tx = Db & { readonly inTransaction: true };

type Holder = { pool?: pg.Pool; plan?: ConnectionPlan };
// Kept on globalThis so that hot reload in development does not open a new pool per reload.
const holder: Holder = ((globalThis as unknown as { __brightspaceDb?: Holder }).__brightspaceDb ??= {});

export function getPool(): pg.Pool {
  if (!holder.pool) {
    const plan = connectionPlan(config().databaseUrl);
    holder.plan = plan;
    holder.pool = new pg.Pool(poolConfig(plan));
    applySearchPathOnConnect(holder.pool, plan);
    holder.pool.on("error", () => { /* idle client errors are reported on next use */ });
  }
  return holder.pool;
}

/** A server certificate that is not trusted, or a table that is not found for want of a schema, is reported with the setting that causes it. */
function explained(error: unknown): unknown {
  return holder.plan ? explainMissingRelation(explainCertificateError(error, holder.plan), holder.plan) : error;
}

export const db: Db = {
  query: async <T extends Row = Row>(text: string, params: unknown[] = []) => {
    const pool = getPool();
    try {
      return (await pool.query(text, params)).rows as T[];
    } catch (e) {
      throw explained(e);
    }
  },
};

/** Runs `work` in one transaction. Rolls back on any error and rethrows it. */
export async function transaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
  const pool = getPool();
  const client = await pool.connect().catch((e: unknown) => {
    throw explained(e);
  });
  const tx: Tx = {
    inTransaction: true,
    query: async <R extends Row = Row>(text: string, params: unknown[] = []) => (await client.query(text, params)).rows as R[],
  };
  try {
    await client.query("BEGIN");
    const result = await work(tx);
    await client.query("COMMIT");
    return result;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

export async function closePool(): Promise<void> {
  const pool = holder.pool;
  holder.pool = undefined;
  holder.plan = undefined;
  if (pool) await pool.end();
}
