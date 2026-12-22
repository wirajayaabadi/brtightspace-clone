import { endpoint } from "@/lib/api";
import { getOpportunity } from "@/modules/pipeline/index";

/** GET /opportunities/{id}. The case and its timeline, in the reader's scope. Outside it: 404. */
export const GET = endpoint<{ id: string }>({ auth: true }, async ({ actor, params, ctx }) => {
  const view = await getOpportunity(actor!, params.id, ctx);
  const o = view.summary;
  return {
    opportunity: { id: o.id, brief: o.briefId, units: o.units.map((u) => u.id), state: o.state, start: o.from, end: o.to },
    history: view.timeline.map((e) => ({ id: e.id, action: e.to ? `${e.kind}:${e.to}` : e.kind, at: e.at })),
  };
});
