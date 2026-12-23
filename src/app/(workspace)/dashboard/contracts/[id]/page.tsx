import Link from "next/link";
import {
  activateContractAction, cancelContractAction, decideContractAction, endContractAction, recordOpeningAction, renewContractAction, reviseContractAction, secureContractAction, signContractAction,
  submitContractAction, withdrawDocumentAction,
} from "@/app/actions/transactions";
import { Alert, Badge, Card, Facts, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { NoAccess } from "@/components/workspace/commercial";
import { InlineAction, ReasonAction } from "@/components/workspace/forms";
import { SyntheticBadge } from "@/components/workspace/parts";
import { SpecForm } from "@/components/workspace/SpecForm";
import { ContractStateBadge, ParameterBadge } from "@/components/workspace/transactions";
import { readable } from "@/lib/access";
import { requestContext, requireRole } from "@/lib/auth";
import { cx } from "@/lib/gaya";
import { getT } from "@/lib/i18n";
import { getContract } from "@/modules/pipeline/index";
import { PAGE_ROLES } from "@/modules/platform/index";
import { formatCurrency, formatDate, formatDateTime } from "@/shared/i18n/index";

/**
 * One contract (CTR-01 .. CTR-04). The terms come from the agreed offer version and are not
 * editable here. The page keeps five facts apart: the opportunity was won, the contract was
 * signed, the contract is active, the outlet operates, revenue was realised. Each has its own
 * record and none is implied by another.
 */
export default async function ContractPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireRole([...PAGE_ROLES["/dashboard/contracts"]], "/dashboard/contracts");
  const t = await getT();
  const { id } = await params;
  const c = await readable(async () => getContract(actor, id, await requestContext()));
  if (!c) return <NoAccess t={t} back="/dashboard/contracts" backLabel={t("workspace.nav.contracts")} />;
  const nfr = c.side === "nfr";
  const current = c.documents.find((d) => d.id === c.currentDocumentId) ?? null;
  const signed = c.documents.find((d) => d.kind === "signed") ?? null;
  const at = (d: Date | null) => (d ? formatDateTime(d, t.locale) : null);
  const milestones: { key: string; done: string | null }[] = [
    { key: "opportunity_won", done: at(c.milestones.opportunityWon) },
    { key: "contract_signed", done: c.signedOn ? formatDate(c.signedOn, t.locale) : at(c.milestones.contractSigned) },
    { key: "contract_active", done: at(c.milestones.contractActive) },
    { key: "outlet_operational", done: c.milestones.outletOperational ? formatDate(c.milestones.outletOperational, t.locale) : null },
    { key: "revenue_realized", done: null },
  ];

  return (
    <div data-contract-page={c.number} data-contract-state={c.status} data-allocation={c.allocationState} data-side={c.side}>
      <PageHeader title={c.number} description={t.dynamic(`contracts.detail_text_${c.side}`)}
        actions={<span className="flex flex-wrap items-center gap-2"><ContractStateBadge state={c.status} t={t} />{c.synthetic && <SyntheticBadge t={t} />}<Link href="/dashboard/contracts" className="text-sm font-semibold text-tautan hover:underline">{t("workspace.nav.contracts")}</Link></span>} />
      <div className="grid gap-6">
        {c.allocationState === "missing" && (
          <Alert tone="danger" title={t("contracts.allocation_missing_title")} role="alert">
            <span data-allocation-problem={c.allocationProblem ?? ""}>{t("contracts.allocation_missing_text")}{nfr && c.allocationProblem && <> ({t.dynamic(`contracts.allocation_problem.${c.allocationProblem}`, undefined, c.allocationProblem)})</>}</span>
            {c.can.secure && <span className="mt-2 block"><InlineAction action={secureContractAction} fields={{ contractId: c.id }} variant="utama">{t("contracts.secure")}</InlineAction></span>}
          </Alert>
        )}
        {c.status === "cancelled" && <Alert tone="neutral">{t("contracts.cancelled_text")}</Alert>}
        {c.status === "terminated" && <Alert tone="danger" title={t("contracts.terminated_title", { date: c.endedOn ? formatDate(c.endedOn, t.locale) : "" })}><span data-end-reason>{c.endReason}</span></Alert>}

        <Card title={t("contracts.milestones_title")} description={t("contracts.milestones_text")}>
          <ol className="grid gap-2 text-sm sm:grid-cols-5" data-milestones>
            {milestones.map((m) => (
              <li key={m.key} data-milestone={m.key} data-milestone-done={m.done !== null} className={cx("rounded-md border px-3 py-2", m.done ? "border-hijau/40 bg-hijau/5" : "border-garis bg-[#f9fafc]")}>
                <span className="block font-semibold text-malam">{t.dynamic(`contracts.milestone.${m.key}`)}</span>
                <span className="block text-xs text-abu">{m.done ?? t.dynamic(m.key === "revenue_realized" ? "contracts.milestone_not_recorded" : "contracts.milestone_not_yet")}</span>
              </li>
            ))}
          </ol>
          {c.can.recordOpening && (
            <div className="mt-4 max-w-xl" data-record-opening>
              <SpecForm action={recordOpeningAction} hidden={{ contractId: c.id }} idPrefix="opening" variant="garis" summary={t("contracts.record_opening")} submitLabel={t("contracts.record_opening")} intro={t("contracts.record_opening_intro")}
                fields={[{ name: "openedOn", label: t("contracts.field_opened_on"), kind: "date", required: true, value: c.today }, { name: "note", label: t("pipeline.note"), kind: "textarea", maxLength: 1000 }]} />
            </div>
          )}
        </Card>

        <Card title={t("contracts.terms_title")} description={t("contracts.terms_text")}>
          <Facts items={[
            { label: t("contracts.tenant"), value: <>{c.tenantName}<span className="block text-xs text-abu">{c.brandName}</span></> },
            { label: t("contracts.station"), value: <>SPBU {c.stationNumber} • {c.stationName}</> },
            { label: t("reservation.period"), value: <span data-period={`${c.from}/${c.to}`}>{formatDate(c.from, t.locale)} – {formatDate(c.to, t.locale)}</span> },
            { label: t("offers.cmp_rent"), value: <><span className="tabular-nums" data-annual-rent={c.annualRent}>{formatCurrency(c.annualRent, t.locale)}</span> {t("offers.per_year")}</> },
            { label: t("offers.field_schedule"), value: t.dynamic(`offers.schedule.${c.paymentSchedule}`) },
            { label: t("offers.deposit"), value: c.deposit === null ? t("common.not_provided") : formatCurrency(c.deposit, t.locale) },
            { label: t("contracts.basis"), value: c.basis.kind === "renewal" && c.basis.predecessor
              ? <Link href={`/dashboard/contracts/${c.basis.predecessor.id}`} className="font-semibold text-tautan hover:underline" data-predecessor={c.basis.predecessor.number}>{t("contracts.renewal_of", { number: c.basis.predecessor.number })}</Link>
              : t("contracts.basis_offer", { version: c.basis.versionNo ?? "–" }) },
            { label: t("contracts.allocation_label"), value: <span data-allocation-state={c.allocationState}>{t.dynamic(`contracts.allocation.${c.allocationState}`)}</span> },
            { label: t("contracts.template"), value: <>{c.template.key} • {t("offers.version", { version: c.template.version })} <ParameterBadge label={c.template.label} t={t} /></> },
          ]} />
          <ul className="mt-3 grid gap-1 text-sm" data-contract-units>
            {c.units.map((u) => <li key={u.unitId} data-contract-unit={u.code}>{u.code}{u.label ? ` (${u.label})` : ""}: <span className="tabular-nums">{formatCurrency(u.annualRent, t.locale)}</span> {t("offers.per_year")}</li>)}
          </ul>
          {c.includedServices && <p className="mt-2 text-sm"><span className="font-semibold">{t("offers.field_services")}:</span> {c.includedServices}</p>}
          {c.conditions && <p className="mt-2 text-sm"><span className="font-semibold">{t("offers.field_conditions")}:</span> {c.conditions}</p>}
          <p className="mt-3 text-sm"><Link href={`/dashboard/pipeline/${c.opportunityId}`} className="font-semibold text-tautan hover:underline">{t("contracts.see_opportunity")}</Link>
            {c.renewal && <> • <Link href={`/dashboard/contracts/${c.renewal.id}`} className="font-semibold text-tautan hover:underline" data-renewal={c.renewal.number}>{t("contracts.renewed_by", { number: c.renewal.number })}</Link></>}</p>
        </Card>

        <Card title={t("contracts.documents_title")} description={t.dynamic(nfr ? "contracts.documents_text_nfr" : "contracts.documents_text_party")}>
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse" data-documents>
              <thead><tr><th className={tableHead}>{t("offers.col_version")}</th><th className={tableHead}>{t("contracts.col_kind")}</th><th className={tableHead}>{t("contracts.col_made")}</th><th className={tableHead}>{t("contracts.col_file")}</th></tr></thead>
              <tbody>
                {c.documents.map((d) => (
                  <tr key={d.id} data-document={d.versionNo} data-document-kind={d.kind} data-document-state={d.state} className={cx(d.state !== "current" && d.kind !== "signed" && "text-abu")}>
                    <td className={tableCell}><span className="font-semibold">{t("offers.version", { version: d.versionNo })}</span> <Badge tone={d.state === "current" ? "info" : d.state === "withdrawn" ? "danger" : "neutral"}>{t.dynamic(`contracts.document_state.${d.state}`)}</Badge></td>
                    <td className={tableCell}>{t.dynamic(`contracts.document_kind.${d.kind}`)}<span className="block text-xs text-abu">{t.dynamic(`contracts.document_source.${d.source}`)}</span>{d.note && <span className="block text-xs">{d.note}</span>}</td>
                    <td className={tableCell}>{formatDateTime(d.createdAt, t.locale)}{d.createdByName && <span className="block text-xs text-abu">{d.createdByName}</span>}</td>
                    <td className={tableCell}>
                      {d.fileId ? <a href={`/api/v1/files/${d.fileId}/content`} className="font-semibold text-tautan hover:underline" data-download={d.versionNo}>{t("contracts.download")}</a> : <span className="text-abu italic" data-no-file>{t("contracts.not_available")}</span>}
                      <span className="block font-mono text-[11px] text-abu" title="SHA-256">{d.sha256.slice(0, 16)}…</span>
                      {d.withdrawnReason && <span className="block text-xs" data-withdrawn-reason>{d.withdrawnReason}</span>}
                      {nfr && d.kind === "draft" && (d.state === "superseded" || (d.state === "current" && c.status === "draft")) && (
                        <ReasonAction action={withdrawDocumentAction} fields={{ documentId: d.id }} idPrefix={`doc-withdraw-${d.versionNo}`} summary={t("contracts.withdraw_document")} submitLabel={t("contracts.withdraw_document")} reasonHint={t("contracts.withdraw_document_hint")} />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {(c.can.revise || c.can.submit) && (
            <div className="mt-4 grid max-w-3xl gap-2" data-document-actions>
              {c.can.submit && <InlineAction action={submitContractAction} fields={{ contractId: c.id }} variant="utama">{t("contracts.submit", { version: current?.versionNo ?? "" })}</InlineAction>}
              {c.can.revise && (
                <SpecForm action={reviseContractAction} hidden={{ contractId: c.id }} idPrefix="contract-revise" variant="garis" summary={t("contracts.revise")} submitLabel={t("contracts.revise")} intro={t.dynamic(c.status === "draft" ? "contracts.revise_intro" : "contracts.revise_intro_review")}
                  fields={[
                    { name: "clauses", label: t("contracts.field_clauses"), kind: "textarea", maxLength: 8000, rows: 5, hint: t("contracts.field_clauses_hint") },
                    { name: "document", label: t("contracts.field_document"), kind: "file", accept: "application/pdf", hint: t("contracts.field_document_hint") },
                    { name: "note", label: t("contracts.field_note"), kind: "textarea", maxLength: 1000, hint: t("contracts.field_note_hint") },
                  ]} />
              )}
            </div>
          )}
        </Card>

        <Card title={t("contracts.approvals_title")} description={t("contracts.approvals_text")}>
          {c.missingApprovals.length > 0 && c.status === "in_review" && <p className="text-sm" data-missing-approvals={c.missingApprovals.join(",")}>{t("contracts.missing_approvals")}: <strong>{c.missingApprovals.map((s) => t.dynamic(`contracts.side.${s}`)).join(", ")}</strong></p>}
          {c.approvals.length === 0 ? <p className="mt-1 text-sm text-abu">{t("contracts.no_approval")}</p> : (
            <ul className="mt-2 grid gap-1 text-sm" data-approvals>
              {c.approvals.map((a, i) => (
                <li key={i} data-approval={`${a.side}:${a.decision}`} data-approval-current={a.current} className={cx(!a.current && "text-abu")}>
                  {t.dynamic(`contracts.side.${a.side}`)}: <strong>{t.dynamic(`contracts.decision.${a.decision}`)}</strong> • {t("offers.version", { version: a.documentVersion })}{!a.current && ` (${t("contracts.approval_past")})`}
                  <span className="text-xs text-abu"> • {a.actorName ?? t.dynamic(`role.${a.actorRole}`, undefined, a.actorRole)} • {formatDateTime(a.at, t.locale)}</span>{a.reason && <span className="block text-xs">{a.reason}</span>}
                </li>
              ))}
            </ul>
          )}
          {c.can.decide && current && (
            <div className="mt-4 grid gap-2" data-decide data-decide-version={current.versionNo}>
              <InlineAction action={decideContractAction} fields={{ contractId: c.id, document: current.id, decision: "approve" }} variant="utama">{t("contracts.approve", { version: current.versionNo })}</InlineAction>
              <ReasonAction action={decideContractAction} fields={{ contractId: c.id, document: current.id, decision: "return" }} idPrefix="contract-return" summary={t("contracts.return")} submitLabel={t("contracts.return")} reasonHint={t("contracts.return_hint")} />
            </div>
          )}
        </Card>

        {(c.can.sign || c.can.activate || c.can.end || c.can.renew || c.can.cancel || (nfr && c.status === "signed")) && (
          <Card title={t("contracts.actions_title")}>
            <div className="grid max-w-3xl gap-3" data-contract-actions>
              {c.can.sign && current && (
                <SpecForm action={signContractAction} hidden={{ contractId: c.id, document: current.id }} idPrefix="contract-sign" variant="utama" summary={t("contracts.sign")} submitLabel={t("contracts.sign")} intro={t("contracts.sign_intro", { version: current.versionNo })}
                  fields={[
                    { name: "signedOn", label: t("contracts.field_signed_on"), kind: "date", required: true, value: c.today },
                    { name: "signedCopy", label: t("contracts.field_signed_copy"), kind: "file", accept: "application/pdf", required: true, hint: t("contracts.field_signed_copy_hint") },
                  ]} />
              )}
              {c.can.activate && <span data-activate><InlineAction action={activateContractAction} fields={{ contractId: c.id }} variant="utama">{t("contracts.activate")}</InlineAction></span>}
              {nfr && c.status === "signed" && !c.can.activate && c.allocationState === "secured" && <p className="text-sm text-abu" data-activate-waits>{t.dynamic(c.today < c.from ? "contracts.activate_waits" : "contracts.activate_over", { date: formatDate(c.from, t.locale) })}</p>}
              {nfr && c.status === "signed" && signed === null && <p className="text-sm text-abu">{t("contracts.no_signed_copy")}</p>}
              {c.can.renew && (
                <SpecForm action={renewContractAction} hidden={{ contractId: c.id }} idPrefix="contract-renew" columns={2} variant="garis" summary={t("contracts.renew")} submitLabel={t("contracts.renew")} intro={t("contracts.renew_intro", { date: formatDate(c.to, t.locale) })}
                  fields={[
                    { name: "end", label: t("contracts.field_renew_end"), kind: "date", required: true, hint: t("contracts.field_renew_end_hint") },
                    ...c.units.map((u) => ({ name: `rent.${u.unitId}`, label: t("bidding.field_rent", { unit: u.code }), kind: "number" as const, required: true, value: String(u.annualRent) })),
                    { name: "clauses", label: t("contracts.field_clauses"), kind: "textarea", maxLength: 8000, rows: 4, wide: true },
                  ]} />
              )}
              {c.can.end && (
                <SpecForm action={endContractAction} hidden={{ contractId: c.id }} idPrefix="contract-end" variant="merah" summary={t("contracts.end")} submitLabel={t("contracts.end")} intro={t("contracts.end_intro")}
                  fields={[
                    { name: "endsOn", label: t("contracts.field_ends_on"), kind: "date", required: true, hint: t("contracts.field_ends_on_hint") },
                    { name: "reason", label: t("field.reason"), kind: "textarea", required: true, minLength: 5, maxLength: 500 },
                    { name: "evidence", label: t("contracts.field_evidence"), kind: "file", accept: "application/pdf", hint: t("contracts.field_evidence_hint") },
                  ]} />
              )}
              {c.can.cancel && <ReasonAction action={cancelContractAction} fields={{ contractId: c.id }} idPrefix="contract-cancel" summary={t("contracts.cancel")} submitLabel={t("contracts.cancel")} reasonHint={t("contracts.cancel_hint")} />}
            </div>
          </Card>
        )}

        <Card title={t("contracts.history_title")} description={t("contracts.history_text")}>
          <ul className="grid gap-2 text-sm" data-contract-history>
            {c.history.map((e, i) => (
              <li key={i} data-event={e.kind}>
                <span className="font-semibold">{t.dynamic(`contracts.event.${e.kind}`, undefined, e.kind)}</span>{e.to && e.from !== e.to && <> • <ContractStateBadge state={e.to} t={t} /></>}
                <span className="text-xs text-abu"> • {formatDateTime(e.at, t.locale)} • {e.actorName ?? (e.actorRole ? t.dynamic(`role.${e.actorRole}`, undefined, e.actorRole) : t("contracts.by_system"))}</span>
                {e.reason && <span className="block text-xs">{e.reason}</span>}
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
