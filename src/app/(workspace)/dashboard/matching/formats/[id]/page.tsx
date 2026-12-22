import Link from "next/link";
import { startMatching, startWhatIf } from "@/app/actions/intelligence";
import { Alert, Badge, Card, EmptyState, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { NoAccess } from "@/components/workspace/commercial";
import { InlineAction } from "@/components/workspace/forms";
import { PolicyLabel } from "@/components/workspace/intelligence";
import { type FieldSpec, SpecForm } from "@/components/workspace/SpecForm";
import { readable } from "@/lib/access";
import { requestContext, requireRole } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { getFormatMatching, INDICATORS } from "@/modules/intelligence/index";
import { PAGE_ROLES } from "@/modules/platform/index";
import { formatDateTime, formatNumber } from "@/shared/i18n/index";

/**
 * Matching for one business format (MAT-01 .. MAT-04, MAT-07): the confirmed brief that will be
 * read, the category weights in force, the on-demand run, a what-if run that leaves the brief
 * untouched, and the history of runs.
 */
export default async function FormatMatchingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requireRole([...PAGE_ROLES["/dashboard/matching"]], `/dashboard/matching/formats/${id}`);
  const t = await getT();
  const view = await readable(async () => getFormatMatching(actor, id, await requestContext()));
  if (!view) return <NoAccess t={t} back="/dashboard/matching" backLabel={t("matching.back")} />;
  const tenant = view.side === "tenant";
  const whatIf: FieldSpec[] = [
    ...(tenant ? [{ name: "maxAnnualRent", label: t("matching.whatif_rent"), hint: t("matching.whatif_rent_hint"), placeholder: "70.000.000" } satisfies FieldSpec] : []),
    { name: "minSize", label: t("matching.whatif_size"), hint: t("matching.whatif_size_hint"), kind: "number" },
    { name: "cities", label: t("matching.whatif_cities"), hint: t("matching.whatif_cities_hint"), wide: true },
  ];
  return (
    <div data-format-matching={view.format.id} data-hold={view.hold ?? ""} data-side={view.side}>
      <PageHeader title={<>{view.brand.name} • {view.format.name}</>} description={t("matching.format_intro", { company: view.organization.name, category: t.dynamic(`business_type.${view.brand.category}`, undefined, view.brand.category) })}
        actions={<Link href="/dashboard/matching" className="text-sm font-semibold text-tautan hover:underline">{t("matching.back")}</Link>} />
      <div className="grid gap-6">
        {view.hold && (
          <Alert tone="warning" title={t("matching.hold_title")}>
            {t.dynamic(`matching.hold.${view.hold}`)}{" "}
            <Link href={`/dashboard/brands/formats/${view.format.id}`} className="font-semibold text-tautan hover:underline">{t("matching.open_brief")}</Link>
          </Alert>
        )}

        <Card title={t("matching.basis_title")} description={t("matching.basis_text")}>
          <div className="grid gap-6 lg:grid-cols-2">
            <div data-brief-basis={view.brief?.version ?? ""}>
              <p className="mb-2 text-sm font-semibold text-malam">{view.brief ? t("matching.brief_confirmed", { version: view.brief.version }) : t("matching.brief_none")}</p>
              {view.brief && (view.brief.criteria.length === 0 ? <p className="text-sm text-abu">{t("briefs.no_requirement")}</p> : (
                <ul className="space-y-1 text-sm">
                  {view.brief.criteria.map((c) => (
                    <li key={c.criterion} data-criterion={c.criterion} data-kind={c.kind}>
                      {t.dynamic(`briefs.criterion.${c.criterion}`)} <Badge tone={c.kind === "mandatory" ? "danger" : "info"}>{t.dynamic(`briefs.kind.${c.kind}`)}</Badge>
                      {c.private && <> <Badge tone="neutral" icon="lock">{tenant ? t("briefs.private") : t("matching.private_excluded")}</Badge></>}
                    </li>
                  ))}
                </ul>
              ))}
              <p className="mt-3 text-xs text-abu">{t("matching.explicit_only")}</p>
            </div>
            <div data-weight-set={view.weightSet?.versionNo ?? ""}>
              <p className="mb-2 flex flex-wrap items-center gap-2 text-sm font-semibold text-malam">{t("matching.weights_title", { category: t.dynamic(`business_type.${view.brand.category}`, undefined, view.brand.category) })}
                {view.weightSet && <><span className="font-normal text-abu">v{view.weightSet.versionNo}</span><PolicyLabel label={view.weightSet.label} t={t} /></>}</p>
              {!view.weightSet ? <p className="text-sm text-abu">{t("matching.weights_none")}</p> : (
                <table className="w-full max-w-sm border-collapse">
                  <thead><tr><th className={tableHead}>{t("matching.indicator")}</th><th className={tableHead}>{t("matching.weight")}</th></tr></thead>
                  <tbody>{INDICATORS.map((k) => <tr key={k} data-weight={k}><td className={tableCell}>{t.dynamic(`matching.indicator.${k}`)}</td><td className={tableCell}>{formatNumber(view.weightSet!.weights[k], t.locale, 2)}%</td></tr>)}</tbody>
                </table>
              )}
              <p className="mt-3 text-xs text-abu">{t("matching.weights_note")}</p>
            </div>
          </div>
        </Card>

        {view.brief && (
          <Card title={t("matching.run_title")} description={t("matching.run_text")}>
            <div className="flex flex-wrap items-center gap-3" data-run-official>
              <InlineAction action={startMatching} fields={{ briefId: view.brief.id }} variant="utama" pendingLabel={t("matching.running")}>{t("matching.run_now")}</InlineAction>
              <span className="text-sm text-abu">{t("matching.run_note")}</span>
            </div>
            <div className="mt-4 max-w-2xl" data-run-whatif>
              <SpecForm action={startWhatIf} fields={whatIf} hidden={{ briefId: view.brief.id }} submitLabel={t("matching.whatif_run")} idPrefix="whatif" summary={t("matching.whatif_title")} columns={2} intro={t("matching.whatif_text")} variant="garis" />
            </div>
          </Card>
        )}

        <Card title={t("matching.history_title", { count: view.runs.length })} description={t.dynamic(tenant ? "matching.history_text_tenant" : "matching.history_text_nfr")}>
          {view.runs.length === 0 ? <EmptyState icon="clock-history" title={t("matching.history_empty")} /> : (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse" data-run-history>
                <thead><tr><th className={tableHead}>{t("matching.col_when")}</th><th className={tableHead}>{t("matching.col_mode")}</th><th className={tableHead}>{t("matching.col_brief")}</th><th className={tableHead}>{t("matching.col_result")}</th><th className={tableHead}>{t("matching.col_state")}</th><th className={tableHead}></th></tr></thead>
                <tbody>
                  {view.runs.map((r) => (
                    <tr key={r.id} data-run={r.id} data-mode={r.mode} data-trigger={r.trigger} data-stale={r.stale ?? ""}>
                      <td className={tableCell}>{formatDateTime(r.createdAt, t.locale)}<span className="block text-xs text-abu">{r.requestedBy ?? t("matching.by_system")}</span></td>
                      <td className={tableCell}><Badge tone={r.mode === "what_if" ? "warning" : "info"}>{t.dynamic(`matching.mode.${r.mode}`)}</Badge> <span className="text-xs text-abu">{t.dynamic(`matching.trigger.${r.trigger}`)}</span></td>
                      <td className={tableCell}>v{r.brief.version}</td>
                      <td className={tableCell}>{t("matching.run_counts", { eligible: Number(r.summary.eligible ?? 0), conditional: Number(r.summary.conditionallyEligible ?? 0) })}</td>
                      <td className={tableCell}>{r.stale ? <Badge tone="warning">{t.dynamic(`matching.stale.${r.stale}`)}</Badge> : <Badge tone="success">{t("matching.current")}</Badge>}</td>
                      <td className={tableCell}><Link href={`/dashboard/matching/runs/${r.id}`} className="font-semibold text-tautan hover:underline">{t("matching.open_result")}</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
