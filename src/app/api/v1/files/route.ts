import { endpoint, text } from "@/lib/api";
import { registerFile } from "@/modules/pipeline/index";

/**
 * POST /files. Announces a file: name, media type, size in bytes and purpose. The content is then
 * sent with PUT to `uploadUrl` by the same account, and confirmed with /files/{id}/complete.
 * `uploadUrl` is a path of this application, not a key: it works only with the caller's session.
 */
export const POST = endpoint({ auth: true, mutation: true, status: 201 }, async ({ actor, body, ctx }) => {
  const f = await registerFile(actor!, { name: text(body, "name"), mediaType: text(body, "mediaType"), size: body.size, purpose: text(body, "purpose") }, ctx);
  return { file: f.id, uploadUrl: f.uploadPath, expires: f.expires.toISOString() };
});
