/**
 * Read lists for the M3 pages: which business formats the reader may match and which brands the
 * reader may plan or assess for. Lists only; every use case checks its own authorisation again.
 */
import { db } from "../../../shared/db.ts";
import { AppError } from "../../../shared/errors.ts";
import type { SessionActor } from "../../platform/index.ts";

type Raw = Record<string, unknown>;
const isNfr = (a: SessionActor) => a.role === "officer" || a.role === "manager";
const side = (a: SessionActor) => (isNfr(a) ? ["officer", "manager"] : ["tenant"]);

export type MatchableFormat = {
  format: { id: string; name: string }; brand: { id: string; name: string; category: string; synthetic: boolean }; organization: { id: string; name: string; prospect: boolean };
  /** Version of the confirmed brief, or null when matching is on hold for this format. */
  briefVersion: number | null; hasDraft: boolean;
  /** Latest official run on the reader's side. */
  lastRun: { id: string; at: Date; eligible: number; conditional: number } | null;
};

/** Active business formats the reader may run matching for: the tenant's own, or for NFR every partner's (searchable). */
export async function listMatchable(actor: SessionActor, filter: { q?: string } = {}): Promise<{ items: MatchableFormat[]; total: number }> {
  if (actor.role !== "tenant" && !isNfr(actor)) throw new AppError("forbidden");
  if (actor.role === "tenant" && !actor.organizationId) return { items: [], total: 0 };
  const where: string[] = ["f.status = 'active'", "b.status = 'active'"];
  const args: unknown[] = [side(actor)];
  if (actor.role === "tenant") { args.push(actor.organizationId); where.push("b.organization_id = $" + args.length); }
  const q = (filter.q ?? "").trim().slice(0, 60);
  if (q) {
    args.push("%" + q.toLowerCase() + "%");
    const n = "$" + args.length;
    where.push("(lower(b.name) LIKE " + n + " OR lower(o.name) LIKE " + n + " OR lower(f.name) LIKE " + n + ")");
  }
  const rows = await db.query<Raw>(
    `SELECT f.id, f.name, b.id AS brand_id, b.name AS brand_name, b.category, b.is_synthetic, o.id AS organization_id, o.name AS organization_name, o.lifecycle,
            (SELECT r.version_no FROM brief r WHERE r.format_id = f.id AND r.status = 'confirmed' ORDER BY r.version_no DESC LIMIT 1) AS brief_version,
            EXISTS (SELECT 1 FROM brief r WHERE r.format_id = f.id AND r.status = 'draft') AS has_draft,
            m.id AS run_id, m.created_at AS run_at, m.summary AS run_summary, count(*) OVER () AS total
     FROM business_format f JOIN brand b ON b.id = f.brand_id JOIN organization o ON o.id = b.organization_id
     LEFT JOIN LATERAL (SELECT x.id, x.created_at, x.summary FROM match_run x WHERE x.format_id = f.id AND x.mode = 'official' AND x.requested_role = ANY($1) ORDER BY x.created_at DESC LIMIT 1) m ON true
     WHERE ` + where.join(" AND ") + `
     ORDER BY (m.id IS NULL), (SELECT count(*) FROM brief r WHERE r.format_id = f.id AND r.status = 'confirmed') DESC, o.name, b.name, f.name LIMIT 100`, args);
  const count = (s: unknown, k: string) => Number(((s as Record<string, unknown>) ?? {})[k] ?? 0);
  return {
    total: rows.length ? Number(rows[0].total) : 0,
    items: rows.map((r) => ({
      format: { id: r.id as string, name: r.name as string }, brand: { id: r.brand_id as string, name: r.brand_name as string, category: r.category as string, synthetic: r.is_synthetic as boolean },
      organization: { id: r.organization_id as string, name: r.organization_name as string, prospect: r.lifecycle === "prospect" },
      briefVersion: (r.brief_version as number) ?? null, hasDraft: r.has_draft as boolean,
      lastRun: r.run_id ? { id: r.run_id as string, at: r.run_at as Date, eligible: count(r.run_summary, "eligible"), conditional: count(r.run_summary, "conditionallyEligible") } : null,
    })),
  };
}

export type ReaderBrand = { id: string; name: string; category: string; organization: { id: string; name: string; prospect: boolean }; synthetic: boolean; formats: { id: string; name: string }[] };

/**
 * Active brands the reader works with: the tenant's own; for NFR every partner's brand
 * (`prospectsOnly` narrows to prospects, the only ones NFR may plan for).
 */
export async function listReaderBrands(actor: SessionActor, options: { prospectsOnly?: boolean; q?: string } = {}): Promise<ReaderBrand[]> {
  if (actor.role !== "tenant" && !isNfr(actor)) throw new AppError("forbidden");
  if (actor.role === "tenant" && !actor.organizationId) return [];
  const where = ["b.status = 'active'"];
  const args: unknown[] = [];
  if (actor.role === "tenant") { args.push(actor.organizationId); where.push("b.organization_id = $" + args.length); }
  else if (options.prospectsOnly) where.push("o.lifecycle = 'prospect'");
  const q = (options.q ?? "").trim().slice(0, 60);
  if (q) {
    args.push("%" + q.toLowerCase() + "%");
    const n = "$" + args.length;
    where.push("(lower(b.name) LIKE " + n + " OR lower(o.name) LIKE " + n + ")");
  }
  const rows = await db.query<Raw>(
    `SELECT b.id, b.name, b.category, b.is_synthetic, o.id AS organization_id, o.name AS organization_name, o.lifecycle,
            COALESCE((SELECT json_agg(json_build_object('id', f.id, 'name', f.name) ORDER BY f.name) FROM business_format f WHERE f.brand_id = b.id AND f.status = 'active'), '[]'::json) AS formats
     FROM brand b JOIN organization o ON o.id = b.organization_id WHERE ` + where.join(" AND ") + " ORDER BY o.name, b.name LIMIT 200", args);
  return rows.map((r) => ({ id: r.id as string, name: r.name as string, category: r.category as string, synthetic: r.is_synthetic as boolean,
    organization: { id: r.organization_id as string, name: r.organization_name as string, prospect: r.lifecycle === "prospect" }, formats: r.formats as { id: string; name: string }[] }));
}
