// Rules for database URLs (DEC-391): local passes through, remote needs verified TLS. Run: npm test
// The URLs below are made up; no connection is opened.
import assert from "node:assert/strict";
import { test } from "node:test";
import { caFromEnvironment, connectionPlan, isLocalHost, poolConfig, poolMax, searchPathSql, tlsOptions } from "../../src/shared/db-connection.ts";

const LOCAL = "postgresql://app:secret@127.0.0.1:55432/brightspace_dev";
const REMOTE = "postgresql://postgres.abcdefgh:secret@aws-0-ap-southeast-1.pooler.example.com:5432/postgres";

test("a local URL without parameters passes through unchanged", () => {
  const plan = connectionPlan(LOCAL);
  assert.equal(plan.connectionString, LOCAL);
  assert.equal(plan.remote, false);
  assert.equal(plan.tls, "none");
  assert.equal(plan.searchPath, null);
  for (const host of ["127.0.0.1", "localhost", "::1"]) assert.equal(isLocalHost(host), true);
  assert.equal(isLocalHost("db.example.com"), false);
});

test("a remote URL without sslmode gets verify-full", () => {
  const plan = connectionPlan(REMOTE);
  assert.equal(plan.remote, true);
  assert.equal(plan.tls, "verified");
  assert.equal(new URL(plan.connectionString).searchParams.get("sslmode"), "verify-full");
});

test("require and verify-ca are raised to verify-full, sslrootcert is kept", () => {
  for (const mode of ["require", "verify-ca", "verify-full"]) {
    const u = new URL(connectionPlan(`${REMOTE}?sslmode=${mode}&sslrootcert=/tmp/ca.crt`).connectionString);
    assert.equal(u.searchParams.get("sslmode"), "verify-full");
    assert.equal(u.searchParams.get("sslrootcert"), "/tmp/ca.crt");
  }
});

test("a remote URL may not switch TLS off or leave it optional", () => {
  for (const mode of ["disable", "allow", "prefer"]) {
    assert.throws(() => connectionPlan(`${REMOTE}?sslmode=${mode}`), /not allowed for a remote database/);
  }
});

test("no-verify is accepted only when written explicitly and is reported as unverified", () => {
  const plan = connectionPlan(`${REMOTE}?sslmode=no-verify`);
  assert.equal(plan.tls, "unverified");
  assert.equal(new URL(plan.connectionString).searchParams.get("sslmode"), "no-verify");
});

test("the transaction pooler port is refused for a remote host only", () => {
  assert.throws(() => connectionPlan(REMOTE.replace(":5432/", ":6543/")), /transaction pooler/);
  assert.doesNotThrow(() => connectionPlan("postgresql://app:secret@127.0.0.1:6543/brightspace_dev"));
});

test("search_path is ours: taken out of the URL and validated", () => {
  const plan = connectionPlan(`${REMOTE}?search_path=brightspace,extensions`);
  assert.deepEqual(plan.searchPath, ["brightspace", "extensions"]);
  assert.equal(new URL(plan.connectionString).searchParams.has("search_path"), false);
  assert.equal(searchPathSql(plan.searchPath), 'SET search_path TO "brightspace", "extensions"');
  const local = connectionPlan(`${LOCAL}?search_path=trial,public`);
  assert.deepEqual(local.searchPath, ["trial", "public"]);
  assert.equal(local.connectionString, LOCAL);
  for (const bad of ["", "a;drop", 'a"b', "Upper", "a b", "1abc"]) {
    assert.throws(() => connectionPlan(`${LOCAL}?search_path=${encodeURIComponent(bad)}`), /search_path/);
  }
});

test("the password survives the rewrite, including encoded characters", () => {
  const plan = connectionPlan("postgresql://postgres.ref:p%40ss%2Fw%23rd@db.example.com:5432/postgres?search_path=brightspace");
  const u = new URL(plan.connectionString);
  assert.equal(decodeURIComponent(u.password), "p@ss/w#rd");
  assert.equal(u.username, "postgres.ref");
});

