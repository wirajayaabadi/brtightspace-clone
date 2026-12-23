// Prepares the local performance database of M6.5: a disposable copy of the local development database
// (real catalogue and real enrichment) brought to the current schema.
//
// The copy itself is made first, through the local socket of the project cluster:
//   createdb -h "$PWD/var/pg/run" -p 55432 -U postgres -O brightspace_app -T brightspace_dev brightspace_perf
// then:  node --env-file=.env.local scripts/perf/prepare.mjs
//
// This script applies the pending migrations (which is also a rehearsal of those migrations on real-shaped
// data), the demo configuration, and gives the synthetic accounts of the copy new generated passwords, written
// to var/akun-sintetis-perf.txt (ignored by git, never printed). It refuses any database other than
// brightspace_perf on this machine. Remove the copy afterwards with:
//   dropdb -h "$PWD/var/pg/run" -p 55432 -U postgres brightspace_perf
import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { configure, migrate } from "../db/db.mjs";
import { generatePassword, hashPassword } from "../../src/modules/platform/domain/password.ts";

const ROOT = path.resolve(import.meta.dirname, "../..");

/** The local performance database, derived from the local test database address. Never a remote host. */
export function perfUrl() {
  const base = process.env.DATABASE_URL_TEST;
  if (!base) throw new Error("DATABASE_URL_TEST belum diatur.");
  const url = new URL(base);
  if (!["127.0.0.1", "localhost"].includes(url.hostname)) throw new Error("Database kinerja hanya boleh berada pada mesin ini.");
  url.pathname = "/brightspace_perf";
  return url.toString();
}
export const credentialFile = path.join(ROOT, "var/akun-sintetis-perf.txt");

if (import.meta.url === `file://${process.argv[1]}`) {
  const url = perfUrl();
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  const applied = [];
  const count = await migrate(client, (line) => applied.push(line.replace("diterapkan: ", "")));
  const accounts = (await client.query("SELECT id, email FROM account WHERE is_synthetic AND email LIKE '%@brightspace.test' ORDER BY email")).rows;
  const lines = [];
  for (const a of accounts) {
    const password = generatePassword();
    await client.query("UPDATE account SET password_hash = $2, state = 'active' WHERE id = $1", [a.id, hashPassword(password)]);
    lines.push(`${a.email} ${password}`);
  }
  await client.query("DELETE FROM login_throttle");
  fs.writeFileSync(credentialFile, lines.join("\n") + "\n", { mode: 0o600 });
  await client.end();
  const configured = await configure(url);
  console.log(JSON.stringify({ database: "brightspace_perf", migrationsApplied: count, applied, syntheticAccounts: accounts.length, configured }, null, 2));
}
