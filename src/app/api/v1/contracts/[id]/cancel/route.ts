import { endpoint, text } from "@/lib/api";
import { cancelContract } from "@/modules/pipeline/index";

/** POST /contracts/{id}/cancel (not in contract 0.9.0). NFR cancels a contract that has not been signed, with a reason. The hold and the agreement are not touched. */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true }, async ({ actor, body, params, ctx }) => ({ state: (await cancelContract(actor!, params.id, { reason: text(body, "reason") }, ctx)).status }));
