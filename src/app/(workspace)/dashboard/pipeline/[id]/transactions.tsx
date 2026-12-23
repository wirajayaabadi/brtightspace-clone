import Link from "next/link";
import { assessOfferAction, decideOffer, draftContractAction, holdSpace, prepareRound, releaseHold, submitOffer, withdrawOfferAction } from "@/app/actions/transactions";
import { Alert, Badge, Card, EmptyState, Facts, tableCell, tableHead } from "@/components/ui/basics";
import { InlineAction, ReasonAction } from "@/components/workspace/forms";
import { SimulationBadge } from "@/components/workspace/pipeline";
import { SpecForm, type FieldSpec } from "@/components/workspace/SpecForm";
import { ContractStateBadge, OfferComparisonTable, OfferStateBadge, ParameterBadge, VersionStateBadge } from "@/components/workspace/transactions";
import { readable } from "@/lib/access";
import { cx } from "@/lib/gaya";
import {
  compareOpportunityOffers, DEMO_OFFER_CRITERIA, getNegotiation, getReservationPanel, listContracts, PAYMENT_SCHEDULES, type NegotiationView, type OfferVersionView, type OpportunityView,
} from "@/modules/pipeline/index";
import type { RequestContext, SessionActor } from "@/modules/platform/index";
import { formatCurrency, formatDate, formatDateTime, formatNumber } from "@/shared/i18n/index";
import type { Translate } from "@/shared/i18n/translate";

const BIDDABLE = ["qualified", "proposed", "negotiating"];

/** The fields of an offer form: one rent per unit, then the terms. `from` gives the starting values (the version being answered, or the defaults of the case). */
function offerFields(t: Translate, nego: NegotiationView, from: OfferVersionView | null): FieldSpec[] {
  const rentOf = (unitId: string): number | null => from?.units.find((u) => u.unitId === unitId)?.annualRent ?? nego.defaults.units.find((u) => u.unitId === unitId)?.annualRent ?? null;
  return [
    ...nego.defaults.units.map((u): FieldSpec => ({ name: `rent.${u.unitId}`, label: t("offers.field_rent", { unit: u.code, station: u.stationNumber }), kind: "number", required: true, value: rentOf(u.unitId) === null ? "" : String(rentOf(u.unitId)), hint: t("offers.field_rent_hint") })),
    { name: "start", label: t("offers.field_start"), kind: "date", value: from?.from ?? nego.defaults.from },
    { name: "end", label: t("offers.field_end"), kind: "date", value: from?.to ?? nego.defaults.to, hint: t("pipeline.end_hint") },
    { name: "paymentSchedule", label: t("offers.field_schedule"), kind: "select", required: true, value: from?.paymentSchedule ?? "annual_upfront", options: PAYMENT_SCHEDULES.map((s) => ({ value: s, label: t.dynamic(`offers.schedule.${s}`) })) },
    { name: "deposit", label: t("offers.field_deposit"), kind: "number", value: from?.deposit === null || from?.deposit === undefined ? "" : String(from.deposit), hint: t("offers.field_deposit_hint") },
    { name: "validDays", label: t("offers.field_valid_days"), kind: "number", value: String(nego.defaults.validDays), hint: t("offers.field_valid_days_hint", { max: nego.defaults.maxValidDays }) },
    { name: "includedServices", label: t("offers.field_services"), kind: "textarea", maxLength: 1000, value: from?.includedServices ?? "", wide: true },
    { name: "conditions", label: t("offers.field_conditions"), kind: "textarea", maxLength: 2000, value: from?.conditions ?? "", wide: true },
    { name: "note", label: t("offers.field_note"), kind: "textarea", maxLength: 1000, wide: true },
  ];
}

/**
 * The commercial transaction of an opportunity (M5): the direct negotiation with every version and
 * approval, NFR's comparison of the actual offers, the hold on the space, and the contracts. Each
 * block is read through its own use case, so each party sees its own part and nothing more.
 */
