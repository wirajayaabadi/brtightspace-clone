import { endpoint, text } from "@/lib/api";
import { createProposal } from "@/modules/pipeline/index";

/**
 * POST /proposals. NFR opens a draft for one organisation from one or several of its
 * opportunities. Each location keeps the unit version, the tariff and the brief version the offer
 * was made from. Nothing reaches the recipient before the draft is sent.
 */
export const POST = endpoint({ auth: true, mutation: true, status: 201 }, async ({ actor, body, ctx }) => {
  const created = await createProposal(actor!, { opportunities: body.opportunities, recipient: text(body, "recipient"), title: text(body, "title") }, ctx);
  return { proposal: created.id, version: created.version };
});
