import { endpoint, text } from "@/lib/api";
import { getThread, postMessage } from "@/modules/pipeline/index";

/** GET /threads/{id}/messages. Oldest first; `cursor` is the `nextCursor` of the page before. Participants only. */
export const GET = endpoint<{ id: string }>({ auth: true }, async ({ actor, params, url, ctx }) => {
  const thread = await getThread(actor!, params.id, { cursor: url.searchParams.get("cursor") ?? undefined, limit: url.searchParams.get("limit") ?? undefined }, ctx);
  return { items: thread.messages.map((m) => ({ id: m.id, author: m.author.id, body: m.body, sentAt: m.sentAt.toISOString() })), ...(thread.nextCursor ? { nextCursor: thread.nextCursor } : {}) };
});

/**
 * POST /threads/{id}/messages. Stores a message and tells the other participants that one arrived.
 * A message changes no status of an opportunity, a proposal or a unit, whatever it says.
 */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true, status: 201 }, async ({ actor, body, params, ctx }) => {
  const m = await postMessage(actor!, params.id, { body: text(body, "body"), file: text(body, "file") }, ctx);
  return { message: m.id, sentAt: m.sentAt.toISOString() };
});
