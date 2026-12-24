import Link from "next/link";
import { confirmBriefDraft, recordBriefOnBehalf, saveBrief, withdrawBrief } from "@/app/actions/commercial";
import { Alert, Badge, Card, EmptyState, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { BriefForm, type CriterionField } from "@/components/workspace/BriefForm";
import { NoAccess } from "@/components/workspace/commercial";
import { InlineAction, ReasonAction } from "@/components/workspace/forms";
import { SpecForm } from "@/components/workspace/SpecForm";
import { readable } from "@/lib/access";
import { requestContext, requireRole } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { type BriefView, CRITERIA, CRITERION_KEYS, getFormatBriefs, type RequirementView } from "@/modules/partner/index";
import { formatDate, formatDateTime, formatNumber } from "@/shared/i18n/index";
import type { Translate } from "@/shared/i18n/translate";

const UNITS: Record<string, string> = { size_m2: "m²", height_m: "m", electricity_w: "W", annual_rent: "Rp" };

/** A requirement in words. A private value the reader may not see is said to exist, never shown. */
function requirementText(r: RequirementView, t: Translate): string {
  if (r.value === null) return t("briefs.private_hidden");
  const unit = UNITS[r.criterion] ?? "";
  const n = (x: unknown) => (typeof x === "number" ? `${unit === "Rp" ? "Rp " : ""}${formatNumber(x, t.locale)}${unit && unit !== "Rp" ? ` ${unit}` : ""}` : String(x));
  const word = (x: string) => t.dynamic(`briefs.choice.${r.criterion}.${x}`, undefined, x);
  switch (r.operator) {
    case "min": return t("briefs.op_min", { value: n(r.value.value) });
    case "max": return t("briefs.op_max", { value: n(r.value.value) });
    case "between": return t("briefs.op_between", { min: n(r.value.min), max: n(r.value.max) });
    case "equals": return word(String(r.value.value));
    default: return (r.value.values ?? []).map((x) => (r.criterion === "city" ? x : word(x))).join(", ");
  }
}

function BriefTable({ brief, t }: { brief: BriefView; t: Translate }) {
  return (
    <>
      {brief.requirements.length === 0 ? <p className="text-sm text-abu">{t("briefs.no_requirement")}</p> : (
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[480px] border-collapse" data-brief-version={brief.versionNo} data-brief-status={brief.status}>
            <thead><tr><th className={tableHead}>{t("briefs.criterion")}</th><th className={tableHead}>{t("briefs.requirement")}</th><th className={tableHead}>{t("briefs.kind")}</th></tr></thead>
            <tbody>
              {brief.requirements.map((r) => (
                <tr key={r.criterion} data-criterion={r.criterion} data-private={r.isPrivate}>
                  <td className={tableCell}>{t.dynamic(`briefs.criterion.${r.criterion}`)}{r.isPrivate && <> <Badge tone="neutral" icon="lock">{t("briefs.private")}</Badge></>}</td>
                  <td className={tableCell}>{requirementText(r, t)}</td>
                  <td className={tableCell}><Badge tone={r.kind === "mandatory" ? "danger" : "info"}>{t.dynamic(`briefs.kind.${r.kind}`)}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {brief.scopeNote && <p className="mt-3 text-sm"><span className="font-semibold">{t("briefs.scope_note")}:</span> {brief.scopeNote}</p>}
      {brief.completeness.missing.length > 0 && (
        <p className="mt-3 text-sm text-abu" data-brief-missing={brief.completeness.missing.join(",")}>{t("briefs.not_stated", { list: brief.completeness.missing.map((c) => t.dynamic(`briefs.criterion.${c}`)).join(", ") })}</p>
      )}
    </>
  );
}

/**
 * The requirement brief of one business format. A brief states what the tenant asks for, in the
 * tenant's own words: only a version the tenant's PIC confirmed counts. An Officer may write a
 * draft from what the tenant conveyed; it changes nothing until the tenant confirms it. Past
 * contracts are never turned into preferences here.
 */
export default async function FormatBriefPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requireRole(["tenant", "officer", "manager"], `/dashboard/brands/formats/${id}`);
  const t = await getT();
  const view = await readable(async () => getFormatBriefs(actor, id, await requestContext()));
  const back = actor.role === "tenant" ? "/dashboard/brands" : view ? `/dashboard/partners/${view.organization.id}` : "/dashboard/partners";
  if (!view) return <NoAccess t={t} back={back} backLabel={t("briefs.back")} />;
  const { confirmed, draft } = view;
  const base = draft ?? confirmed;
  const of = (c: string) => base?.requirements.find((r) => r.criterion === c);
  const text = (x: unknown) => (x === undefined || x === null ? "" : String(x));

  const criteria: CriterionField[] = CRITERION_KEYS.filter((c) => !(CRITERIA[c] as { private?: boolean }).private || view.can.enterPrivate).map((c) => {
    const spec = CRITERIA[c] as { type: string; operators: readonly string[]; choices?: readonly string[]; neverMandatory?: boolean; private?: boolean };
    const r = of(c);
    const value = r?.value ?? {};
    const input = spec.type === "number" ? (spec.operators.includes("between") ? "range" : "single") : spec.type === "choice" ? "choice" : "list";
    return {
      key: c, label: t.dynamic(`briefs.criterion.${c}`), hint: t.dynamic(`briefs.hint.${c}`, undefined, ""), input, unit: UNITS[c], isPrivate: spec.private === true,
      options: spec.choices?.map((x) => ({ value: x, label: t.dynamic(`briefs.choice.${c}.${x}`) })),
      kinds: (["mandatory", "preference"] as const).filter((k) => !(spec.neverMandatory && k === "mandatory")).map((k) => ({ value: k, label: t.dynamic(`briefs.kind.${k}`) })),
      values: {
        kind: r?.kind === "mandatory" && !spec.neverMandatory ? "mandatory" : "preference",
        value: input === "list" ? (value.values ?? []).join(", ") : input === "choice" ? text(value.value ?? value.values?.[0]) : text(value.value),
        min: r?.operator === "between" ? text(value.min) : r?.operator === "min" ? text(value.value) : "",
        max: r?.operator === "between" ? text(value.max) : r?.operator === "max" ? text(value.value) : "",
      },
    };
  });

  return (
    <>
      <PageHeader title={<>{view.brand.name} · {view.format.name}</>} description={t("briefs.intro", { company: view.organization.name })}
        actions={<Link href={back} className="text-sm font-semibold text-tautan hover:underline">{t("briefs.back")}</Link>} />
      <div className="grid gap-6">
        <Card title={t("briefs.confirmed_title")} description={t("briefs.confirmed_text")}>
          {!confirmed ? <EmptyState icon="file-earmark-text" title={t("briefs.none_confirmed")}>{t("briefs.none_confirmed_text")}</EmptyState> : (
            <div data-confirmed-brief>
              {confirmed.basis === "recorded_by_nfr" && confirmed.recorded ? (
                <div className="mb-3" data-brief-basis="recorded_by_nfr">
                  <p className="text-sm text-abu">{confirmed.title} · {t("briefs.recorded_line", { version: confirmed.versionNo, date: formatDate(confirmed.recorded.at, t.locale), officer: confirmed.recorded.by ?? "–", name: confirmed.conveyedBy ?? "–", conveyed: confirmed.conveyedOn ? formatDate(confirmed.conveyedOn, t.locale) : "–" })}</p>
                  <div className="mt-2"><Alert tone="warning" title={<Badge tone="warning">{t("briefs.recorded_badge")}</Badge>}>{t("briefs.recorded_text")}<span className="mt-1 block"><span className="font-semibold">{t("briefs.record_evidence")}:</span> {confirmed.recorded.evidence}</span></Alert></div>
                </div>
              ) : (
                <p className="mb-3 text-sm text-abu" data-brief-basis="tenant">{confirmed.title} · {t("briefs.confirmed_line", { version: confirmed.versionNo, date: formatDate(confirmed.confirmedAt, t.locale) })} · {confirmed.confirmedBy ?? "–"}
                  {confirmed.recorded && <span className="block">{t("briefs.recorded_earlier", { date: formatDate(confirmed.recorded.at, t.locale) })}</span>}</p>
              )}
              <BriefTable brief={confirmed} t={t} />
              {view.can.confirmRecorded && (
                <div className="mt-4 flex flex-wrap items-center gap-3" data-confirm-recorded>
                  <InlineAction action={confirmBriefDraft} fields={{ briefId: confirmed.id, version: confirmed.version }} variant="utama" pendingLabel={t("common.saving")}>{t("briefs.confirm_recorded")}</InlineAction>
                  <span className="text-sm text-abu">{t("briefs.confirm_recorded_text")}</span>
                </div>
              )}
              {view.can.confirm && (
                <div className="mt-4 max-w-md"><ReasonAction action={withdrawBrief} fields={{ briefId: confirmed.id }} idPrefix="brief-revoke" summary={t("briefs.revoke")} submitLabel={t("briefs.revoke")}>{t("briefs.revoke_text")}</ReasonAction></div>
              )}
            </div>
          )}
        </Card>

        {draft && (
          <Card title={t("briefs.draft_title", { version: draft.versionNo })} description={t.dynamic(`briefs.draft_text.${draft.authoredRole === "officer" ? "officer" : "tenant"}`)}>
            <div data-draft-brief>
              <p className="mb-3 text-sm text-abu">{draft.title} · {t("briefs.updated", { date: formatDateTime(draft.updatedAt, t.locale) })} · {draft.authoredBy ?? "–"}
                {draft.conveyedBy && <> · {t("briefs.conveyed_line", { name: draft.conveyedBy, date: draft.conveyedOn ? formatDate(draft.conveyedOn, t.locale) : "–" })}</>}</p>
              <BriefTable brief={draft} t={t} />
              {view.can.confirm ? (
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <InlineAction action={confirmBriefDraft} fields={{ briefId: draft.id, version: draft.version }} variant="utama" pendingLabel={t("common.saving")}>{t("briefs.confirm")}</InlineAction>
                  <span className="text-sm text-abu">{t("briefs.confirm_text")}</span>
                </div>
              ) : view.can.record ? (
                <div className="mt-4 max-w-2xl" data-record-brief>
                  <Alert tone="info" title={t("briefs.record_title")}>{t("briefs.record_text")}</Alert>
                  <SpecForm action={recordBriefOnBehalf} hidden={{ briefId: draft.id, version: draft.version }} idPrefix="brief-record" summary={t("briefs.record_submit")} submitLabel={t("briefs.record_submit")} variant="garis"
                    fields={[
                      { name: "conveyedBy", label: t("briefs.conveyed_by"), required: true, minLength: 2, maxLength: 120, value: draft.conveyedBy ?? "", hint: t("briefs.record_conveyed_hint") },
                      { name: "conveyedOn", label: t("briefs.conveyed_on"), kind: "date", required: true, value: draft.conveyedOn ?? "" },
                      { name: "evidence", label: t("briefs.record_evidence"), kind: "textarea", required: true, minLength: 10, maxLength: 1000, hint: t("briefs.record_evidence_hint") },
                    ]} />
                </div>
              ) : <div className="mt-4"><Alert tone="info">{t("briefs.waiting_tenant")}</Alert></div>}
            </div>
          </Card>
        )}

        {view.can.draft && view.format.status === "active" && (
          <Card title={t.dynamic(draft ? "briefs.edit_draft" : "briefs.new_draft")} description={t.dynamic(actor.role === "officer" ? "briefs.form_text_officer" : "briefs.form_text_tenant")}>
            <BriefForm action={saveBrief} formatId={view.format.id} title={base?.title ?? `${view.brand.name} ${view.format.name}`} scopeNote={base?.scopeNote ?? ""}
              conveyed={actor.role === "officer" ? { by: draft?.conveyedBy ?? "", on: draft?.conveyedOn ?? "" } : undefined} criteria={criteria}
              labels={{
                title: t("briefs.title_field"), titleHint: t("briefs.title_hint"), scopeNote: t("briefs.scope_note"), scopeHint: t("briefs.scope_hint"),
                conveyedBy: t("briefs.conveyed_by"), conveyedOn: t("briefs.conveyed_on"), conveyedHint: t("briefs.conveyed_hint"), lowest: t("briefs.lowest"), highest: t("briefs.highest"),
                kind: t("briefs.kind"), notStated: t("briefs.not_stated_option"), privateNote: t("briefs.private_note"), submit: t("briefs.save_draft"),
                criteriaTitle: t("briefs.criteria_title"), criteriaText: t("briefs.criteria_text"),
              }} />
          </Card>
        )}

        {view.history.length > 0 && (
          <Card title={t("briefs.history_title")} description={t("briefs.history_text")}>
            <ul className="divide-y divide-garis/70">
              {view.history.map((b) => (
                <li key={b.id} className="py-3" data-history-version={b.versionNo} data-history-status={b.status}>
                  <p className="font-semibold text-malam">{t("briefs.version", { version: b.versionNo })} · {b.title} <Badge tone="neutral">{t.dynamic(`briefs.status.${b.status}`)}</Badge></p>
                  <p className="text-sm text-abu">{b.confirmedAt ? t("briefs.confirmed_on", { date: formatDate(b.confirmedAt, t.locale) }) : ""}{b.revokedAt ? ` · ${t("briefs.revoked_on", { date: formatDate(b.revokedAt, t.locale) })} · ${t("field.reason")}: ${b.revokeReason ?? "–"}` : ""}</p>
                  <details className="mt-1"><summary className="cursor-pointer text-sm font-semibold text-tautan hover:underline">{t("briefs.show_content")}</summary><div className="mt-2"><BriefTable brief={b} t={t} /></div></details>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </>
  );
}
