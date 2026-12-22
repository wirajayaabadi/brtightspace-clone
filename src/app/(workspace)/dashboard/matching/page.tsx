import Link from "next/link";
import { Alert, Badge, Card, EmptyState, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { SyntheticBadge } from "@/components/workspace/parts";
import { requireRole } from "@/lib/auth";
import { cx, tombol } from "@/lib/gaya";
import { getT } from "@/lib/i18n";
import { listMatchable } from "@/modules/intelligence/index";
import { PAGE_ROLES } from "@/modules/platform/index";
import { formatDateTime } from "@/shared/i18n/index";

const first = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] ?? "" : v ?? "");

/**
 * Commercial matching (MAT-01): the business formats the reader may evaluate. Matching reads the
 * confirmed requirement brief and nothing else; a format without one is on hold and says why.
 */
export default async function MatchingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireRole([...PAGE_ROLES["/dashboard/matching"]], "/dashboard/matching");
  const t = await getT();
  const q = first((await searchParams).q).trim();
  const nfr = actor.role !== "tenant";
  const list = await listMatchable(actor, { q });
  return (
    <>
      <PageHeader title={t("workspace.nav.matching")} description={t.dynamic(nfr ? "matching.intro_nfr" : "matching.intro_tenant")} />
      <div className="grid gap-6">
        {nfr && <Alert tone="info">{t("matching.nfr_side_note")}</Alert>}
        <Card title={t("matching.formats_title", { count: list.total })} description={t("matching.formats_text")}
          actions={nfr ? (
            <form method="get" action="/dashboard/matching" className="flex items-center gap-2" role="search">
              <label htmlFor="matching-q" className="sr-only">{t("common.search")}</label>
              <input id="matching-q" name="q" defaultValue={q} maxLength={60} placeholder={t("matching.search_hint")} className="isian py-1.5 text-sm" />
              <button type="submit" className={cx(tombol.gelap, "px-3 py-1 text-sm")}>{t("common.search")}</button>
            </form>
          ) : undefined}>
          {list.items.length === 0 ? <EmptyState icon="bullseye" title={t("matching.formats_empty")}>{t.dynamic(nfr ? "matching.formats_empty_nfr" : "matching.formats_empty_tenant")}</EmptyState> : (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse" data-matchable>
                <thead><tr><th className={tableHead}>{t("matching.col_format")}</th><th className={tableHead}>{t("matching.col_category")}</th><th className={tableHead}>{t("matching.col_brief")}</th><th className={tableHead}>{t("matching.col_last_run")}</th><th className={tableHead}></th></tr></thead>
                <tbody>
                  {list.items.map((f) => (
                    <tr key={f.format.id} data-format={f.format.name} data-brief={f.briefVersion ?? ""}>
                      <td className={tableCell}><span className="font-semibold text-malam">{f.brand.name} • {f.format.name}</span> {f.brand.synthetic && <SyntheticBadge t={t} />}{nfr && <span className="block text-xs text-abu">{f.organization.name}{f.organization.prospect ? ` • ${t("matching.prospect")}` : ""}</span>}</td>
                      <td className={tableCell}>{t.dynamic(`business_type.${f.brand.category}`, undefined, f.brand.category)}</td>
                      <td className={tableCell}>{f.briefVersion !== null ? <Badge tone="success">{t("matching.brief_confirmed", { version: f.briefVersion })}</Badge> : <Badge tone="warning">{t.dynamic(f.hasDraft ? "matching.brief_draft_only" : "matching.brief_none")}</Badge>}</td>
                      <td className={tableCell}>{f.lastRun ? <Link href={`/dashboard/matching/runs/${f.lastRun.id}`} className="text-tautan hover:underline">{formatDateTime(f.lastRun.at, t.locale)} • {t("matching.run_counts", { eligible: f.lastRun.eligible, conditional: f.lastRun.conditional })}</Link> : <span className="text-abu">{t("matching.never_run")}</span>}</td>
                      <td className={tableCell}><Link href={`/dashboard/matching/formats/${f.format.id}`} className="font-semibold text-tautan hover:underline">{t("matching.open")}</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
