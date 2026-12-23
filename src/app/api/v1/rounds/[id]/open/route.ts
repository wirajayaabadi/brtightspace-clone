import { endpoint } from "@/lib/api";
import { openRound } from "@/modules/pipeline/index";

/** POST /rounds/{id}/open. Opens a draft round with at least two eligible participants and tells them. From here on the terms are fixed. */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true, ifMatch: true }, async ({ actor, params, ctx, version }) => {
  const opened = await openRound(actor!, params.id, ctx, version);
  return { state: opened.status };
});