test("placeholders and non-URLs are refused with a message that holds no secret", () => {
  assert.throws(() => connectionPlan("postgresql://postgres:[YOUR-PASSWORD]@db.example.com:5432/postgres"), /placeholder|valid URL/);
  assert.throws(() => connectionPlan("not a url"), /valid URL/);
  assert.throws(() => connectionPlan("mysql://a:b@db.example.com/x"), /postgresql/);
  try {
    connectionPlan("postgresql://postgres:topsecret@db.example.com:5432/postgres?sslmode=disable");
    assert.fail("must throw");
  } catch (e) {
    assert.equal(String(e.message).includes("topsecret"), false);
  }
});

// A made-up certificate body: only its shape matters here, no connection is opened.
const PEM = "-----BEGIN CERTIFICATE-----\nMIIBfakecertificatebodyAAAA\n-----END CERTIFICATE-----\n";

test("a CA certificate from the environment is read as PEM text, with escaped line breaks, or as base64", () => {
  assert.equal(caFromEnvironment(""), null);
  assert.equal(caFromEnvironment(undefined), null);
  assert.equal(caFromEnvironment(PEM), PEM);
  assert.equal(caFromEnvironment(PEM.replace(/\n/g, "\\n")), PEM);
  assert.equal(caFromEnvironment(Buffer.from(PEM).toString("base64")), PEM);
  for (const bad of ["not a certificate", "-----BEGIN CERTIFICATE-----"]) assert.throws(() => caFromEnvironment(bad), /PEM certificate/);
});

test("with a CA from the environment the URL carries no certificate path and the driver still verifies the server", () => {
  const plan = connectionPlan(`${REMOTE}?sslmode=verify-full&sslrootcert=%2FUsers%2Fsomebody%2Fvar%2Fca.crt&search_path=brightspace`, PEM);
  const u = new URL(plan.connectionString);
  assert.deepEqual([u.searchParams.get("sslrootcert"), u.searchParams.get("sslmode"), u.searchParams.get("search_path")], [null, null, null]);
  assert.deepEqual([plan.tls, plan.ca, plan.searchPath], ["verified", PEM, ["brightspace"]]);
  assert.deepEqual(tlsOptions(plan), { ssl: { ca: PEM, rejectUnauthorized: true } });
  assert.deepEqual(poolConfig(plan).ssl, { ca: PEM, rejectUnauthorized: true });
  // Weak modes are still refused, and an explicit no-verify is not silently upgraded or given the certificate.
  assert.throws(() => connectionPlan(`${REMOTE}?sslmode=disable`, PEM), /not allowed for a remote database/);
  assert.deepEqual([connectionPlan(`${REMOTE}?sslmode=no-verify`, PEM).ca, connectionPlan(`${REMOTE}?sslmode=no-verify`, PEM).tls], [null, "unverified"]);
});

test("without a CA from the environment nothing changes, and a local database never gets one", () => {
  const kept = connectionPlan(`${REMOTE}?sslmode=verify-full&sslrootcert=/tmp/ca.crt`, null);
  assert.equal(new URL(kept.connectionString).searchParams.get("sslrootcert"), "/tmp/ca.crt");
  assert.deepEqual([kept.ca, tlsOptions(kept)], [null, {}]);
  const local = connectionPlan(LOCAL, PEM);
  assert.deepEqual([local.connectionString, local.ca, local.tls], [LOCAL, null, "none"]);
});

test("the pool size comes from DATABASE_POOL_MAX and defaults to ten", () => {
  assert.deepEqual([poolMax(undefined), poolMax(""), poolMax("2"), poolMax("50")], [10, 10, 2, 50]);
  for (const bad of ["0", "51", "2.5", "banyak"]) assert.throws(() => poolMax(bad), /DATABASE_POOL_MAX/);
});
