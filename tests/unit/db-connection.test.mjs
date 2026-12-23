// Rules for database URLs (DEC-391): local passes through, remote needs verified TLS. Run: npm test
// The URLs below are made up; no connection is opened.
import assert from "node:assert/strict";
import { test } from "node:test";
import { caFingerprints, caFromEnvironment, connectionPlan, explainCertificateError, explainMissingRelation, isLocalHost, poolConfig, poolMax, searchPathSql, tlsOptions } from "../../src/shared/db-connection.ts";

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

// A throwaway self-signed certificate made for this test (CN=unit-test-ca). It signs nothing; no connection is opened.
const PEM = [
  "-----BEGIN CERTIFICATE-----",
  "MIIBZDCCAQqgAwIBAgIUWure1HbdPvcxTg/2O4eXXmq/N0AwCgYIKoZIzj0EAwIw",
  "FzEVMBMGA1UEAwwMdW5pdC10ZXN0LWNhMCAXDTI2MTIyMzAxMDg1MVoYDzIxMjYx",
  "MTI5MDEwODUxWjAXMRUwEwYDVQQDDAx1bml0LXRlc3QtY2EwWTATBgcqhkjOPQIB",
  "BggqhkjOPQMBBwNCAAQ+pCDoEZ9lWUk4n4xriIyJhrkIr68XQvDue19DPSOzy6NL",
  "BOjWqbnXMYs2FKAVGGjRQcs0sCS+SFQPLCtPXwqYozIwMDAdBgNVHQ4EFgQUw5P8",
  "Z/7Rq1fEdFCm335Hrl+J16kwDwYDVR0TAQH/BAUwAwEB/zAKBggqhkjOPQQDAgNI",
  "ADBFAiEA5iYF/NEG4CxecuBJjUXizkQfslKwb3jzJzPyDIOJZEoCIC8QNbXkNE6x",
  "gV2y+XC7Q3xlboyBw5OpN3RWtxHOK6cl",
  "-----END CERTIFICATE-----",
  "",
].join("\n");

test("a CA certificate from the environment is read as PEM text or as base64", () => {
  assert.equal(caFromEnvironment(""), null);
  assert.equal(caFromEnvironment(undefined), null);
  assert.equal(caFromEnvironment(PEM), PEM);
  assert.equal(caFromEnvironment(Buffer.from(PEM).toString("base64")), PEM);
  assert.equal(caFromEnvironment(PEM + PEM), PEM + PEM);
  for (const bad of ["not a certificate", "-----BEGIN CERTIFICATE-----"]) assert.throws(() => caFromEnvironment(bad), /PEM certificate/);
});

test("a certificate that lost its shape when pasted is rebuilt, and one that cannot be read is refused", () => {
  const oneLine = PEM.trim();
  const pasted = {
    "escaped line breaks": oneLine.replace(/\n/g, "\\n"),
    "line breaks turned into spaces": oneLine.replace(/\n/g, " "),
    "line breaks removed": oneLine.replace(/\n/g, ""),
    "Windows line breaks": PEM.replace(/\n/g, "\r\n"),
    "wrapped in double quotes": `"${oneLine}"`,
    "wrapped in single quotes": `'${oneLine}'`,
    "base64 in quotes": `"${Buffer.from(PEM).toString("base64")}"`,
    "base64 with line breaks": Buffer.from(PEM).toString("base64").replace(/(.{76})/g, "$1\n"),
  };
  for (const [name, value] of Object.entries(pasted)) assert.equal(caFromEnvironment(value), PEM, name);
  const cut = "-----BEGIN CERTIFICATE-----\n" + PEM.split("\n").slice(1, 4).join("\n") + "\n-----END CERTIFICATE-----";
  assert.throws(() => caFromEnvironment(cut), /cannot be read/);
});

test("a server certificate that is not trusted is explained by where the CA came from", () => {
  const refused = Object.assign(new Error("self-signed certificate in certificate chain"), { code: "SELF_SIGNED_CERT_IN_CHAIN" });
  const none = connectionPlan(`${REMOTE}?sslmode=verify-full`, null);
  const file = connectionPlan(`${REMOTE}?sslmode=verify-full&sslrootcert=/tmp/ca.crt`, null);
  const env = connectionPlan(`${REMOTE}?sslmode=verify-full&sslrootcert=/tmp/ca.crt`, PEM);
  assert.deepEqual([none.caSource, file.caSource, env.caSource, connectionPlan(LOCAL, PEM).caSource], ["system", "file", "environment", "none"]);
  const a = explainCertificateError(refused, none);
  assert.match(a.message, /DATABASE_CA_CERT is empty in this environment/);
  assert.deepEqual([a.code, a.cause], ["SELF_SIGNED_CERT_IN_CHAIN", refused]);
  assert.match(explainCertificateError(refused, file).message, /file named by sslrootcert/);
  const c = explainCertificateError(refused, env);
  assert.match(c.message, /DATABASE_CA_CERT was used \(SHA-256 starts [0-9A-F:]{23}\)/);
  assert.equal(caFingerprints(PEM).length, 1);
  // Neither the URL nor the certificate body appears, and other errors pass through untouched.
  for (const e of [a, c]) assert.equal(/postgres|MIIB/.test(e.message), false);
  const other = Object.assign(new Error("timeout"), { code: "ETIMEDOUT" });
  assert.equal(explainCertificateError(other, none), other);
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

test("a missing table on a remote database without search_path is explained, and nothing else is touched", () => {
  const missing = Object.assign(new Error('relation "catalog_state" does not exist'), { code: "42P01" });
  const bare = connectionPlan(`${REMOTE}?sslmode=verify-full`, PEM);
  const e = explainMissingRelation(missing, bare);
  assert.match(e.message, /^relation "catalog_state" does not exist\. The database URL has no search_path parameter/);
  assert.deepEqual([e.code, e.cause, /postgres\.|secret/.test(e.message)], ["42P01", missing, false]);
  // With a search path the table is really missing; a local database uses its default schema on purpose.
  assert.equal(explainMissingRelation(missing, connectionPlan(`${REMOTE}?sslmode=verify-full&search_path=brightspace`, PEM)), missing);
  assert.equal(explainMissingRelation(missing, connectionPlan(LOCAL, null)), missing);
  const other = Object.assign(new Error("syntax error"), { code: "42601" });
  assert.equal(explainMissingRelation(other, bare), other);
});
