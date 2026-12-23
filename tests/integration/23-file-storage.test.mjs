// Private files in object storage (TD-66, TD-81): the file service works the same when its content is
// kept in a private bucket. The bucket here is a stand-in on this machine; nothing leaves it.
// Run: npm run test:integration -- tests/integration/23-file-storage.test.mjs
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import * as pipeline from "../../src/modules/pipeline/index.ts";
import { storeSystemFile } from "../../src/modules/pipeline/application/files.ts";
import { transaction } from "../../src/shared/db.ts";
import { privateKey, privateStore } from "../../src/shared/private-store.ts";
import { startS3Double } from "../helpers/s3-double.mjs";
import { actorOf, closePool, db, rejectsWith } from "./helpers.mjs";

const tenant1 = () => actorOf("tenant01@brightspace.test");
const tenant2 = () => actorOf("tenant02@brightspace.test");
const admin = () => actorOf("admin.uji@brightspace.test");
const DISK = process.env.FILE_STORAGE_DIR;
const onDisk = (id) => fs.existsSync(path.join(DISK, id.slice(0, 2), id));
const address = (id) => `/privat-uji/${privateKey(id)}`;
const text = Buffer.from("Denah unit dan catatan serah terima.\n".repeat(40));

let s3;
before(async () => {
  s3 = await startS3Double();
  // The runner's own choice is disk. From here on this process keeps private files in the stand-in bucket.
  assert.equal(privateStore().kind, "disk");
  Object.assign(process.env, { FILE_STORAGE: "r2", R2_PRIVATE_ENDPOINT: s3.endpoint, R2_PRIVATE_BUCKET: "privat-uji", R2_BUCKET: "foto-uji", R2_PRIVATE_ACCESS_KEY_ID: "KUNCIUJI", R2_PRIVATE_SECRET_ACCESS_KEY: "rahasia-uji" });
  assert.equal(privateStore().kind, "r2");
});
after(async () => { await s3.close(); await closePool(); });

test("an upload goes to the bucket, not to the server's disk, and is read back by its owner only", async () => {
  const t1 = await tenant1();
  const file = await pipeline.registerFile(t1, { name: "denah-unit.txt", mediaType: "text/plain", size: text.length, purpose: "message_attachment" });
  // The address handed out is the application's own route: no bucket address, no key.
  assert.equal(file.uploadPath, `/api/v1/files/${file.id}/content`);
  await assert.rejects(pipeline.completeFile(t1, file.id), (e) => e.code === "file_state" && e.message === "no_content");
  // Content that is not what it claims is refused before anything is stored.
  const png = await pipeline.registerFile(t1, { name: "denah.png", mediaType: "image/png", size: text.length, purpose: "message_attachment" });
  await assert.rejects(pipeline.receiveContent(t1, png.id, text), (e) => e.code === "file_rejected");
  assert.equal(s3.objects.size, 0);

  await pipeline.receiveContent(t1, file.id, text);
  assert.deepEqual([...s3.objects.keys()], [address(file.id)]);
  assert.ok(s3.objects.get(address(file.id)).equals(text));
  assert.equal(onDisk(file.id), false);
  assert.equal((await pipeline.completeFile(t1, file.id)).state, "ready");
  const [row] = await db.query("SELECT state, sha256 FROM file_object WHERE id = $1", [file.id]);
  assert.deepEqual([row.state, row.sha256], ["ready", crypto.createHash("sha256").update(text).digest("hex")]);

  const access = await pipeline.fileAccess(t1, file.id);
  assert.equal(access.downloadPath, `/api/v1/files/${file.id}/content`);
  assert.ok(!JSON.stringify(access).includes("privat-uji") && !JSON.stringify(access).includes(s3.endpoint));
  assert.ok((await pipeline.readFile(t1, file.id)).bytes.equals(text));
  // The right is decided by the service at every read, wherever the bytes are kept.
  for (const outsider of [await tenant2(), await admin()]) await rejectsWith(pipeline.readFile(outsider, file.id), "not_found");
  const denied = await db.query("SELECT count(*)::int AS n FROM file_access WHERE file_id = $1 AND outcome = 'denied'", [file.id]);
  assert.equal(denied[0].n, 2);
});

test("what is handed out is what was stored: changed content and a silent bucket are refused, each as what it is", async () => {
  const t1 = await tenant1();
  const file = await pipeline.registerFile(t1, { name: "catatan.txt", mediaType: "text/plain", size: text.length, purpose: "message_attachment" });
  await pipeline.receiveContent(t1, file.id, text);
  await pipeline.completeFile(t1, file.id);

  s3.state.failWith = 500;
  try { await assert.rejects(pipeline.readFile(t1, file.id), (e) => e.code === "unavailable"); } finally { s3.state.failWith = 0; }
  // The outage changed nothing: the file is still there and still reads.
  assert.ok((await pipeline.readFile(t1, file.id)).bytes.equals(text));

  s3.objects.set(address(file.id), Buffer.from(text.toString().replace("Denah", "Dinah")));
  await assert.rejects(pipeline.readFile(t1, file.id), (e) => e.code === "file_state" && e.message === "content_changed");
  s3.objects.delete(address(file.id));
  await assert.rejects(pipeline.readFile(t1, file.id), (e) => e.code === "file_state" && e.message === "content_missing");
});

