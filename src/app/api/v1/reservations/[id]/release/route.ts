import { endpoint, text } from "@/lib/api";
import { releaseReservation } from "@/modules/pipeline/index";

/** POST /reservations/{id}/release. Ends a hold before it expires, with a reason. The space is free in the same commit and the opportunity goes back to Selected. `If-Match`: version of the reservation. */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true, ifMatch: true }, async ({ actor, body, params, ctx, version }) => {
  const ended = await releaseReservation(actor!, params.id, { reason: text(body, "reason") }, ctx, version);
  return { state: ended.status };
});
