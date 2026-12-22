import Link from "next/link";
import { Badge, Card, EmptyState, PageHeader, tableCell, tableHead, type Tone } from "@/components/ui/basics";
import { checkExpiries } from "@/app/actions/commercial";
import { Pager } from "@/components/workspace/commercial";
import { InlineAction } from "@/components/workspace/forms";
import { StatTile, SyntheticBadge } from "@/components/workspace/parts";
import { readable } from "@/lib/access";
import { requestContext, requireRole } from "@/lib/auth";
import { satu } from "@/lib/format";
import { tombol } from "@/lib/gaya";
import { getT } from "@/lib/i18n";
import { getQualitySummary, ISSUE_KINDS, listIssues } from "@/modules/governance/index";
import { PAGE_ROLES } from "@/modules/platform/index";
import { formatDate, formatDateTime, formatNumber } from "@/shared/i18n/index";

const RISK_TONES: Record<string, Tone> = { high: "danger", medium: "warning", low: "neutral" };

/**
 * Data governance for NFR: how complete and how checked the commercial data is, which source
 * batches it came from, and the reconciliation queue. Every figure is a count of records.
 * There is no confidence score: quality is stated as Verified or Unverified, with source and date.
 */
export default async function DataPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireRole([...PAGE_ROLES["/dashboard/data"]], "/dashboard/data");
  const t = await getT();
  const ctx = await requestContext();
  const query = await searchParams;
  const filter = { status: satu(query.status) || "open", kind: satu(query.jenis) || undefined, risk: satu(query.risiko) || undefined, stationId: satu(query.stationId) || undefined, search: satu(query.cari).trim() || undefined, page: Math.max(1, Number(satu(query.hal)) || 1) };
  const summary = await getQualitySummary(actor, ctx);
  // A filter typed by hand that is not valid gives an empty list, not an error page.
  const issues = (await readable(() => listIssues(actor, filter as Parameters<typeof listIssues>[1], ctx))) ?? { items: [], total: 0, page: 1, pageSize: 25 };
  const address = (page: number) => `/dashboard/data?${new URLSearchParams(Object.entries({ status: filter.status, jenis: filter.kind, risiko: filter.risk, stationId: filter.stationId, cari: filter.search, hal: String(page) }).filter(([, v]) => v) as [string, string][])}`;
  const n = (v: number) => formatNumber(v, t.locale);
  const { units: u, stations: s } = summary;

  return (
    <>
      <PageHeader title={t("workspace.nav.data")} description={t("quality.intro")} />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile icon="exclamation-triangle" label={t("quality.open_issues")} value={summary.issues.reduce((sum, i) => sum + i.open, 0)} />
        <StatTile icon="pause-circle" label={t("quality.units_on_hold")} value={u.onHold} />
        <StatTile icon="patch-check" label={t("quality.units_verified", { total: n(u.active) })} value={u.verified} />
        <StatTile icon="fuel-pump" label={t("quality.stations_verified", { total: n(s.total) })} value={s.verified} />
      </div>

      <div className="grid gap-6">
        <Card title={t("quality.completeness_title")} description={t("quality.completeness_text")}>
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[520px] border-collapse" data-quality-table>
              <thead><tr><th className={tableHead}>{t("quality.measure")}</th><th className={tableHead}>{t("quality.records")}</th><th className={tableHead}>{t("quality.of_total")}</th></tr></thead>
              <tbody>
                {([
                  ["quality.m_units_without_tariff", u.withoutTariff, u.active], ["quality.m_units_without_size", u.withoutSize, u.active], ["quality.m_units_without_electricity", u.withoutElectricity, u.active],
                  ["quality.m_availability_unverified", u.availabilityUnverified, u.active], ["quality.m_stations_without_coordinates", s.withoutCoordinates, s.total], ["quality.m_stations_unconfirmed", s.networkUnconfirmed, s.total],
                ] as const).map(([key, value, total]) => (
                  <tr key={key}><td className={tableCell}>{t(key)}</td><td className={`${tableCell} tabular-nums`}>{n(value)}</td><td className={`${tableCell} tabular-nums text-abu`}>{n(total)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-abu">{t("quality.missing_note")}</p>
        </Card>

        {actor.role === "officer" && (
          <Card title={t("quality.expiry_title")} description={t("quality.expiry_text")}>
            <div data-expiry-check><InlineAction action={checkExpiries} variant="utama">{t("quality.expiry_run")}</InlineAction></div>
          </Card>
        )}

        <Card title={t("quality.batches_title")} description={t("quality.batches_text")}>
          {summary.batches.length === 0 ? <EmptyState icon="database" title={t("quality.no_batch")} /> : (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[680px] border-collapse">
                <thead><tr><th className={tableHead}>{t("quality.source")}</th><th className={tableHead}>{t("quality.role")}</th><th className={tableHead}>{t("quality.rows")}</th><th className={tableHead}>{t("accounts.state")}</th><th className={tableHead}><span className="sr-only">{t("common.actions")}</span></th></tr></thead>
                <tbody>
                  {summary.batches.map((b) => (
                    <tr key={b.id} data-batch-source={b.source}>
                      <td className={tableCell}><span className="font-semibold text-malam">{b.source}</span> · {b.version} {b.isSynthetic && <SyntheticBadge t={t} />}</td>
                      <td className={tableCell}>{t.dynamic(`quality.batch_role.${b.role}`)}</td>
                      <td className={`${tableCell} tabular-nums`}>{n(b.rows)}</td>
                      <td className={tableCell}><Badge tone={b.status === "processed" ? "success" : b.status === "rolled_back" ? "neutral" : "warning"}>{t.dynamic(`quality.batch_status.${b.status}`)}</Badge>{b.processedAt && <span className="block text-xs text-abu">{formatDateTime(b.processedAt, t.locale)}</span>}</td>
                      <td className={tableCell}><Link href={`/dashboard/data/batches/${b.id}`} className="font-semibold text-tautan hover:underline">{t("quality.open_report")}</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title={t("issues.queue_title", { count: issues.total })} description={t("issues.queue_text")}>
          <form method="get" action="/dashboard/data" className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5" role="search">
            {filter.stationId && <input type="hidden" name="stationId" value={filter.stationId} />}
            <div><label htmlFor="f-status" className="mb-1.5 block text-sm font-semibold text-malam">{t("accounts.state")}</label>
              <select id="f-status" name="status" className="isian" defaultValue={filter.status}>{["open", "resolved", "dismissed", "all"].map((v) => <option key={v} value={v}>{t.dynamic(`issues.status.${v}`)}</option>)}</select></div>
            <div><label htmlFor="f-kind" className="mb-1.5 block text-sm font-semibold text-malam">{t("issues.kind_label")}</label>
              <select id="f-kind" name="jenis" className="isian" defaultValue={filter.kind ?? ""}><option value="">{t("issues.all_kinds")}</option>{ISSUE_KINDS.map((v) => <option key={v} value={v}>{t.dynamic(`issues.kind.${v}`)}</option>)}</select></div>
            <div><label htmlFor="f-risk" className="mb-1.5 block text-sm font-semibold text-malam">{t("issues.risk_label")}</label>
              <select id="f-risk" name="risiko" className="isian" defaultValue={filter.risk ?? ""}><option value="">{t("issues.all_risks")}</option>{["high", "medium", "low"].map((v) => <option key={v} value={v}>{t.dynamic(`issues.risk.${v}`)}</option>)}</select></div>
            <div><label htmlFor="f-search" className="mb-1.5 block text-sm font-semibold text-malam">{t("issues.search_label")}</label>
              <input id="f-search" name="cari" className="isian" defaultValue={filter.search ?? ""} maxLength={80} /></div>
            <div className="flex items-end gap-2"><button type="submit" className={tombol.gelap}>{t("issues.apply")}</button>
              <Link href="/dashboard/data" className="py-2 text-sm font-semibold text-tautan hover:underline">{t("issues.reset")}</Link></div>
          </form>
          <ul className="mb-4 flex flex-wrap gap-2 text-xs" aria-label={t("issues.by_kind")}>
            {summary.issues.filter((i) => i.open > 0).map((i) => (
              <li key={i.kind}><Link href={`/dashboard/data?jenis=${i.kind}`} className="inline-flex items-center gap-1 rounded-full border border-garis px-2.5 py-1 hover:bg-[#f6f8fb]">{t.dynamic(`issues.kind.${i.kind}`)} <span className="font-semibold tabular-nums">{n(i.open)}</span></Link></li>
            ))}
          </ul>
          {issues.items.length === 0 ? <EmptyState icon="check2-circle" title={t("issues.none")}>{t("issues.none_text")}</EmptyState> : (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse">
                <thead><tr><th className={tableHead}>{t("issues.kind_label")}</th><th className={tableHead}>SPBU</th><th className={tableHead}>{t("issues.blocks_label")}</th><th className={tableHead}>{t("issues.opened")}</th><th className={tableHead}><span className="sr-only">{t("common.actions")}</span></th></tr></thead>
                <tbody>
                  {issues.items.map((i) => (
                    <tr key={i.id} data-issue-kind={i.kind} data-issue-status={i.status}>
                      <td className={tableCell}><span className="font-semibold text-malam">{t.dynamic(`issues.kind.${i.kind}`)}</span> <Badge tone={RISK_TONES[i.risk]}>{t.dynamic(`issues.risk.${i.risk}`)}</Badge>
                        <span className="block text-xs text-abu">{t("issues.subjects", { count: i.subjects })}{typeof i.summary.code === "string" ? ` · ${i.summary.code}` : ""}</span></td>
                      <td className={tableCell}>{i.station ? <>{i.station.number} · {i.station.name}</> : "–"}</td>
                      <td className={tableCell}>{i.blocks.length > 0 ? i.blocks.map((b) => t.dynamic(`issues.block.${b}`)).join(", ") : "–"}</td>
                      <td className={`${tableCell} whitespace-nowrap`}>{formatDate(i.createdAt, t.locale)}{i.source && <span className="block text-xs text-abu">{i.source}</span>}</td>
                      <td className={tableCell}><Link href={`/dashboard/data/issues/${i.id}`} className="font-semibold text-tautan hover:underline">{t.dynamic(i.status === "open" && actor.role === "officer" ? "issues.review" : "issues.view")}</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pager page={issues.page} pageSize={issues.pageSize} total={issues.total} t={t} href={address} />
        </Card>
      </div>
    </>
  );
}
