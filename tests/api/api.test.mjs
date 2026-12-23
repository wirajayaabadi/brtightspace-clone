// Contract checks for the M1 to M6 operations of /api/v1, over HTTP against the test instance.
// Started by tests/peramban/jalankan.mjs (npm run test:api). Synthetic accounts only; passwords are never printed.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { BRAND, CELL, FORMAT, UNIT } from "../../scripts/db/seed.mjs";
import { PASSWORD as FIXTURE_PASSWORD } from "../integration/helpers.mjs";
import { briefFor, caseOf, makeUnit, pdfBytes, reservedCase, smallMarketGroup, verifiedTenant } from "../integration/m5-helpers.mjs";
import { contractFromLead } from "../integration/m6-helpers.mjs";
import { listSandboxMail } from "../../src/modules/platform/index.ts";
import { closePool, db } from "../../src/shared/db.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ASAL = process.env.ASAL ?? "http://localhost:3223";
assert.match(process.env.DATABASE_URL ?? "", /\/brightspace_test$/, "API checks must run against brightspace_test (npm run test:api)");
after(closePool);

const seeded = (email) => fs.readFileSync(path.join(ROOT, "var/akun-sintetis-uji.txt"), "utf-8").split("\n").find((l) => l.startsWith(email + " ")).slice(email.length + 1);
const fresh = (prefix) => `${prefix}.${crypto.randomBytes(4).toString("hex")}@brightspace.test`;
const PASSWORD = "Uji-Kontrak-2026x";
const key = () => crypto.randomUUID();
const ERROR_KEYS = ["code", "message", "requestId"];

// Response schemas taken from the OpenAPI file (tests/api/extract-contract.py). Every response of every call below is
// validated against them: a success against the schema of its operation and status, an error against the Error schema.
const CONTRACT = JSON.parse(fs.readFileSync(path.join(ROOT, "tests/api/contract.json"), "utf-8"));
const OPERATIONS = Object.entries(CONTRACT.operations).map(([name, op]) => {
  const [method, template] = name.split(" ");
  return { name, method, pattern: new RegExp(`^${template.replace(/\{[^}]+\}/g, "[^/]+")}$`), success: op.success };
});
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const validated = new Set();
function violations(schema, value, at = "$") {
  const out = [];
  const kind = Array.isArray(value) ? "array" : value === null ? "null" : Number.isInteger(value) ? "integer" : typeof value;
  if (schema.type && !(schema.type === kind || (schema.type === "number" && kind === "integer"))) return [`${at}: expected ${schema.type}, got ${kind}`];
  if (schema.enum && !schema.enum.includes(value)) out.push(`${at}: not one of ${schema.enum.join(", ")}`);
  if (typeof value === "string") {
    if (schema.minLength !== undefined && value.length < schema.minLength) out.push(`${at}: shorter than ${schema.minLength}`);
    if (schema.format === "uuid" && !UUID.test(value)) out.push(`${at}: not a uuid`);
    if (schema.format === "date-time" && Number.isNaN(Date.parse(value))) out.push(`${at}: not a date-time`);
    if (schema.format === "email" && !/^[^@\s]+@[^@\s]+$/.test(value)) out.push(`${at}: not an email`);
  }
  if (typeof value === "number") {
    if (schema.minimum !== undefined && value < schema.minimum) out.push(`${at}: below ${schema.minimum}`);
    if (schema.maximum !== undefined && value > schema.maximum) out.push(`${at}: above ${schema.maximum}`);
  }
  if (kind === "array" && schema.items) value.forEach((v, i) => out.push(...violations(schema.items, v, `${at}[${i}]`)));
  if (kind === "object") {
    for (const name of schema.required ?? []) if (!(name in value)) out.push(`${at}.${name}: required`);
    for (const [name, v] of Object.entries(value)) {
      const sub = schema.properties?.[name];
      if (sub) out.push(...violations(sub, v, `${at}.${name}`));
      else if (schema.additionalProperties === false) out.push(`${at}.${name}: not in the contract`);
    }
  }
  return out;
}
function assertContract(method, route, status, body) {
  const pathOnly = route.split("?")[0];
  const op = OPERATIONS.find((o) => o.method === method && o.pattern.test(pathOnly));
  assert.ok(op, `${method} ${pathOnly} is not an operation of the contract`);
  if (status >= 400) return assert.deepEqual(violations(CONTRACT.error, body), [], `${op.name} ${status}: Error schema`);
  assert.ok(String(status) in op.success, `${op.name}: status ${status} is not a documented success`);
  assert.deepEqual(violations(op.success[String(status)], body), [], `${op.name} ${status}: response schema`);
  validated.add(op.name);
}

