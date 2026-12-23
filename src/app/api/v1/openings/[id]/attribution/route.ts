import { endpoint, text } from "@/lib/api";
import { decideAttribution } from "@/modules/monitoring/index";

/**
 * POST /openings/{id}/attribution. NFR classifies how the lead of an opened outlet arrived:
 * generated, assisted, organic or unknown, with a reason. A classification the recorded trail does
 * not support is refused (422); "unknown" is always accepted (BR-088). `If-Match`: one more than the
 * number of decisions already taken on the opening (1 for the first).
 */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true, ifMatch: true }, async ({ actor, body, params, ctx, version }) => {
  const r = await decideAttribution(actor!, params.id, { channel: text(body, "channel"), reason: text(body, "reason") }, ctx, version);
  return { state: r.state };
});
