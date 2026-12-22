import { endpoint, text } from "@/lib/api";
import { requestRecovery } from "@/modules/platform/index";

/** POST /auth/recovery. The answer is the same whether or not the address is registered. */
export const POST = endpoint({ mutation: true, status: 202 }, async ({ body, ctx }) => requestRecovery({ email: text(body, "email") }, ctx));
