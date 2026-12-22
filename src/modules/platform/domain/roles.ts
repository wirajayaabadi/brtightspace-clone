/** Roles. One account holds exactly one role (business rule 1). Codes follow the OpenAPI contract. */
export const ROLES = ["manager", "officer", "dealer", "tenant", "admin"] as const;
export type Role = (typeof ROLES)[number];

/** Roles a visitor may choose at self-registration. Internal roles come only through invitation. */
export const SELF_REGISTER_ROLES = ["tenant", "dealer"] as const;
export type SelfRegisterRole = (typeof SELF_REGISTER_ROLES)[number];

export const INTERNAL_ROLES: readonly Role[] = ["manager", "officer", "admin"];
/** Roles that represent a business party and therefore need an organisation and onboarding. */
export const EXTERNAL_ROLES: readonly Role[] = ["tenant", "dealer"];

export const isRole = (v: unknown): v is Role => typeof v === "string" && (ROLES as readonly string[]).includes(v);
export const isExternal = (role: Role): boolean => EXTERNAL_ROLES.includes(role);

export type AccountState = "pending_verification" | "invited" | "active" | "deactivated";
export type OrganizationKind = "corporate_tenant" | "dealer" | "pertamina_nfr";

/** The kind of organisation an external role represents. */
export const organizationKindFor = (role: Role): OrganizationKind | null =>
  role === "tenant" ? "corporate_tenant" : role === "dealer" ? "dealer" : role === "manager" || role === "officer" ? "pertamina_nfr" : null;
