import { endpoint, text } from "@/lib/api";
import { getMyOrganization, updateAccountProfile, updateBusinessProfile } from "@/modules/platform/index";

/**
 * PATCH /me/profile. `name` and `locale` belong to the account. `businessType` and `scale` belong
 * to the Level 1 business profile of the organisation and may be changed by its PIC only.
 * `profile` in the answer names the object that was changed last: the business profile when one of
 * its fields was sent, otherwise the account itself.
 */
export const PATCH = endpoint({ auth: true, mutation: true }, async ({ actor, body, ctx }) => {
  const account = await updateAccountProfile(actor!, { name: text(body, "name") ?? actor!.name, locale: text(body, "locale") ?? actor!.locale }, ctx);
  if (body.businessType === undefined && body.scale === undefined) return { profile: actor!.accountId, version: account.version };
  const current = (await getMyOrganization(actor!))?.profile;
  const level1 = { ...(current?.level1 ?? {}), businessType: text(body, "businessType") ?? current?.businessType, scale: text(body, "scale") ?? current?.scale };
  const profile = await updateBusinessProfile(actor!, { level1 }, ctx);
  return { profile: profile.profileId, version: profile.version };
});