export async function OpportunityTransactions({ actor, view, t, ctx }: { actor: SessionActor; view: OpportunityView; t: Translate; ctx: RequestContext }) {
  const o = view.summary;
  const nfr = view.party === "nfr";
  const dealer = view.party === "dealer";
  const nego = await readable(async () => getNegotiation(actor, o.id, ctx));
  if (!nego) return null;
  const panel = await readable(async () => getReservationPanel(actor, o.id, ctx));
  const contracts = (await readable(async () => listContracts(actor, { opportunity: o.id }, ctx))) ?? [];
  const comparison = nfr && nego.offers.length > 0 ? await readable(async () => compareOpportunityOffers(actor, o.id, ctx)) : null;
  const live = nego.offers.find((x) => x.status === "open" || x.status === "agreed") ?? null;
  const current = live?.versions.find((v) => v.id === live.currentVersionId) ?? null;
  const money = (v: number | null) => (v === null ? <span className="text-abu italic">{t("common.unknown")}</span> : <span className="tabular-nums">{formatCurrency(v, t.locale)}</span>);
  const stations = new Set(view.units.filter((u) => u.state === "active").map((u) => u.station.id));
  const mayPrepareRound = (nfr || dealer) && BIDDABLE.includes(o.state) && !live && stations.size === 1;
  const openContract = contracts.find((c) => c.status !== "cancelled" && c.status !== "expired" && c.status !== "terminated");

  return (
    <>
      <Card title={<span id="negosiasi" className="flex items-center gap-2">{t("offers.title")} <ParameterBadge label={nego.parameters.label} t={t} /></span>} description={t.dynamic(`offers.text_${nego.side}`)}>
        {nego.blockers.length > 0 && !live && nego.offers.length === 0 && (
          <Alert tone="neutral"><ul className="list-disc pl-4" data-offer-blockers={nego.blockers.join(",")}>{nego.blockers.map((b) => <li key={b}>{t.dynamic(`offers.blocker.${b}`)}</li>)}</ul></Alert>
        )}
        {nego.offers.length === 0 ? <EmptyState icon="arrow-left-right" title={t("offers.empty")} /> : (
          <div className="grid gap-5" data-offers>
            {nego.offers.map((offer) => (
              <section key={offer.id} className="min-w-0" data-offer={offer.id} data-offer-state={offer.status} data-offer-kind={offer.kind}>
                <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold text-malam">
                  {t.dynamic(`offers.kind.${offer.kind}`)} • {formatDateTime(offer.createdAt, t.locale)} <OfferStateBadge state={offer.status} t={t} />
                  {offer.partial && <Badge tone="neutral">{t("offers.partial")}</Badge>}
                </h3>
                {offer.closedReason && <p className="mt-1 text-sm" data-closed-reason>{t("offers.closed_reason")}: {offer.closedReason}</p>}
                <div className="relative mt-2 overflow-x-auto">
                  <table className="w-full min-w-[860px] border-collapse" data-versions>
                    <thead><tr><th className={tableHead}>{t("offers.col_version")}</th><th className={tableHead}>{t("offers.col_rent")}</th><th className={tableHead}>{t("offers.col_terms")}</th><th className={tableHead}>{t("offers.col_validity")}</th><th className={tableHead}>{t("offers.col_approvals")}</th></tr></thead>
                    <tbody>
                      {offer.versions.map((v) => (
                        <tr key={v.id} data-version={v.versionNo} data-version-state={v.state} data-version-id={v.id} className={cx(v.state !== "current" && v.state !== "agreed" && "text-abu")}>
                          <td className={tableCell}><span className="font-semibold">{t("offers.version", { version: v.versionNo })}</span> <VersionStateBadge state={v.expired && v.state === "current" ? "expired" : v.state} t={t} />
                            <span className="block text-xs text-abu">{t.dynamic(`offers.version_kind.${v.kind}`)} • {t.dynamic(`offers.side.${v.authorSide}`)}{v.authorName ? ` • ${v.authorName}` : ""}</span>
                            <span className="block text-xs text-abu">{formatDateTime(v.receivedAt, t.locale)}</span></td>
                          <td className={tableCell}><span data-rent={v.annualRent}>{money(v.annualRent)}</span> <span className="text-xs text-abu">{t("offers.per_year")}</span>
                            {v.rentDelta !== null && v.rentDelta !== 0 && <span className={cx("block text-xs", v.rentDelta > 0 ? "text-hijau" : "text-bahaya")} data-rent-delta={v.rentDelta}>{v.rentDelta > 0 ? "+" : "−"}{formatCurrency(Math.abs(v.rentDelta), t.locale)}</span>}
                            {v.units.length > 1 && v.units.map((u) => <span key={u.unitId} className="block text-xs text-abu">{u.code}: {formatCurrency(u.annualRent, t.locale)}</span>)}
                            <span className="block text-xs text-abu">{t("offers.period_rent")}: {formatCurrency(v.periodRent, t.locale)}</span></td>
                          <td className={tableCell}>{formatDate(v.from, t.locale)} – {formatDate(v.to, t.locale)}
                            <span className="block text-xs text-abu">{t.dynamic(`offers.schedule.${v.paymentSchedule}`)}{v.deposit !== null && <> • {t("offers.deposit")}: {formatCurrency(v.deposit, t.locale)}</>}</span>
                            {v.includedServices && <span className="block text-xs">{t("offers.field_services")}: {v.includedServices}</span>}
                            {v.conditions && <span className="block text-xs">{t("offers.field_conditions")}: {v.conditions}</span>}
                            {v.note && <span className="block text-xs text-abu">{v.note}</span>}
                            {v.changes.length > 0 && <span className="block text-xs text-tautan" data-changes={v.changes.join(",")}>{t("offers.changed")}: {v.changes.map((c) => t.dynamic(`offers.change.${c}`)).join(", ")}</span>}</td>
                          <td className={tableCell}>{formatDateTime(v.validUntil, t.locale)}{v.decidedReason && <span className="block text-xs" data-decided-reason>{v.decidedReason}</span>}</td>
                          <td className={tableCell}>
                            {v.approvals.map((a, i) => <span key={i} className="block text-xs" data-approval={`${a.side}:${a.decision}`}>{t.dynamic(`offers.side.${a.side}`)}{a.stationNumber ? ` SPBU ${a.stationNumber}` : ""}: <strong>{t.dynamic(`offers.decision.${a.decision}`)}</strong> <span className="text-abu">({t.dynamic(`offers.basis.${a.basis}`)}{a.actorName ? `, ${a.actorName}` : ""}, {formatDateTime(a.at, t.locale)})</span></span>)}
                            {v.state === "current" && (v.missing.tenant || v.missing.stations.length > 0) && <span className="block text-xs text-abu" data-missing>{t("offers.missing")}: {[...(v.missing.tenant ? [t("offers.side.tenant")] : []), ...v.missing.stations.map((s) => `${t("offers.side.dealer")} SPBU ${s}`)].join(", ")}</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ))}
          </div>
        )}

        {live && current && (nego.can.decide || nego.can.revise || nego.can.withdraw) && (
          <div className="mt-4 grid gap-2" data-offer-actions data-current-version={current.versionNo}>
            <p className="text-xs text-abu">{t("offers.acting_on", { version: current.versionNo })}</p>
            {nego.can.decide && (
              <span className="flex flex-col items-start gap-2">
                <InlineAction action={decideOffer} fields={{ versionId: current.id, decision: "approve" }} variant="utama">{t("offers.approve", { version: current.versionNo })}</InlineAction>
                <ReasonAction action={decideOffer} fields={{ versionId: current.id, decision: "reject" }} idPrefix="offer-reject" summary={t("offers.reject")} submitLabel={t("offers.reject")} reasonHint={t("offers.reject_hint")} />
              </span>
            )}
            {nego.can.revise && (
              <SpecForm action={submitOffer} hidden={{ opportunityId: o.id, offerId: live.id, basedOn: current.id }} idPrefix="offer-revise" columns={2} variant="garis" intro={t("offers.revise_intro", { version: current.versionNo })}
                summary={t.dynamic(current.authorSide === nego.side ? "offers.revise" : "offers.counter")} submitLabel={t.dynamic(current.authorSide === nego.side ? "offers.revise" : "offers.counter")} fields={offerFields(t, nego, current)} />
            )}
            {nego.can.withdraw && <ReasonAction action={withdrawOfferAction} fields={{ offerId: live.id, basedOn: current.id }} idPrefix="offer-withdraw" summary={t.dynamic(live.status === "agreed" ? "offers.withdraw_agreed" : "offers.withdraw")} submitLabel={t("offers.withdraw")} reasonHint={t.dynamic(live.status === "agreed" ? "offers.withdraw_agreed_hint" : "offers.withdraw_hint")} />}
          </div>
        )}
        {nego.can.open && (
          <div className="mt-4 max-w-3xl" data-open-offer>
            <SpecForm action={submitOffer} hidden={{ opportunityId: o.id }} idPrefix="offer-open" columns={2} variant="garis" summary={t("offers.open")} submitLabel={t("offers.open")} intro={t("offers.open_intro")} fields={offerFields(t, nego, null)} />
          </div>
        )}
        {mayPrepareRound && (
          <div className="mt-4 max-w-3xl" data-prepare-round>
            <SpecForm action={prepareRound} hidden={{ opportunityId: o.id }} idPrefix="round" columns={2} variant="garis" summary={t("bidding.prepare")} submitLabel={t("bidding.prepare")} intro={t("bidding.prepare_intro")}
              fields={[
                { name: "title", label: t("bidding.field_title"), required: true, minLength: 3, maxLength: 200, wide: true },
                { name: "deadline", label: t("bidding.field_deadline"), kind: "datetime", required: true, hint: t("bidding.field_deadline_hint") },
                { name: "paymentSchedule", label: t("offers.field_schedule"), kind: "select", required: true, value: "annual_upfront", options: PAYMENT_SCHEDULES.map((s) => ({ value: s, label: t.dynamic(`offers.schedule.${s}`) })) },
                { name: "minAnnualRent", label: t("bidding.field_min_rent"), kind: "number", hint: t("bidding.field_min_rent_hint") },
                { name: "deposit", label: t("offers.field_deposit"), kind: "number", hint: t("offers.field_deposit_hint") },
                { name: "selectionCriteria", label: t("bidding.field_criteria"), kind: "textarea", required: true, minLength: 10, maxLength: 2000, wide: true, hint: t("bidding.field_criteria_hint") },
                { name: "includedServices", label: t("offers.field_services"), kind: "textarea", maxLength: 1000, wide: true },
                { name: "conditions", label: t("offers.field_conditions"), kind: "textarea", maxLength: 2000, wide: true },
              ]} />
          </div>
        )}
      </Card>

      {comparison && (
        <Card title={<span className="flex items-center gap-2">{t("offers.compare_title")} <Badge tone="neutral" icon="lock">{t("pipeline.internal")}</Badge> <SimulationBadge t={t} /></span>} description={t("offers.compare_text")}>
          <OfferComparisonTable comparison={comparison} t={t} />
          {current && live && (
            <div className="mt-4 max-w-3xl" data-assess-offer>
              <SpecForm action={assessOfferAction} hidden={{ versionId: current.id }} idPrefix="assess-offer" columns={2} variant="garis" summary={t("offers.assess", { version: current.versionNo })} submitLabel={t("offers.assess", { version: current.versionNo })} intro={t("offers.assess_intro")}
                fields={[...DEMO_OFFER_CRITERIA.map((c): FieldSpec => ({ name: `${c.axis}.${c.key}`, label: `${c.axis.toUpperCase()} • ${t.dynamic(`offers.criterion.${c.key}`)}${c.mandatory ? " *" : ""}`, kind: "number", hint: t("pipeline.assess_value_hint") })),
                  { name: "note", label: t("pipeline.note"), kind: "textarea", maxLength: 1000, wide: true }]} />
            </div>
          )}
        </Card>
      )}

      {panel && (panel.current || panel.history.length > 0 || panel.can.create || o.state === "selected") && (
        <Card title={<span id="reservasi" className="flex items-center gap-2">{t("reservation.title")} <ParameterBadge label={panel.parameterLabel} t={t} /></span>} description={t("reservation.text", { hours: panel.holdHours })}>
          {panel.current ? (
            <div data-hold={panel.current.id} data-hold-state="held">
              <Facts items={[
                { label: t("reservation.held_until"), value: <strong data-hold-expires>{formatDateTime(panel.current.holdExpiresAt, t.locale)}</strong> },
                { label: t("reservation.period"), value: <>{formatDate(panel.current.from, t.locale)} – {formatDate(panel.current.to, t.locale)}</> },
                { label: t("reservation.units"), value: panel.current.units.map((u) => `${u.code} (SPBU ${u.stationNumber})`).join(", ") },
                { label: t("reservation.basis"), value: t("reservation.basis_value", { version: panel.current.versionNo, rent: formatCurrency(panel.current.annualRent, t.locale) }) },
                { label: t("reservation.made"), value: <>{formatDateTime(panel.current.createdAt, t.locale)}{panel.current.createdByName ? ` • ${panel.current.createdByName}` : ""}</> },
              ]} />
              <p className="mt-2 text-xs text-abu">{t("reservation.not_contract")}</p>
              {panel.can.release && <div className="mt-3"><ReasonAction action={releaseHold} fields={{ reservationId: panel.current.id }} idPrefix="hold-release" summary={t("reservation.release")} submitLabel={t("reservation.release")} reasonHint={t("reservation.release_hint")} /></div>}
            </div>
          ) : (
            <div data-hold-state="none">
              {panel.problem && <p className="text-sm" data-hold-problem={panel.problem}>{t.dynamic(`reservation.problem.${panel.problem}`)}</p>}
              {panel.conflicts.length > 0 && (
                <Alert tone="warning" title={t("reservation.conflict_title")}>
                  <ul className="list-disc pl-4" data-conflicts>
                    {panel.conflicts.map((c, i) => <li key={i} data-conflict={c.unitCode} data-conflict-kind={c.kind}>{t.dynamic(`reservation.conflict.${c.kind}`, { unit: c.unitCode, by: c.sameUnit ? "" : t("reservation.conflict_other_unit", { unit: c.blockedByCode }), from: formatDate(c.from, t.locale), to: formatDate(c.to, t.locale) })}{c.holdExpiresAt && <> {t("reservation.conflict_until", { at: formatDateTime(c.holdExpiresAt, t.locale) })}</>}</li>)}
                  </ul>
                </Alert>
              )}
              {panel.can.create && <div className="mt-3" data-make-hold><InlineAction action={holdSpace} fields={{ opportunityId: o.id }} variant="utama">{t("reservation.create", { hours: panel.holdHours })}</InlineAction></div>}
            </div>
          )}
          {panel.history.length > 0 && (
            <ul className="mt-4 grid gap-1 text-sm" data-hold-history>
              {panel.history.map((h) => <li key={h.id} data-hold-past={h.status} className="text-abu">{formatDateTime(h.createdAt, t.locale)} • <Badge tone={h.status === "converted" ? "success" : "neutral"}>{t.dynamic(`reservation.state.${h.status}`)}</Badge>{h.endedAt && <> • {formatDateTime(h.endedAt, t.locale)}</>}{h.endReason && <> • {t.dynamic(`reservation.end.${h.endReason}`, undefined, h.endReason)}</>}</li>)}
            </ul>
          )}
        </Card>
      )}

      {(contracts.length > 0 || (nfr && o.state === "reserved")) && (
        <Card title={<span id="kontrak">{t("contracts.on_opportunity", { count: contracts.length })}</span>} description={t("contracts.on_opportunity_text")}>
          {contracts.length === 0 ? <EmptyState icon="file-earmark-text" title={t("contracts.none_yet")} /> : (
            <ul className="grid gap-2 text-sm" data-opportunity-contracts>
              {contracts.map((c) => <li key={c.id} className="flex flex-wrap items-center gap-2" data-contract-link={c.number} data-contract-state={c.status}><Link href={`/dashboard/contracts/${c.id}`} className="font-semibold text-tautan hover:underline">{c.number}</Link><ContractStateBadge state={c.status} t={t} />
                <span className="text-xs text-abu">{formatDate(c.from, t.locale)} – {formatDate(c.to, t.locale)} • {formatCurrency(c.annualRent, t.locale)} {t("offers.per_year")}{c.renewalOf ? ` • ${t("contracts.renewal_of", { number: c.renewalOf })}` : ""}</span></li>)}
            </ul>
          )}
          {nfr && o.state === "reserved" && !openContract && (
            <div className="mt-3 max-w-3xl" data-draft-contract>
              <SpecForm action={draftContractAction} hidden={{ opportunityId: o.id }} idPrefix="contract-draft" variant="garis" summary={t("contracts.draft")} submitLabel={t("contracts.draft")} intro={t("contracts.draft_intro")}
                fields={[{ name: "clauses", label: t("contracts.field_clauses"), kind: "textarea", maxLength: 8000, rows: 5, hint: t("contracts.field_clauses_hint") }]} />
            </div>
          )}
        </Card>
      )}
    </>
  );
}
