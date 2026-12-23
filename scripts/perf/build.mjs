// Builds the app with the local performance database as its data source, so that prerendered parts and
// the measured server read the same data. Usage: node --env-file=.env.local scripts/perf/build.mjs
import { spawnSync } from "node:child_process";
import path from "node:path";
import { perfUrl } from "./prepare.mjs";

const ROOT = path.resolve(import.meta.dirname, "../..");
const build = spawnSync(path.join(ROOT, "node_modules/.bin/next"), ["build"], { cwd: ROOT, env: { ...process.env, DATABASE_URL: perfUrl() }, stdio: ["ignore", "ignore", "inherit"] });
process.exit(build.status ?? 1);
