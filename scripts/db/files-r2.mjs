// Private files and the private R2 bucket (TD-66, TD-81).
//
//   npm run files:r2 -- check            is the bucket usable, and where is the content of each file now
//   npm run files:r2 -- copy --dry-run   what would be copied from the local folder to the bucket
//   npm run files:r2 -- copy             copies it; a file already in the bucket with the right checksum is left alone
//
// Works on the database named by DATABASE_URL and the folder FILE_STORAGE_DIR (default var/files). It reads
// the bucket settings the application reads (R2_ACCOUNT_ID, R2_PRIVATE_BUCKET, credentials) whatever
// FILE_STORAGE says, so the bucket can be checked and filled before the application is switched to it.
// Nothing is deleted, on disk or in the bucket, except the one object the check writes to prove it can.
// It prints names of variables and counts, never an address with credentials, a key or a secret.
import crypto from "node:crypto";
import path from "node:path";
import { diskStore, r2Store, storagePlan } from "../../src/shared/private-store.ts";

const [command, ...flags] = process.argv.slice(2);
const dryRun = flags.includes("--dry-run");
if (!["check", "copy"].includes(command)) { console.error("Pakai: npm run files:r2 -- check | copy [--dry-run]"); process.exit(2); }

// The bucket as the application would use it, asked for by name and without the rule that ties it to the database:
// this script is the one place that may fill the bucket from a folder of this machine.
const plan = storagePlan({ ...process.env, FILE_STORAGE: "r2", DATABASE_URL: undefined });
if (plan.kind !== "r2") {
  console.error(`Bucket privat belum dapat dipakai. Periksa variabel: ${plan.kind === "refused" ? plan.missing.join(", ") : "FILE_STORAGE"}.`);
  process.exit(1);
}
const bucket = r2Store(plan.r2);
const dir = path.resolve(process.env.FILE_STORAGE_DIR ?? "var/files");
const disk = diskStore(dir);
const sha256 = (b) => crypto.createHash("sha256").update(b).digest("hex");
const host = (() => { try { return new URL(process.env.DATABASE_URL ?? "").hostname; } catch { return "?"; } })();
const local = ["127.0.0.1", "localhost", "::1", ""].includes(host);
console.log(`Bucket privat: ${plan.r2.bucket} • database: ${local ? "lokal" : "server jauh"} • folder lokal: ${path.relative(process.cwd(), dir) || "."}`);

// 1. Can it be written, read back unchanged and removed, and does it refuse a request without a signature?
const probe = `selftest-${crypto.randomUUID()}`;
const bytes = crypto.randomBytes(1024);
let usable = false;
try {
  await bucket.put(probe, bytes);
  const back = await bucket.get(probe);
  const same = !!back && back.equals(bytes);
  await bucket.remove(probe);
  const gone = (await bucket.get(probe)) === null;
  usable = same && gone;
  console.log(`Tulis, baca, hapus objek uji: ${usable ? "lulus" : "GAGAL"} (isi sama: ${same}, terhapus: ${gone})`);
} catch (e) {
  console.log(`Tulis, baca, hapus objek uji: GAGAL (${e?.code ?? "galat"}: bucket tidak menjawab atau kredensial tidak berhak menulis)`);
}
try {
  const res = await fetch(`${plan.r2.endpoint.replace(/\/+$/, "")}/${plan.r2.bucket}/brightspace/files/`, { signal: AbortSignal.timeout(15_000) });
  await res.arrayBuffer().catch(() => undefined);
  console.log(`Permintaan tanpa tanda tangan: ${res.status >= 400 ? `ditolak (${res.status})` : `DITERIMA (${res.status}) • periksa akses publik bucket`}`);
} catch { console.log("Permintaan tanpa tanda tangan: tidak terjawab"); }
if (!usable) process.exit(1);

// 2. Where is the content of each file the database knows as ready?
const { db, closePool } = await import("../../src/shared/db.ts");
const rows = await db.query("SELECT id, sha256, size_bytes, purpose FROM file_object WHERE state = 'ready' AND removed_at IS NULL ORDER BY created_at");
const tally = { inBucket: 0, copied: 0, wouldCopy: 0, diskChanged: 0, nowhere: 0, bucketChanged: 0 };
const trouble = [];
for (const f of rows) {
  const there = await bucket.get(f.id);
  if (there) {
    if (sha256(there) === f.sha256) { tally.inBucket++; continue; }
    tally.bucketChanged++; trouble.push(`${f.id} (${f.purpose}): isi di bucket tidak cocok dengan checksum`); continue;
  }
  const here = await disk.get(f.id);
  if (!here) { tally.nowhere++; trouble.push(`${f.id} (${f.purpose}): isi tidak ada di bucket maupun di folder lokal`); continue; }
  if (sha256(here) !== f.sha256 || here.length !== Number(f.size_bytes)) { tally.diskChanged++; trouble.push(`${f.id} (${f.purpose}): isi di folder lokal tidak cocok dengan checksum`); continue; }
  if (command !== "copy" || dryRun) { tally.wouldCopy++; continue; }
  await bucket.put(f.id, here);
  const back = await bucket.get(f.id);
  if (!back || sha256(back) !== f.sha256) { tally.bucketChanged++; trouble.push(`${f.id} (${f.purpose}): salinan di bucket tidak cocok setelah ditulis`); continue; }
  tally.copied++;
}
await closePool();
console.log(`Berkas siap pada database: ${rows.length}`);
console.log(`  sudah di bucket dengan checksum cocok: ${tally.inBucket}`);
if (command === "copy" && !dryRun) console.log(`  disalin dari folder lokal dan diperiksa ulang: ${tally.copied}`);
else console.log(`  ada di folder lokal, belum di bucket (akan disalin oleh "copy"): ${tally.wouldCopy}`);
console.log(`  tidak cocok dengan checksum: ${tally.diskChanged + tally.bucketChanged}`);
console.log(`  isinya tidak ditemukan di mana pun: ${tally.nowhere}`);
for (const t of trouble.slice(0, 20)) console.log("   - " + t);
if (trouble.length > 20) console.log(`   … dan ${trouble.length - 20} lainnya`);
process.exit(tally.diskChanged + tally.bucketChanged > 0 ? 1 : 0);
