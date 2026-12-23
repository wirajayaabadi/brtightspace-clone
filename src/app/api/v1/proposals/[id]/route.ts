import { endpoint } from "@/lib/api";
import { getProposal } from "@/modules/pipeline/index";

/**
 * GET /proposals/{id}. NFR reads any version; the recipient organisation reads versions that were
 * sent and not withdrawn. `version` is the version number of the proposal, `state` one of draft,
 * sent, superseded, withdrawn.
 */
export const GET = endpoint<{ id: string }>({ auth: true }, async ({ actor, params, ctx }) => {
  const p = await getProposal(actor!, params.id, ctx);
  return { id: p.id, version: p.version, state: p.status, opportunities: [...new Set(p.items.map((i) => i.opportunityId))] };
});
