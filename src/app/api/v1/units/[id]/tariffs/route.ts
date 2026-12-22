import { endpoint, text } from "@/lib/api";
import { publishTariff } from "@/modules/inventory/index";

/** POST /units/{id}/tariffs. Only the dealer holding the mandate for the station sets a tariff. */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true, ifMatch: true, status: 201 }, async ({ actor, params, body, ctx }) => {
  const amount = (name: string) => (typeof body[name] === "number" ? (body[name] as number) : undefined);
  const result = await publishTariff(actor!, params.id, { mode: text(body, "mode"), amount: amount("amount"), upperAmount: amount("upper"), period: text(body, "period") }, ctx);
  return { tariff: result.tariffId };
});
