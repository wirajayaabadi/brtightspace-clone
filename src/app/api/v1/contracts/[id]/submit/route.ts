import { endpoint } from "@/lib/api";
import { submitContract } from "@/modules/pipeline/index";

/** POST /contracts/{id}/submit (not in contract 0.9.0). NFR sends the current draft to the three sides for approval. */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true }, async ({ actor, params, ctx }) => ({ state: (await submitContract(actor!, params.id, ctx)).status }));
