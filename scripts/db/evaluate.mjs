// Scheduled evaluation of confirmed briefs from the command line (MAT-02), so that it can be
// scheduled (cron) until a worker exists.
//   node --env-file=.env.local scripts/db/evaluate.mjs [--test]
// Every confirmed brief is evaluated on the tenant's side. A brief whose inputs did not change
// since its last evaluation produces no new run and no notification.
const rest = process.argv.slice(2);
const url = rest.includes("--test") ? process.env.DATABASE_URL_TEST : process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL belum diatur. Jalankan: npm run db:init");
process.env.DATABASE_URL = url;
const { evaluateBriefs } = await import("../../src/modules/intelligence/index.ts");
const { closePool } = await import("../../src/shared/db.ts");
try {
  const started = Date.now();
  const r = await evaluateBriefs(null);
  console.log(`${new URL(url).pathname.slice(1)}: ${r.briefs} brief diperiksa, ${r.evaluated} dihitung ulang, ${r.unchanged} tidak berubah, ${r.newCandidates} kandidat baru, ${((Date.now() - started) / 1000).toFixed(1)} detik.`);
} finally {
  await closePool();
}
