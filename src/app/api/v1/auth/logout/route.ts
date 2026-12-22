import { endpoint } from "@/lib/api";
import { clearSessionCookie } from "@/lib/auth";
import { logout } from "@/modules/platform/index";

/**
 * POST /auth/logout. Ends the current session. No Idempotency-Key: the session that would
 * authenticate a replay no longer exists, so a replay answers 401 and has no second effect.
 */
export const POST = endpoint({ auth: true, mutation: true, idempotent: false }, async ({ sessionToken, ctx }) => {
  await logout(sessionToken, ctx);
  await clearSessionCookie();
  return { state: "signed_out" };
});
