import { endpoint } from "@/lib/api";
import { getContract } from "@/modules/pipeline/index";

/** GET /contracts/{id}. For NFR, the tenant organisation of the contract and the dealer that holds the mandate of its station now. Anybody else is told 404. */
export const GET = endpoint<{ id: string }>({ auth: true }, async ({ actor, params, ctx }) => {
  const c = await getContract(actor!, params.id, ctx);
  return { id: c.id, state: c.status, effective: c.from, documents: c.documents.map((d) => d.id) };
});
