/**
 * Workspace navigation by role. Pure module.
 *
 * Only pages that exist and that the actor may open are listed: a menu never points to a
 * feature that is not built yet, and never to a page the policy would refuse.
 */
import { can, type Actor } from "./policy.ts";
import { isExternal } from "./roles.ts";

export type NavSection = "workspace" | "governance" | "account" | "marketplace";
export type NavItem = { key: string; href: string; icon: string; section: NavSection };

export const NAV_SECTIONS: readonly NavSection[] = ["workspace", "governance", "account", "marketplace"];

export function workspaceNavigation(actor: Actor): NavItem[] {
  const items: NavItem[] = [{ key: "overview", href: "/dashboard", icon: "grid-1x2", section: "workspace" }];
  if (isExternal(actor.role)) items.push({ key: "organization", href: "/dashboard/organization", icon: "building", section: "workspace" });
  if (actor.role === "dealer") items.push({ key: "stations", href: "/dashboard/stations", icon: "fuel-pump", section: "workspace" });
  if (actor.role === "tenant") {
    items.push({ key: "brands", href: "/dashboard/brands", icon: "tags", section: "workspace" });
    items.push({ key: "shortlist", href: "/dashboard/shortlist", icon: "bookmark-heart", section: "workspace" });
  }
  // NFR works across every station and partner; what each role may change there is decided by the policy.
  const nfr = actor.role === "officer" || actor.role === "manager";
  if (nfr) {
    items.push({ key: "assets", href: "/dashboard/assets", icon: "fuel-pump", section: "workspace" });
    items.push({ key: "partners", href: "/dashboard/partners", icon: "shop-window", section: "workspace" });
  }
  items.push({ key: "notifications", href: "/dashboard/notifications", icon: "bell", section: "workspace" });

  if (can(actor, "claim.review")) items.push({ key: "reviews", href: "/dashboard/reviews", icon: "clipboard-check", section: "governance" });
  if (nfr) items.push({ key: "data", href: "/dashboard/data", icon: "database-check", section: "governance" });
  if (can(actor, "account.list")) items.push({ key: "accounts", href: "/dashboard/admin", icon: "people", section: "governance" });
  if (can(actor, "audit.view")) items.push({ key: "audit", href: "/dashboard/audit", icon: "journal-text", section: "governance" });

  items.push({ key: "account", href: "/dashboard/account", icon: "person-gear", section: "account" });
  items.push({ key: "security", href: "/dashboard/security", icon: "shield-lock", section: "account" });

  // The existing marketplace stays one click away for every role.
  items.push({ key: "explore", href: "/explore", icon: "compass", section: "marketplace" });
  items.push({ key: "map", href: "/map/lahan", icon: "map", section: "marketplace" });
  items.push({ key: "tenants", href: "/mitra", icon: "shop", section: "marketplace" });
  return items;
}

/** Roles that may open a workspace page, by path. Used by the pages and checked by the unit tests against the menu. */
export const PAGE_ROLES: Record<string, readonly Actor["role"][]> = {
  "/dashboard/organization": ["tenant", "dealer"],
  "/dashboard/stations": ["dealer"],
  "/dashboard/reviews": ["manager", "officer"],
  "/dashboard/assets": ["manager", "officer"],
  "/dashboard/data": ["manager", "officer"],
  "/dashboard/partners": ["manager", "officer"],
  "/dashboard/brands": ["tenant"],
  "/dashboard/shortlist": ["tenant"],
  "/dashboard/admin": ["admin"],
  "/dashboard/audit": ["admin", "manager"],
};
