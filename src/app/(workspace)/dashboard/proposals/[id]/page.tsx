import Link from "next/link";
import { addProposalOpp, answerProposal, recordAnswer, refreshProposalAction, removeProposalLocation, reviseProposalAction, saveProposal, sendProposalAction, withdrawProposalAction } from "@/app/actions/proposals";
import { Alert, Badge, Card, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { NoAccess } from "@/components/workspace/commercial";
import { InlineAction, ReasonAction } from "@/components/workspace/forms";
import { DealerStateBadge, ProposalDocument, ProposalStateBadge, ResponseBadge } from "@/components/workspace/pipeline";
import { SyntheticBadge } from "@/components/workspace/parts";
import { SpecForm } from "@/components/workspace/SpecForm";
import { readable } from "@/lib/access";
import { requestContext, requireRole } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { getProposal, isOpen, listOpportunities, RECIPIENT_LAYERS, RESPONSE_CHANNELS } from "@/modules/pipeline/index";
import { PAGE_ROLES } from "@/modules/platform/index";
import { formatDate, formatDateTime } from "@/shared/i18n/index";

/**
 * One version of a proposal. NFR edits a draft next to the recipient's preview, sends it, and
 * later revises or withdraws it. The recipient reads the version as it was sent and answers per
 * location. Internal notes are shown to NFR only and are never part of the preview.
 */
export default async function ProposalPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireRole([...PAGE_ROLES["/dashboard/proposals"]], "/dashboard/proposals");
  const t = await getT();
  const { id } = await params;
  const ctx = await requestContext();
  const p = await readable(async () => getProposal(actor, id, ctx));
  if (!p) return <NoAccess t={t} back="/dashboard/proposals" backLabel={t("workspace.nav.proposals")} />;
  const nfr = p.content !== null;
  const item = new Map(p.items.map((i) => [i.id, i]));
  const others = p.can.edit ? (await listOpportunities(actor, { limit: 200 }, ctx)).items.filter((o) => o.organization.id === p.recipient.id && isOpen(o.state) && !p.items.some((i) => i.opportunityId === o.id)) : [];

  return (
    <div data-proposal-page={p.id} data-proposal-state={p.status} data-version={p.version} data-side={nfr ? "nfr" : "recipient"}>
      <PageHeader title={p.title} description={t.dynamic(nfr ? "proposals.detail_text_nfr" : "proposals.detail_text_tenant")}
        actions={<span className="flex flex-wrap items-center gap-2"><ProposalStateBadge state={p.status} t={t} /><Badge tone="neutral">{t("proposals.version", { version: p.version })}</Badge>{p.synthetic && <SyntheticBadge t={t} />}<Link href="/dashboard/proposals" className="text-sm font-semibold text-tautan hover:underline">{t("workspace.nav.proposals")}</Link></span>} />
      <div className="grid gap-6">
        {p.status === "superseded" && <Alert tone="neutral">{t("proposals.superseded_text")}</Alert>}
        {p.status === "withdrawn" && <Alert tone="danger">{t("proposals.withdrawn_text")}</Alert>}
        {p.blockers.length > 0 && <Alert tone="warning" title={t("proposals.blockers_title")}><ul className="list-disc pl-4" data-blockers={p.blockers.join(",")}>{p.blockers.map((b) => <li key={b}>{t.dynamic(`proposals.blocker.${b}`)}</li>)}</ul></Alert>}
        {nfr && !p.recipient.hasAccount && (p.status === "draft" || p.status === "sent") && <Alert tone="warning" title={t("proposals.no_account_title")}><span data-recipient-no-account>{t("proposals.no_account_text", { company: p.recipient.name })}</span></Alert>}
        {nfr && p.status === "sent" && p.needsReview && <Alert tone="warning" title={t("proposals.review_needed_title")}><span data-needs-review>{t("proposals.review_needed_text")}</span></Alert>}

        <Card title={t.dynamic(nfr ? "proposals.preview_title" : "proposals.document_title")} description={t.dynamic(nfr ? (p.frozen ? "proposals.preview_frozen" : "proposals.preview_text") : "proposals.document_text")}
          actions={<span className="flex flex-wrap items-center gap-3 text-sm">
            {p.sentAt && <span className="text-abu">{t("proposals.sent_at", { date: formatDateTime(p.sentAt, t.locale) })}</span>}
            {nfr ? <a href={`/api/v1/proposals/${p.id}/pdf`} className="font-semibold text-tautan hover:underline" data-pdf="preview">{t.dynamic(p.frozen ? "proposals.pdf_download" : "proposals.pdf_preview")}</a>
              : p.pdfFile && <a href={`/api/v1/files/${p.pdfFile}/content`} className="font-semibold text-tautan hover:underline" data-pdf="sent">{t("proposals.pdf_download")}</a>}
          </span>}>
          <ProposalDocument view={p.view} t={t}>
            {(itemId) => {
              const i = item.get(itemId);
              // An answer NFR recorded before the company had an account is said to be so, to the company too.
              if (i?.recorded && !nfr) return <p className="mt-3 border-t border-garis pt-3 text-xs text-abu" data-recorded-note={i.unitCode}>{t("proposals.recorded_note_recipient", { name: i.recorded.conveyedBy, date: formatDate(i.recorded.conveyedOn, t.locale), channel: t.dynamic(`proposals.channel.${i.recorded.channel}`) })}</p>;
              if (!i || !i.mayRespond) return null;
              const fields = { proposalId: p.id, opportunity: i.opportunityId, unit: i.unitId };
              return (
                <div className="mt-3 flex flex-col items-start gap-2 border-t border-garis pt-3" data-respond={i.unitCode}>
                  <InlineAction action={answerProposal} fields={{ ...fields, decision: "accept" }} variant="utama">{t("proposals.accept")}</InlineAction>
                  <ReasonAction action={answerProposal} fields={{ ...fields, decision: "revise" }} idPrefix={`revise-${i.id}`} summary={t("proposals.revise")} submitLabel={t("proposals.revise")} reasonHint={t("proposals.revise_hint")} variant="garis" />
                  <ReasonAction action={answerProposal} fields={{ ...fields, decision: "reject" }} idPrefix={`reject-${i.id}`} summary={t("proposals.reject")} submitLabel={t("proposals.reject")} reasonHint={t("proposals.reject_hint")} />
                </div>
              );
            }}
          </ProposalDocument>
          {!nfr && p.can.respond && <p className="mt-3 text-xs text-abu">{t("proposals.respond_note")}</p>}
          {!nfr && !p.can.respond && p.status === "sent" && <p className="mt-3 text-xs text-abu">{t("proposals.respond_pic_only")}</p>}
        </Card>

        {nfr && (
          <Card title={t("proposals.locations_title", { count: p.items.length })} description={t("proposals.locations_text")}>
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse" data-items>
                <thead><tr><th className={tableHead}>{t("pipeline.col_unit")}</th><th className={tableHead}>{t("pipeline.col_dealer")}</th><th className={tableHead}>{t("proposals.col_response")}</th><th className={tableHead}>{t("proposals.col_review")}</th><th className={tableHead}></th></tr></thead>
                <tbody>
                  {p.items.map((i) => (
                    <tr key={i.id} data-item={i.unitCode} data-flags={i.flags.join(",")} data-response={i.response}>
                      <td className={tableCell}><span className="font-semibold">{i.unitCode}</span><span className="block text-xs text-abu">SPBU {i.stationNumber} {i.stationName}</span>
                        {i.internalNote && <span className="mt-1 block text-xs" data-internal-note><Badge tone="neutral" icon="lock">{t("pipeline.internal")}</Badge> {i.internalNote}</span>}</td>
                      <td className={tableCell}><DealerStateBadge state={i.dealerState} t={t} /></td>
                      <td className={tableCell}><ResponseBadge response={i.response} t={t} />{i.carried && <span className="block text-xs text-abu">{t("proposals.carried")}</span>}{i.responseReason && i.response !== "accepted" && <span className="block text-xs">{i.responseReason}</span>}
                        {i.recorded && <span className="mt-1 block text-xs" data-recorded={i.unitCode}><Badge tone="warning">{t("proposals.recorded_by_nfr")}</Badge> {i.recorded.conveyedBy} • {formatDate(i.recorded.conveyedOn, t.locale)} • {t.dynamic(`proposals.channel.${i.recorded.channel}`)}{i.recorded.evidence && <span className="block text-abu">{i.recorded.evidence}</span>}</span>}</td>
                      <td className={tableCell}>{i.flags.length === 0 ? <span className="text-abu">{t("proposals.no_change")}</span> : i.flags.map((f) => <span key={f} className="block text-xs text-bahaya">{t.dynamic(`proposals.flag.${f}`)}</span>)}</td>
                      <td className={tableCell}>{p.can.edit && !i.carried && p.items.length > 1 && <InlineAction action={removeProposalLocation} fields={{ itemId: i.id }}>{t("proposals.remove_location")}</InlineAction>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {p.can.edit && others.length > 0 && (
              <div className="mt-4 max-w-xl"><SpecForm action={addProposalOpp} hidden={{ proposalId: p.id }} idPrefix="add-opp" summary={t("proposals.add_opportunity")} submitLabel={t("proposals.add_opportunity")} variant="garis"
                fields={[{ name: "opportunity", label: t("proposals.opportunity"), kind: "select", required: true, options: others.map((o) => ({ value: o.id, label: `${o.brand.name} • ${o.format.name} • ${o.units.map((u) => u.code).join(", ")}` })) }]} /></div>
            )}
          </Card>
        )}

        {p.can.record && p.items.some((i) => i.mayRecord) && (
          <Card title={t("proposals.record_title")} description={t("proposals.record_text")}>
            <div className="grid max-w-2xl gap-3" data-record-answers>
              {p.items.filter((i) => i.mayRecord).map((i) => (
                <div key={i.id} data-record-answer={i.unitCode}>
                  <SpecForm action={recordAnswer} hidden={{ proposalId: p.id, opportunity: i.opportunityId, unit: i.unitId }} idPrefix={`record-${i.id}`} summary={t("proposals.record_for", { unit: i.unitCode })} submitLabel={t("proposals.record_submit")} variant="garis" columns={2}
                    fields={[
                      { name: "decision", label: t("proposals.record_decision"), kind: "select", required: true, placeholder: t("common.choose"), options: [{ value: "accept", label: t("proposals.accept") }, { value: "revise", label: t("proposals.revise") }, { value: "reject", label: t("proposals.reject") }] },
                      { name: "channel", label: t("proposals.record_channel"), kind: "select", required: true, placeholder: t("common.choose"), options: RESPONSE_CHANNELS.map((c) => ({ value: c, label: t.dynamic(`proposals.channel.${c}`) })) },
                      { name: "conveyedBy", label: t("proposals.record_conveyed_by"), required: true, minLength: 2, maxLength: 120, hint: t("proposals.record_conveyed_hint") },
                      { name: "conveyedOn", label: t("proposals.record_conveyed_on"), kind: "date", required: true },
                      { name: "evidence", label: t("proposals.record_evidence"), kind: "textarea", required: true, minLength: 10, maxLength: 1000, hint: t("proposals.record_evidence_hint"), wide: true },
                      { name: "reason", label: t("field.reason"), kind: "textarea", maxLength: 1000, hint: t("proposals.record_reason_hint"), wide: true },
                    ]} />
                </div>
              ))}
            </div>
          </Card>
        )}

        {p.can.edit && p.content && p.internal && (
          <Card title={t("proposals.edit_title")} description={t("proposals.edit_text")}>
            <div data-edit-form>
              <SpecForm action={saveProposal} hidden={{ proposalId: p.id, version: p.rowVersion }} idPrefix="proposal" submitLabel={t("common.save")} columns={2}
                fields={[
                  { name: "title", label: t("proposals.title"), required: true, minLength: 2, maxLength: 160, value: p.title, wide: true },
                  { name: "partnerOverview", label: t("proposals.partner_overview"), kind: "textarea", maxLength: 3000, value: p.content.partnerOverview ?? "" },
                  { name: "businessOpportunity", label: t("proposals.business_opportunity"), kind: "textarea", maxLength: 3000, value: p.content.businessOpportunity ?? "" },
                  { name: "commercialTerms", label: t("proposals.commercial_terms"), kind: "textarea", maxLength: 3000, value: p.content.commercialTerms ?? "", hint: t("proposals.terms_hint") },
                  { name: "supportingEvidence", label: t("proposals.supporting_evidence"), kind: "textarea", maxLength: 3000, value: p.content.supportingEvidence ?? "" },
                  { name: "nextAction", label: t("proposals.next_action"), kind: "textarea", maxLength: 1000, value: p.content.nextAction ?? "" },
                  { name: "validUntil", label: t("proposals.valid_until_label"), kind: "date", value: p.content.validUntil ?? "" },
                  { name: "layers", label: t("proposals.layers"), kind: "checks", hint: t("proposals.layers_hint"), values: p.content.layers ?? [], options: RECIPIENT_LAYERS.map((l) => ({ value: l, label: t.dynamic(`proposals.layer.${l}`) })), wide: true },
                  ...p.items.filter((i) => !i.carried).flatMap((i) => [
                    { name: `note-${i.id}`, label: t("proposals.note_for", { unit: i.unitCode }), kind: "textarea" as const, maxLength: 1000, value: i.note ?? "", hint: t("proposals.note_hint") },
                    { name: `internal-${i.id}`, label: t("proposals.internal_note_for", { unit: i.unitCode }), kind: "textarea" as const, maxLength: 2000, value: i.internalNote ?? "", hint: t("proposals.internal_hint") },
                  ]),
                  { name: "assessment", label: t("proposals.internal_assessment"), kind: "textarea", maxLength: 3000, value: p.internal.assessment ?? "", hint: t("proposals.internal_hint") },
                  { name: "confidentialFee", label: t("proposals.internal_fee"), maxLength: 500, value: p.internal.confidentialFee ?? "", hint: t("proposals.internal_hint") },
                  { name: "notes", label: t("proposals.internal_notes"), kind: "textarea", maxLength: 3000, value: p.internal.notes ?? "", hint: t("proposals.internal_hint"), wide: true },
                ]} />
            </div>
          </Card>
        )}
        {nfr && !p.can.edit && p.internal && Object.keys(p.internal).length > 0 && (
          <Card title={<span className="flex items-center gap-2">{t("proposals.internal_title")} <Badge tone="neutral" icon="lock">{t("pipeline.internal")}</Badge></span>} description={t("proposals.internal_hint")}>
            <dl className="grid gap-2 text-sm" data-internal>{Object.entries(p.internal).map(([k, v]) => <div key={k}><dt className="text-xs font-semibold text-abu uppercase">{t.dynamic(`proposals.internal.${k}`)}</dt><dd className="whitespace-pre-line">{v}</dd></div>)}</dl>
          </Card>
        )}

        {nfr && (p.can.edit || p.can.revise || p.can.withdraw) && (
          <Card title={t("proposals.actions_title")} description={t("proposals.actions_text")}>
            <div className="flex flex-col items-start gap-3" data-proposal-actions>
              {p.can.edit && <InlineAction action={refreshProposalAction} fields={{ proposalId: p.id }}>{t("proposals.refresh")}</InlineAction>}
              {p.can.send && <InlineAction action={sendProposalAction} fields={{ proposalId: p.id, version: p.rowVersion }} variant="utama">{t("proposals.send")}</InlineAction>}
              {p.can.edit && !p.can.send && <p className="text-sm text-abu" data-cannot-send>{t("proposals.cannot_send")}</p>}
              {p.can.revise && <InlineAction action={reviseProposalAction} fields={{ proposalId: p.id }}>{t("proposals.revise_open")}</InlineAction>}
              {p.can.withdraw && <ReasonAction action={withdrawProposalAction} fields={{ proposalId: p.id }} idPrefix="withdraw" summary={t("proposals.withdraw")} submitLabel={t("proposals.withdraw")} reasonHint={t("proposals.withdraw_hint")} />}
              <p className="text-xs text-abu">{t.dynamic(p.recipient.hasAccount ? "proposals.delivery_note" : "proposals.delivery_note_no_account")}</p>
            </div>
          </Card>
        )}

        <Card title={t("proposals.versions_title", { count: p.versions.length })}>
          <ul className="grid gap-1 text-sm" data-versions>
            {p.versions.map((v) => (
              <li key={v.id} data-version-row={v.version} className="flex flex-wrap items-center gap-2">
                {v.id === p.id ? <strong>{t("proposals.version", { version: v.version })}</strong> : <Link href={`/dashboard/proposals/${v.id}`} className="font-semibold text-tautan hover:underline">{t("proposals.version", { version: v.version })}</Link>}
                <ProposalStateBadge state={v.status} t={t} />{v.sentAt && <span className="text-xs text-abu">{formatDateTime(v.sentAt, t.locale)}</span>}
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
