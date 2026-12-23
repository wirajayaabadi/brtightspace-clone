import { endpoint } from "@/lib/api";
import { completeFile } from "@/modules/pipeline/index";

/** POST /files/{id}/complete. Confirms that the content arrived whole. From then on the file can be attached. */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true }, async ({ actor, params, ctx }) => completeFile(actor!, params.id, ctx));
