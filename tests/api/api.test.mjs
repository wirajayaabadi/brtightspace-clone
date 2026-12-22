// Contract checks for the M1 and M2 operations of /api/v1, over HTTP against the test instance.
// Started by tests/peramban/jalankan.mjs (npm run test:api). Synthetic accounts only; passwords are never printed.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { CELL, FORMAT, UNIT } from "../../scripts/db/seed.mjs";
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

test("no response carries a password, a hash or a token digest", async () => {
  const admin = await signIn("admin.uji@brightspace.test");
  for (const r of [await call("GET", "/me", { session: admin }), await call("GET", "/stations?number=99000", { session: admin })]) {
    assert.doesNotMatch(JSON.stringify(r.body), /scrypt\$|password|token_digest|passwordHash/i);
  }
});

test("every implemented M1 and M2 operation returned a success response that matches its OpenAPI schema", () => {
  assert.deepEqual([...validated].sort(), [
    "GET /issues", "GET /me", "GET /organizations", "GET /stations", "GET /stations/{id}", "GET /units", "GET /units/{id}", "PATCH /me/profile",
    "POST /accounts/{id}/status", "POST /auth/activate", "POST /auth/login", "POST /auth/logout", "POST /auth/recovery", "POST /auth/reset",
    "POST /brands/{id}/formats", "POST /brands/{id}/reviews", "POST /briefs/{id}/confirm", "POST /claims", "POST /claims/{id}/review",
    "POST /formats/{id}/briefs", "POST /invitations", "POST /organizations/{id}/pic-transfers", "POST /partners", "POST /partners/{id}/brands",
    "POST /pic-transfers/{id}/approve", "POST /registrations", "POST /stations/{id}/units", "POST /units/{id}/tariffs",
  ]);
});
