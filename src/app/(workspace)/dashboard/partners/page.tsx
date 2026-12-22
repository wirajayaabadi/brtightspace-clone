import Link from "next/link";
import { addProspect, decideStrategicBrand, importProspects } from "@/app/actions/commercial";
import { Alert, Badge, Card, EmptyState, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { LIFECYCLE_TONES, Pager } from "@/components/workspace/commercial";
import { DecisionForm } from "@/components/workspace/forms";
import { SyntheticBadge, VerificationBadge } from "@/components/workspace/parts";
import { SpecForm } from "@/components/workspace/SpecForm";
import { readable } from "@/lib/access";
import { requestContext, requireRole } from "@/lib/auth";
import { satu } from "@/lib/format";
import { tombol } from "@/lib/gaya";
import { getT } from "@/lib/i18n";
import { LIFECYCLES, listPartners, listReviews, PARTNER_IMPORT_COLUMNS, getPartnerImportReport, PARTNER_KINDS } from "@/modules/partner/index";
import { PAGE_ROLES } from "@/modules/platform/index";
import { formatDate } from "@/shared/i18n/index";

/**
 * NFR: the partner database. A prospect is a company NFR knows of; it becomes "registered" only
 * when the company's own account is accepted. Adding or importing never creates a second record
 * for a company that is already there: look-alikes are shown and the Officer decides.
 */
export default async function PartnersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireRole([...PAGE_ROLES["/dashboard/partners"]], "/dashboard/partners");
  const t = await getT();
  const ctx = await requestContext();
  const query = await searchParams;
  const filter = { search: satu(query.cari).trim() || undefined, kind: satu(query.jenis) || undefined, lifecycle: satu(query.tahap) || undefined, strategic: satu(query.strategis) || undefined, page: Math.max(1, Number(satu(query.hal)) || 1) };
  const list = (await readable(() => listPartners(actor, filter as Parameters<typeof listPartners>[1], ctx))) ?? { items: [], total: 0, page: 1, pageSize: 25 };
  const reviews = await listReviews(actor, { status: "proposed" }, ctx);
  const batch = satu(query.impor);
  const report = batch ? await readable(() => getPartnerImportReport(actor, batch, ctx)) : null;
  const address = (page: number) => `/dashboard/partners?${new URLSearchParams(Object.entries({ cari: filter.search, jenis: filter.kind, tahap: filter.lifecycle, strategis: filter.strategic, hal: String(page) }).filter(([, v]) => v) as [string, string][])}`;
  const officer = actor.role === "officer";

  return (
    <>
      <PageHeader title={t("workspace.nav.partners")} description={t("partners.intro")} />
      <div className="grid gap-6">
        {report && (
          <Card title={t("partners.import_report_title", { version: report.versionLabel })} description={t("partners.import_report_text")}>
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5" data-import-report={`${report.rows.total}|${report.rows.created}|${report.rows.matched}|${report.rows.duplicate}|${report.rows.quarantined}`}>
              {(["total", "created", "matched", "duplicate", "quarantined"] as const).map((k) => (
                <div key={k} className="rounded-md border border-garis p-3"><dt className="text-xs text-abu">{t.dynamic(`partners.import_rows.${k}`)}</dt><dd className="text-xl font-semibold text-malam tabular-nums">{report.rows[k]}</dd></div>
              ))}
            </dl>
            {report.candidates.length > 0 && (
              <>
                <h3 className="mt-4 mb-1 text-sm font-semibold text-malam">{t("partners.import_candidates")}</h3>
                <ul className="space-y-1 text-sm">{report.candidates.map((c) => <li key={c.rowNo}>{t("quality.row_no", { no: c.rowNo })} · {c.name} → <Link href={`/dashboard/partners/${c.existing.id}`} className="font-semibold text-tautan hover:underline">{c.existing.name}</Link> ({t.dynamic(`partners.lifecycle.${c.existing.lifecycle}`)})</li>)}</ul>
              </>
            )}
            {report.quarantined.length > 0 && (
              <>
                <h3 className="mt-4 mb-1 text-sm font-semibold text-malam">{t("partners.import_quarantined")}</h3>
                <ul className="space-y-1 text-sm">{report.quarantined.map((r) => <li key={r.rowNo}>{t("quality.row_no", { no: r.rowNo })} · {t.dynamic(`quality.reason.${r.reason}`, undefined, r.reason)}</li>)}</ul>
              </>
            )}
            <p className="mt-4"><Link href={`/dashboard/data/batches/${report.batchId}`} className="text-sm font-semibold text-tautan hover:underline">{t("quality.open_report")}</Link></p>
          </Card>
        )}

        {reviews.length > 0 && (
          <Card title={t("partners.reviews_title", { count: reviews.length })} description={t("partners.reviews_text")}>
            <ul className="divide-y divide-garis/70">
              {reviews.map((r) => (
                <li key={r.id} className="py-3" data-review-brand={r.brand.name}>
                  <p className="font-semibold text-malam">{r.brand.name} · <Link href={`/dashboard/partners/${r.organization.id}`} className="text-tautan hover:underline">{r.organization.name}</Link></p>
                  <p className="text-sm text-abu">{t("partners.proposed_by", { name: r.proposedBy ?? "–", date: formatDate(r.createdAt, t.locale) })}</p>
                  <p className="mt-1 text-sm">{t("field.reason")}: {r.reason}</p>
                  {actor.role === "manager" && (
                    <div className="mt-2 max-w-xl">
                      <DecisionForm action={decideStrategicBrand} fields={{ reviewId: r.id, version: r.version }} idPrefix={`review-${r.id}`} acceptValue="approve" acceptLabel={t("partners.approve_strategic")} rejectLabel={t("partners.reject_strategic")}
                        canAccept={r.proposedById !== actor.accountId} acceptBlockedNote={t("error.self_review")} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        )}

        <Card title={t("partners.list_title", { count: list.total })}>
          <form method="get" action="/dashboard/partners" className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5" role="search">
            <div className="lg:col-span-2"><label htmlFor="p-search" className="mb-1.5 block text-sm font-semibold text-malam">{t("partners.search_label")}</label>
              <input id="p-search" name="cari" className="isian" defaultValue={filter.search ?? ""} maxLength={120} /></div>
            <div><label htmlFor="p-kind" className="mb-1.5 block text-sm font-semibold text-malam">{t("partners.kind_label")}</label>
              <select id="p-kind" name="jenis" className="isian" defaultValue={filter.kind ?? ""}><option value="">{t("partners.all")}</option>{PARTNER_KINDS.map((v) => <option key={v} value={v}>{t.dynamic(`partners.kind.${v}`)}</option>)}</select></div>
            <div><label htmlFor="p-life" className="mb-1.5 block text-sm font-semibold text-malam">{t("partners.lifecycle_label")}</label>
              <select id="p-life" name="tahap" className="isian" defaultValue={filter.lifecycle ?? ""}><option value="">{t("partners.all_current")}</option>{LIFECYCLES.map((v) => <option key={v} value={v}>{t.dynamic(`partners.lifecycle.${v}`)}</option>)}</select></div>
            <div className="flex items-end gap-2"><button type="submit" className={tombol.gelap}>{t("issues.apply")}</button>
              <Link href="/dashboard/partners" className="py-2 text-sm font-semibold text-tautan hover:underline">{t("issues.reset")}</Link></div>
          </form>
          {list.items.length === 0 ? <EmptyState icon="shop-window" title={t("partners.none")}>{t("partners.none_text")}</EmptyState> : (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse">
                <thead><tr><th className={tableHead}>{t("partners.company")}</th><th className={tableHead}>{t("partners.lifecycle_label")}</th><th className={tableHead}>{t("partners.brands_count")}</th><th className={tableHead}>{t("partners.members_count")}</th><th className={tableHead}>{t("partners.origin_label")}</th></tr></thead>
                <tbody>
                  {list.items.map((p) => (
                    <tr key={p.id} data-partner={p.name} data-lifecycle={p.lifecycle}>
                      <td className={tableCell}><Link href={`/dashboard/partners/${p.id}`} className="font-semibold text-tautan hover:underline">{p.name}</Link> {p.isSynthetic && <SyntheticBadge t={t} />}
                        <span className="block text-xs text-abu">{t.dynamic(`partners.kind.${p.kind}`)}</span></td>
                      <td className={tableCell}><Badge tone={LIFECYCLE_TONES[p.lifecycle]}>{t.dynamic(`partners.lifecycle.${p.lifecycle}`)}</Badge> <VerificationBadge status={p.verification} t={t} /></td>
                      <td className={`${tableCell} tabular-nums`}>{p.brands}{p.strategicBrands > 0 && <span className="text-xs text-abu"> · {t("partners.strategic_count", { count: p.strategicBrands })}</span>}</td>
                      <td className={`${tableCell} tabular-nums`}>{p.members}</td>
                      <td className={tableCell}>{t.dynamic(`partners.origin.${p.origin}`, undefined, p.origin)}<span className="block text-xs text-abu">{formatDate(p.createdAt, t.locale)}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pager page={list.page} pageSize={list.pageSize} total={list.total} t={t} href={address} />
        </Card>

        {officer ? (
          <div className="grid gap-6 lg:grid-cols-2">
            <Card title={t("partners.add_title")} description={t("partners.add_text")}>
              <SpecForm action={addProspect} idPrefix="prospect" submitLabel={t("partners.add_submit")} fields={[
                { name: "name", label: t("partners.company"), required: true, minLength: 2, maxLength: 120 },
                { name: "kind", label: t("partners.kind_label"), kind: "select", required: true, value: "corporate_tenant", options: PARTNER_KINDS.map((v) => ({ value: v, label: t.dynamic(`partners.kind.${v}`) })) },
                { name: "note", label: t("partners.note"), kind: "textarea", maxLength: 2000, rows: 2, hint: t("partners.note_hint") },
                { name: "confirmDistinct", label: t("partners.confirm_distinct"), kind: "check", hint: t("partners.confirm_distinct_hint") },
              ]} />
            </Card>
            <Card title={t("partners.import_title")} description={t("partners.import_text", { columns: PARTNER_IMPORT_COLUMNS.join(", ") })}>
              <SpecForm action={importProspects} idPrefix="import" submitLabel={t("partners.import_submit")} fields={[
                { name: "versionLabel", label: t("partners.import_version"), required: true, minLength: 2, maxLength: 60, hint: t("partners.import_version_hint") },
                { name: "csv", label: t("partners.import_csv"), kind: "textarea", required: true, rows: 6, placeholder: "name,kind,brand,category,external_id,note", hint: t("partners.import_csv_hint") },
                { name: "isSynthetic", label: t("partners.import_synthetic"), kind: "check", hint: t("partners.import_synthetic_hint") },
              ]} />
            </Card>
          </div>
        ) : <Alert tone="info">{t("partners.officer_only")}</Alert>}
      </div>
    </>
  );
}
