// Runs the integration tests against the local test database (never the development database).
// The test database is emptied, migrated and seeded first, so every run starts from the same state.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { databaseUrl, rebuild } from "./db/db.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const url = databaseUrl(true);
if (!/\/brightspace_test$/.test(new URL(url).pathname)) throw new Error("DATABASE_URL_TEST harus menunjuk database brightspace_test.");

const client = new pg.Client({ connectionString: url });
await client.connect();
await rebuild(client, url, { test: true });
await client.end();

const files = fs.readdirSync(path.join(ROOT, "tests/integration")).filter((f) => f.endsWith(".test.mjs")).sort().map((f) => path.join("tests/integration", f));
// Private files of the test run live in their own folder, emptied with the database.
const FILES = path.join(ROOT, "var/files-test");
fs.rmSync(FILES, { recursive: true, force: true });
const only = process.argv.slice(2);
const result = spawnSync(process.execPath, ["--test", "--test-concurrency=1", ...(only.length ? only : files)], {
  cwd: ROOT, stdio: "inherit",
  env: { ...process.env, DATABASE_URL: url, NODE_ENV: "test", LOG_LEVEL: "silent", APP_BASE_URL: "http://localhost:3223", FILE_STORAGE: "disk", FILE_STORAGE_DIR: FILES },
});
process.exit(result.status ?? 1);
