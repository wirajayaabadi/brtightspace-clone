import { endpoint } from "@/lib/api";
import { clearSessionCookie } from "@/lib/auth";
import { logout } from "@/modules/platform/index";

/** POST /auth/logout. Ends the current session. */
export const POST = endpoint({ auth: true, mutation: true, idempotent: false, status: 204 }, async ({ sessionToken, ctx }) => {
  await logout(sessionToken, ctx);
  await clearSessionCookie();
  return null;
});
