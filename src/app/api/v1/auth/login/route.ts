import { endpoint, text } from "@/lib/api";
import { setSessionCookie } from "@/lib/auth";
import { csrfTokenFor, login } from "@/modules/platform/index";

/** POST /auth/login. Sets the session cookie and returns the CSRF token for later mutations. */
export const POST = endpoint({ mutation: true, idempotent: false }, async ({ body, ctx }) => {
  const session = await login({ email: text(body, "email"), password: text(body, "password") }, ctx);
  await setSessionCookie(session.token, session.expiresAt);
  return { account: session.accountId, role: session.role, csrfToken: csrfTokenFor(session.token) };
});
