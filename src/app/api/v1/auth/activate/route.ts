import { endpoint, text } from "@/lib/api";
import { activate } from "@/modules/platform/index";

/** POST /auth/activate. Consumes a verification, invitation or PIC-transfer link (one use). */
export const POST = endpoint({ mutation: true, idempotent: false }, async ({ actor, body, ctx }) => {
  const result = await activate({ token: text(body, "token") ?? "", password: text(body, "password"), name: text(body, "name") }, actor?.accountId ?? null, ctx);
  return { state: result.state };
});
