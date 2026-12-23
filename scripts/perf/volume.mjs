// Transactional volume for the M6.5 measurement, on the local test database only (it is emptied first).
// N contracts are made through the real use cases (lead, proposal, offer, reservation, contract, signature,
// activation), each with an outlet, an opening, an observation and receipts. Every row is a synthetic fixture.
//
//   node --env-file=.env.local scripts/perf/volume.mjs [N=200]
//   PERF_DB=test node --env-file=.env.local scripts/perf/m6.mjs m6       (then measure)
import { performance } from "node:perf_hooks";
import pg from "pg";
import { databaseUrl, rebuild } from "../db/db.mjs";

const N = Number(process.argv[2] ?? 200);
const url = databaseUrl(true);
if (!/\/brightspace_test$/.test(new URL(url).pathname) || !["127.0.0.1", "localhost"].includes(new URL(url).hostname)) throw new Error("Hanya untuk brightspace_test pada mesin ini.");
const client = new pg.Client({ connectionString: url });
await client.connect();
await rebuild(client, url, { test: true });
await client.end();
Object.assign(process.env, { DATABASE_URL: url, NODE_ENV: "test", LOG_LEVEL: "silent", APP_BASE_URL: "http://localhost:3223", FILE_STORAGE_DIR: new URL("../../var/files-test", import.meta.url).pathname });

const { station, closePool, db } = await import("../../tests/integration/helpers.mjs");
const { briefFor, dealer1, makeUnit, officer, smallMarketGroup, tenant1 } = await import("../../tests/integration/m5-helpers.mjs");
const { contractFromLead, TODAY, shift } = await import("../../tests/integration/m6-helpers.mjs");
const monitoring = await import("../../src/modules/monitoring/index.ts");
const { BRAND } = await import("../db/seed.mjs");

const t0 = performance.now();
const s1 = await station("S1");
await smallMarketGroup();
const tenant = await tenant1(), o = await officer(), d1 = await dealer1();
const units = [];
for (let i = 1; i <= N; i++) units.push(await makeUnit(s1.id, `VOL-${String(i).padStart(4, "0")}`));
const { briefId } = await briefFor(tenant, BRAND.uji, "Format Volume Kinerja", units);
const sources = ["nfr_outbound", "tenant_interest", "dealer_referral", "matching", "other"];
let events = 0;
for (let i = 0; i < N; i++) {
  const c = await contractFromLead(tenant, briefId, units[i], sources[i % sources.length], { rent: 40_000_000 + (i % 7) * 5_000_000 });
  // Two of three outlets have opened; half of those were observed; receipts on three of four contracts.
  if (i % 3 !== 0) {
    const opened = await monitoring.recordOpening(i % 2 ? tenant : o, c.id, { opened: shift(-(i % 20)), note: "Uji volume: gerai dibuka." });
    if (i % 2) await monitoring.recordObservation(i % 4 === 1 ? d1 : o, opened.outletId, { observed: TODAY, status: i % 10 === 1 ? "paused" : "operating", note: "Uji volume: pengamatan lapangan." });
  }
  if (i % 4 !== 0) {
    await monitoring.recordEconomicEvent(o, c.id, { kind: "rent", amount: 10_000_000, booked: TODAY, source: "dealer", reference: `VOL-SEWA-${i}` });
    await monitoring.recordEconomicEvent(o, c.id, { kind: "management_fee", amount: 1_000_000, booked: TODAY, source: "pertamina_retail", reference: `VOL-FEE-${i}` });
    events += 2;
  }
  if ((i + 1) % 25 === 0) console.log(`  ${i + 1} kontrak, ${Math.round((performance.now() - t0) / 1000)} detik`);
}
const [counts] = await db.query(`SELECT (SELECT count(*)::int FROM opportunity) AS opportunities, (SELECT count(*)::int FROM contract) AS contracts, (SELECT count(*)::int FROM outlet) AS outlets,
  (SELECT count(*)::int FROM opening) AS openings, (SELECT count(*)::int FROM economic_event) AS "economicEvents", (SELECT count(*)::int FROM notification) AS notifications, (SELECT count(*)::int FROM audit_event) AS "auditEvents"`);
console.log(JSON.stringify({ seconds: Math.round((performance.now() - t0) / 1000), events, counts }));
await closePool();
