import { endpoint } from "@/lib/api";

/** GET /me. The signed-in account as the policy sees it. */
export const GET = endpoint({ auth: true }, async ({ actor }) => ({
  account: actor!.accountId, role: actor!.role, state: actor!.state, locale: actor!.locale,
  ...(actor!.organizationId ? { organization: actor!.organizationId } : {}),
}));
