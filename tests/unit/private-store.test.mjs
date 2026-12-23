// Private file store (TD-66, TD-81): the disk store, the R2 store against a local S3 double, and the
// rules that decide which one a process uses. No request leaves this machine. Run: npm test
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { diskStore, privateKey, r2Store, storagePlan } from "../../src/shared/private-store.ts";
import { startS3Double } from "../helpers/s3-double.mjs";

const ID = "3f2a9c1e-0b7d-4e55-9a10-6c2d8e4f1a77";
const BYTES = Buffer.from("%PDF-1.7 isi uji \u0000\u0001\u0002 berkas privat");

let s3, objects, seen;
before(async () => { s3 = await startS3Double(); ({ objects, seen } = s3); });
after(() => s3.close());

const settings = () => ({ endpoint: s3.endpoint, bucket: "privat-uji", accessKeyId: "KUNCIUJI", secretAccessKey: "rahasia-uji" });

test("the disk store keeps a file under two characters of its id, readable by the owner of the process only", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "privat-"));
  try {
    const store = diskStore(dir);
    assert.equal(await store.get(ID), null);
    await store.put(ID, BYTES);
    const file = path.join(dir, ID.slice(0, 2), ID);
    assert.ok(fs.existsSync(file));
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.deepEqual(await store.get(ID), BYTES);
    await store.remove(ID);
    assert.equal(await store.get(ID), null);
    await store.remove(ID); // removing what is not there is not an error
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("the R2 store writes, reads and removes one object per file, with signed requests and the bytes unchanged", async () => {
  const store = r2Store(settings());
  assert.equal(store.kind, "r2");
  assert.equal(await store.get(ID), null);
  await store.put(ID, BYTES);
  const address = `/privat-uji/${privateKey(ID)}`;
  assert.equal(privateKey(ID), `brightspace/files/3f/${ID}`);
  assert.deepEqual([...objects.keys()], [address]);
  assert.deepEqual(objects.get(address), BYTES);
  assert.deepEqual(await store.get(ID), BYTES);
  await store.remove(ID);
  assert.equal(objects.size, 0);
  assert.equal(await store.get(ID), null);
  // Every request carried a signature of the S3 API made with the key id; none was anonymous.
  assert.ok(seen.length >= 5);
  for (const r of seen) assert.match(r.authorization, /^AWS4-HMAC-SHA256 Credential=KUNCIUJI\/\d{8}\/auto\/s3\/aws4_request/);
  // The secret itself never travels.
  assert.ok(!seen.some((r) => JSON.stringify(r).includes("rahasia-uji")));
});

test("a bucket that does not answer is an outage, not a missing file", async () => {
  const store = r2Store(settings());
  s3.state.failWith = 500;
  try {
    await assert.rejects(store.get(ID), (e) => e.code === "unavailable");
    await assert.rejects(store.put(ID, BYTES), (e) => e.code === "unavailable");
    await assert.rejects(store.remove(ID), (e) => e.code === "unavailable");
  } finally { s3.state.failWith = 0; }
  const unreachable = r2Store({ ...settings(), endpoint: "http://127.0.0.1:1" });
  await assert.rejects(unreachable.get(ID), (e) => e.code === "unavailable");
});

const ACCOUNT = "0123456789abcdef0123456789abcdef";
const CLOUD = "postgresql://u:p@db.example.com:5432/postgres";
const LOCAL = "postgresql://u:p@127.0.0.1:55432/brightspace_test";
const full = { FILE_STORAGE: "r2", R2_ACCOUNT_ID: ACCOUNT, R2_BUCKET: "foto", R2_PRIVATE_BUCKET: "privat", R2_ACCESS_KEY_ID: "idfoto", R2_SECRET_ACCESS_KEY: "rahasiafoto", DATABASE_URL: CLOUD };

test("disk is the store unless R2 is asked for by name", () => {
  assert.deepEqual(storagePlan({}), { kind: "disk", dir: path.resolve("var/files"), reason: "default" });
  assert.equal(storagePlan({ FILE_STORAGE: "disk", ...full, FILE_STORAGE: "disk" }).kind, "disk");
  // The private bucket being named is not enough: FILE_STORAGE decides.
  assert.equal(storagePlan({ ...full, FILE_STORAGE: undefined }).kind, "disk");
  assert.equal(storagePlan({ FILE_STORAGE_DIR: "/tmp/berkas-uji" }).dir, "/tmp/berkas-uji");
});

test("R2 with a remote database: the private bucket of the account, the photo credentials when no own ones are given", () => {
  assert.deepEqual(storagePlan(full), { kind: "r2", r2: { endpoint: `https://${ACCOUNT}.r2.cloudflarestorage.com`, bucket: "privat", accessKeyId: "idfoto", secretAccessKey: "rahasiafoto" } });
  const own = storagePlan({ ...full, R2_PRIVATE_ACCESS_KEY_ID: "idprivat", R2_PRIVATE_SECRET_ACCESS_KEY: "rahasiaprivat" });
  assert.deepEqual([own.r2.accessKeyId, own.r2.secretAccessKey], ["idprivat", "rahasiaprivat"]);
  // The account id is also accepted as a whole endpoint address.
  assert.equal(storagePlan({ ...full, R2_ACCOUNT_ID: `https://${ACCOUNT}.r2.cloudflarestorage.com/foto` }).r2.endpoint, `https://${ACCOUNT}.r2.cloudflarestorage.com`);
});

test("R2 asked for but incomplete is refused, never replaced by disk; the photo bucket is never the private bucket", () => {
  assert.deepEqual(storagePlan({ FILE_STORAGE: "r2" }), { kind: "refused", missing: ["R2_ACCOUNT_ID", "R2_PRIVATE_BUCKET", "R2_PRIVATE_ACCESS_KEY_ID", "R2_PRIVATE_SECRET_ACCESS_KEY"] });
  assert.deepEqual(storagePlan({ ...full, R2_PRIVATE_BUCKET: "" }), { kind: "refused", missing: ["R2_PRIVATE_BUCKET"] });
  const same = storagePlan({ ...full, R2_PRIVATE_BUCKET: "foto" });
  assert.equal(same.kind, "refused");
  assert.match(same.missing.join(" "), /must not be the photo bucket/);
});

test("files follow the database: a local database never writes to a remote bucket", () => {
  assert.deepEqual(storagePlan({ ...full, DATABASE_URL: LOCAL, FILE_STORAGE_DIR: "/tmp/berkas-uji" }), { kind: "disk", dir: "/tmp/berkas-uji", reason: "local_database" });
  assert.equal(storagePlan({ ...full, DATABASE_URL: "postgresql://u:p@localhost/brightspace_dev" }).kind, "disk");
  // A test double on this machine is not a remote bucket.
  assert.equal(storagePlan({ ...full, DATABASE_URL: LOCAL, R2_PRIVATE_ENDPOINT: "http://127.0.0.1:9000" }).kind, "r2");
  // No database address at all (a script that only moves files) leaves the choice as asked.
  assert.equal(storagePlan({ ...full, DATABASE_URL: undefined }).kind, "r2");
});