/** One HTTP call. `session` is what `signIn` returned. Mutations with a session get the CSRF token and a fresh Idempotency-Key unless overridden. */
async function call(method, route, { session, body, headers = {}, csrf = true, idempotencyKey } = {}) {
  const h = { ...headers };
  if (body !== undefined) h["Content-Type"] = "application/json";
  if (session) {
    h.Cookie = session.cookie;
    if (method !== "GET") {
      if (csrf) h["X-CSRF-Token"] = session.csrfToken;
      if (idempotencyKey !== null) h["Idempotency-Key"] = idempotencyKey ?? key();
    }
  }
  const response = await fetch(`${ASAL}/api/v1${route}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
  const text = await response.text();
  const parsed = text ? JSON.parse(text) : null;
  assertContract(method, route, response.status, parsed);
  return { status: response.status, headers: response.headers, body: parsed };
}
async function signIn(email, password = seeded(email)) {
  const r = await call("POST", "/auth/login", { body: { email, password } });
  assert.equal(r.status, 200, `login ${email}`);
  const cookie = r.headers.getSetCookie().find((c) => c.startsWith("bs_session="));
  return { cookie: cookie.split(";")[0], rawCookie: cookie, csrfToken: r.body.csrfToken, account: r.body.account, role: r.body.role };
}
function assertError(r, status, code) {
  assert.equal(r.status, status, JSON.stringify(r.body));
  assert.equal(r.body.code, code);
  for (const k of ERROR_KEYS) assert.equal(typeof r.body[k], "string", `error body has ${k}`);
  assert.equal(r.headers.get("x-request-id"), r.body.requestId);
  assert.ok(Object.keys(r.body).every((k) => [...ERROR_KEYS, "fields"].includes(k)), "error body has no other keys");
}
const version = async (table, id) => (await db.query(`SELECT row_version FROM ${table} WHERE id = $1`, [id]))[0].row_version;
const mailToken = async (to, kind) => new URL((await listSandboxMail(to)).find((m) => m.kind === kind).link).searchParams.get("token");

test("CT-001 POST /registrations: 201 with account and state only; internal roles and bad input refused", async () => {
  const email = fresh("api.tenant");
  const ok = await call("POST", "/registrations", { body: { email, password: PASSWORD, role: "tenant" } });
  assert.equal(ok.status, 201);
  assert.deepEqual(Object.keys(ok.body).sort(), ["account", "state"]);
  assert.equal(ok.body.state, "pending_verification");
  assert.equal(ok.headers.get("cache-control"), "no-store");
  assertError(await call("POST", "/registrations", { body: { email: fresh("api.manager"), password: PASSWORD, role: "manager" } }), 403, "role_not_allowed");
  const weak = await call("POST", "/registrations", { body: { email: fresh("api.weak"), password: "pendek1", role: "dealer" } });
  assertError(weak, 422, "weak_password");
  assert.deepEqual(weak.body.fields, ["password"]);
  assertError(await call("POST", "/registrations", { body: { email: "bukan-email", password: PASSWORD, role: "tenant" } }), 422, "invalid_input");
  const broken = await fetch(`${ASAL}/api/v1/registrations`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{" });
  assert.equal(broken.status, 400);
  const crossSite = await call("POST", "/registrations", { body: { email: fresh("api.x"), password: PASSWORD, role: "tenant" }, headers: { Origin: "https://evil.example" } });
  assertError(crossSite, 403, "csrf");
});

test("CT-003, CT-004, CT-005, CT-008, CT-010 activate, login, /me, profile, logout: session cookie is HttpOnly; errors follow the Error schema", async () => {
  const email = fresh("api.login");
  await call("POST", "/registrations", { body: { email, password: PASSWORD, role: "dealer" } });
  assertError(await call("POST", "/auth/login", { body: { email, password: PASSWORD } }), 403, "account_inactive");
  const token = await mailToken(email, "verify_email");
  assert.deepEqual((await call("POST", "/auth/activate", { body: { token } })).body, { state: "active" });
  assertError(await call("POST", "/auth/activate", { body: { token } }), 422, "link_invalid");
  assertError(await call("POST", "/auth/login", { body: { email, password: "Salah-Salah-2026" } }), 401, "invalid_credentials");
  const session = await signIn(email, PASSWORD);
  assert.match(session.rawCookie, /HttpOnly/i);
  assert.match(session.rawCookie, /SameSite=lax/i);
  assert.match(session.csrfToken, /^[0-9a-f]{64}$/);
  const me = await call("GET", "/me", { session });
  assert.equal(me.status, 200);
  assert.deepEqual(Object.keys(me.body).sort(), ["account", "locale", "role", "state"]);
  assert.deepEqual([me.body.role, me.body.state], ["dealer", "active"]);
  assertError(await call("GET", "/me"), 401, "unauthenticated");
  assertError(await call("GET", "/me", { session: { cookie: "bs_session=" + "0".repeat(64) } }), 401, "unauthenticated");
  // English error text on request; the code stays the same.
  const en = await call("GET", "/me", { headers: { "Accept-Language": "en" } });
  assert.match(en.body.message, /session has ended/i);
  // CT-010 PATCH /me/profile: needs CSRF and an Idempotency-Key.
  assertError(await call("PATCH", "/me/profile", { session, body: { name: "Dealer Kontrak" }, csrf: false }), 403, "csrf");
  assertError(await call("PATCH", "/me/profile", { session, body: { name: "Dealer Kontrak" }, idempotencyKey: null }), 400, "invalid_input");
  const patched = await call("PATCH", "/me/profile", { session, body: { name: "Dealer Kontrak", locale: "en" } });
  assert.equal(patched.status, 200);
  assert.equal((await call("GET", "/me", { session })).body.locale, "en");
  // CT-005 POST /auth/logout: session and CSRF token required; 200 with the state; a replay finds no session.
  assertError(await call("POST", "/auth/logout", {}), 401, "unauthenticated");
  assertError(await call("POST", "/auth/logout", { session, csrf: false }), 403, "csrf");
  const out = await call("POST", "/auth/logout", { session });
  assert.equal(out.status, 200);
  assert.deepEqual(out.body, { state: "signed_out" });
  assertError(await call("POST", "/auth/logout", { session }), 401, "unauthenticated");
  assertError(await call("GET", "/me", { session }), 401, "unauthenticated");
});

test("CT-002 POST /invitations: admin only; an identical replay has no second effect; a reused key with another body is a conflict", async () => {
  const admin = await signIn("admin.uji@brightspace.test");
  const email = fresh("api.invite");
  const idempotencyKey = key();
  const first = await call("POST", "/invitations", { session: admin, body: { email, role: "officer" }, idempotencyKey });
  assert.equal(first.status, 201);
  assert.deepEqual(Object.keys(first.body).sort(), ["expires", "invitation"]);
  assert.ok(Date.parse(first.body.expires) > Date.now());
  const replay = await call("POST", "/invitations", { session: admin, body: { email, role: "officer" }, idempotencyKey });
  assert.equal(replay.status, 201);
  assert.deepEqual(replay.body, first.body);
  assert.equal(replay.headers.get("idempotent-replay"), "true");
  assert.equal((await listSandboxMail(email)).filter((m) => m.kind === "invitation").length, 1, "one invitation mail");
  assertError(await call("POST", "/invitations", { session: admin, body: { email: fresh("api.other"), role: "officer" }, idempotencyKey }), 409, "conflict");
  assertError(await call("POST", "/invitations", { session: admin, body: { email, role: "officer" } }), 409, "email_taken");
  const tenant = await signIn("tenant02@brightspace.test");
  assertError(await call("POST", "/invitations", { session: tenant, body: { email: fresh("api.no"), role: "officer" } }), 403, "forbidden");
  assertError(await call("POST", "/invitations", { body: { email: fresh("api.no"), role: "officer" } }), 401, "unauthenticated");
});

test("CT-017 POST /accounts/{id}/status: If-Match required, stale version is 412, deactivation ends the sessions", async () => {
  const admin = await signIn("admin.uji@brightspace.test");
  const email = fresh("api.status");
  await call("POST", "/registrations", { body: { email, password: PASSWORD, role: "tenant" } });
  await call("POST", "/auth/activate", { body: { token: await mailToken(email, "verify_email") } });
  const target = await signIn(email, PASSWORD);
  const route = `/accounts/${target.account}/status`;
  const body = { active: false, reason: "Uji kontrak nonaktivasi." };
  assertError(await call("POST", route, { session: admin, body }), 400, "invalid_input");
  assertError(await call("POST", route, { session: admin, body, headers: { "If-Match": '"999"' } }), 412, "version_mismatch");
  assertError(await call("POST", route, { session: target, body, headers: { "If-Match": `"${await version("account", target.account)}"` } }), 403, "forbidden");
  const done = await call("POST", route, { session: admin, body, headers: { "If-Match": `"${await version("account", target.account)}"` } });
  assert.deepEqual([done.status, done.body], [200, { state: "deactivated" }]);
  assertError(await call("GET", "/me", { session: target }), 401, "unauthenticated");
  assertError(await call("POST", `/accounts/${admin.account}/status`, { session: admin, body, headers: { "If-Match": `"${await version("account", admin.account)}"` } }), 409, "self_action");
  assertError(await call("POST", "/accounts/00000000-0000-4000-8000-00000000ffff/status", { session: admin, body, headers: { "If-Match": '"1"' } }), 404, "not_found");
});

test("CT-011, CT-018 GET /organizations and /stations: safe projection, session required", async () => {
  const tenant = await signIn("tenant02@brightspace.test");
  const orgs = await call("GET", "/organizations?search=Brand%20Uji", { session: tenant });
  assert.equal(orgs.status, 200);
  assert.ok(orgs.body.items.length >= 2);
  for (const item of orgs.body.items) assert.deepEqual(Object.keys(item).sort(), ["id", "kind", "name"]);
  assert.ok(orgs.body.items.every((o) => o.kind === "corporate_tenant"), "a tenant sees tenant organisations only");
  assertError(await call("GET", "/organizations?search=a", { session: tenant }), 422, "invalid_input");
  assertError(await call("GET", "/organizations?search=Brand"), 401, "unauthenticated");
  const stations = await call("GET", "/stations?number=9900002", { session: tenant });
  assert.deepEqual(stations.body.items.map((s) => Object.keys(s).sort()), [["id", "lat", "lng", "name", "number"]]);
  assert.equal(typeof stations.body.items[0].lat, "number");
  assertError(await call("GET", "/stations?number=9900002"), 401, "unauthenticated");
});

test("CT-013, CT-014 claims: dealer PIC submits for its own organisation; an independent NFR reviewer decides with If-Match", async () => {
  const dealer = await signIn("dealer02@brightspace.test");
  const me = (await call("GET", "/me", { session: dealer })).body;
  const [station] = (await call("GET", "/stations?number=9900003", { session: dealer })).body.items;
  const body = { organization: me.organization, station: station.id, evidence: "Kami pengelola SPBU Simulasi S3 (sintetis)." };
  assertError(await call("POST", "/claims", { session: dealer, body: { ...body, organization: "00000000-0000-4000-8000-00000000ffff" } }), 403, "forbidden");
  assertError(await call("POST", "/claims", { session: dealer, body: { organization: me.organization, evidence: body.evidence } }), 422, "invalid_input");
  const tenant = await signIn("tenant02@brightspace.test");
  const tenantOrg = (await call("GET", "/me", { session: tenant })).body.organization;
  assertError(await call("POST", "/claims", { session: tenant, body: { ...body, organization: tenantOrg } }), 403, "forbidden");
  const claim = await call("POST", "/claims", { session: dealer, body });
  assert.deepEqual([claim.status, Object.keys(claim.body).sort(), claim.body.state], [201, ["claim", "state"], "submitted"]);
  assertError(await call("POST", "/claims", { session: dealer, body }), 409, "claim_open");
  const review = `/claims/${claim.body.claim}/review`;
  const decision = { decision: "accept", reason: "Bukti kewenangan sintetis sesuai." };
  const ifMatch = { "If-Match": `"${await version("claim", claim.body.claim)}"` };
  assertError(await call("POST", review, { session: dealer, body: decision, headers: ifMatch }), 403, "forbidden");
  const officer = await signIn("officer.uji@brightspace.test");
  assertError(await call("POST", review, { session: officer, body: decision, headers: { "If-Match": '"99"' } }), 412, "version_mismatch");
  assertError(await call("POST", review, { session: officer, body: { decision: "accept" }, headers: ifMatch }), 422, "invalid_input");
  const accepted = await call("POST", review, { session: officer, body: decision, headers: ifMatch });
  assert.deepEqual([accepted.status, accepted.body], [200, { state: "accepted" }]);
  assertError(await call("POST", review, { session: officer, body: decision, headers: { "If-Match": `"${await version("claim", claim.body.claim)}"` } }), 409, "claim_decided");
});

test("CT-015, CT-016 PIC transfer: requested by the PIC, approved by the Manager only after the successor accepted", async () => {
  const tenant = await signIn("tenant02@brightspace.test");
  const organization = (await call("GET", "/me", { session: tenant })).body.organization;
  const successorEmail = fresh("api.successor");
  const orgMatch = async () => ({ "If-Match": `"${await version("organization", organization)}"` });
  const dealer = await signIn("dealer02@brightspace.test");
  assertError(await call("POST", `/organizations/${organization}/pic-transfers`, { session: dealer, body: { successorEmail, evidence: "Bukan organisasi saya." }, headers: await orgMatch() }), 403, "forbidden");
  const requested = await call("POST", `/organizations/${organization}/pic-transfers`, { session: tenant, body: { successorEmail, evidence: "Surat penunjukan sintetis 002/UJI/2026." }, headers: await orgMatch() });
  assert.deepEqual([requested.status, Object.keys(requested.body).sort(), requested.body.state], [201, ["state", "transfer"], "requested"]);
  const approve = `/pic-transfers/${requested.body.transfer}/approve`;
  const transferMatch = async () => ({ "If-Match": `"${await version("pic_transfer", requested.body.transfer)}"` });
  const body = { reason: "Bukti penunjukan sintetis lengkap." };
  const manager = await signIn("manager.uji@brightspace.test");
  const officer = await signIn("officer.uji@brightspace.test");
  assertError(await call("POST", approve, { session: officer, body, headers: await transferMatch() }), 403, "forbidden");
  assertError(await call("POST", approve, { session: manager, body, headers: await transferMatch() }), 409, "transfer_state");
  await call("POST", "/auth/activate", { body: { token: await mailToken(successorEmail, "pic_transfer"), password: PASSWORD, name: "Pengganti Kontrak" } });
  const approved = await call("POST", approve, { session: manager, body, headers: await transferMatch() });
  assert.deepEqual([approved.status, approved.body], [200, { state: "approved" }]);
  // The former PIC's session ended with the switch; the successor now represents the organisation.
  assertError(await call("GET", "/me", { session: tenant }), 401, "unauthenticated");
  const successor = await signIn(successorEmail, PASSWORD);
  assert.equal((await call("GET", "/me", { session: successor })).body.organization, organization);
});

test("CT-006, CT-007 recovery and reset: same answer for any address; the link works once", async () => {
  const email = fresh("api.reset");
  await call("POST", "/registrations", { body: { email, password: PASSWORD, role: "tenant" } });
  await call("POST", "/auth/activate", { body: { token: await mailToken(email, "verify_email") } });
  const known = await call("POST", "/auth/recovery", { body: { email } });
  const unknown = await call("POST", "/auth/recovery", { body: { email: fresh("api.unknown") } });
  assert.deepEqual([known.status, known.body], [202, { accepted: true }]);
  assert.deepEqual([unknown.status, unknown.body], [202, { accepted: true }]);
  const token = await mailToken(email, "password_reset");
  const reset = await call("POST", "/auth/reset", { body: { token, password: "Uji-Kontrak-2026y" } });
  assert.deepEqual([reset.status, reset.body], [200, { state: "password_reset" }]);
  assertError(await call("POST", "/auth/reset", { body: { token, password: "Uji-Kontrak-2026z" } }), 422, "link_invalid");
  assertError(await call("POST", "/auth/login", { body: { email, password: PASSWORD } }), 401, "invalid_credentials");
  assert.equal((await call("POST", "/auth/login", { body: { email, password: "Uji-Kontrak-2026y" } })).status, 200);
});

// ------------------------------------------------------------------------------------------ M2
const S1 = "00000000-0000-4000-8000-000000000101";
const S2 = "00000000-0000-4000-8000-000000000102";
const S3 = "00000000-0000-4000-8000-000000000103";
const match = async (table, id) => ({ "If-Match": `"${await version(table, id)}"` });

test("M2 public catalogue: station, list and detail share one projection; unknown is left out, never zero (MKT-03, MKT-04)", async () => {
  const station = await call("GET", `/stations/${S1}`);
  assert.deepEqual([station.status, station.body.station.number, Array.isArray(station.body.facilities), Array.isArray(station.body.photos)], [200, "9900001", true, true]);
  assertError(await call("GET", `/stations/${crypto.randomUUID()}`), 404, "not_found");

  const s1 = await call("GET", `/units?station=${S1}`);
  const byCode = Object.fromEntries(s1.body.items.map((u) => [u.code, u]));
  assert.ok(["FX-A", "FX-B", "FX-C"].every((c) => c in byCode), "the three fixture units of S1 are listed");
  assert.deepEqual([byCode["FX-B"].askingRent, byCode["FX-B"].period, byCode["FX-B"].area], [5_000_000, "month", 60]);
  assert.ok(s1.body.items.every((u) => u.station === S1));

  // FX-X has no tariff and FX-Y is on request: neither carries an amount, and a rent filter matches neither.
  const s2 = await call("GET", `/units?station=${S2}`);
  for (const u of s2.body.items) assert.ok(!("askingRent" in u), `${u.code} has no amount`);
  assert.equal((await call("GET", `/units?station=${S2}&maxRent=1000`)).body.items.length, 0);
  assert.equal((await call("GET", `/units?station=${S2}&minRent=0`)).body.items.length, 0, "an unknown rent is not zero");

  // FX-K is not offered but still physically occupied: the public label is "occupied", never "available",
  // and its withheld state is not disclosed. (A vacant unit that is not offered is absent: see the assets test.)
  const s3 = await call("GET", `/units?station=${S3}`);
  assert.equal(s3.body.items.find((u) => u.code === "FX-K")?.availability, "occupied");
  assert.ok(s3.body.items.every((u) => u.availability !== "not_offered"));
  const upcoming = s3.body.items.find((u) => u.code === "FX-U");
  assert.equal(upcoming.availability, "upcoming");

  const one = await call("GET", `/units/${UNIT.A}`);
  assert.deepEqual([one.status, one.body.unit.code, typeof one.body.verified], [200, "FX-A", "boolean"]);
  assert.deepEqual(one.body.unit, byCode["FX-A"], "detail and list give the same projection");

  const page = await call("GET", "/units?limit=2");
  assert.deepEqual([page.body.items.length, page.body.nextCursor], [2, "2"]);
  assertError(await call("GET", "/units?status=semua"), 422, "invalid_input");
});

test("M2 assets: a unit from cells and its tariff, by the mandated dealer only (AST-01, AST-03, business rules 5 and 24)", async () => {
  const dealer = await signIn("dealer01@brightspace.test");
  const stranger = await signIn("dealer02@brightspace.test");
  const officer = await signIn("officer.uji@brightspace.test");
  const code = `API-${crypto.randomBytes(2).toString("hex")}`;
  assertError(await call("POST", `/stations/${S1}/units`, { body: { code, cells: [CELL.B], area: 60 } }), 401, "unauthenticated");
  assertError(await call("POST", `/stations/${S1}/units`, { session: stranger, body: { code, cells: [CELL.B], area: 60 }, headers: await match("station", S1) }), 403, "forbidden");
  // An area that is not the sum of the cells is refused, not adjusted.
  assertError(await call("POST", `/stations/${S1}/units`, { session: dealer, body: { code, cells: [CELL.B], area: 10 }, headers: await match("station", S1) }), 422, "invalid_input");
  const created = await call("POST", `/stations/${S1}/units`, { session: dealer, body: { code, cells: [CELL.B], area: 60 }, headers: await match("station", S1) });
  assert.deepEqual([created.status, Object.keys(created.body).sort(), created.body.state], [201, ["state", "unit"], "active"]);
  const unit = created.body.unit;

  const tariff = `/units/${unit}/tariffs`;
  // NFR does not set a tariff; a dealer without the mandate does not either.
  assertError(await call("POST", tariff, { session: officer, body: { mode: "fixed", amount: 48_000_000, period: "year" }, headers: await match("unit", unit) }), 403, "forbidden");
  assertError(await call("POST", tariff, { session: stranger, body: { mode: "fixed", amount: 48_000_000, period: "year" }, headers: await match("unit", unit) }), 403, "forbidden");
  const inverted = await call("POST", tariff, { session: dealer, body: { mode: "range", amount: 66_000_000, upper: 60_000_000, period: "year" }, headers: await match("unit", unit) });
  assertError(inverted, 422, "invalid_input");
  const idempotencyKey = key();
  const headers = await match("unit", unit);
  const body = { mode: "starting_from", amount: 4_000_000, period: "month" };
  const published = await call("POST", tariff, { session: dealer, body, headers, idempotencyKey });
  assert.deepEqual([published.status, Object.keys(published.body)], [201, ["tariff"]]);
  const replay = await call("POST", tariff, { session: dealer, body, headers, idempotencyKey });
  assert.deepEqual([replay.status, replay.body, replay.headers.get("idempotent-replay")], [201, published.body, "true"]);
  assert.equal(Number((await db.query("SELECT count(*) AS n FROM tariff WHERE unit_id = $1", [unit]))[0].n), 1, "the replay published nothing twice");
  const seen = (await call("GET", `/units/${unit}`)).body.unit;
  assert.deepEqual([seen.askingRent, seen.period, seen.availability], [4_000_000, "month", "needs_confirmation"]);

  // Withdrawn by the party with authority: gone from the public list and from the direct address alike.
  await db.query("UPDATE unit SET availability = 'not_offered' WHERE id = $1", [unit]);
  await new Promise((r) => setTimeout(r, 1100)); // a write outside the application is seen at the next version check
  assertError(await call("GET", `/units/${unit}`), 404, "not_found");
  assert.ok(!(await call("GET", `/units?station=${S1}`)).body.items.some((u) => u.id === unit));
});

test("M2 partners: prospect, brand, format, strategic review, brief draft and confirmation (PRT-01 to PRT-05)", async () => {
  const officer = await signIn("officer.uji@brightspace.test");
  const manager = await signIn("manager.uji@brightspace.test");
  const tenant = await signIn("tenant01@brightspace.test");
  const name = `PT Uji Kontrak ${crypto.randomBytes(3).toString("hex")}`;
  assertError(await call("POST", "/partners", { session: tenant, body: { name, kind: "corporate_tenant" } }), 403, "forbidden");
  const partner = await call("POST", "/partners", { session: officer, body: { name, kind: "corporate_tenant" } });
  assert.deepEqual([partner.status, partner.body.state], [201, "prospect"]);
  // The same company again creates nothing: the candidates are handled in the workspace.
  assertError(await call("POST", "/partners", { session: officer, body: { name: name.toUpperCase(), kind: "corporate_tenant" } }), 409, "conflict");
  assert.equal(Number((await db.query("SELECT count(*) AS n FROM organization WHERE lower(name) = lower($1)", [name]))[0].n), 1);

  const organization = partner.body.organization;
  assertError(await call("POST", `/partners/${organization}/brands`, { session: tenant, body: { name: "Brand Orang Lain", category: "food_beverage" }, headers: await match("organization", organization) }), 403, "forbidden");
  const brand = await call("POST", `/partners/${organization}/brands`, { session: officer, body: { name: "Brand Kontrak", category: "food_beverage" }, headers: await match("organization", organization) });
  assert.deepEqual([brand.status, Object.keys(brand.body)], [201, ["brand"]]);
  const format = await call("POST", `/brands/${brand.body.brand}/formats`, { session: officer, body: { name: "Kios" }, headers: await match("brand", brand.body.brand) });
  assert.deepEqual([format.status, Object.keys(format.body)], [201, ["format"]]);

  const reviews = `/brands/${brand.body.brand}/reviews`;
  const proposed = await call("POST", reviews, { session: officer, body: { outcome: "propose", reason: "Uji: jaringan nasional dengan empat puluh gerai." }, headers: await match("brand", brand.body.brand) });
  assert.deepEqual([proposed.status, proposed.body.state], [201, "proposed"]);
  assertError(await call("POST", reviews, { session: officer, body: { outcome: "approve", reason: "Uji: Officer tidak memutuskan." }, headers: await match("brand", brand.body.brand) }), 403, "forbidden");
  const rejected = await call("POST", reviews, { session: manager, body: { outcome: "reject", reason: "Uji: belum memenuhi kriteria strategis." }, headers: await match("brand", brand.body.brand) });
  assert.deepEqual([rejected.status, rejected.body], [201, { review: proposed.body.review, state: "rejected" }]);
  // The refusal keeps its reason and removes nothing (AC-025).
  assert.deepEqual((await db.query("SELECT status, strategic FROM brand WHERE id = $1", [brand.body.brand]))[0], { status: "active", strategic: "none" });

  const briefs = `/formats/${format.body.format}/briefs`;
  const fmt = async () => await match("business_format", format.body.format);
  const draft = await call("POST", briefs, { session: officer, body: { requirements: [{ criterion: "size_m2", operator: "min", value: "12", mandatory: true }] }, headers: await fmt() });
  assert.deepEqual([draft.status, draft.body.version], [201, 1]);
  // An Officer cannot enter the tenant's financial ceiling, and electricity is never mandatory.
  const priv = await call("POST", briefs, { session: officer, body: { requirements: [{ criterion: "annual_rent", operator: "max", value: "50000000", mandatory: true }] }, headers: await fmt() });
  assertError(priv, 422, "invalid_input");
  assert.deepEqual(priv.body.fields, ["annual_rent"]);
  assertError(await call("POST", briefs, { session: officer, body: { requirements: [{ criterion: "electricity_w", operator: "min", value: "2200", mandatory: true }] }, headers: await fmt() }), 422, "invalid_input");
  assertError(await call("POST", `/briefs/${draft.body.brief}/confirm`, { session: officer, headers: await match("brief", draft.body.brief) }), 403, "forbidden");

  // The tenant's PIC states and confirms its own needs for one format; other formats are untouched (AC-026).
  const before = (await db.query("SELECT count(*) AS n FROM brief WHERE format_id = $1", [FORMAT.booth]))[0].n;
  const own = await call("POST", `/formats/${FORMAT.kios}/briefs`, { session: tenant, headers: await match("business_format", FORMAT.kios),
    body: { requirements: [{ criterion: "size_m2", operator: "between", value: "6..12", mandatory: true }, { criterion: "annual_rent", operator: "max", value: "50000000", mandatory: false }] } });
  assert.equal(own.status, 201);
  const confirmed = await call("POST", `/briefs/${own.body.brief}/confirm`, { session: tenant, headers: await match("brief", own.body.brief) });
  assert.deepEqual([confirmed.status, confirmed.body.state], [200, "confirmed"]);
  assert.equal((await db.query("SELECT count(*) AS n FROM brief WHERE format_id = $1", [FORMAT.booth]))[0].n, before);
  // Another organisation's format answers as if it did not exist.
  assertError(await call("POST", `/formats/${FORMAT.gerai}/briefs`, { session: tenant, body: { requirements: [{ criterion: "size_m2", operator: "min", value: "10", mandatory: false }] }, headers: await match("business_format", FORMAT.gerai) }), 404, "not_found");
});

test("M2 issues: the reconciliation queue is for NFR; a dealer needs a station it holds a mandate for (DGV-02)", async () => {
  const officer = await signIn("officer.uji@brightspace.test");
  const page = await call("GET", "/issues?limit=2", { session: officer });
  assert.deepEqual([page.status, page.body.items.length, page.body.nextCursor], [200, 2, "2"]);
  assert.ok(page.body.items.every((i) => i.state === "open" && typeof i.reason === "string"));
  assertError(await call("GET", "/issues"), 401, "unauthenticated");
  assertError(await call("GET", "/issues", { session: await signIn("tenant01@brightspace.test") }), 403, "forbidden");
  assertError(await call("GET", "/issues", { session: await signIn("dealer01@brightspace.test") }), 403, "forbidden");
  const own = await call("GET", `/issues?station=${S1}`, { session: await signIn("dealer01@brightspace.test") });
  assert.equal(own.status, 200);
});

// ------------------------------------------------------------------------------------------ M3
const confirmedBrief = async (format) => (await db.query("SELECT id FROM brief WHERE format_id = $1 AND status = 'confirmed'", [format]))[0].id;
const official = (brief) => ({ brief, mode: "official" });

test("M3 location: catchment and Best Use say what is covered; an uncovered count is left out, never zero; other radii are refused (CT-039, CT-040; GEO-02, GEO-03, GEO-07)", async () => {
  const tenant = await signIn("tenant01@brightspace.test");
  assertError(await call("GET", `/stations/${S1}/catchment?radius=500`), 401, "unauthenticated");
  assertError(await call("GET", `/stations/${S1}/catchment?radius=500`, { session: await signIn("admin.uji@brightspace.test") }), 403, "forbidden");
  assertError(await call("GET", `/stations/${crypto.randomUUID()}/catchment?radius=500`, { session: tenant }), 404, "not_found");

  // The fixture enrichment (S1: 20 places within 500 m and 45 more up to 1 km) is the worked example of Paket 2.
  const near = await call("GET", `/stations/${S1}/catchment?radius=500`, { session: tenant });
  assert.deepEqual([near.status, near.body.coverage, near.body.poiCount, typeof near.body.population, typeof near.body.dataVersion], [200, "covered", 20, "number", "string"]);
  const wider = await call("GET", `/stations/${S1}/catchment?radius=1000`, { session: tenant });
  assert.deepEqual([wider.status, wider.body.poiCount, wider.body.dataVersion], [200, 65, near.body.dataVersion]);
  // S3 within 500 m: the place source covers the circle and records nothing (an honest zero); the population source does not cover it (no figure at all).
  const bare = await call("GET", `/stations/${S3}/catchment?radius=500`, { session: tenant });
  assert.deepEqual([bare.status, bare.body.coverage, bare.body.poiCount, "population" in bare.body], [200, "covered", 0, false]);
  for (const radius of ["700", "", "abc"]) {
    const refused = await call("GET", `/stations/${S1}/catchment?radius=${radius}`, { session: tenant });
    assertError(refused, 422, "invalid_input");
    assert.deepEqual(refused.body.fields, ["radius"]);
  }

  const bestUse = `/stations/${S1}/best-use`;
  assertError(await call("GET", `${bestUse}?category=food_beverage&radius=1000`), 401, "unauthenticated");
  const reading = await call("GET", `${bestUse}?category=food_beverage&radius=1000`, { session: tenant });
  assert.equal(reading.status, 200);
  assert.ok(["white_space", "competitive", "uncertain", "saturation_risk", "insufficient_data"].includes(reading.body.quadrant), reading.body.quadrant);
  assert.ok(reading.body.evidence.some((e) => e.startsWith("parameters:market@")) && reading.body.evidence.some((e) => e.startsWith("data:")), "evidence names the parameter and data versions");
  // Without data the quadrant says so and carries no invented figure.
  if (reading.body.quadrant === "insufficient_data") assert.ok(reading.body.evidence.some((e) => e.startsWith("limiting:")), "an insufficient reading says what is missing");
  const wrongRadius = await call("GET", `${bestUse}?category=food_beverage&radius=700`, { session: tenant });
  assertError(wrongRadius, 422, "invalid_input");
  assert.deepEqual(wrongRadius.body.fields, ["radius"]);
  const noCategory = await call("GET", `${bestUse}?radius=1000`, { session: tenant });
  assertError(noCategory, 422, "invalid_input");
  assert.deepEqual(noCategory.body.fields, ["category"]);
  assertError(await call("GET", `${bestUse}?category=bukan_kategori&radius=1000`, { session: tenant }), 422, "invalid_input");
});

test("M3 matching: only a confirmed brief is evaluated, by its own side; a failed mandatory rule is never scored; what-if leaves the brief alone (CT-041 .. CT-044; MAT-01, MAT-02, MAT-04, MAT-08)", async () => {
  const tenant = await signIn("tenant01@brightspace.test");
  const other = await signIn("tenant02@brightspace.test");
  const brief = await confirmedBrief(FORMAT.booth);
  assertError(await call("POST", "/matching/runs", { body: official(brief) }), 401, "unauthenticated");
  assertError(await call("POST", "/matching/runs", { session: other, body: official(brief) }), 404, "not_found");
  assertError(await call("POST", "/matching/runs", { session: await signIn("dealer01@brightspace.test"), body: official(brief) }), 403, "forbidden");
  assertError(await call("POST", "/matching/runs", { session: tenant, body: { brief, mode: "sembarang" } }), 422, "invalid_input");
  const override = [{ criterion: "size_m2", operator: "min", value: "900000", mandatory: true }];
  const refused = await call("POST", "/matching/runs", { session: tenant, body: { ...official(brief), overrides: override } });
  assertError(refused, 422, "invalid_input");
  assert.deepEqual(refused.body.fields, ["overrides"]);
  // A draft is not a statement of need: no ranking without confirmation (G03).
  const draft = await call("POST", `/formats/${FORMAT.cafe}/briefs`, { session: tenant, body: { requirements: [{ criterion: "size_m2", operator: "min", value: "90", mandatory: true }] }, headers: await match("business_format", FORMAT.cafe) });
  assert.equal(draft.status, 201);
  assertError(await call("POST", "/matching/runs", { session: tenant, body: official(draft.body.brief) }), 409, "brief_not_confirmed");

  const run = await call("POST", "/matching/runs", { session: tenant, body: official(brief) });
  assert.equal(run.status, 202);
  // Unchanged inputs: the evaluation that exists is the answer, nothing is computed twice.
  const again = await call("POST", "/matching/runs", { session: tenant, body: official(brief) });
  assert.deepEqual([again.status, again.body.run], [202, run.body.run]);

  const job = await call("GET", `/jobs/${run.body.job}`, { session: tenant });
  assert.deepEqual([job.status, job.body.state, job.body.progress, job.body.result], [200, "succeeded", 1, run.body.run]);
  assertError(await call("GET", `/jobs/${run.body.job}`), 401, "unauthenticated");
  assertError(await call("GET", `/jobs/${run.body.job}`, { session: other }), 404, "not_found");

  const results = `/matching/runs/${run.body.run}/results`;
  const page = await call("GET", `${results}?limit=100`, { session: tenant });
  assert.equal(page.status, 200);
  assert.ok(page.body.items.length > 0, "the fixture units are candidates");
  for (const item of page.body.items) {
    if ("score" in item) assert.equal(item.eligibility, "eligible", "only an eligible candidate is scored");
    if (item.reasons.some((r) => r.startsWith("mandatory_failed"))) assert.deepEqual([item.eligibility, "score" in item], ["ineligible", false], "a failed mandatory rule is never outweighed");
  }
  const first = await call("GET", `${results}?limit=1`, { session: tenant });
  assert.deepEqual([first.body.items.length, first.body.items[0].id, first.body.nextCursor ?? null], [1, page.body.items[0].id, page.body.items.length > 1 ? "1" : null]);
  assertError(await call("GET", `${results}?eligibility=mungkin`, { session: tenant }), 422, "invalid_input");
  assertError(await call("GET", results), 401, "unauthenticated");
  // The tenant's run applies its private ceiling: neither another tenant nor NFR reads it.
  assertError(await call("GET", results, { session: other }), 404, "not_found");
  assertError(await call("GET", results, { session: await signIn("officer.uji@brightspace.test") }), 404, "not_found");

  // What-if: the override decides this run only. No unit has 900,000 m², so nothing is scored, and the brief keeps its rule.
  const rule = async () => JSON.stringify(await db.query("SELECT criterion, operator, kind, value FROM requirement WHERE brief_id = $1 ORDER BY criterion", [brief]));
  const before = await rule();
  const whatIf = await call("POST", "/matching/runs", { session: tenant, body: { brief, mode: "what_if", overrides: override } });
  assert.equal(whatIf.status, 202);
  assert.notEqual(whatIf.body.run, run.body.run);
  const varied = await call("GET", `/matching/runs/${whatIf.body.run}/results?limit=100`, { session: tenant });
  assert.ok(varied.body.items.length > 0 && varied.body.items.every((i) => !("score" in i) && i.eligibility !== "eligible"));
  assert.equal(await rule(), before);

  const target = page.body.items[0];
  const feedback = `/matches/${target.id}/feedback`;
  const opinion = { useful: true, reason: "Uji: ukuran dan posisi sesuai kebutuhan booth." };
  const anyVersion = { "If-Match": '"1"' };
  assertError(await call("POST", feedback, { body: opinion, headers: anyVersion }), 401, "unauthenticated");
  assertError(await call("POST", feedback, { session: other, body: opinion, headers: anyVersion }), 404, "not_found");
  assertError(await call("POST", feedback, { session: tenant, body: opinion }), 400, "invalid_input");
  assertError(await call("POST", feedback, { session: tenant, body: { useful: true }, headers: anyVersion }), 422, "invalid_input");
  const stored = await call("POST", feedback, { session: tenant, body: opinion, headers: anyVersion });
  assert.equal(stored.status, 201);
  // Feedback is kept for people to read. It changes no score (BR-051).
  const after = await call("GET", `${results}?limit=100`, { session: tenant });
  assert.deepEqual(after.body.items, page.body.items);
});

test("M3 weights: a Manager publishes a new version; a total other than 100 changes nothing (CT-048; MAT-03)", async () => {
  const manager = await signIn("manager.uji@brightspace.test");
  const category = "auto_care";
  const state = async () => (await db.query("SELECT max(version_no) AS latest, count(*) FILTER (WHERE status = 'active')::int AS active FROM weight_set WHERE category = $1", [category]))[0];
  const before = await state();
  assertError(await call("POST", "/weight-sets", { body: { category, weights: [30, 25, 20, 15, 10] } }), 401, "unauthenticated");
  assertError(await call("POST", "/weight-sets", { session: await signIn("officer.uji@brightspace.test"), body: { category, weights: [30, 25, 20, 15, 10] } }), 403, "forbidden");
  for (const weights of [[30, 20, 20, 15, 10], [40, 30, 20, 20, -10], [50, 50]]) {
    const refused = await call("POST", "/weight-sets", { session: manager, body: { category, weights } });
    assertError(refused, 422, "weights_invalid");
    assert.deepEqual(refused.body.fields, ["weights"]);
  }
  assertError(await call("POST", "/weight-sets", { session: manager, body: { category: "bukan_kategori", weights: [30, 25, 20, 15, 10] } }), 422, "invalid_input");
  assert.deepEqual(await state(), before);

  const published = await call("POST", "/weight-sets", { session: manager, body: { category, weights: [30, 25, 20, 15, 10] } });
  assert.deepEqual([published.status, published.body.version], [201, before.latest + 1]);
  // One version in force per category; the earlier one is kept, retired.
  assert.deepEqual(await state(), { latest: before.latest + 1, active: 1 });
  assert.deepEqual((await db.query("SELECT status, label FROM weight_set WHERE id = $1", [published.body.weightSet]))[0], { status: "active", label: "demo" });
});

test("M3 portfolio: consistency is computed, an inconsistent rubric is held; an assessment is reproducible and withheld without mandatory evidence (CT-049 .. CT-051; OPT-01, OPT-05, ADM-03)", async () => {
  const manager = await signIn("manager.uji@brightspace.test");
  const officer = await signIn("officer.uji@brightspace.test");
  const tenant = await signIn("tenant01@brightspace.test");
  const consistent = [[1, 2, 4], [1 / 2, 1, 2], [1 / 4, 1 / 2, 1]];
  const cyclic = [[1, 9, 1 / 9], [1 / 9, 1, 9], [9, 1 / 9, 1]];
  const rubric = (matrix, level = "partner") => ({ level, matrixX: matrix, matrixY: matrix });
  const statusOf = async (id) => (await db.query("SELECT status FROM rubric WHERE id = $1", [id]))[0].status;
  const inForce = async () => (await db.query("SELECT id FROM rubric WHERE level = 'partner' AND status = 'active'")).map((r) => r.id);

  assertError(await call("POST", "/rubrics", { body: rubric(consistent) }), 401, "unauthenticated");
  assertError(await call("POST", "/rubrics", { session: officer, body: rubric(consistent) }), 403, "forbidden");
  const notReciprocal = await call("POST", "/rubrics", { session: manager, body: rubric([[1, 2], [2, 1]]) });
  assertError(notReciprocal, 422, "matrix_invalid");
  assert.deepEqual(notReciprocal.body.fields.sort(), ["matrixX", "matrixY"]);
  // Since M5 every level has its objects (the offer level: OPT-03). A level that does not exist is no level.
  assertError(await call("POST", "/rubrics", { session: manager, body: rubric(consistent, "kontrak") }), 422, "invalid_input");

  const active = await call("POST", "/rubrics", { session: manager, body: rubric(consistent) });
  assert.equal(active.status, 201);
  assert.ok(Math.abs(active.body.crX) < 1e-9 && Math.abs(active.body.crY) < 1e-9, "a 4:2:1 matrix is perfectly consistent");
  assert.deepEqual([await statusOf(active.body.rubric), await inForce()], ["active", [active.body.rubric]]);
  // An inconsistent matrix is stored for review and replaces nothing.
  const held = await call("POST", "/rubrics", { session: manager, body: rubric(cyclic) });
  assert.equal(held.status, 201);
  assert.ok(held.body.crX >= 0.1 && held.body.crY >= 0.1, `CR ${held.body.crX}`);
  assert.deepEqual([await statusOf(held.body.rubric), await inForce()], ["held", [active.body.rubric]]);

  const factor = (axis, criterion, value) => ({ axis, criterion, value });
  const factors = [factor("x", "net_contribution", 80), factor("x", "expansion_value", 60), factor("x", "separate_savings", 40), factor("y", "readiness", 75), factor("y", "operational_resilience", 70), factor("y", "strategic_fit", 65)];
  const request = { target: BRAND.uji, level: "partner", factors, horizonMonths: 36 };
  assertError(await call("POST", "/assessments", { body: request }), 401, "unauthenticated");
  // Portfolio Optimization is NFR's own prioritisation: a tenant neither creates nor reads it.
  assertError(await call("POST", "/assessments", { session: tenant, body: request }), 403, "forbidden");
  assertError(await call("POST", "/assessments", { session: officer, body: { ...request, horizonMonths: 0 } }), 422, "invalid_input");
  assertError(await call("POST", "/assessments", { session: officer, body: { ...request, factors: [factor("x", "bukan_kriteria", 50)] } }), 422, "invalid_input");
  assertError(await call("POST", "/assessments", { session: officer, body: { ...request, rubric: held.body.rubric } }), 409, "rubric_held");

  const created = await call("POST", "/assessments", { session: officer, body: request });
  assert.deepEqual([created.status, created.body.state], [201, "preliminary"]);
  const read = await call("GET", `/assessments/${created.body.assessment}`, { session: officer });
  // Weights 4/7, 2/7, 1/7: X = (4·80 + 2·60 + 40) / 7, Y = (4·75 + 2·70 + 65) / 7. With the threshold 70, X is below and Y is above.
  assert.equal(read.status, 200);
  assert.ok(Math.abs(read.body.x - 480 / 7) < 1e-6 && Math.abs(read.body.y - 505 / 7) < 1e-6, `X ${read.body.x}, Y ${read.body.y}`);
  assert.deepEqual([read.body.stage, read.body.quadrant, read.body.sensitivity.length], ["preliminary", "review_strategic_value", 12]);
  assert.ok(read.body.sensitivity.every((s) => /^[xy]:[a-z_]+:[+-]\d+(\.\d+)?%:[a-z_]+:(shifted|stable)$/.test(s)), read.body.sensitivity.join(" "));
  assertError(await call("GET", `/assessments/${created.body.assessment}`), 401, "unauthenticated");
  assertError(await call("GET", `/assessments/${created.body.assessment}`, { session: tenant }), 403, "forbidden");
  assertError(await call("GET", `/assessments/${crypto.randomUUID()}`, { session: officer }), 404, "not_found");

  // A mandatory factor without a value: no X score and no quadrant, instead of a score from the rest.
  const partial = await call("POST", "/assessments", { session: officer, body: { ...request, factors: factors.filter((f) => f.criterion !== "net_contribution") } });
  assert.equal(partial.status, 201);
  const withheld = await call("GET", `/assessments/${partial.body.assessment}`, { session: officer });
  assert.deepEqual([withheld.status, withheld.body.quadrant, "x" in withheld.body, typeof withheld.body.y], [200, "withheld", false, "number"]);
});

test("M3 plans: private to the organisation, versioned, and two candidates on one unit are reported as a conflict (CT-045 .. CT-047; EXP-01, EXP-02)", async () => {
  const tenant = await signIn("tenant01@brightspace.test");
  const other = await signIn("tenant02@brightspace.test");
  const run = await call("POST", "/matching/runs", { session: tenant, body: official(await confirmedBrief(FORMAT.booth)) });
  const [candidate] = (await call("GET", `/matching/runs/${run.body.run}/results?limit=1`, { session: tenant })).body.items;

  const request = { name: "Rencana uji API", region: "Jakarta Selatan", brand: BRAND.uji };
  assertError(await call("POST", "/plans", { body: request }), 401, "unauthenticated");
  assertError(await call("POST", "/plans", { session: other, body: request }), 403, "forbidden");
  assertError(await call("POST", "/plans", { session: await signIn("dealer01@brightspace.test"), body: request }), 403, "forbidden");
  // The organisation has two brands: the plan must say which one it is for.
  const unnamed = await call("POST", "/plans", { session: tenant, body: { name: request.name, region: request.region } });
  assertError(unnamed, 422, "invalid_input");
  assert.deepEqual(unnamed.body.fields, ["brand"]);
  const created = await call("POST", "/plans", { session: tenant, body: request });
  assert.equal(created.status, 201);
  const plan = created.body.plan;

  const items = `/plans/${plan}/items`;
  const atStart = await match("plan", plan);
  assertError(await call("POST", items, { body: { results: [candidate.id] }, headers: atStart }), 401, "unauthenticated");
  assertError(await call("POST", items, { session: other, body: { results: [candidate.id] }, headers: atStart }), 404, "not_found");
  assertError(await call("POST", items, { session: tenant, body: { results: [candidate.id] } }), 400, "invalid_input");
  const unknown = await call("POST", items, { session: tenant, body: { results: [crypto.randomUUID()] }, headers: atStart });
  assertError(unknown, 422, "invalid_input");
  assert.deepEqual(unknown.body.fields, ["results"]);
  const added = await call("POST", items, { session: tenant, body: { results: [candidate.id] }, headers: atStart });
  assert.deepEqual([added.status, added.body], [201, { plan, conflicts: [] }]);
  // The plan changed: the version read before the change no longer applies.
  assertError(await call("POST", items, { session: tenant, body: { results: [candidate.id] }, headers: atStart }), 412, "version_mismatch");
  // The same unit planned for a second format: one unit cannot be counted twice.
  const second = await call("POST", items, { session: tenant, body: { units: [{ unit: candidate.unit, format: FORMAT.cafe }] }, headers: await match("plan", plan) });
  assert.equal(second.status, 201);
  assert.equal(second.body.conflicts.length, 1);
  assert.match(second.body.conflicts[0], /^same_unit:[0-9a-f-]{36}:[0-9a-f-]{36}$/);

  const read = await call("GET", `/plans/${plan}`, { session: tenant });
  assert.deepEqual([read.status, read.body.plan, read.body.items.length, read.body.conflicts], [200, plan, 2, second.body.conflicts]);
  const fromMatching = read.body.items.find((i) => i.reasons.includes("origin:matching"));
  const byHand = read.body.items.find((i) => !i.reasons.includes("origin:matching"));
  assert.deepEqual([fromMatching.unit, fromMatching.eligibility, fromMatching.score], [candidate.unit, candidate.eligibility, candidate.score]);
  assert.deepEqual([byHand.unit, byHand.eligibility, "score" in byHand], [candidate.unit, "not_evaluated", false]);
  assert.deepEqual(second.body.conflicts[0].split(":").slice(1).sort(), [fromMatching.id, byHand.id].sort());
  assertError(await call("GET", `/plans/${plan}`), 401, "unauthenticated");
  // A plan may carry the tenant's own budget: another tenant and NFR are told it does not exist.
  assertError(await call("GET", `/plans/${plan}`, { session: other }), 404, "not_found");
  assertError(await call("GET", `/plans/${plan}`, { session: await signIn("officer.uji@brightspace.test") }), 404, "not_found");
});

// ---------------------------------------------------------------------------------------------- M4
// Calls outside the published contract (the dealer's word on a unit, file content): no schema to check against.
async function raw(method, route, { session, body, bytes, headers = {}, csrf = true } = {}) {
  const h = { ...headers };
  if (session) { h.Cookie = session.cookie; if (method !== "GET" && csrf) h["X-CSRF-Token"] = session.csrfToken; }
  if (body !== undefined) { h["Content-Type"] = "application/json"; h["Idempotency-Key"] = key(); }
  const response = await fetch(`${ASAL}${route.startsWith("/api/") ? "" : "/api/v1"}${route}`, { method, headers: h, body: bytes ?? (body === undefined ? undefined : JSON.stringify(body)), redirect: "manual" });
  return { status: response.status, headers: response.headers, bytes: Buffer.from(await response.arrayBuffer()) };
}
const M4 = {};
const M = 1_000_000;

test("M4 opportunities: a person promotes, the same combination is not opened twice, and a reader sees its own scope (CT-052 .. CT-055; MAT-10, OPP-01 .. OPP-03)", async () => {
  const officer = await signIn("officer.uji@brightspace.test");
  const tenant = await signIn("tenant01@brightspace.test");
  const other = await signIn("tenant02@brightspace.test");
  const dealer = await signIn("dealer01@brightspace.test");
  const admin = await signIn("admin.uji@brightspace.test");
  Object.assign(M4, { officer, tenant, other, dealer, admin });
  const brief = await confirmedBrief(FORMAT.booth);
  M4.brief = brief;
  // Each side promotes from its own evaluation: the Officer's promotion rests on NFR's run, not on the tenant's.
  const run = await call("POST", "/matching/runs", { session: officer, body: official(brief) });
  assert.equal(run.status, 202);
  // Eligible results on the station whose dealer holds a mandate. They are results, not opportunities.
  const eligible = (await db.query("SELECT m.unit_id FROM match_result m JOIN unit u ON u.id = m.unit_id WHERE m.run_id = $1 AND m.eligibility = 'eligible' AND u.station_id = $2 ORDER BY u.space_code", [run.body.run, S1])).map((r) => r.unit_id);
  assert.ok(eligible.length >= 2, "the fixture has two eligible units on S1");
  const countBefore = (await db.query("SELECT count(*)::int AS n FROM opportunity"))[0].n;
  const promote = (units, extra = {}) => ({ brief, units, start: "2027-07-01", end: "2030-07-01", owner: officer.account, action: "Hubungi PIC tenant untuk jadwal survei", ...extra });

  assertError(await call("POST", "/opportunities", { body: promote([eligible[0]]) }), 401, "unauthenticated");
  assertError(await call("POST", "/opportunities", { session: dealer, body: promote([eligible[0]]) }), 403, "forbidden");
  assertError(await call("POST", "/opportunities", { session: admin, body: promote([eligible[0]]) }), 403, "forbidden");
  assertError(await call("POST", "/opportunities", { session: other, body: promote([eligible[0]]) }), 404, "not_found");
  const inverted = await call("POST", "/opportunities", { session: officer, body: promote([eligible[0]], { start: "2030-07-01", end: "2027-07-01" }) });
  assertError(inverted, 422, "invalid_input");
  assert.deepEqual(inverted.body.fields, ["end"]);
  // A station without a mandate holder: held, with nothing created.
  assertError(await call("POST", "/opportunities", { session: officer, body: promote([UNIT.X]) }), 409, "opportunity_hold");

  const idem = key();
  const made = await call("POST", "/opportunities", { session: officer, body: promote([eligible[0]]), idempotencyKey: idem });
  assert.deepEqual([made.status, made.body.state], [201, "qualified"]);
  M4.opportunity = made.body.opportunity;
  M4.unit = eligible[0];
  const replay = await call("POST", "/opportunities", { session: officer, body: promote([eligible[0]]), idempotencyKey: idem });
  assert.deepEqual([replay.status, replay.body.opportunity, replay.headers.get("idempotent-replay")], [201, made.body.opportunity, "true"]);
  // The same format, period and units once more, by the tenant this time: the existing case answers (BR-065).
  const same = await call("POST", "/opportunities", { session: tenant, body: promote([eligible[0]]) });
  assert.deepEqual([same.status, same.body.opportunity], [201, made.body.opportunity]);
  const second = await call("POST", "/opportunities", { session: officer, body: promote([eligible[1]]) });
  assert.equal(second.status, 201);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM opportunity"))[0].n, countBefore + 2);

  assertError(await call("GET", "/opportunities"), 401, "unauthenticated");
  const mine = await call("GET", "/opportunities", { session: officer });
  assert.ok(mine.body.items.some((o) => o.id === made.body.opportunity && o.state === "qualified" && o.units.includes(eligible[0])));
  assert.ok((await call("GET", "/opportunities", { session: tenant })).body.items.some((o) => o.id === made.body.opportunity));
  assert.ok((await call("GET", "/opportunities", { session: dealer })).body.items.some((o) => o.id === made.body.opportunity));
  // A dealer without a mandate on the station reads an empty list. The second tenant account lost its membership
  // in the PIC transfer checks (CT-015, CT-016): an account without an organisation is a party to nothing.
  const foreign = await call("GET", "/opportunities", { session: await signIn("dealer02@brightspace.test") });
  assert.equal(foreign.status, 200, JSON.stringify(foreign.body));
  assert.ok(!foreign.body.items.some((o) => o.id === made.body.opportunity));
  assertError(await call("GET", "/opportunities", { session: other }), 403, "forbidden");
  assertError(await call("GET", "/opportunities", { session: admin }), 403, "forbidden");

  const one = `/opportunities/${made.body.opportunity}`;
  const detail = await call("GET", one, { session: officer });
  assert.deepEqual([detail.status, detail.body.opportunity.state, detail.body.history.length > 0], [200, "qualified", true]);
  assertError(await call("GET", one), 401, "unauthenticated");
  assertError(await call("GET", one, { session: other }), 404, "not_found");
  assertError(await call("GET", one, { session: admin }), 404, "not_found");

  // Transitions by hand: never without the version, never to a state that follows a contract (M5), never without a reason.
  const move = `/opportunities/${second.body.opportunity}/transitions`;
  const current = async () => match("opportunity", second.body.opportunity);
  assert.equal((await call("POST", move, { session: officer, body: { target: "cancelled", reason: "Uji kontrak" } })).status, 400);
  assertError(await call("POST", move, { session: officer, body: { target: "won", reason: "Uji kontrak: tidak dicatat manual" }, headers: await current() }), 409, "transition_invalid");
  assertError(await call("POST", move, { session: officer, body: { target: "negotiating", reason: "Uji kontrak: belum ada proposal" }, headers: await current() }), 409, "transition_invalid");
  assertError(await call("POST", move, { session: officer, body: { target: "cancelled" }, headers: await current() }), 422, "invalid_input");
  assertError(await call("POST", move, { session: officer, body: { target: "cancelled", reasonCode: "strategy_change", reason: "Uji kontrak: kebutuhan berubah" }, headers: { "If-Match": '"999"' } }), 412, "version_mismatch");
  assertError(await call("POST", move, { session: other, body: { target: "cancelled", reasonCode: "strategy_change", reason: "Uji kontrak: bukan pihak" }, headers: await current() }), 404, "not_found");
  const cancelled = await call("POST", move, { session: officer, body: { target: "cancelled", reasonCode: "strategy_change", reason: "Uji kontrak: kebutuhan berubah" }, headers: await current() });
  assert.deepEqual([cancelled.status, cancelled.body.state], [200, "cancelled"]);
});

test("M4 finance: a simulation is private, its metrics are shared one by one with one NFR account, and a revoked grant stops the next read (CT-056 .. CT-059; FIN-01 .. FIN-04)", async () => {
  const { officer, tenant, other, dealer, admin } = M4;
  const manager = await signIn("manager.uji@brightspace.test");
  const flows = { brief: M4.brief, initial: 100 * M, flows: [45 * M, 45 * M, 45 * M], discount: 10 };
  assertError(await call("POST", "/simulations", { body: flows }), 401, "unauthenticated");
  assertError(await call("POST", "/simulations", { session: officer, body: flows }), 403, "forbidden");
  assertError(await call("POST", "/simulations", { session: dealer, body: flows }), 403, "forbidden");
  assertError(await call("POST", "/simulations", { session: other, body: flows }), 404, "not_found");
  const made = await call("POST", "/simulations", { session: tenant, body: flows });
  assert.equal(made.status, 201);
  const metric = Object.fromEntries(made.body.metrics.map((m) => [m.name, m]));
  // Paket 2 section 11: NPV at 10% over three years and the IRR of the same flows.
  assert.deepEqual([metric.npv.value, metric.irr.value, metric.viability_status.value], [11_908_340, 16.65, 1]);
  // Flows alone say nothing about sales: the metric comes with its reason and no number.
  assert.deepEqual(["value" in metric.sales_year1, typeof metric.sales_year1.reason], [false, "string"]);
  // A required input left out is unknown, never zero.
  const partial = await call("POST", "/simulations", { session: tenant, body: { brief: M4.brief, inputs: { initialInvestment: 100 * M, dailyTransactions: 100, averageTransactionValue: 20_000, operatingDays: 300 } } });
  assert.equal(partial.status, 201);
  assert.ok(partial.body.metrics.filter((m) => m.name === "npv" || m.name === "cash_flow_year1").every((m) => !("value" in m) && m.reason.length > 0));
  assertError(await call("POST", "/simulations", { session: tenant, body: { ...flows, inputs: { rent: 1 } } }), 422, "invalid_input");

  const metrics = `/simulations/${made.body.simulation}/metrics`;
  assert.equal((await call("GET", metrics, { session: tenant })).body.metrics.length, made.body.metrics.length);
  assertError(await call("GET", metrics), 401, "unauthenticated");
  // Without a grant the simulation does not exist for NFR: its existence is not confirmed either.
  for (const outsider of [officer, manager]) assertError(await call("GET", metrics, { session: outsider }), 404, "not_found");
  for (const outsider of [other, dealer, admin]) assert.ok([403, 404].includes((await call("GET", metrics, { session: outsider })).status));

  const consents = `/simulations/${made.body.simulation}/consents`;
  const grant = { metrics: [metric.npv.id, metric.viability_status.id], recipient: officer.account, expires: new Date(Date.now() + 30 * 86_400_000).toISOString() };
  assertError(await call("POST", consents, { body: grant }), 401, "unauthenticated");
  assertError(await call("POST", consents, { session: other, body: grant }), 404, "not_found");
  assertError(await call("POST", consents, { session: tenant, body: { ...grant, recipient: dealer.account } }), 422, "invalid_input");
  assertError(await call("POST", consents, { session: tenant, body: { ...grant, expires: new Date(Date.now() + 400 * 86_400_000).toISOString() } }), 422, "invalid_input");
  const granted = await call("POST", consents, { session: tenant, body: grant });
  assert.deepEqual([granted.status, granted.body.grants.length], [200, 2]);

  // The named account reads the named metrics, and nothing more: no input, no other metric.
  const shared = await call("GET", metrics, { session: officer });
  assert.deepEqual([shared.status, shared.body.metrics.map((m) => m.name).sort()], [200, ["npv", "viability_status"]]);
  assert.doesNotMatch(JSON.stringify(shared.body), /45000000|100000000|16\.65/);
  assertError(await call("GET", metrics, { session: manager }), 404, "not_found");

  assertError(await call("POST", `/consents/${granted.body.grants[0]}/revoke`, { session: other, body: { reason: "Bukan pemilik simulasi" } }), 404, "not_found");
  assertError(await call("POST", `/consents/${granted.body.grants[0]}/revoke`, { session: tenant, body: { reason: "" } }), 422, "invalid_input");
  for (const id of granted.body.grants) assert.deepEqual((await call("POST", `/consents/${id}/revoke`, { session: tenant, body: { reason: "Uji kontrak: izin dicabut" } })).body, { state: "revoked" });
  assertError(await call("GET", metrics, { session: officer }), 404, "not_found");
  // Every read from outside, allowed or refused, is in the access history; the figures are not.
  const log = await db.query("SELECT outcome, count(*)::int AS n FROM financial_access_log WHERE simulation_id = $1 GROUP BY 1 ORDER BY 1", [made.body.simulation]);
  assert.deepEqual(log.map((r) => r.outcome), ["denied", "granted"]);
});

test("M4 proposals: a draft is NFR's, a sent version is frozen, sent once and answered per location; its PDF has no address that works alone (CT-060 .. CT-063; PRP-01 .. PRP-03, G08)", async () => {
  const { officer, tenant, other, dealer, admin } = M4;
  const body = { opportunities: [M4.opportunity], recipient: (await db.query("SELECT organization_id FROM opportunity WHERE id = $1", [M4.opportunity]))[0].organization_id };
  assertError(await call("POST", "/proposals", { body }), 401, "unauthenticated");
  assertError(await call("POST", "/proposals", { session: tenant, body }), 403, "forbidden");
  assertError(await call("POST", "/proposals", { session: dealer, body }), 403, "forbidden");
  const made = await call("POST", "/proposals", { session: officer, body });
  assert.deepEqual([made.status, made.body.version], [201, 1]);
  const one = `/proposals/${made.body.proposal}`;
  M4.proposal = made.body.proposal;
  const draft = await call("GET", one, { session: officer });
  assert.deepEqual([draft.status, draft.body.state, draft.body.opportunities], [200, "draft", [M4.opportunity]]);
  assertError(await call("GET", one), 401, "unauthenticated");
  // A draft does not exist for its future recipient.
  assertError(await call("GET", one, { session: tenant }), 404, "not_found");

  const current = async () => match("proposal", made.body.proposal);
  assert.equal((await call("POST", `${one}/send`, { session: officer })).status, 400);
  assertError(await call("POST", `${one}/send`, { session: tenant, headers: await current() }), 403, "forbidden");
  // The dealer has not confirmed its unit yet.
  assertError(await call("POST", `${one}/send`, { session: officer, headers: await current() }), 409, "unit_not_confirmed");
  const said = await raw("POST", `/opportunities/${M4.opportunity}/units/${M4.unit}`, { session: dealer, body: { decision: "confirm" } });
  assert.equal(said.status, 200);
  assertError(await call("POST", `${one}/send`, { session: officer, headers: { "If-Match": '"999"' } }), 412, "version_mismatch");
  const sent = await call("POST", `${one}/send`, { session: officer, headers: await current() });
  assert.deepEqual([sent.status, sent.body.state], [200, "sent"]);
  // The same version again, with a new key and the old version number: the first sending answers.
  const again = await call("POST", `${one}/send`, { session: officer, headers: { "If-Match": '"1"' } });
  assert.deepEqual([again.status, again.body], [200, sent.body]);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM notification WHERE message_key = 'notification.proposal_received' AND link = $1", [`/dashboard/proposals/${made.body.proposal}`]))[0].n, 1);
  assert.equal((await call("GET", `/opportunities/${M4.opportunity}`, { session: officer })).body.opportunity.state, "proposed");

  assert.equal((await call("GET", one, { session: tenant })).body.state, "sent");
  for (const outsider of [other, dealer, admin]) assertError(await call("GET", one, { session: outsider }), 404, "not_found");

  // The document: the recipient asks where it is, and the address only works with the recipient's own session.
  const file = (await db.query("SELECT pdf_file FROM proposal WHERE id = $1", [made.body.proposal]))[0].pdf_file;
  const access = await call("GET", `/files/${file}/access`, { session: tenant });
  assert.deepEqual([access.status, access.body.downloadUrl], [200, `/api/v1/files/${file}/content`]);
  assertError(await call("GET", `/files/${file}/access`), 401, "unauthenticated");
  for (const outsider of [other, dealer, admin]) assertError(await call("GET", `/files/${file}/access`, { session: outsider }), 404, "not_found");
  const pdf = await raw("GET", access.body.downloadUrl, { session: tenant });
  assert.deepEqual([pdf.status, pdf.headers.get("content-type"), pdf.bytes.subarray(0, 5).toString("latin1")], [200, "application/pdf", "%PDF-"]);
  assert.deepEqual([pdf.headers.get("cache-control"), pdf.headers.get("x-content-type-options")], ["private, no-store", "nosniff"]);
  assert.match(pdf.headers.get("content-disposition"), /^attachment; filename="proposal-/);
  assert.equal((await raw("GET", access.body.downloadUrl)).status, 401);
  for (const outsider of [other, dealer, admin]) assert.equal((await raw("GET", access.body.downloadUrl, { session: outsider })).status, 404);
  // NFR's own preview of the document is for NFR.
  assert.equal((await raw("GET", `${one}/pdf`, { session: officer })).bytes.subarray(0, 5).toString("latin1"), "%PDF-");
  assert.ok([403, 404].includes((await raw("GET", `${one}/pdf`, { session: tenant })).status));

  const answer = { opportunity: M4.opportunity, decision: "accept" };
  assertError(await call("POST", `${one}/responses`, { body: answer }), 401, "unauthenticated");
  assertError(await call("POST", `${one}/responses`, { session: officer, body: answer }), 403, "forbidden");
  assertError(await call("POST", `${one}/responses`, { session: other, body: answer }), 404, "not_found");
  assertError(await call("POST", `${one}/responses`, { session: tenant, body: { ...answer, decision: "reject" } }), 422, "invalid_input");
  const accepted = await call("POST", `${one}/responses`, { session: tenant, body: answer });
  assert.deepEqual([accepted.status, accepted.body], [200, { state: "negotiating" }]);
  assertError(await call("POST", `${one}/responses`, { session: tenant, body: answer }), 409, "proposal_state");
});

test("M4 conversations and files: participants only; a message with the word 'agreed' changes nothing; an attachment follows its thread (CT-064 .. CT-066; MSG-01, MSG-02, G08)", async () => {
  const { officer, tenant, other, dealer, admin } = M4;
  const open = { opportunity: M4.opportunity, participants: [tenant.account] };
  assertError(await call("POST", "/threads", { body: open }), 401, "unauthenticated");
  assertError(await call("POST", "/threads", { session: other, body: open }), 404, "not_found");
  assertError(await call("POST", "/threads", { session: admin, body: open }), 403, "forbidden");
  assertError(await call("POST", "/threads", { session: dealer, body: { ...open, participants: [other.account] } }), 422, "invalid_input");
  const thread = await call("POST", "/threads", { session: dealer, body: { ...open, body: "Unit siap disurvei minggu depan." } });
  assert.equal(thread.status, 201);
  const messages = `/threads/${thread.body.thread}/messages`;

  const read = await call("GET", messages, { session: tenant });
  assert.deepEqual([read.status, read.body.items.map((m) => [m.author, m.body])], [200, [[dealer.account, "Unit siap disurvei minggu depan."]]]);
  assertError(await call("GET", messages), 401, "unauthenticated");
  // NFR is a party of the opportunity, and still not a participant of this thread.
  for (const outsider of [officer, other, admin]) assertError(await call("GET", messages, { session: outsider }), 404, "not_found");
  for (const outsider of [officer, other]) assertError(await call("POST", messages, { session: outsider, body: { body: "Ikut menulis" } }), 404, "not_found");
  assertError(await call("POST", messages, { session: tenant, body: { body: "" } }), 422, "invalid_input");

  const before = (await db.query("SELECT status, row_version FROM opportunity WHERE id = $1", [M4.opportunity]))[0];
  const holds = (await db.query("SELECT count(*)::int AS n FROM allocation"))[0].n;
  const posted = await call("POST", messages, { session: tenant, body: { body: "Kami setuju, anggap saja sudah deal dan unit ditahan untuk kami." } });
  assert.equal(posted.status, 201);
  assert.deepEqual((await db.query("SELECT status, row_version FROM opportunity WHERE id = $1", [M4.opportunity]))[0], before);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM allocation"))[0].n, holds);

  // A file: announced, filled by its owner with the CSRF token, confirmed, attached to a message.
  const content = Buffer.from("Denah unit: 3 m x 4 m.\n", "utf8");
  const announce = { name: "denah.txt", mediaType: "text/plain", size: content.length, purpose: "message_attachment" };
  assertError(await call("POST", "/files", { body: announce }), 401, "unauthenticated");
  assertError(await call("POST", "/files", { session: tenant, body: { ...announce, mediaType: "application/zip" } }), 422, "file_rejected");
  const file = await call("POST", "/files", { session: tenant, body: announce });
  assert.deepEqual([file.status, file.body.uploadUrl], [201, `/api/v1/files/${file.body.file}/content`]);
  assert.equal((await raw("PUT", file.body.uploadUrl, { session: tenant, bytes: content, csrf: false })).status, 403);
  assert.equal((await raw("PUT", file.body.uploadUrl, { session: dealer, bytes: content })).status, 404);
  assert.equal((await raw("PUT", file.body.uploadUrl, { bytes: content })).status, 401);
  assert.equal((await raw("PUT", file.body.uploadUrl, { session: tenant, bytes: Buffer.concat([content, content]) })).status, 422);
  // Announced but not yet filled: cannot be confirmed or read.
  assertError(await call("POST", `/files/${file.body.file}/complete`, { session: tenant }), 409, "file_state");
  assert.equal((await raw("PUT", file.body.uploadUrl, { session: tenant, bytes: content })).status, 204);
  assertError(await call("POST", `/files/${file.body.file}/complete`, { session: dealer }), 404, "not_found");
  assert.deepEqual((await call("POST", `/files/${file.body.file}/complete`, { session: tenant })).body, { state: "ready" });
  assert.equal((await call("POST", messages, { session: tenant, body: { body: "Denah terlampir.", file: file.body.file } })).status, 201);
  const got = await raw("GET", (await call("GET", `/files/${file.body.file}/access`, { session: dealer })).body.downloadUrl, { session: dealer });
  assert.deepEqual([got.status, got.bytes.equals(content), got.headers.get("content-type")], [200, true, "text/plain"]);
  for (const outsider of [officer, other, admin]) assertError(await call("GET", `/files/${file.body.file}/access`, { session: outsider }), 404, "not_found");

  // Pages of a thread.
  const page = await call("GET", `${messages}?limit=2`, { session: dealer });
  assert.deepEqual([page.body.items.length, typeof page.body.nextCursor], [2, "string"]);
  const rest = await call("GET", `${messages}?limit=2&cursor=${page.body.nextCursor}`, { session: dealer });
  assert.deepEqual([rest.body.items.map((m) => m.body), "nextCursor" in rest.body], [["Denah terlampir."], false]);
});

test("M4 portfolio: an opportunity is assessed with the dealer's rent and the Group's simulated contribution as separate lines (OPT-02)", async () => {
  const { officer, tenant } = M4;
  const f = (axis, criterion, value) => ({ axis, criterion, value, valueKind: "estimated" });
  const body = { target: M4.opportunity, level: "opportunity", factors: [f("x", "economic_contribution", 80), f("x", "strategic_value", 70), f("x", "rental_condition", 60), f("y", "partnership_viability", 90), f("y", "unit_readiness", 80), f("y", "risk_control", 60)], horizonMonths: 36 };
  assertError(await call("POST", "/assessments", { session: tenant, body }), 403, "forbidden");
  const made = await call("POST", "/assessments", { session: officer, body });
  assert.deepEqual([made.status, made.body.state], [201, "preliminary"]);
  const stored = (await db.query("SELECT level, opportunity_ref, brand_id, context FROM assessment WHERE id = $1", [made.body.assessment]))[0];
  assert.deepEqual([stored.level, stored.opportunity_ref, stored.brand_id, stored.context.valueKind], ["opportunity", M4.opportunity, null, "simulated"]);
  assert.ok("dealerRentalIncome" in stored.context && "pertaminaContribution" in stored.context && !("total" in stored.context));
  assert.equal((await call("GET", `/assessments/${made.body.assessment}`, { session: officer })).status, 200);
});

// ---------------------------------------------------------------------------------------------- M5
// Commercial transactions over HTTP. The deeper rules (50 concurrent pairs, rollback, expiry) are proven on the
// use cases in tests/integration/14 to 18; here every operation of the contract is called with its headers,
// its refusals and its response schema.
const M5 = {};
const inHours = (h) => new Date(Date.now() + h * 3_600_000).toISOString();
const isoDay = (d) => d.toISOString().slice(0, 10);
const opportunityState = async (id) => (await db.query("SELECT status FROM opportunity WHERE id = $1", [id]))[0].status;
const doubleBooked = async () => (await db.query("SELECT count(*)::int AS n FROM allocation a JOIN allocation b ON a.cell_id = b.cell_id AND a.id < b.id AND a.span && b.span WHERE a.active AND b.active"))[0].n;
const json = (r) => JSON.parse(r.bytes.toString("utf8"));
const ANY = { "If-Match": '"1"' };
const STALE = { "If-Match": '"999"' };

/** A synthetic PDF uploaded the way a client does it: announce, send the content, confirm. Returns the file id. */
async function uploadPdf(session, purpose, name, text) {
  const bytes = pdfBytes(text);
  const file = await call("POST", "/files", { session, body: { name, mediaType: "application/pdf", size: bytes.length, purpose } });
  assert.equal(file.status, 201, JSON.stringify(file.body));
  assert.equal((await raw("PUT", file.body.uploadUrl, { session, bytes })).status, 204);
  assert.deepEqual((await call("POST", `/files/${file.body.file}/complete`, { session })).body, { state: "ready" });
  return file.body.file;
}

/** Two tenant organisations from different companies, verified through the real claim review, and two units on S1. */
async function m5Fixture() {
  if (M5.A) return M5;
  await smallMarketGroup();
  const A = await verifiedTenant("PT Penyewa API A (simulasi)");
  const B = await verifiedTenant("PT Penyewa API B (simulasi)");
  const bid = await makeUnit(S1, "API-BID", 48 * M), lease = await makeUnit(S1, "API-CTR", 48 * M);
  const brief = { A: (await briefFor(A.actor, A.brandId, "Gerai API A", [bid, lease])).briefId, B: (await briefFor(B.actor, B.brandId, "Gerai API B", [bid])).briefId };
  Object.assign(M5, { A, B, a: await signIn(A.email, FIXTURE_PASSWORD), b: await signIn(B.email, FIXTURE_PASSWORD), unit: { bid, lease }, brief });
  return M5;
}

test("M5 negotiation: every answer is a new version, a replaced version cannot be accepted, a refused counter-offer ends the offer (CT-073 .. CT-075, CT-077; NEG-01, AC-076)", async () => {
  const { officer, tenant, other, dealer, admin } = M4;
  const manager = await signIn("manager.uji@brightspace.test");
  const opportunity = M4.opportunity;
  const period = "2027-07-01/2030-07-01";
  const first = { opportunity, rent: 36 * M, period, paymentSchedule: "annual_upfront" };
  const versionRow = async (id) => (await db.query("SELECT version_no, state, annual_rent::float8 AS rent, payment_schedule FROM offer_version WHERE id = $1", [id]))[0];
  assert.equal(await opportunityState(opportunity), "negotiating");

  assertError(await call("POST", "/offers", { body: first }), 401, "unauthenticated");
  for (const outsider of [other, admin]) assertError(await call("POST", "/offers", { session: outsider, body: first }), 404, "not_found");
  const malformed = await call("POST", "/offers", { session: dealer, body: { ...first, period: "2027-07-01" } });
  assertError(malformed, 422, "invalid_input");
  assert.deepEqual(malformed.body.fields, ["period"]);
  // Nothing is assumed about a term the request leaves out.
  const noSchedule = await call("POST", "/offers", { session: dealer, body: { opportunity, rent: 36 * M, period } });
  assertError(noSchedule, 422, "invalid_input");
  assert.deepEqual(noSchedule.body.fields, ["paymentSchedule"]);

  // Duplicate request: the same key replays the first answer, another body under that key is a conflict.
  const idem = key();
  const made = await call("POST", "/offers", { session: dealer, body: first, idempotencyKey: idem });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const replay = await call("POST", "/offers", { session: dealer, body: first, idempotencyKey: idem });
  assert.deepEqual([replay.status, replay.body, replay.headers.get("idempotent-replay")], [201, made.body, "true"]);
  assertError(await call("POST", "/offers", { session: dealer, body: { ...first, rent: 37 * M }, idempotencyKey: idem }), 409, "conflict");
  assert.equal((await db.query("SELECT count(*)::int AS n FROM offer WHERE opportunity_id = $1", [opportunity]))[0].n, 1);
  const v1 = made.body.offerVersion;

  // The tenant answers: same offer, version 2. What the request leaves out is carried over from the version it answers.
  const counter = await call("POST", "/offers", { session: tenant, body: { opportunity, parent: v1, rent: 30 * M, period } });
  assert.deepEqual([counter.status, counter.body.offer], [201, made.body.offer]);
  const v2 = counter.body.offerVersion;
  assert.deepEqual(await versionRow(v2), { version_no: 2, state: "current", rent: 30 * M, payment_schedule: "annual_upfront" });
  assert.equal((await versionRow(v1)).state, "superseded");

  const decide = (v) => `/offer-versions/${v}/approvals`;
  const current = async () => match("offer", made.body.offer);
  assertError(await call("POST", decide(v2), { body: { decision: "accept" } }), 401, "unauthenticated");
  assert.equal((await call("POST", decide(v2), { session: dealer, body: { decision: "accept" } })).status, 400);
  // AC-076: the version that was replaced can no longer be accepted.
  assertError(await call("POST", decide(v1), { session: tenant, body: { decision: "accept" }, headers: await current() }), 409, "offer_version_stale");
  // NFR is no party to the rent: neither an Officer nor a Manager approves. An outsider is told the version does not exist.
  for (const nfr of [officer, manager]) assertError(await call("POST", decide(v2), { session: nfr, body: { decision: "accept" }, headers: await current() }), 403, "forbidden");
  for (const outsider of [other, admin]) assertError(await call("POST", decide(v2), { session: outsider, body: { decision: "accept" }, headers: await current() }), 404, "not_found");
  assertError(await call("POST", decide(v2), { session: dealer, body: { decision: "accept" }, headers: STALE }), 412, "version_mismatch");
  assert.equal((await versionRow(v2)).state, "current");

  // A refused counter-offer: a reason is required, and the offer is closed for good.
  assertError(await call("POST", decide(v2), { session: dealer, body: { decision: "reject" }, headers: await current() }), 422, "invalid_input");
  const refused = await call("POST", decide(v2), { session: dealer, body: { decision: "reject", reason: "Di bawah tarif yang dapat kami terima." }, headers: await current() });
  assert.deepEqual([refused.status, refused.body], [200, { state: "rejected" }]);
  assertError(await call("POST", decide(v2), { session: tenant, body: { decision: "accept" }, headers: await current() }), 409, "offer_state");
  assert.equal(await opportunityState(opportunity), "negotiating");

  // A new offer starts from version 1. Its author revises it: If-Match is required and an older state is refused.
  const second = await call("POST", "/offers", { session: dealer, body: { ...first, rent: 33 * M } });
  assert.equal(second.status, 201, JSON.stringify(second.body));
  const revise = `/offers/${second.body.offer}/revisions`;
  const now = async () => match("offer", second.body.offer);
  assert.equal((await call("POST", revise, { session: dealer, body: { rent: 34 * M, period } })).status, 400);
  assertError(await call("POST", revise, { session: dealer, body: { rent: 34 * M, period }, headers: STALE }), 412, "version_mismatch");
  assertError(await call("POST", revise, { session: other, body: { rent: 34 * M, period }, headers: await now() }), 404, "not_found");
  const revised = await call("POST", revise, { session: dealer, body: { rent: 34 * M, period }, headers: await now() });
  assert.equal(revised.status, 201, JSON.stringify(revised.body));
  assert.deepEqual(await versionRow(revised.body.offerVersion), { version_no: 2, state: "current", rent: 34 * M, payment_schedule: "annual_upfront" });

  // Withdrawal: only the author of the version in force, with a reason.
  const withdraw = `/offer-versions/${revised.body.offerVersion}/withdraw`;
  assertError(await call("POST", withdraw, { session: tenant, body: { reason: "Bukan penulis versi ini" }, headers: await now() }), 403, "forbidden");
  assertError(await call("POST", withdraw, { session: dealer, body: { reason: "x" }, headers: await now() }), 422, "invalid_input");
  const withdrawn = await call("POST", withdraw, { session: dealer, body: { reason: "Tarif akan dihitung ulang." }, headers: await now() });
  assert.deepEqual([withdrawn.status, withdrawn.body], [200, { state: "withdrawn" }]);

  // Agreement: the tenant's PIC accepts the version in force and the case becomes Selected. Selected holds nothing.
  const third = await call("POST", "/offers", { session: dealer, body: { ...first, rent: 35 * M } });
  assert.equal(third.status, 201, JSON.stringify(third.body));
  const agreed = await call("POST", decide(third.body.offerVersion), { session: tenant, body: { decision: "accept" }, headers: await match("offer", third.body.offer) });
  assert.deepEqual([agreed.status, agreed.body], [200, { state: "agreed" }]);
  assert.equal(await opportunityState(opportunity), "selected");
  assert.equal((await db.query("SELECT count(*)::int AS n FROM reservation WHERE opportunity_id = $1", [opportunity]))[0].n, 0);
  Object.assign(M5, { agreedVersion: third.body.offerVersion, replacedVersion: v1 });
});

test("M5 reservations: an agreement holds every unit or none, a repeated request never makes a second hold, a release frees the space at once (CT-078, CT-079; AST-05, AST-06, AC-021)", async () => {
  const { officer, tenant, other, dealer, admin } = M4;
  const opportunity = M4.opportunity;
  const body = { versionId: M5.agreedVersion };
  const holds = async () => (await db.query("SELECT count(*)::int AS n FROM reservation WHERE opportunity_id = $1 AND status = 'held'", [opportunity]))[0].n;
  const heldCells = async (ref) => (await db.query("SELECT count(*)::int AS n FROM allocation WHERE commitment_ref = $1 AND active", [ref]))[0].n;

  assertError(await call("POST", "/reservations", { body }), 401, "unauthenticated");
  // A version that is not the agreement in force of any case: replaced long ago, or made up.
  for (const versionId of [M5.replacedVersion, crypto.randomUUID()]) assertError(await call("POST", "/reservations", { session: tenant, body: { versionId } }), 404, "not_found");
  for (const outsider of [other, admin]) assert.ok([403, 404].includes((await call("POST", "/reservations", { session: outsider, body })).status));
  assert.equal(await holds(), 0);

  const idem = key();
  const made = await call("POST", "/reservations", { session: tenant, body, idempotencyKey: idem });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const row = (await db.query("SELECT hold_hours, hold_expires_at, parameter_ref FROM reservation WHERE id = $1", [made.body.reservation]))[0];
  // The duration comes from the published parameter and is kept with the hold.
  assert.deepEqual([made.body.expires, row.hold_hours > 0, typeof row.parameter_ref], [row.hold_expires_at.toISOString(), true, "string"]);
  assert.ok(await heldCells(made.body.reservation) > 0);
  // Duplicate transaction request: the same key replays the answer, and a new request by another party meets the hold that exists.
  const replay = await call("POST", "/reservations", { session: tenant, body, idempotencyKey: idem });
  assert.deepEqual([replay.status, replay.body, replay.headers.get("idempotent-replay")], [201, made.body, "true"]);
  const again = await call("POST", "/reservations", { session: dealer, body });
  assert.deepEqual([again.status, again.body], [201, made.body]);
  assert.deepEqual([await holds(), await opportunityState(opportunity), await doubleBooked()], [1, "reserved", 0]);

  const release = `/reservations/${made.body.reservation}/release`;
  const current = async () => match("reservation", made.body.reservation);
  const reason = "Uji kontrak: jadwal pembukaan berubah.";
  assertError(await call("POST", release, { body: { reason } }), 401, "unauthenticated");
  assert.equal((await call("POST", release, { session: tenant, body: { reason } })).status, 400);
  assertError(await call("POST", release, { session: tenant, body: { reason }, headers: STALE }), 412, "version_mismatch");
  for (const outsider of [other, admin]) assert.ok([403, 404].includes((await call("POST", release, { session: outsider, body: { reason }, headers: await current() })).status));
  assertError(await call("POST", release, { session: tenant, body: { reason: "" }, headers: await current() }), 422, "invalid_input");
  assert.equal(await holds(), 1);
  const released = await call("POST", release, { session: tenant, body: { reason }, headers: await current() });
  assert.deepEqual([released.status, released.body], [200, { state: "released" }]);
  assert.deepEqual([await holds(), await heldCells(made.body.reservation), await opportunityState(opportunity)], [0, 0, "selected"]);
  assertError(await call("POST", release, { session: tenant, body: { reason }, headers: await current() }), 409, "reservation_state");

  // The space is free again: a new hold is a new reservation, this time asked for by NFR.
  const second = await call("POST", "/reservations", { session: officer, body });
  assert.equal(second.status, 201, JSON.stringify(second.body));
  assert.notEqual(second.body.reservation, made.body.reservation);
  assert.deepEqual([await holds(), await opportunityState(opportunity), await doubleBooked()], [1, "reserved", 0]);
});

test("M5 bidding: tenants of two organisations bid sealed, the server clock decides what is late, the mandate holder selects, and nobody moves up when the winner steps back (CT-067 .. CT-072, CT-076; NEG-02 .. NEG-05, AC-077 .. AC-080, G05)", async () => {
  const { officer, tenant: uninvited, dealer, admin } = M4;
  const manager = await signIn("manager.uji@brightspace.test");
  const { A, B, a, b, unit, brief } = await m5Fixture();
  const span = { start: "2027-07-01", end: "2030-07-01" }, period = "2027-07-01/2030-07-01";
  const oppA = await caseOf(A.actor, brief.A, [unit.bid], span, "confirmed");
  const oppB = await caseOf(B.actor, brief.B, [unit.bid], span, "confirmed");
  const before = await opportunityState(oppA);
  const terms = { title: "Putaran uji kontrak API", paymentSchedule: "annual_upfront", selectionCriteria: "Sewa per tahun tertinggi di antara bid yang sah." };
  const prepare = { units: [unit.bid], ...span, deadline: inHours(48), terms };
  const refusals = async (id, reason) => (await db.query("SELECT count(*)::int AS n FROM bid_refusal WHERE round_id = $1 AND reason = $2", [id, reason]))[0].n;

  assertError(await call("POST", "/rounds", { body: prepare }), 401, "unauthenticated");
  for (const outsider of [a, admin]) assertError(await call("POST", "/rounds", { session: outsider, body: prepare }), 403, "forbidden");
  assertError(await call("POST", "/rounds", { session: dealer, body: { ...prepare, terms: {} } }), 422, "invalid_input");
  const idem = key();
  const made = await call("POST", "/rounds", { session: dealer, body: prepare, idempotencyKey: idem });
  assert.deepEqual([made.status, made.body.state], [201, "draft"], JSON.stringify(made.body));
  const replay = await call("POST", "/rounds", { session: dealer, body: prepare, idempotencyKey: idem });
  assert.deepEqual([replay.body, replay.headers.get("idempotent-replay")], [made.body, "true"]);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM bid_round WHERE title = $1", [terms.title]))[0].n, 1);
  const id = made.body.round, one = `/rounds/${id}`, offers = `${one}/offers`;
  const current = async () => match("bid_round", id);

  const read = await call("GET", one, { session: dealer });
  assert.deepEqual([read.status, read.body.state, read.body.terms, Date.parse(read.body.deadline) > Date.now()], [200, "draft", id, true]);
  assertError(await call("GET", one), 401, "unauthenticated");
  // A draft does not exist for a tenant.
  assertError(await call("GET", one, { session: a }), 404, "not_found");

  // Participants: through the opportunity each of them follows, named together with its organisation.
  const invitations = `${one}/invitations`;
  const invite = (opportunity, tenant) => ({ opportunity, tenant: tenant.actor.organizationId });
  assertError(await call("POST", invitations, { body: invite(oppA, A) }), 401, "unauthenticated");
  assert.equal((await call("POST", invitations, { session: dealer, body: invite(oppA, A) })).status, 400);
  assertError(await call("POST", invitations, { session: dealer, body: invite(oppA, A), headers: STALE }), 412, "version_mismatch");
  const wrong = await call("POST", invitations, { session: dealer, body: invite(oppA, B), headers: await current() });
  assertError(wrong, 422, "invalid_input");
  assert.deepEqual(wrong.body.fields, ["tenant"]);
  assert.equal((await call("POST", invitations, { session: dealer, body: invite(oppA, A), headers: await current() })).status, 201);
  // One participant is no competition: the round does not open.
  assertError(await call("POST", `${one}/open`, { session: dealer, headers: await current() }), 409, "round_state");
  assert.equal((await call("POST", invitations, { session: officer, body: invite(oppB, B), headers: await current() })).status, 201);
  assertError(await call("POST", `${one}/open`, { session: dealer, headers: STALE }), 412, "version_mismatch");
  assert.equal((await call("POST", `${one}/open`, { session: dealer })).status, 400);
  const opened = await call("POST", `${one}/open`, { session: dealer, headers: await current() });
  assert.deepEqual([opened.status, opened.body], [200, { state: "open" }]);
  assert.equal((await call("GET", one, { session: a })).body.state, "open");

  // AC-077 unauthorized bidding: knowing the round is not an invitation, and the attempt is kept.
  assertError(await call("GET", one, { session: uninvited }), 404, "not_found");
  assertError(await call("POST", "/offers", { session: uninvited, body: { opportunity: M4.opportunity, round: id, rent: 99 * M, period } }), 403, "not_invited");
  assert.equal(await refusals(id, "not_invited"), 1);
  for (const notBidder of [dealer, officer]) assert.ok([403, 404].includes((await call("POST", "/offers", { session: notBidder, body: { opportunity: oppA, round: id, rent: 99 * M, period } })).status));

  // Sealed bids of two organisations. A revision is a new version of the same bid.
  const bidA = await call("POST", "/offers", { session: a, body: { opportunity: oppA, round: id, rent: 50 * M, period } });
  const bidB = await call("POST", "/offers", { session: b, body: { opportunity: oppB, round: id, rent: 60 * M, period } });
  assert.deepEqual([bidA.status, bidB.status], [201, 201], JSON.stringify([bidA.body, bidB.body]));
  const revise = `/offers/${bidA.body.offer}/revisions`;
  assertError(await call("POST", revise, { session: a, body: { rent: 55 * M, period }, headers: STALE }), 412, "version_mismatch");
  const revised = await call("POST", revise, { session: a, body: { rent: 55 * M, period }, headers: await match("offer", bidA.body.offer) });
  assert.equal(revised.status, 201, JSON.stringify(revised.body));
  assert.notEqual(revised.body.offerVersion, bidA.body.offerVersion);

  // Confidential bid isolation. Another participant can neither revise nor withdraw a bid that is not its own, and reads no amount but its own.
  assertError(await call("POST", revise, { session: b, body: { rent: 1 * M, period }, headers: await match("offer", bidA.body.offer) }), 404, "not_found");
  assertError(await call("POST", `/offer-versions/${revised.body.offerVersion}/withdraw`, { session: b, body: { reason: "Bukan bid kami" }, headers: ANY }), 404, "not_found");
  assert.deepEqual((await db.query("SELECT v.annual_rent::float8 AS rent FROM offer_version v WHERE v.offer_id = $1 AND v.state = 'current'", [bidB.body.offer])).map((r) => r.rent), [60 * M]);
  // Before the deadline nobody on the organiser's side reads an amount either.
  for (const evaluator of [dealer, officer, manager]) assertError(await call("GET", offers, { session: evaluator }), 409, "round_state");
  const own = await call("GET", offers, { session: a });
  assert.deepEqual(own.body.items.map((i) => i.rent).sort(), [50 * M, 55 * M]);
  const ownB = await call("GET", offers, { session: b });
  assert.deepEqual(ownB.body.items.map((i) => i.rent), [60 * M]);
  assert.doesNotMatch(JSON.stringify(ownB.body), /5[05]000000/);
  assertError(await call("GET", offers, { session: uninvited }), 404, "not_found");
  assertError(await call("GET", offers), 401, "unauthenticated");

  // Test only: the deadline is reached now. Every check compares it with the clock of the database server.
  await db.query("UPDATE bid_round SET opens_at = now() - interval '1 hour', deadline = clock_timestamp() WHERE id = $1", [id]);
  // AC-078 late bid: refused whatever the client says, and recorded.
  assertError(await call("POST", revise, { session: a, body: { rent: 70 * M, period }, headers: await match("offer", bidA.body.offer) }), 409, "bid_late");
  assertError(await call("POST", "/offers", { session: b, body: { opportunity: oppB, round: id, rent: 80 * M, period } }), 409, "bid_late");
  assert.equal(await refusals(id, "late"), 2);

  // After the deadline the evaluators read the comparison. A participant still reads its own bid only.
  const comparison = await call("GET", offers, { session: dealer });
  assert.deepEqual(comparison.body.items.map((i) => [i.offerVersion, i.rent]), [[bidB.body.offerVersion, 60 * M], [revised.body.offerVersion, 55 * M]]);
  assert.equal((await call("GET", offers, { session: officer })).status, 200);
  assert.deepEqual((await call("GET", offers, { session: a })).body.items.map((i) => i.rent).sort(), [50 * M, 55 * M]);
  const evaluated = await raw("POST", `${one}/evaluate`, { session: officer, body: {} });
  assert.deepEqual([evaluated.status, json(evaluated).outcome, json(evaluated).recommended], [200, "winner", bidB.body.offerVersion]);
  // A recommendation selects nobody.
  assert.equal((await db.query("SELECT count(*)::int AS n FROM award WHERE round_id = $1", [id]))[0].n, 0);

  // Selection: by the mandate holder only, under the mandate in force, with a reason and the version of the round.
  const award = `/offer-versions/${bidB.body.offerVersion}/award`;
  const reason = "Sewa tertinggi di antara bid yang sah, sesuai kriteria yang diumumkan.";
  const mandate = (await db.query("SELECT md.id FROM mandate md JOIN membership mb ON mb.id = md.membership_id WHERE md.station_id = $1 AND md.revoked_at IS NULL AND mb.ends_at IS NULL", [S1]))[0].id;
  assertError(await call("POST", award, { body: { reason, mandate } }), 401, "unauthenticated");
  assert.equal((await call("POST", award, { session: dealer, body: { reason, mandate } })).status, 400);
  // Unauthorized approval: an Officer prepares and never selects, a Manager holds no mandate here, a participant selects nobody.
  for (const notSelector of [officer, manager, a]) assertError(await call("POST", award, { session: notSelector, body: { reason, mandate }, headers: await current() }), 403, "forbidden");
  assertError(await call("POST", award, { session: dealer, body: { reason, mandate: crypto.randomUUID() }, headers: await current() }), 403, "mandate_invalid");
  assertError(await call("POST", award, { session: dealer, body: { reason, mandate }, headers: STALE }), 412, "version_mismatch");
  assert.equal((await db.query("SELECT count(*)::int AS n FROM award WHERE round_id = $1", [id]))[0].n, 0);
  const awarded = await call("POST", award, { session: dealer, body: { reason, mandate }, headers: await current() });
  assert.deepEqual([awarded.status, awarded.body.state], [201, "selected"], JSON.stringify(awarded.body));
  assert.equal((await db.query("SELECT mandate_id FROM award WHERE id = $1", [awarded.body.award]))[0].mandate_id, mandate);

  // The selected tenant accepts this version. Another participant accepts nothing and learns nothing.
  const accept = `/offer-versions/${bidB.body.offerVersion}/approvals`;
  assertError(await call("POST", accept, { session: a, body: { decision: "accept" }, headers: ANY }), 404, "not_found");
  assertError(await call("POST", `/offer-versions/${revised.body.offerVersion}/approvals`, { session: a, body: { decision: "accept" }, headers: ANY }), 409, "award_state");
  const accepted = await call("POST", accept, { session: b, body: { decision: "accept" }, headers: ANY });
  assert.deepEqual([accepted.status, accepted.body], [200, { state: "accepted" }]);
  assert.deepEqual([await opportunityState(oppB), await opportunityState(oppA)], ["selected", before]);

  // AC-080, G05 winner withdrawal: the winner steps back with a reason, and nobody moves up in its place.
  const stepBack = await call("POST", `/offer-versions/${bidB.body.offerVersion}/withdraw`, { session: b, body: { reason: "Rencana ekspansi ditunda oleh direksi." }, headers: ANY });
  assert.deepEqual([stepBack.status, stepBack.body], [200, { state: "withdrawn" }]);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM award WHERE round_id = $1 AND status IN ('selected', 'accepted')", [id]))[0].n, 0);
  assert.notEqual(await opportunityState(oppB), "selected");
  assert.equal(await opportunityState(oppA), before);
  assert.equal(await doubleBooked(), 0);

  // Cancellation by the organiser, with a reason. The bids of a cancelled round stay sealed for good.
  const close = `${one}/close`;
  const why = "Objek ditarik: rencana renovasi SPBU berubah.";
  assert.equal((await call("POST", close, { session: dealer, body: { reason: why } })).status, 400);
  assertError(await call("POST", close, { session: a, body: { reason: why }, headers: await current() }), 403, "forbidden");
  assertError(await call("POST", close, { session: dealer, body: { reason: "x" }, headers: await current() }), 422, "invalid_input");
  assertError(await call("POST", close, { session: dealer, body: { reason: why }, headers: STALE }), 412, "version_mismatch");
  const closed = await call("POST", close, { session: dealer, body: { reason: why }, headers: await current() });
  assert.deepEqual([closed.status, closed.body], [200, { state: "cancelled" }]);
  assertError(await call("GET", offers, { session: dealer }), 409, "round_state");
  assert.equal((await call("GET", one, { session: dealer })).body.state, "cancelled");
});

test("M5 contracts: drafted from the hold, approved by three sides on one document version, signed into an allocation, activated, renewed and ended (CT-083 .. CT-088, CT-090, CT-091; CTR-01 .. CTR-04, AC-081 .. AC-084, G06, G08)", async () => {
  const { officer, dealer, admin, tenant: stranger } = M4;
  const manager = await signIn("manager.uji@brightspace.test");
  const { A, a, unit, brief } = await m5Fixture();
  const clock = new Date(), today = isoDay(clock);
  const month = (years) => `${clock.getUTCFullYear() + years}-${String(clock.getUTCMonth() + 1).padStart(2, "0")}-01`;
  // A period that has already started, so that the signed contract can become active today.
  const span = { start: month(0), end: month(2) };
  const held = await reservedCase(A.actor, brief.A, { [unit.lease]: 60 * M }, span);

  const templates = await call("GET", "/templates", { session: officer });
  assert.deepEqual([templates.status, templates.body.items.length >= 1], [200, true]);
  assertError(await call("GET", "/templates"), 401, "unauthenticated");
  for (const notNfr of [a, dealer, admin]) assertError(await call("GET", "/templates", { session: notNfr }), 403, "forbidden");

  const draft = { reservation: held.reservationId, template: templates.body.items[0].id, effective: span.start };
  assertError(await call("POST", "/contracts", { body: draft }), 401, "unauthenticated");
  for (const notNfr of [a, dealer]) assertError(await call("POST", "/contracts", { session: notNfr, body: draft }), 403, "forbidden");
  // The terms are the agreed ones: another effective date is not a detail of the document.
  const moved = await call("POST", "/contracts", { session: officer, body: { ...draft, effective: month(1) } });
  assertError(moved, 422, "invalid_input");
  assert.deepEqual(moved.body.fields, ["effective"]);
  const unknown = await call("POST", "/contracts", { session: officer, body: { ...draft, template: crypto.randomUUID() } });
  assertError(unknown, 422, "invalid_input");
  assert.deepEqual(unknown.body.fields, ["template"]);
  assertError(await call("POST", "/contracts", { session: officer, body: { ...draft, reservation: crypto.randomUUID() } }), 404, "not_found");
  const idem = key();
  const made = await call("POST", "/contracts", { session: officer, body: draft, idempotencyKey: idem });
  assert.deepEqual([made.status, made.body.state], [201, "draft"], JSON.stringify(made.body));
  // Duplicate transaction request: the key replays the answer, and a second contract for the same agreement is refused.
  const replay = await call("POST", "/contracts", { session: officer, body: draft, idempotencyKey: idem });
  assert.deepEqual([replay.body, replay.headers.get("idempotent-replay")], [made.body, "true"]);
  assert.equal((await call("POST", "/contracts", { session: officer, body: draft })).status, 409);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM contract WHERE opportunity_id = $1", [held.id]))[0].n, 1);
  const id = made.body.contract, one = `/contracts/${id}`;
  const current = async () => match("contract", id);
  const row = async () => (await db.query("SELECT status, allocation_state, current_document_id FROM contract WHERE id = $1", [id]))[0];

  assert.equal(json(await raw("POST", `${one}/submit`, { session: officer, body: {} })).state, "in_review");
  // Reading: NFR, the tenant organisation of the contract and the dealer that holds the mandate of its station. Nobody else.
  for (const party of [officer, a, dealer]) {
    const r = await call("GET", one, { session: party });
    assert.deepEqual([r.status, r.body.id, r.body.state, r.body.effective, r.body.documents.length], [200, id, "in_review", span.start, 1]);
  }
  assertError(await call("GET", one), 401, "unauthenticated");
  for (const outsider of [stranger, admin]) assertError(await call("GET", one, { session: outsider }), 404, "not_found");

  // Approval: on exactly the document version under review, with the version of the contract.
  const document = (await row()).current_document_id;
  const decide = async (session, body = {}, headers) => call("POST", `${one}/approvals`, { session, body: { document, decision: "accept", ...body }, headers: headers ?? (await current()) });
  assertError(await call("POST", `${one}/approvals`, { body: { document, decision: "accept" } }), 401, "unauthenticated");
  assert.equal((await call("POST", `${one}/approvals`, { session: a, body: { document, decision: "accept" } })).status, 400);
  // Unauthorized approval: an Officer never approves; an outsider approves nothing.
  assertError(await decide(officer), 403, "forbidden");
  for (const outsider of [stranger, admin]) assert.ok([403, 404].includes((await decide(outsider)).status));
  assertError(await decide(a, {}, STALE), 412, "version_mismatch");
  assert.equal((await db.query("SELECT count(*)::int AS n FROM contract_approval WHERE contract_id = $1", [id]))[0].n, 0);
  assert.deepEqual((await decide(a)).body, { state: "in_review" });
  assert.deepEqual((await decide(dealer)).body, { state: "in_review" });

  // Signature: only NFR, only with the version of the contract, and never before the third approval.
  const signedCopy = await uploadPdf(officer, "contract_signed", "kontrak-bertanda-tangan.pdf", `salinan bertanda tangan sintetis ${id}`);
  const signature = { kind: "signed", file: signedCopy, document, signedOn: today };
  const documents = (session, body, headers) => call("POST", `${one}/documents`, { session, body, headers });
  assertError(await documents(officer, signature, await current()), 409, "contract_not_approved");
  assert.deepEqual((await decide(manager)).body, { state: "approved" });
  assertError(await call("POST", `${one}/documents`, { body: signature }), 401, "unauthenticated");
  assert.equal((await documents(officer, signature)).status, 400);
  assertError(await documents(a, signature, await current()), 403, "forbidden");
  assertError(await documents(officer, signature, STALE), 412, "version_mismatch");
  const otherKind = await documents(officer, { ...signature, kind: "final" }, await current());
  assertError(otherKind, 422, "invalid_input");
  assert.deepEqual(otherKind.body.fields, ["kind"]);
  // Contract activation failure: an approved contract is not a signed one.
  const activate = (session, evidence, headers) => call("POST", `${one}/activate`, { session, body: evidence ? { evidence } : {}, headers });
  assertError(await activate(officer, document, await current()), 409, "contract_state");
  assert.deepEqual([(await row()).status, await opportunityState(held.id)], ["approved", "reserved"]);

  const signed = await documents(officer, signature, await current());
  assert.equal(signed.status, 201, JSON.stringify(signed.body));
  // G06: in the same commit the hold became the allocation of the contract and the case became Won. At no moment two commitments, or none.
  assert.deepEqual([(await row()).status, (await row()).allocation_state, await opportunityState(held.id)], ["signed", "secured", "won"]);
  assert.equal((await db.query("SELECT status FROM reservation WHERE id = $1", [held.reservationId]))[0].status, "converted");
  assert.deepEqual(await db.query("SELECT DISTINCT commitment_kind, commitment_ref FROM allocation WHERE active AND unit_id = $1", [unit.lease]), [{ commitment_kind: "contract", commitment_ref: id }]);
  assert.equal(await doubleBooked(), 0);
  const afterSignature = await call("GET", one, { session: a });
  assert.deepEqual([afterSignature.body.state, afterSignature.body.documents.includes(signed.body.document)], ["signed", true]);
  // G08: the signed copy is read by the parties through the application, never by a stranger.
  assert.equal((await call("GET", `/files/${signedCopy}/access`, { session: a })).status, 200);
  for (const outsider of [stranger, admin]) assertError(await call("GET", `/files/${signedCopy}/access`, { session: outsider }), 404, "not_found");

  // Activation: the signed copy is named as evidence. Signed is not active, and active is not an open outlet.
  assert.equal((await activate(officer, signed.body.document)).status, 400);
  const noEvidence = await activate(officer, undefined, await current());
  assertError(noEvidence, 422, "invalid_input");
  assert.deepEqual(noEvidence.body.fields, ["evidence"]);
  assertError(await activate(officer, document, await current()), 422, "invalid_input");
  assertError(await activate(a, signed.body.document, await current()), 403, "forbidden");
  assertError(await activate(officer, signed.body.document, STALE), 412, "version_mismatch");
  const activated = await activate(officer, signed.body.document, await current());
  assert.deepEqual([activated.status, activated.body], [200, { state: "active" }]);
  assert.equal((await db.query("SELECT operational_on FROM contract WHERE id = $1", [id]))[0].operational_on, null);

  // Renewal: a new contract for the adjacent period. The earlier contract, its rent and its allocation stay as they are.
  const renew = (session, body, headers) => call("POST", `${one}/renewals`, { session, body, headers });
  const next = { start: span.end, end: month(3) };
  assert.equal((await renew(officer, next)).status, 400);
  const gap = await renew(officer, { ...next, start: month(1) }, await current());
  assertError(gap, 422, "invalid_input");
  assert.deepEqual(gap.body.fields, ["start"]);
  assertError(await renew(a, next, await current()), 403, "forbidden");
  assertError(await renew(officer, next, STALE), 412, "version_mismatch");
  const renewal = await renew(officer, next, await current());
  assert.deepEqual([renewal.status, renewal.body], [201, { opportunity: held.id }], JSON.stringify(renewal.body));
  const listed = json(await raw("GET", `/contracts?opportunity=${held.id}`, { session: officer }));
  assert.deepEqual(listed.items.map((c) => [c.state, c.effective, c.end]).sort(), [["active", span.start, span.end], ["draft", span.end, month(3)]]);
  assert.deepEqual(await db.query("SELECT DISTINCT commitment_kind, commitment_ref FROM allocation WHERE active AND unit_id = $1", [unit.lease]), [{ commitment_kind: "contract", commitment_ref: id }]);

  // Ending before the agreed end: a Manager, with a reason, a date and the evidence kept with the contract.
  const evidence = await uploadPdf(manager, "contract_document", "surat-pengakhiran.pdf", `surat pengakhiran sintetis ${id}`);
  const ending = { date: today, reason: "Uji kontrak: pengakhiran atas kesepakatan para pihak.", evidence };
  const end = (session, body, headers) => call("POST", `${one}/end`, { session, body, headers });
  assertError(await call("POST", `${one}/end`, { body: ending }), 401, "unauthenticated");
  assert.equal((await end(manager, ending)).status, 400);
  for (const notManager of [officer, a, dealer]) assertError(await end(notManager, ending, await current()), 403, "forbidden");
  assertError(await end(manager, ending, STALE), 412, "version_mismatch");
  assertError(await end(manager, { ...ending, reason: "" }, await current()), 422, "invalid_input");
  assert.equal((await row()).status, "active");
  const ended = await end(manager, ending, await current());
  assert.deepEqual([ended.status, ended.body], [200, { state: "terminated" }], JSON.stringify(ended.body));
  assert.deepEqual((await db.query("SELECT object_type, object_id FROM file_object WHERE id = $1", [evidence]))[0], { object_type: "contract", object_id: id });
  assertError(await end(manager, { ...ending, evidence: undefined }, await current()), 409, "contract_state");
  assert.equal(await doubleBooked(), 0);
});

// ---------------------------------------------------------------------------------------------
// M6 • Monitoring, economic contribution, attribution and reports. The rules are covered against
// the use cases in tests/integration/19 to 21; here the six operations of the contract are called
// with their headers, their refusals and their response schemas.
test("M6 monitoring and reports: an opening apart from the signature, one fee reported twice is one event, attribution needs its trail, reports carry their denominator (CT-089, CT-092 .. CT-096; BI-01 .. BI-06, AC-085 .. AC-090, G07)", async () => {
  const { officer, dealer, admin, tenant: stranger } = M4;
  const manager = await signIn("manager.uji@brightspace.test");
  const { A, a } = await m5Fixture();
  const today = isoDay(new Date());
  const dayBefore = (d) => isoDay(new Date(Date.parse(`${d}T00:00:00Z`) - 86_400_000));
  const u1 = await makeUnit(S1, "API-M6A", 48 * M), u2 = await makeUnit(S1, "API-M6B", 48 * M);
  const brief = (await briefFor(A.actor, A.brandId, "Gerai API M6", [u1, u2])).briefId;
  const report = async (route, session = officer) => call("GET", route, { session });
  const before = { pipeline: (await db.query("SELECT 1 FROM opportunity LIMIT 1")).length ? (await report("/reports/pipeline")).body : { proposed: 0, won: 0, opened: 0, unknown: 0 }, portfolio: (await report("/reports/portfolio")).body };

  // Two active contracts: an old lead helped by a proposal, and a lead whose origin nobody stated.
  const first = await contractFromLead(A.actor, brief, u1, "nfr_outbound", { rent: 48 * M });
  const second = await contractFromLead(A.actor, brief, u2, "other", { rent: 48 * M });
  const current = async (id = first.id) => match("contract", id);

  // AC-085: signed and active, and still not an opened outlet.
  const signed = (await report("/reports/pipeline")).body;
  assert.deepEqual([signed.won - before.pipeline.won, signed.opened - before.pipeline.opened, signed.proposed - before.pipeline.proposed], [2, 0, 2]);

  // CT-089 POST /contracts/{id}/openings
  const openings = `/contracts/${first.id}/openings`;
  const open = (session, body, headers) => call("POST", openings, { session, body, headers });
  assertError(await call("POST", openings, { body: { opened: today } }), 401, "unauthenticated");
  assert.equal((await open(a, { opened: today })).status, 400);
  assertError(await open(stranger, { opened: today }, await current()), 404, "not_found");
  assertError(await open(admin, { opened: today }, await current()), 403, "forbidden");
  assertError(await open(a, { opened: today }, STALE), 412, "version_mismatch");
  const future = await open(a, { opened: isoDay(new Date(Date.now() + 3 * 86_400_000)) }, await current());
  assertError(future, 422, "invalid_input");
  assert.deepEqual(future.body.fields, ["opened"]);
  const wrongOutlet = await open(a, { opened: today, outlet: crypto.randomUUID() }, await current());
  assertError(wrongOutlet, 422, "invalid_input");
  assert.deepEqual(wrongOutlet.body.fields, ["outlet"]);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM opening WHERE contract_id = $1", [first.id]))[0].n, 0);
  // The tenant of the contract records its own opening.
  const idem = key(), headers = await current();
  const opened = await call("POST", openings, { session: a, body: { opened: today }, headers, idempotencyKey: idem });
  assert.equal(opened.status, 201, JSON.stringify(opened.body));
  const replayed = await call("POST", openings, { session: a, body: { opened: today }, headers, idempotencyKey: idem });
  assert.deepEqual([replayed.body, replayed.headers.get("idempotent-replay")], [opened.body, "true"]);
  assertError(await open(dealer, { opened: today }, await current()), 409, "contract_state");
  const outlet = (await db.query("SELECT id, status, to_char(opened_on, 'YYYY-MM-DD') AS opened FROM outlet WHERE contract_id = $1", [first.id]))[0];
  assert.deepEqual([outlet.status, outlet.opened, (await db.query("SELECT status FROM contract WHERE id = $1", [first.id]))[0].status], ["operating", today, "active"]);
  const afterOpening = (await report("/reports/pipeline")).body;
  // Opened now, and not yet classified: reported with the unknown ones.
  assert.deepEqual([afterOpening.opened - signed.opened, afterOpening.won - signed.won, afterOpening.unknown - signed.unknown], [1, 0, 1]);

  // CT-094 POST /outlets/{id}/observations
  const observations = `/outlets/${outlet.id}/observations`;
  const observe = (session, body, headers) => call("POST", observations, { session, body, headers });
  const outletVersion = async () => match("outlet", outlet.id);
  const seen = { observed: today, status: "operating" };
  assertError(await call("POST", observations, { body: seen }), 401, "unauthenticated");
  assert.equal((await observe(dealer, seen)).status, 400);
  assertError(await observe(stranger, seen, await outletVersion()), 404, "not_found");
  assertError(await observe(admin, seen, await outletVersion()), 403, "forbidden");
  assertError(await observe(dealer, seen, STALE), 412, "version_mismatch");
  const badStatus = await observe(dealer, { ...seen, status: "ramai" }, await outletVersion());
  assertError(badStatus, 422, "invalid_input");
  assert.deepEqual(badStatus.body.fields, ["status"]);
  // AC-089: saved without a turnover figure, and the gap is stored as a gap.
  const plain = await observe(dealer, { ...seen, note: "Uji kontrak: buka normal." }, await outletVersion());
  assert.equal(plain.status, 201, JSON.stringify(plain.body));
  assert.deepEqual((await db.query("SELECT turnover, turnover_period, side FROM outlet_observation WHERE id = $1", [plain.body.observation]))[0], { turnover: null, turnover_period: null, side: "dealer" });
  // Only the tenant states its turnover: the same figure sent by the mandate holder or by NFR is refused.
  for (const notTenant of [dealer, officer]) {
    const refused = await observe(notTenant, { ...seen, turnover: 90 * M, turnoverPeriod: "month" }, await outletVersion());
    assertError(refused, 422, "invalid_input");
    assert.deepEqual(refused.body.fields, ["turnover"]);
  }
  const own = await observe(a, { ...seen, turnover: 90 * M, turnoverPeriod: "month" }, await outletVersion());
  assert.equal(own.status, 201, JSON.stringify(own.body));
  assert.deepEqual((await db.query("SELECT turnover::float8 AS turnover, turnover_shared FROM outlet_observation WHERE id = $1", [own.body.observation]))[0], { turnover: 90 * M, turnover_shared: false });

  // CT-092 POST /contracts/{id}/economic-events
  const events = `/contracts/${first.id}/economic-events`;
  const record = (session, body, headers) => call("POST", events, { session, body, headers });
  const fee = { kind: "management_fee", amount: 6 * M, source: "pertamina_retail", reference: "PR-API-0001", booked: today };
  assertError(await call("POST", events, { body: fee }), 401, "unauthenticated");
  assert.equal((await record(officer, fee)).status, 400);
  for (const notNfr of [a, dealer, admin]) assertError(await record(notNfr, fee, await current()), 403, "forbidden");
  assertError(await record(officer, fee, STALE), 412, "version_mismatch");
  const asText = await record(officer, { ...fee, amount: "6000000" }, await current());
  assertError(asText, 422, "invalid_input");
  assert.deepEqual(asText.body.fields, ["amount"]);
  const early = await record(officer, { ...fee, booked: "2020-01-01" }, await current());
  assertError(early, 422, "invalid_input");
  assert.deepEqual(early.body.fields, ["booked"]);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM economic_event WHERE contract_id = $1", [first.id]))[0].n, 0);
  const contribution = async () => (await report("/reports/portfolio")).body.contribution;
  const base = await contribution();
  // AC-087: the payment to Pertamina Retail, then its report to PPN. One event, one receipt of the Group.
  const paid = await record(officer, fee, await current());
  assert.deepEqual([paid.status, paid.body.state], [201, "confirmed"], JSON.stringify(paid.body));
  const reported = await record(manager, { ...fee, source: "ppn", reference: "PPN-API-0001" }, await current());
  assert.deepEqual([reported.status, reported.body], [201, { event: paid.body.event, state: "confirmed" }]);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM economic_event WHERE contract_id = $1", [first.id]))[0].n, 1);
  assert.equal(await contribution() - base, 6 * M);
  // The same report again, with a new key: still the same event, nothing added.
  assert.deepEqual((await record(officer, fee, await current())).body, { event: paid.body.event, state: "confirmed" });
  assert.equal(await contribution() - base, 6 * M);
  // A reference names one payment: not also a fee of another contract, and not another amount.
  const onOther = await call("POST", `/contracts/${second.id}/economic-events`, { session: officer, body: fee, headers: await current(second.id) });
  assertError(onOther, 409, "conflict");
  assertError(await record(officer, { ...fee, amount: 7 * M }, await current()), 409, "conflict");
  // A third source with another amount: the event is held and leaves the contribution until a Manager decides.
  const mismatch = await record(officer, { ...fee, source: "bank", reference: "TRX-API-0001", amount: 5 * M }, await current());
  assert.deepEqual([mismatch.status, mismatch.body], [201, { event: paid.body.event, state: "held" }]);
  assert.equal(await contribution() - base, 0);
  assert.equal((await db.query("SELECT kind, status FROM commercial_issue WHERE event_id = $1", [paid.body.event]))[0].kind, "reconciliation");
  assertError(await call("POST", `/contracts/${crypto.randomUUID()}/economic-events`, { session: officer, body: fee, headers: ANY }), 404, "not_found");

  // CT-093 POST /openings/{id}/attribution
  const attribution = `/openings/${opened.body.opening}/attribution`;
  const classify = (session, body, headers) => call("POST", attribution, { session, body, headers });
  const assisted = { channel: "assisted", reason: "Uji kontrak: lead lama, proposal lewat platform diterima tenant." };
  assertError(await call("POST", attribution, { body: assisted }), 401, "unauthenticated");
  assert.equal((await classify(officer, assisted)).status, 400);
  for (const notNfr of [a, dealer, admin]) assertError(await classify(notNfr, assisted, ANY), 403, "forbidden");
  assertError(await classify(officer, assisted, STALE), 412, "version_mismatch");
  // AC-088: a classification the trail does not support is refused, and nothing is stored.
  const generated = await classify(officer, { ...assisted, channel: "generated" }, ANY);
  assertError(generated, 422, "invalid_input");
  assert.deepEqual(generated.body.fields, ["channel"]);
  const noReason = await classify(officer, { channel: "assisted" }, ANY);
  assertError(noReason, 422, "invalid_input");
  assert.deepEqual(noReason.body.fields, ["reason"]);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM attribution WHERE opening_id = $1", [opened.body.opening]))[0].n, 0);
  const decided = await classify(officer, assisted, ANY);
  assert.deepEqual([decided.status, decided.body], [200, { state: "assisted" }], JSON.stringify(decided.body));
  // A later decision needs the version after the first one.
  assertError(await classify(manager, { channel: "unknown", reason: "Uji kontrak: ditinjau ulang oleh Manager." }, ANY), 412, "version_mismatch");
  assertError(await call("POST", `/openings/${crypto.randomUUID()}/attribution`, { session: officer, body: assisted, headers: ANY }), 404, "not_found");
  // The lead without a trail: only "unknown" is accepted.
  const secondOpening = await call("POST", `/contracts/${second.id}/openings`, { session: officer, body: { opened: today }, headers: await current(second.id) });
  assert.equal(secondOpening.status, 201, JSON.stringify(secondOpening.body));
  const other = `/openings/${secondOpening.body.opening}/attribution`;
  assertError(await call("POST", other, { session: officer, body: assisted, headers: ANY }), 422, "invalid_input");
  assert.deepEqual((await call("POST", other, { session: officer, body: { channel: "unknown", reason: "Uji kontrak: sumber lead tidak dicatat." }, headers: ANY })).body, { state: "unknown" });

  // CT-096 GET /reports/pipeline
  assertError(await call("GET", "/reports/pipeline"), 401, "unauthenticated");
  for (const notNfr of [a, dealer, admin]) assertError(await report("/reports/pipeline", notNfr), 403, "forbidden");
  const cohort = await report(`/reports/pipeline?start=${today}&end=${today}`);
  assert.equal(cohort.status, 200, JSON.stringify(cohort.body));
  const all = (await report("/reports/pipeline")).body;
  // Two opened; one assisted, one unknown: the unknown one is the only opening without a supported classification.
  assert.deepEqual([all.won - before.pipeline.won, all.opened - before.pipeline.opened, all.unknown - before.pipeline.unknown, all.proposed - before.pipeline.proposed], [2, 2, 1, 2]);
  const firstDay = (await db.query("SELECT to_char(min(created_at)::date, 'YYYY-MM-DD') AS d FROM opportunity"))[0].d;
  // AC-090: a window that ends before the first record has no data. It is not answered with zeros.
  assertError(await report(`/reports/pipeline?start=${dayBefore(dayBefore(firstDay))}&end=${dayBefore(firstDay)}`), 422, "history_unavailable");
  assert.equal((await report(`/reports/pipeline?start=${today}&end=${dayBefore(today)}`)).status, 422);
  const badDay = await report("/reports/pipeline?start=kemarin");
  assertError(badDay, 422, "invalid_input");
  assert.deepEqual(badDay.body.fields, ["start"]);

  // CT-095 GET /reports/portfolio
  assertError(await call("GET", "/reports/portfolio"), 401, "unauthenticated");
  for (const notNfr of [a, dealer, admin]) assertError(await report("/reports/portfolio", notNfr), 403, "forbidden");
  const portfolio = await report(`/reports/portfolio?asOf=${today}`);
  assert.equal(portfolio.status, 200, JSON.stringify(portfolio.body));
  // AC-086: the figure comes with its denominator, what was left out of it and the day it is read on.
  const units = (await db.query("SELECT count(*)::int AS n FROM unit WHERE lifecycle = 'active'"))[0].n;
  assert.equal(portfolio.body.eligible + portfolio.body.excluded, units);
  assert.equal(portfolio.body.occupied <= portfolio.body.eligible, true);
  assert.match(portfolio.body.basis, /verified_eligible_units_on_reference_date/);
  assert.equal(portfolio.body.basis.endsWith(`as of ${today}`), true);
  const region = await report("/reports/portfolio?region=kota-simulasi");
  assert.equal(region.status, 200, JSON.stringify(region.body));
  assert.equal(region.body.eligible + region.body.excluded <= units, true);
  const noRegion = await report("/reports/portfolio?region=kota-yang-tidak-ada");
  assertError(noRegion, 422, "invalid_input");
  assert.deepEqual(noRegion.body.fields, ["region"]);
  const inventoryStart = (await db.query("SELECT to_char(least((SELECT min(created_at)::date FROM unit), (SELECT min(observed_on) FROM occupancy)), 'YYYY-MM-DD') AS d"))[0].d;
  assertError(await report(`/reports/portfolio?asOf=${dayBefore(inventoryStart)}`), 422, "history_unavailable");
  const tomorrow = await report(`/reports/portfolio?asOf=${isoDay(new Date(Date.now() + 2 * 86_400_000))}`);
  assertError(tomorrow, 422, "invalid_input");
  assert.deepEqual(tomorrow.body.fields, ["asOf"]);
  // No report carries a turnover figure or a party's private input.
  for (const r of [portfolio, region, cohort]) assert.doesNotMatch(JSON.stringify(r.body), /turnover|90000000/);
});

test("no response carries a password, a hash or a token digest", async () => {
  const admin = await signIn("admin.uji@brightspace.test");
  for (const r of [await call("GET", "/me", { session: admin }), await call("GET", "/stations?number=99000", { session: admin })]) {
    assert.doesNotMatch(JSON.stringify(r.body), /scrypt\$|password|token_digest|passwordHash/i);
  }
});

test("every implemented M1 to M6 operation returned a success response that matches its OpenAPI schema", () => {
  assert.deepEqual([...validated].sort(), [
    "GET /assessments/{id}", "GET /contracts/{id}", "GET /files/{id}/access", "GET /issues", "GET /jobs/{id}", "GET /matching/runs/{id}/results", "GET /me", "GET /opportunities", "GET /opportunities/{id}", "GET /organizations", "GET /plans/{id}",
    "GET /proposals/{id}", "GET /reports/pipeline", "GET /reports/portfolio", "GET /rounds/{id}", "GET /rounds/{id}/offers", "GET /simulations/{id}/metrics", "GET /stations", "GET /stations/{id}",
    "GET /stations/{id}/best-use", "GET /stations/{id}/catchment", "GET /templates", "GET /threads/{id}/messages", "GET /units", "GET /units/{id}", "PATCH /me/profile",
    "POST /accounts/{id}/status", "POST /assessments", "POST /auth/activate", "POST /auth/login", "POST /auth/logout", "POST /auth/recovery", "POST /auth/reset",
    "POST /brands/{id}/formats", "POST /brands/{id}/reviews", "POST /briefs/{id}/confirm", "POST /claims", "POST /claims/{id}/review", "POST /consents/{id}/revoke",
    "POST /contracts", "POST /contracts/{id}/activate", "POST /contracts/{id}/approvals", "POST /contracts/{id}/documents", "POST /contracts/{id}/economic-events", "POST /contracts/{id}/end", "POST /contracts/{id}/openings", "POST /contracts/{id}/renewals", "POST /files", "POST /files/{id}/complete",
    "POST /formats/{id}/briefs", "POST /invitations", "POST /matches/{id}/feedback", "POST /matching/runs", "POST /offer-versions/{id}/approvals", "POST /offer-versions/{id}/award", "POST /offer-versions/{id}/withdraw",
    "POST /offers", "POST /offers/{id}/revisions", "POST /openings/{id}/attribution", "POST /opportunities", "POST /opportunities/{id}/transitions", "POST /organizations/{id}/pic-transfers", "POST /outlets/{id}/observations", "POST /partners", "POST /partners/{id}/brands",
    "POST /pic-transfers/{id}/approve", "POST /plans", "POST /plans/{id}/items", "POST /proposals", "POST /proposals/{id}/responses", "POST /proposals/{id}/send", "POST /registrations",
    "POST /reservations", "POST /reservations/{id}/release", "POST /rounds", "POST /rounds/{id}/close", "POST /rounds/{id}/invitations", "POST /rounds/{id}/open", "POST /rubrics",
    "POST /simulations", "POST /simulations/{id}/consents", "POST /stations/{id}/units", "POST /threads", "POST /threads/{id}/messages", "POST /units/{id}/tariffs", "POST /weight-sets",
  ]);
});