test("a file the system writes inside a transaction lands in the bucket with the checksum the database holds", async () => {
  const t1 = await tenant1();
  const pdf = Buffer.from("%PDF-1.7\nringkasan simulasi uji\n%%EOF\n");
  const id = await transaction((tx) => storeSystemFile(tx, { purpose: "simulation_export", name: "ringkasan.pdf", mediaType: "application/pdf", bytes: pdf, objectType: "simulation", objectId: crypto.randomUUID(), owner: t1.accountId, organizationId: t1.organizationId }));
  assert.ok(s3.objects.get(address(id)).equals(pdf));
  assert.equal(onDisk(id), false);
  const [row] = await db.query("SELECT state, sha256, size_bytes FROM file_object WHERE id = $1", [id]);
  assert.deepEqual([row.state, row.sha256, Number(row.size_bytes)], ["ready", crypto.createHash("sha256").update(pdf).digest("hex"), pdf.length]);
});

test("removing an upload that was never attached removes its object", async () => {
  const t1 = await tenant1();
  const file = await pipeline.registerFile(t1, { name: "salah-unggah.txt", mediaType: "text/plain", size: text.length, purpose: "message_attachment" });
  await pipeline.receiveContent(t1, file.id, text);
  await pipeline.completeFile(t1, file.id);
  assert.ok(s3.objects.has(address(file.id)));
  await rejectsWith(pipeline.removeFile(await tenant2(), file.id), "not_found");
  await pipeline.removeFile(t1, file.id);
  assert.equal(s3.objects.has(address(file.id)), false);
  await rejectsWith(pipeline.readFile(t1, file.id), "not_found");
});

test("R2 asked for without its bucket refuses to store, and does not quietly use the disk", async () => {
  const t1 = await tenant1();
  const kept = process.env.R2_PRIVATE_BUCKET;
  const file = await pipeline.registerFile(t1, { name: "tanpa-bucket.txt", mediaType: "text/plain", size: text.length, purpose: "message_attachment" });
  const error = console.error;
  const said = [];
  console.error = (...a) => said.push(a.join(" "));
  delete process.env.R2_PRIVATE_BUCKET;
  try {
    await assert.rejects(pipeline.receiveContent(t1, file.id, text), (e) => e.code === "unavailable");
  } finally { process.env.R2_PRIVATE_BUCKET = kept; console.error = error; }
  assert.equal(onDisk(file.id), false);
  // The log names the variable and no value of any credential.
  assert.match(said.join("\n"), /R2_PRIVATE_BUCKET/);
  assert.ok(!said.join("\n").includes("rahasia-uji") && !said.join("\n").includes("KUNCIUJI"));
});

test("the copy tool moves what is on the disk into the bucket, checks it, and can be run again", async () => {
  const { execFile } = await import("node:child_process");
  const run = (...args) => new Promise((resolve) => execFile(process.execPath, ["scripts/db/files-r2.mjs", ...args], { env: process.env, encoding: "utf-8" }, (error, stdout, stderr) => resolve({ code: error ? error.code : 0, out: stdout + stderr })));
  const t1 = await tenant1();
  // Two files uploaded while the application still kept its files on the disk; the content of one was lost since.
  process.env.FILE_STORAGE = "disk";
  const made = [];
  try {
    for (const name of ["lama-utuh.txt", "lama-hilang.txt"]) {
      const f = await pipeline.registerFile(t1, { name, mediaType: "text/plain", size: text.length, purpose: "message_attachment" });
      await pipeline.receiveContent(t1, f.id, text);
      await pipeline.completeFile(t1, f.id);
      made.push(f.id);
    }
  } finally { process.env.FILE_STORAGE = "r2"; }
  const [whole, lost] = made;
  assert.ok(onDisk(whole) && onDisk(lost));
  fs.rmSync(path.join(DISK, lost.slice(0, 2), lost));
  await assert.rejects(pipeline.readFile(t1, whole), (e) => e.code === "file_state" && e.message === "content_missing");

  const dry = await run("copy", "--dry-run");
  assert.equal(dry.code, 0, dry.out);
  assert.match(dry.out, /Tulis, baca, hapus objek uji: lulus/);
  assert.match(dry.out, /belum di bucket \(akan disalin oleh "copy"\): 1/);
  assert.equal(s3.objects.has(address(whole)), false);

  const copy = await run("copy");
  assert.equal(copy.code, 0, copy.out);
  assert.match(copy.out, /disalin dari folder lokal dan diperiksa ulang: 1/);
  assert.ok(copy.out.includes(`${lost} (message_attachment): isi tidak ada di bucket maupun di folder lokal`));
  assert.ok(s3.objects.get(address(whole)).equals(text));
  // Nothing was taken away from the disk, and the self-test object is gone.
  assert.ok(onDisk(whole));
  assert.ok(![...s3.objects.keys()].some((k) => k.includes("selftest")));
  assert.ok((await pipeline.readFile(t1, whole)).bytes.equals(text));

  const again = await run("copy");
  assert.equal(again.code, 0, again.out);
  assert.match(again.out, /disalin dari folder lokal dan diperiksa ulang: 0/);
  // No value of a credential in anything the tool printed.
  for (const o of [dry.out, copy.out, again.out]) assert.ok(!o.includes("rahasia-uji") && !o.includes("KUNCIUJI"));

  // A copy whose content no longer matches the checksum is not written over the bucket, and the tool says so by failing.
  s3.objects.delete(address(whole));
  fs.writeFileSync(path.join(DISK, whole.slice(0, 2), whole), "isi yang diubah");
  const bad = await run("copy");
  assert.equal(bad.code, 1, bad.out);
  assert.equal(s3.objects.has(address(whole)), false);
});
