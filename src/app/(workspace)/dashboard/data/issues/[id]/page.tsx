import Link from "next/link";
import { decideIssue } from "@/app/actions/commercial";
import { Alert, Badge, Card, Facts, PageHeader } from "@/components/ui/basics";
import { NoAccess, plainValue } from "@/components/workspace/commercial";
import { SpecForm } from "@/components/workspace/SpecForm";
import { readable } from "@/lib/access";
import { requestContext, requireRole } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { ALLOWED_RESOLUTIONS, getIssue } from "@/modules/governance/index";
import { PAGE_ROLES } from "@/modules/platform/index";
import { formatDateTime } from "@/shared/i18n/index";

/**
 * One reconciliation task: what was found, which records it concerns, the raw rows they came
 * from, and the decision. Only an Officer decides, always with a reason. Nothing is deleted:
 * a record found to be a duplicate is retired and stays traceable.
 */
export default async function IssuePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requireRole([...PAGE_ROLES["/dashboard/data"]], `/dashboard/data/issues/${id}`);
  const t = await getT();
  const issue = await readable(async () => getIssue(actor, id, await requestContext()));
  if (!issue) return <NoAccess t={t} back="/dashboard/data" backLabel={t("issues.back")} />;
  const units = issue.subjectList.filter((x) => x.objectType === "unit");
  const resolutions = ALLOWED_RESOLUTIONS[issue.kind];

  return (
    <>
      <PageHeader title={t.dynamic(`issues.kind.${issue.kind}`)} description={t.dynamic(`issues.explain.${issue.kind}`)}
        actions={<Link href="/dashboard/data" className="text-sm font-semibold text-tautan hover:underline">{t("issues.back")}</Link>} />
      <div className="grid gap-6">
        <Card title={t("issues.facts_title")}>
          <Facts items={[
            { label: t("accounts.state"), value: <Badge tone={issue.status === "open" ? "warning" : "success"}>{t.dynamic(`issues.status.${issue.status}`)}</Badge> },
            { label: t("issues.risk_label"), value: t.dynamic(`issues.risk.${issue.risk}`) },
            { label: "SPBU", value: issue.station ? <Link href={`/dashboard/stations/${issue.station.id}`} className="font-semibold text-tautan hover:underline">{issue.station.number} · {issue.station.name}</Link> : "–" },
            { label: t("issues.blocks_label"), value: issue.blocks.length > 0 ? issue.blocks.map((b) => t.dynamic(`issues.block.${b}`)).join(", ") : t("issues.blocks_nothing") },
            { label: t("issues.found"), value: plainValue(issue.summary, t) },
            { label: t("issues.opened"), value: <>{formatDateTime(issue.createdAt, t.locale)}{issue.source ? ` · ${issue.source}` : ""}</> },
            ...(issue.status !== "open" ? [
              { label: t("issues.decision"), value: <>{t.dynamic(`issues.resolution.${issue.resolution ?? ""}`)} · {issue.resolvedBy ?? "–"} · {formatDateTime(issue.resolvedAt, t.locale)}</> },
              { label: t("field.reason"), value: issue.resolutionReason ?? "–" },
            ] : []),
          ]} />
        </Card>

        <Card title={t("issues.subjects_title", { count: issue.subjectList.length })} description={t("issues.subjects_text")}>
          <ul className="space-y-4">
            {issue.subjectList.map((x) => (
              <li key={x.objectId} className="rounded-md border border-garis p-3" data-subject={x.objectType}>
                <p className="font-semibold text-malam">
                  {x.objectType === "unit" ? <Link href={`/dashboard/units/${x.objectId}`} className="text-tautan hover:underline">{x.label}</Link> : x.label}
                  {x.detail.lifecycle === "retired" && <> <Badge tone="neutral">{t("units.retired")}</Badge></>}
                </p>
                <p className="mt-1 text-sm text-abu">{plainValue(Object.fromEntries(Object.entries(x.detail).filter(([k]) => !["id", "label"].includes(k))), t)}</p>
                {x.sources.length > 0 && (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-sm font-semibold text-tautan hover:underline">{t("issues.raw_rows", { count: x.sources.length })}</summary>
                    <ul className="mt-2 space-y-2">
                      {x.sources.map((r, i) => (
                        <li key={i} className="rounded bg-[#f6f8fb] p-2 text-xs">
                          <p className="font-semibold">{r.source} {r.version} · {t("quality.row_no", { no: r.rowNo })} · {t.dynamic(`quality.outcome.${r.outcome}`)}</p>
                          <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-words">{JSON.stringify(r.raw, null, 1)}</pre>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </li>
            ))}
          </ul>
        </Card>

        {issue.status === "open" && (
          <Card title={t("issues.decide_title")} description={t("issues.decide_text")}>
            {actor.role !== "officer" ? <Alert tone="info">{t("issues.officer_only")}</Alert> : (
              <SpecForm action={decideIssue} idPrefix="resolve" submitLabel={t("issues.decide_submit")} hidden={{ issueId: issue.id, version: issue.version }} fields={[
                { name: "resolution", label: t("issues.decision"), kind: "select", required: true, placeholder: t("common.choose"), options: resolutions.map((r) => ({ value: r, label: `${t.dynamic(`issues.resolution.${r}`)}: ${t.dynamic(`issues.resolution_help.${r}`)}` })) },
                ...(resolutions.includes("retired") && units.length > 0 ? [{ name: "retireUnitIds", label: t("issues.retire_units"), kind: "checks" as const, hint: t("issues.retire_hint"), options: units.filter((x) => x.detail.lifecycle !== "retired").map((x) => ({ value: x.objectId, label: `${x.label}${x.detail.size_m2 ? ` · ${String(x.detail.size_m2)} m²` : ""}${x.sources[0] ? ` · ${t("quality.row_no", { no: x.sources[0].rowNo })}` : ""}` })) }] : []),
                { name: "reason", label: t("field.reason"), hint: t("field.reason_hint"), kind: "textarea", required: true, minLength: 5, maxLength: 500 },
              ]} />
            )}
          </Card>
        )}
      </div>
    </>
  );
}
