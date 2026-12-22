import { endpoint } from "@/lib/api";
import { confirmBrief } from "@/modules/partner/index";

/** POST /briefs/{id}/confirm. Only the tenant's PIC confirms; nobody does it on the tenant's behalf. */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true, ifMatch: true }, async ({ actor, params, ctx, version }) => {
  await confirmBrief(actor!, params.id, ctx, version);
  return { state: "confirmed", confirmedAt: new Date().toISOString() };
});
