import { endpoint, text } from "@/lib/api";
import { requestPicTransfer } from "@/modules/platform/index";

/** POST /organizations/{id}/pic-transfers. Current PIC of a corporate tenant only. */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true, ifMatch: true, status: 201 }, async ({ actor, params, body, ctx, version }) => {
  const result = await requestPicTransfer(actor!, params.id, { successorEmail: text(body, "successorEmail"), evidenceNote: text(body, "evidence") }, ctx, version);
  return { transfer: result.transferId, state: result.state };
});
