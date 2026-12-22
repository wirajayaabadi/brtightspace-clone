// Contract checks for the M1 operations of /api/v1, over HTTP against the test instance.
// Started by tests/peramban/jalankan.mjs (npm run test:api). Synthetic accounts only; passwords are never printed.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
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
  return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : null };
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
  assert.equal(typeof weak.body.fields.password, "string");
  assertError(await call("POST", "/registrations", { body: { email: "bukan-email", password: PASSWORD, role: "tenant" } }), 422, "invalid_input");
  const broken = await fetch(`${ASAL}/api/v1/registrations`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{" });
  assert.equal(broken.status, 400);
  const crossSite = await call("POST", "/registrations", { body: { email: fresh("api.x"), password: PASSWORD, role: "tenant" }, headers: { Origin: "https://evil.example" } });
  assertError(crossSite, 403, "csrf");
});

test("CT-003, CT-004, CT-008 activate, login, /me: session cookie is HttpOnly; errors follow the Error schema", async () => {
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
  assert.equal((await call("POST", "/auth/logout", { session })).status, 204);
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

test("no response carries a password, a hash or a token digest", async () => {
  const admin = await signIn("admin.uji@brightspace.test");
  for (const r of [await call("GET", "/me", { session: admin }), await call("GET", "/stations?number=99000", { session: admin })]) {
    assert.doesNotMatch(JSON.stringify(r.body), /scrypt\$|password|token_digest|passwordHash/i);
  }
});
