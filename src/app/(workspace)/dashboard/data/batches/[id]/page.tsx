import Link from "next/link";
import { Badge, Card, EmptyState, Facts, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { NoAccess, Pager } from "@/components/workspace/commercial";
import { readable } from "@/lib/access";
import { requestContext, requireRole } from "@/lib/auth";
import { satu } from "@/lib/format";
import { cx } from "@/lib/gaya";
import { getT } from "@/lib/i18n";
import { getBatch, traceBatchRows } from "@/modules/governance/index";
import { PAGE_ROLES } from "@/modules/platform/index";
import { formatDateTime, formatNumber } from "@/shared/i18n/index";

type Counts = Record<string, number>;
const OUTCOMES = ["linked", "duplicate", "quarantined", "matched", "unmatched"] as const;

/**
 * Migration report of one source batch: what came in, what every row ended as, and the totals of
 * the source next to the totals now in the database. Any row can be traced to its raw content.
 */
export default async function BatchPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const actor = await requireRole([...PAGE_ROLES["/dashboard/data"]], `/dashboard/data/batches/${id}`);
  const t = await getT();
  const ctx = await requestContext();
  const batch = await readable(() => getBatch(actor, id, ctx));
  if (!batch) return <NoAccess t={t} back="/dashboard/data" backLabel={t("issues.back")} />;
  const query = await searchParams;
  const outcome = (OUTCOMES as readonly string[]).includes(satu(query.hasil)) ? satu(query.hasil) : "quarantined";
  const page = Math.max(1, Number(satu(query.hal)) || 1);
  const trace = (await readable(() => traceBatchRows(actor, id, { outcome: outcome as "linked", page }, ctx))) ?? { items: [], total: 0, page: 1, pageSize: 25 };
  const report = batch.report ?? {};
  const rows = (report.rows ?? {}) as Record<string, Counts> | Counts;
  const perType = Object.values(rows).every((v) => typeof v === "object") ? (rows as Record<string, Counts>) : { partner: rows as Counts };
  const aggregates = report.aggregates as { source: Record<string, unknown>; canonical: Record<string, unknown>; equal: Record<string, boolean> } | undefined;
  const canonical = report.canonical as { before: Counts; after: Counts } | undefined;
  const reconciliation = report.reconciliation as { against: string; station: Counts; unit: Counts; codeDiffers: number } | undefined;
  const notes = (report.standardisation ?? {}) as Counts;
  const files = (batch.manifest.files ?? []) as { name: string; sha256: string; rows: number; bytes: number }[];
  const n = (v: unknown) => (typeof v === "number" ? formatNumber(v, t.locale) : String(v ?? "–"));

  return (
    <>
      <PageHeader title={<>{batch.source} · {batch.version}</>} description={t("quality.report_intro")}
        actions={<Link href="/dashboard/data" className="text-sm font-semibold text-tautan hover:underline">{t("issues.back")}</Link>} />
      <div className="grid gap-6">
        <Card title={t("quality.manifest_title")}>
          <Facts items={[
            { label: t("quality.role"), value: t.dynamic(`quality.batch_role.${batch.role}`) },
            { label: t("accounts.state"), value: <Badge tone={batch.status === "processed" ? "success" : "neutral"}>{t.dynamic(`quality.batch_status.${batch.status}`)}</Badge> },
            { label: t("quality.processed_at"), value: batch.processedAt ? formatDateTime(batch.processedAt, t.locale) : "–" },
            ...(typeof batch.manifest.lineage === "string" ? [{ label: t("quality.lineage"), value: batch.manifest.lineage }] : []),
            ...(typeof batch.manifest.usage === "string" ? [{ label: t("quality.usage"), value: batch.manifest.usage }] : []),
            ...(batch.rollbackReason ? [{ label: t("quality.rollback_reason"), value: batch.rollbackReason }] : []),
            { label: t("quality.files"), value: <ul className="space-y-1 text-sm">{files.map((f) => <li key={f.name}><span className="font-semibold">{f.name}</span> · {t("quality.file_rows", { rows: n(f.rows) })} · <span className="font-mono text-xs break-all text-abu">sha256 {f.sha256.slice(0, 16)}…</span></li>)}</ul> },
          ]} />
        </Card>

        <Card title={t("quality.outcomes_title")} description={t("quality.outcomes_text")}>
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse" data-outcome-table>
              <thead><tr><th className={tableHead}>{t("quality.object")}</th><th className={tableHead}>{t("quality.rows")}</th>{OUTCOMES.map((o) => <th key={o} className={tableHead}>{t.dynamic(`quality.outcome.${o}`)}</th>)}</tr></thead>
              <tbody>
                {Object.entries(perType).map(([type, c]) => (
                  <tr key={type} data-object-type={type}>
                    <td className={tableCell}>{t.dynamic(`quality.object_type.${type}`, undefined, type)}</td>
                    <td className={`${tableCell} font-semibold tabular-nums`}>{n(c.total)}</td>
                    {(["linked", "duplicate", "quarantined", "matched", "unmatched"] as const).map((o) => <td key={o} className={`${tableCell} tabular-nums`}>{n(c[o] ?? (o === "linked" ? c.created : undefined) ?? 0)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {Object.keys(notes).length > 0 && (
            <>
              <h3 className="mt-5 mb-2 text-sm font-semibold text-malam">{t("quality.standardisation_title")}</h3>
              <ul className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">{Object.entries(notes).map(([k, v]) => <li key={k} className="flex justify-between gap-3 border-b border-garis/60 py-1"><span>{t.dynamic(`quality.note.${k}`, undefined, k)}</span><span className="font-semibold tabular-nums">{n(v)}</span></li>)}</ul>
              <p className="mt-2 text-xs text-abu">{t("quality.standardisation_text")}</p>
            </>
          )}
        </Card>

        {(aggregates || canonical) && (
          <Card title={t("quality.compare_title")} description={t("quality.compare_text")}>
            {aggregates && (
              <div className="relative overflow-x-auto">
                <table className="w-full min-w-[520px] border-collapse" data-aggregate-table>
                  <thead><tr><th className={tableHead}>{t("quality.measure")}</th><th className={tableHead}>{t("quality.in_source")}</th><th className={tableHead}>{t("quality.in_database")}</th><th className={tableHead}>{t("quality.same")}</th></tr></thead>
                  <tbody>
                    {Object.keys(aggregates.equal).map((k) => (
                      <tr key={k} data-aggregate={k} data-equal={aggregates.equal[k]}>
                        <td className={tableCell}>{t.dynamic(`quality.aggregate.${k}`, undefined, k)}</td>
                        <td className={`${tableCell} tabular-nums`}>{n(typeof aggregates.source[k] === "string" ? Number(aggregates.source[k]) : aggregates.source[k])}</td>
                        <td className={`${tableCell} tabular-nums`}>{n(typeof aggregates.canonical[k] === "string" ? Number(aggregates.canonical[k]) : aggregates.canonical[k])}</td>
                        <td className={tableCell}><Badge tone={aggregates.equal[k] ? "success" : "danger"}>{t(aggregates.equal[k] ? "common.yes" : "common.no")}</Badge></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {canonical && (
              <ul className="mt-4 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                {Object.keys(canonical.after).map((k) => <li key={k} className="flex justify-between gap-3 border-b border-garis/60 py-1"><span>{t.dynamic(`quality.canonical.${k}`, undefined, k)}</span><span className="tabular-nums">{n(canonical.before[k])} → <span className="font-semibold">{n(canonical.after[k])}</span></span></li>)}
              </ul>
            )}
          </Card>
        )}

        {reconciliation && (
          <Card title={t("quality.reconciliation_title")} description={t("quality.reconciliation_text", { against: reconciliation.against })}>
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse" data-reconciliation-table>
                <thead><tr><th className={tableHead}>{t("quality.object")}</th>{["referenceRows", "referenceUnique", "canonical", "matched", "referenceOnly", "sourceOnly"].map((k) => <th key={k} className={tableHead}>{t.dynamic(`quality.recon.${k}`)}</th>)}</tr></thead>
                <tbody>
                  {(["station", "unit"] as const).map((type) => (
                    <tr key={type}><td className={tableCell}>{t.dynamic(`quality.object_type.${type}`)}</td>{["referenceRows", "referenceUnique", "canonical", "matched", "referenceOnly", "sourceOnly"].map((k) => <td key={k} className={`${tableCell} tabular-nums`}>{n(reconciliation[type][k])}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-sm text-abu">{t("quality.code_differs", { count: n(reconciliation.codeDiffers) })}</p>
          </Card>
        )}

        <Card title={t("quality.trace_title")} description={t("quality.trace_text")}>
          <ul className="mb-4 flex flex-wrap gap-2 text-sm">
            {OUTCOMES.map((o) => <li key={o}><Link href={`/dashboard/data/batches/${batch.id}?hasil=${o}`} aria-current={o === outcome ? "true" : undefined} className={cx("rounded-full border px-3 py-1", o === outcome ? "border-biru bg-biru text-white" : "border-garis hover:bg-[#f6f8fb]")}>{t.dynamic(`quality.outcome.${o}`)}</Link></li>)}
          </ul>
          {trace.items.length === 0 ? <EmptyState icon="inbox" title={t("quality.no_rows", { outcome: t.dynamic(`quality.outcome.${outcome}`) })} /> : (
            <ul className="space-y-2" data-trace-outcome={outcome}>
              {trace.items.map((r) => (
                <li key={r.id} className="rounded-md border border-garis p-3 text-sm">
                  <p><span className="font-semibold text-malam">{t.dynamic(`quality.object_type.${r.objectType}`, undefined, r.objectType)} · {t("quality.row_no", { no: r.rowNo })}</span>{r.externalKey && <span className="font-mono text-xs text-abu"> · {r.externalKey}</span>}</p>
                  <p className="text-abu">
                    {t.dynamic(`quality.outcome.${r.outcome}`)}{r.reason ? `: ${t.dynamic(`quality.reason.${r.reason}`, undefined, r.reason)}` : ""}
                    {r.notes.length > 0 && ` · ${r.notes.map((x) => t.dynamic(`quality.note.${x}`, undefined, x)).join(", ")}`}
                    {r.linkedTo?.objectType === "unit" && <> · <Link href={`/dashboard/units/${r.linkedTo.objectId}`} className="font-semibold text-tautan hover:underline">{t("quality.open_record")}</Link></>}
                    {r.linkedTo?.objectType === "station" && <> · <Link href={`/dashboard/stations/${r.linkedTo.objectId}`} className="font-semibold text-tautan hover:underline">{t("quality.open_record")}</Link></>}
                    {r.linkedTo?.objectType === "partner" && <> · <Link href={`/dashboard/partners/${r.linkedTo.objectId}`} className="font-semibold text-tautan hover:underline">{t("quality.open_record")}</Link></>}
                  </p>
                  <details className="mt-1"><summary className="cursor-pointer text-xs font-semibold text-tautan hover:underline">{t("quality.raw_content")}</summary><pre className="mt-1 overflow-x-auto rounded bg-[#f6f8fb] p-2 text-xs whitespace-pre-wrap break-words">{JSON.stringify(r.raw, null, 1)}</pre></details>
                </li>
              ))}
            </ul>
          )}
          <Pager page={trace.page} pageSize={trace.pageSize} total={trace.total} t={t} href={(p) => `/dashboard/data/batches/${batch.id}?hasil=${outcome}&hal=${p}`} />
        </Card>
      </div>
    </>
  );
}
