import { AwsClient } from "aws4fetch";

/**
 * Photo copies in Cloudflare R2, the bucket that `unggah_r2.py` filled from `out/gambar/berkas`. A deployment has
 * no local photo folder, so the photo route falls back to this bucket. Reached through the S3 API
 * (`<account>.r2.cloudflarestorage.com`) with server-side credentials: public r2.dev addresses are blocked on
 * some Indonesian networks, so photos are always served through the application.
 *
 * Read-only: a token with read permission is enough. Credential values are never logged. A server error of the
 * bucket is retried twice (the library default is ten, with growing waits), so a page never waits long for a photo.
 */
type R2 = { aws: AwsClient; base: string };

let cached: { key: string; client: R2 | null } | undefined;

function client(): R2 | null {
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID: id, R2_SECRET_ACCESS_KEY: secret, R2_BUCKET: bucket } = process.env;
  const key = [R2_ACCOUNT_ID, id, secret, bucket].join("\u0000");
  if (cached?.key === key) return cached.client;
  // R2_ACCOUNT_ID is sometimes filled with the whole endpoint address; only its 32 hex characters are used.
  const account = (R2_ACCOUNT_ID ?? "").toLowerCase().match(/[0-9a-f]{32}/)?.[0];
  const made =
    account && id && secret && bucket
      ? { aws: new AwsClient({ accessKeyId: id, secretAccessKey: secret, service: "s3", region: "auto", retries: 2 }), base: `https://${account}.r2.cloudflarestorage.com/${bucket}` }
      : null;
  cached = { key, client: made };
  return made;
}

export const r2Configured = (): boolean => client() !== null;

/** Object key of a photo: the same layout as `out/gambar/berkas`, under `brightspace/`. */
export const photoKey = (sha: string, small: boolean): string => `brightspace/${sha.slice(0, 2)}/${sha}${small ? "-480" : ""}.webp`;

/** The photo, or null when R2 is not configured, the object is missing or the bucket does not answer. */
export async function photoFromR2(sha: string, small: boolean): Promise<Response | null> {
  const r2 = client();
  if (!r2) return null;
  try {
    const res = await r2.aws.fetch(`${r2.base}/${photoKey(sha, small)}`, { signal: AbortSignal.timeout(10_000) });
    if (res.ok && res.body) return res;
    // The error body is a small XML document. It is read to the end: cancelling it instead stalled the request
    // inside the Next server until the timeout.
    await res.arrayBuffer().catch(() => undefined);
    return null;
  } catch {
    return null;
  }
}
