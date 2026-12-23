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
  // Commercial intelligence (M3): the map and location analysis for every business role, matching and
  // expansion plans for tenants and NFR, Portfolio Optimization for NFR only.
  if (can(actor, "geo.read")) items.push({ key: "geo", href: "/dashboard/geo", icon: "geo-alt", section: "workspace" });
  if (actor.role === "tenant" || nfr) {
    items.push({ key: "matching", href: "/dashboard/matching", icon: "bullseye", section: "workspace" });
    items.push({ key: "plans", href: "/dashboard/plans", icon: "signpost-split", section: "workspace" });
  }
  if (nfr) items.push({ key: "portfolio", href: "/dashboard/portfolio", icon: "bar-chart-steps", section: "workspace" });
  // Commercial pipeline (M4): opportunities for every party of a case.
  if (actor.role !== "admin") items.push({ key: "pipeline", href: "/dashboard/pipeline", icon: "kanban", section: "workspace" });
  // Feasibility is the tenant's private work; NFR sees what was shared with it. Proposals are between NFR and the tenant.
  if (actor.role === "tenant" || nfr) {
    items.push({ key: "finance", href: "/dashboard/finance", icon: "calculator", section: "workspace" });
    items.push({ key: "proposals", href: "/dashboard/proposals", icon: "file-earmark-richtext", section: "workspace" });
  }
  // Commercial transactions (M5): invitation-based bidding and contracts, for the parties of a case.
  if (actor.role !== "admin") {
    items.push({ key: "bidding", href: "/dashboard/bidding", icon: "envelope-paper", section: "workspace" });
    items.push({ key: "contracts", href: "/dashboard/contracts", icon: "file-earmark-text", section: "workspace" });
  }
  // Monitoring (M6): outlets, contract watch and commercial issues for the parties; reports for NFR.
  if (actor.role !== "admin") items.push({ key: "outlets", href: "/dashboard/outlets", icon: "door-open", section: "workspace" });
  if (nfr) items.push({ key: "reports", href: "/dashboard/reports", icon: "graph-up", section: "workspace" });
  if (actor.role !== "admin") items.push({ key: "inbox", href: "/dashboard/inbox", icon: "chat-dots", section: "workspace" });
  items.push({ key: "notifications", href: "/dashboard/notifications", icon: "bell", section: "workspace" });

  if (can(actor, "claim.review")) items.push({ key: "reviews", href: "/dashboard/reviews", icon: "clipboard-check", section: "governance" });
  if (nfr) items.push({ key: "data", href: "/dashboard/data", icon: "database-check", section: "governance" });
  if (can(actor, "parameter.read")) items.push({ key: "analysis", href: "/dashboard/analysis", icon: "sliders", section: "governance" });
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
  "/dashboard/geo": ["tenant", "dealer", "officer", "manager"],
  "/dashboard/matching": ["tenant", "officer", "manager"],
  "/dashboard/plans": ["tenant", "officer", "manager"],
  "/dashboard/portfolio": ["officer", "manager"],
  "/dashboard/pipeline": ["tenant", "dealer", "officer", "manager"],
  "/dashboard/finance": ["tenant", "officer", "manager"],
  "/dashboard/proposals": ["tenant", "officer", "manager"],
  "/dashboard/bidding": ["tenant", "dealer", "officer", "manager"],
  "/dashboard/contracts": ["tenant", "dealer", "officer", "manager"],
  "/dashboard/outlets": ["tenant", "dealer", "officer", "manager"],
  "/dashboard/reports": ["officer", "manager"],
  "/dashboard/inbox": ["tenant", "dealer", "officer", "manager"],
  "/dashboard/analysis": ["officer", "manager"],
  "/dashboard/admin": ["admin"],
  "/dashboard/audit": ["admin", "manager"],
};
