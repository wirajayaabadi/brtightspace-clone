// Expiry check from the command line, so that it can be scheduled (cron) until a worker exists.
//   node --env-file=.env.local scripts/db/expiries.mjs [--test] [--as-of YYYY-MM-DD]
// Closes commitments whose period is over. A contract that ended on a space still reported as occupied
// does not reopen the space: the unit goes to "needs confirmation" and a physical check task is opened.
// Running it twice on the same day changes nothing the second time.
const rest = process.argv.slice(2);
const url = rest.includes("--test") ? process.env.DATABASE_URL_TEST : process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL belum diatur. Jalankan: npm run db:init");
process.env.DATABASE_URL = url;
const i = rest.indexOf("--as-of");
const asOf = i >= 0 ? rest[i + 1] : new Date().toISOString().slice(0, 10);
const { processExpiries } = await import("../../src/modules/inventory/index.ts");
const { closePool } = await import("../../src/shared/db.ts");
try {
  const r = await processExpiries(asOf);
  console.log(`${new URL(url).pathname.slice(1)} per ${asOf}: ${r.contractsEnded} kontrak berakhir, ${r.holdsEnded} penahanan berakhir, ${r.verificationTasks} tugas pengecekan baru.`);
} finally {
  await closePool();
}
