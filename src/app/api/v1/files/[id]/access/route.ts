import { endpoint } from "@/lib/api";
import { fileAccess } from "@/modules/pipeline/index";

/**
 * GET /files/{id}/access. Says where a file can be read by somebody who may read it now.
 * `downloadUrl` is a path of this application. It is not a bearer link: opening it decides the
 * right again from the caller's session and the present state of the object the file belongs to,
 * so a copied address is useless to anybody else and stops working when the right ends.
 */
export const GET = endpoint<{ id: string }>({ auth: true }, async ({ actor, params, ctx }) => {
  const a = await fileAccess(actor!, params.id, ctx);
  return { downloadUrl: a.downloadPath, expires: a.expires.toISOString() };
});
