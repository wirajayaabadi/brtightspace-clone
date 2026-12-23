import { endpoint, text } from "@/lib/api";
import { openThread } from "@/modules/pipeline/index";

/**
 * POST /threads. Opens a conversation on an opportunity. The caller and every account in
 * `participants` must be parties of that opportunity now. Only participants see the thread.
 */
export const POST = endpoint({ auth: true, mutation: true, status: 201 }, async ({ actor, body, ctx }) => {
  const created = await openThread(actor!, { opportunity: text(body, "opportunity"), participants: body.participants, subject: text(body, "subject"), body: text(body, "body") }, ctx);
  return { thread: created.id };
});
