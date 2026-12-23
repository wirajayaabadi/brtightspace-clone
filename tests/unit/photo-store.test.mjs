import test from "node:test";
import assert from "node:assert/strict";
import { photoFromR2, photoKey, r2Configured } from "../../src/shared/photo-store.ts";

const SHA = "ab" + "0".repeat(62);
const ENV = { R2_ACCOUNT_ID: "https://" + "c".repeat(32) + ".r2.cloudflarestorage.com", R2_ACCESS_KEY_ID: "id-for-test", R2_SECRET_ACCESS_KEY: "secret-for-test", R2_BUCKET: "bucket-for-test" };

function withEnv(env, fetchImpl, work) {
  const saved = Object.fromEntries(Object.keys(ENV).map((k) => [k, process.env[k]]));
  const savedFetch = globalThis.fetch;
  for (const k of Object.keys(ENV)) if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k];
  globalThis.fetch = fetchImpl;
  return work().finally(() => {
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    globalThis.fetch = savedFetch;
  });
}

test("photo keys follow the layout of the uploaded bucket", () => {
  assert.equal(photoKey(SHA, false), `brightspace/ab/${SHA}.webp`);
  assert.equal(photoKey(SHA, true), `brightspace/ab/${SHA}-480.webp`);
});

test("without R2 settings nothing is fetched", async () => {
  let called = false;
  await withEnv({}, async () => { called = true; return new Response("x"); }, async () => {
    assert.equal(r2Configured(), false);
    assert.equal(await photoFromR2(SHA, true), null);
  });
  assert.equal(called, false);
});

test("a photo is fetched from the account endpoint with a signed request, and misses give null", async () => {
  const seen = [];
  const answers = [new Response("webp-bytes", { status: 200 }), new Response("no", { status: 404 })];
  await withEnv(ENV, async (req) => { seen.push(req); return answers.shift() ?? new Response("down", { status: 500 }); }, async () => {
    assert.equal(r2Configured(), true);
    const hit = await photoFromR2(SHA, true);
    assert.equal(await hit.text(), "webp-bytes");
    assert.equal(await photoFromR2(SHA, false), null);
    assert.equal(await photoFromR2(SHA, false), null);
  });
  const first = seen[0];
  assert.equal(first.url, `https://${"c".repeat(32)}.r2.cloudflarestorage.com/bucket-for-test/brightspace/ab/${SHA}-480.webp`);
  assert.match(first.headers.get("authorization"), /^AWS4-HMAC-SHA256 Credential=id-for-test\/\d{8}\/auto\/s3\/aws4_request/);
  assert.equal(first.method, "GET");
});

test("a bucket that cannot be reached gives null instead of an error", async () => {
  await withEnv(ENV, async () => { throw new TypeError("fetch failed"); }, async () => {
    assert.equal(await photoFromR2(SHA, false), null);
  });
});
