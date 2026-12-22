import { endpoint, text } from "@/lib/api";
import { register } from "@/modules/platform/index";

/** POST /registrations. Self-registration of a Corporate Tenant or Dealer Owner; the role is checked on the server. */
export const POST = endpoint({ mutation: true, status: 201 }, async ({ body, ctx, t }) => {
  const email = text(body, "email");
  // The contract carries no name: the part before "@" is used until the user sets one.
  const name = text(body, "name") ?? email?.split("@")[0]?.slice(0, 80).padEnd(2, "_");
  const result = await register({ email, password: text(body, "password"), role: text(body, "role"), name, locale: text(body, "locale") ?? t.locale }, ctx);
  return { account: result.accountId, state: result.state };
});
