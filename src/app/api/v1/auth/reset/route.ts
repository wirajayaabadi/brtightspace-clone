import { endpoint, text } from "@/lib/api";
import { resetPassword } from "@/modules/platform/index";

/** POST /auth/reset. One-time link; every session of the account ends. */
export const POST = endpoint({ mutation: true }, async ({ body, ctx }) => resetPassword({ token: text(body, "token") ?? "", password: text(body, "password") }, ctx));
