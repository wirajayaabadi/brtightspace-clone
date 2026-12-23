import Link from "next/link";
import {
  acceptSelection, additionalRound, cancelRoundAction, closeWithoutAward, convertRound, declineRound, evaluateRoundAction, inviteTenant, openRoundAction, selectBid, sendBid, takeBackBid,
  uninviteTenant, withdrawSelection,
} from "@/app/actions/transactions";
import { Alert, Badge, Card, EmptyState, Facts, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { NoAccess } from "@/components/workspace/commercial";
import { InlineAction, ReasonAction } from "@/components/workspace/forms";
import { SimulationBadge } from "@/components/workspace/pipeline";
import { SpecForm } from "@/components/workspace/SpecForm";
import { OfferComparisonTable, RoundStateBadge, VersionStateBadge } from "@/components/workspace/transactions";
import { readable } from "@/lib/access";
import { requestContext, requireRole } from "@/lib/auth";
import { cx } from "@/lib/gaya";
import { getT } from "@/lib/i18n";
import { compareRoundOffers, getRound, invitationCandidates, type RoundOrganizerView, type RoundParticipantView, type RoundTerms } from "@/modules/pipeline/index";
import { PAGE_ROLES, type RequestContext, type SessionActor } from "@/modules/platform/index";
import { formatCurrency, formatDate, formatDateTime } from "@/shared/i18n/index";
import type { Translate } from "@/shared/i18n/translate";

/**
 * One bidding round (NEG-02 .. NEG-05). The organiser's side prepares the list, opens the round and,
 * after the deadline only, reads the amounts, evaluates and selects. A participant sees the terms,
 * its own bid and its own result: never another participant's name or amount.
 * Times are those of the server; the page shows them in Indonesian western time.
 */
export default async function RoundPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireRole([...PAGE_ROLES["/dashboard/bidding"]], "/dashboard/bidding");
  const t = await getT();
  const { id } = await params;
  const ctx = await requestContext();
  const view = await readable(async () => getRound(actor, id, ctx));
  if (!view) return <NoAccess t={t} back="/dashboard/bidding" backLabel={t("workspace.nav.bidding")} />;
  const r = view.round;

  return (
    <div data-round-page={r.id} data-round-state={r.status} data-round-outcome={r.outcome ?? ""} data-viewer={view.viewer}>
      <PageHeader title={r.title} description={t.dynamic(`bidding.detail_text_${view.viewer}`)}
        actions={<span className="flex flex-wrap items-center gap-2"><RoundStateBadge state={r.status} t={t} /><Badge tone="neutral" icon="lock">{t("bidding.sealed")}</Badge><Link href="/dashboard/bidding" className="text-sm font-semibold text-tautan hover:underline">{t("workspace.nav.bidding")}</Link></span>} />
      <div className="grid gap-6">
        {r.status === "cancelled" && <Alert tone="danger" title={t("bidding.cancelled_title")}><span data-end-reason>{r.endReason}</span></Alert>}
        {r.status === "no_award" && <Alert tone="neutral" title={t.dynamic(`bidding.outcome.${r.outcome ?? "not_awarded"}`)}>{r.endReason}</Alert>}
        <Terms r={r} t={t} />
        {view.viewer === "organizer" ? <Organizer actor={actor} view={view} t={t} ctx={ctx} /> : <Participant view={view} t={t} />}
      </div>
    </div>
  );
}

/** What every invited party is told before it bids. The same text for all: nothing here is negotiated in the round but the rent. */
function Terms({ r, t }: { r: RoundTerms; t: Translate }) {
  return (
    <Card title={t("bidding.terms_title")} description={t("bidding.terms_text")}>
      <Facts items={[
        { label: t("bidding.object"), value: <>SPBU {r.station.number} • {r.station.name}<span className="block text-xs text-abu">{r.units.map((u) => (u.label ? `${u.code} (${u.label})` : u.code)).join(", ")}</span></> },
        { label: t("reservation.period"), value: <>{formatDate(r.from, t.locale)} – {formatDate(r.to, t.locale)}</> },
        { label: t("bidding.competed"), value: t("bidding.competed_value") },
        { label: t("bidding.field_min_rent"), value: r.minAnnualRent === null ? t("bidding.no_minimum") : <span data-min-rent={r.minAnnualRent}>{formatCurrency(r.minAnnualRent, t.locale)} {t("offers.per_year")}</span> },
        { label: t("offers.field_schedule"), value: t.dynamic(`offers.schedule.${r.paymentSchedule}`) },
        { label: t("offers.deposit"), value: r.deposit === null ? t("common.not_provided") : formatCurrency(r.deposit, t.locale) },
        { label: t("bidding.opens"), value: r.opensAt ? formatDateTime(r.opensAt, t.locale) : t("bidding.not_opened") },
        { label: t("bidding.field_deadline"), value: <strong data-deadline={r.deadline.toISOString()}>{formatDateTime(r.deadline, t.locale)}</strong> },
        { label: t("bidding.bid_validity"), value: t("bidding.bid_validity_value", { days: r.bidValidDays }) },
        { label: t("bidding.tie_rule"), value: t.dynamic(`bidding.tie.${r.tieBreak}`) },
        { label: t("bidding.organizer"), value: t.dynamic(`bidding.organizer_side.${r.organizerSide}`) },
      ]} />
      <h3 className="mt-4 text-sm font-semibold text-malam">{t("bidding.field_criteria")}</h3>
      <p className="mt-1 text-sm whitespace-pre-line" data-criteria>{r.selectionCriteria}</p>
      {r.includedServices && <p className="mt-2 text-sm"><span className="font-semibold">{t("offers.field_services")}:</span> {r.includedServices}</p>}
      {r.conditions && <p className="mt-2 text-sm"><span className="font-semibold">{t("offers.field_conditions")}:</span> {r.conditions}</p>}
      {r.parentRoundId && <p className="mt-3 text-sm"><Link href={`/dashboard/bidding/${r.parentRoundId}`} className="font-semibold text-tautan hover:underline" data-parent-round>{t("bidding.parent_round")}</Link></p>}
    </Card>
  );
}

async function Organizer({ actor, view, t, ctx }: { actor: SessionActor; view: RoundOrganizerView; t: Translate; ctx: RequestContext }) {
  const r = view.round;
  const nfr = actor.role === "officer" || actor.role === "manager";
  const candidates = view.can.edit ? ((await readable(async () => invitationCandidates(actor, r.id, ctx))) ?? []) : [];
  const assessment = nfr && view.comparison && view.comparison.length > 0 ? await readable(async () => compareRoundOffers(actor, r.id, ctx)) : null;
  const award = view.awards.find((a) => a.status !== "withdrawn") ?? null;
  const round = { roundId: r.id, version: r.version };

  return (
    <>
      <Card title={t("bidding.invitations_title", { count: view.invitations.length })} description={t("bidding.invitations_text")}>
        {view.invitations.length === 0 ? <EmptyState icon="envelope-paper" title={t("bidding.no_invitation")} /> : (
          <ul className="grid gap-2 text-sm" data-invitations>
            {view.invitations.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-2" data-invitation={i.organizationName} data-invitation-state={i.state}>
                <span className="font-semibold">{i.organizationName}</span><Badge tone={i.state === "declined" ? "neutral" : "info"}>{t.dynamic(`bidding.invitation.${i.state}`)}</Badge>
                <Link href={`/dashboard/pipeline/${i.opportunityId}`} className="text-xs font-semibold text-tautan hover:underline">{t("bidding.see_case")}</Link>
                {view.can.edit && <InlineAction action={uninviteTenant} fields={{ roundId: r.id, invitationId: i.id }}>{t("bidding.uninvite")}</InlineAction>}
              </li>
            ))}
          </ul>
        )}
        {view.can.edit && (
          <div className="mt-4" data-candidates>
            <h3 className="text-sm font-semibold text-malam">{t("bidding.candidates_title")}</h3>
            <p className="mt-1 text-xs text-abu">{t("bidding.candidates_text")}</p>
            {candidates.length === 0 ? <p className="mt-2 text-sm text-abu">{t("bidding.no_candidate")}</p> : (
              <ul className="mt-2 grid gap-2 text-sm">
                {candidates.map((c) => (
                  <li key={c.opportunityId} className="flex flex-wrap items-center gap-2" data-candidate={c.organizationName} data-candidate-problem={c.problem ?? ""}>
                    <span className="font-semibold">{c.organizationName}</span><span className="text-abu">{c.brandName} • {c.formatName}</span>
                    {c.problem ? <span className="text-xs text-abu">{t.dynamic(`validation.invitee.${c.problem}`)}</span>
                      : <InlineAction action={inviteTenant} fields={{ roundId: r.id, opportunity: c.opportunityId }}>{t("bidding.invite")}</InlineAction>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {r.status === "draft" && (
          <div className="mt-4" data-open-round>
            {view.can.open ? <InlineAction action={openRoundAction} fields={round} variant="utama">{t("bidding.open", { count: view.invitations.length })}</InlineAction>
              : <p className="text-sm text-abu" data-open-blocked>{t("bidding.open_blocked")}</p>}
          </div>
        )}
      </Card>

      {r.status !== "draft" && (
        <Card title={t("bidding.bids_title")} description={t.dynamic(view.comparison ? "bidding.bids_text_open" : r.status === "cancelled" ? "bidding.bids_text_cancelled" : "bidding.bids_text_sealed")}>
          <p className="text-sm" data-bid-count={view.bidCount}>{t("bidding.bid_count", { count: view.bidCount })}</p>
          {view.refusals.length > 0 && <p className="mt-1 text-xs text-abu" data-refusals>{t("bidding.refusals")}: {view.refusals.map((x) => `${t.dynamic(`bidding.refusal.${x.reason}`)} (${x.count})`).join(", ")}</p>}
          {!view.comparison && <p className="mt-2 text-sm text-abu" data-sealed>{t.dynamic(r.status === "cancelled" ? "bidding.sealed_cancelled" : "bidding.sealed_until", { at: formatDateTime(r.deadline, t.locale) })}</p>}
          {view.comparison && (view.comparison.length === 0 ? <EmptyState icon="inbox" title={t("bidding.no_bid")} /> : (
            <div className="relative mt-3 overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse" data-bid-comparison>
                <thead><tr><th className={tableHead}>{t("bidding.col_rank")}</th><th className={tableHead}>{t("offers.cmp_bidder")}</th><th className={tableHead}>{t("offers.cmp_rent")}</th><th className={tableHead}>{t("bidding.col_received")}</th><th className={tableHead}>{t("offers.col_validity")}</th><th className={tableHead}></th></tr></thead>
                <tbody>
                  {view.comparison.map((b) => (
                    <tr key={b.versionId} data-bid={b.organizationName} data-bid-rank={b.rank ?? ""} data-bid-valid={b.valid} data-bid-recommended={b.recommended} className={cx(!b.valid && "text-abu")}>
                      <td className={tableCell}>{b.rank ?? "–"}</td>
                      <td className={tableCell}><span className="font-semibold">{b.organizationName}</span> {b.recommended && <Badge tone="success">{t("bidding.recommended")}</Badge>}{!b.valid && <Badge tone="neutral">{t("bidding.not_valid")}</Badge>}
                        <span className="block text-xs text-abu">{t("offers.version", { version: b.versionNo })}</span></td>
                      <td className={tableCell}><span className="tabular-nums" data-bid-rent={b.annualRent}>{formatCurrency(b.annualRent, t.locale)}</span> <span className="text-xs text-abu">{t("offers.per_year")}</span></td>
                      <td className={tableCell}>{formatDateTime(b.receivedAt, t.locale)}</td>
                      <td className={tableCell}>{formatDateTime(b.validUntil, t.locale)}</td>
                      <td className={tableCell}>{view.can.award && b.valid && (
                        <ReasonAction action={selectBid} fields={{ ...round, bid: b.versionId }} idPrefix={`select-${b.versionId.slice(0, 8)}`} variant="utama" summary={t("bidding.select")} submitLabel={t("bidding.select")}
                          reasonHint={t.dynamic(b.recommended ? "bidding.select_hint" : "bidding.select_other_hint")} />
                      )}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}

          {view.can.evaluate && <div className="mt-4" data-evaluate><InlineAction action={evaluateRoundAction} fields={{ roundId: r.id }} variant="utama">{t("bidding.evaluate")}</InlineAction></div>}
          {view.recommendation && (
            <div className="mt-4" data-recommendation={view.recommendation.outcome}>
              <Alert tone={view.recommendation.outcome === "winner" ? "success" : "warning"} title={t.dynamic(`bidding.recommendation.${view.recommendation.outcome}`)}>
                {t.dynamic(`bidding.recommendation_text.${view.recommendation.outcome}`, { tied: view.recommendation.tied.join(", "), rule: t.dynamic(`bidding.tie.${r.tieBreak}`) })}
                {view.recommendation.evaluatedAt && <span className="block text-xs">{t("bidding.evaluated_at", { at: formatDateTime(view.recommendation.evaluatedAt, t.locale) })}</span>}
              </Alert>
              {r.status === "evaluated" && view.recommendation.outcome === "winner" && !view.can.award && <p className="mt-2 text-sm text-abu" data-award-waits>{t("bidding.award_waits")}</p>}
            </div>
          )}

          <div className="mt-4 grid gap-2" data-round-actions>
            {view.can.convert && <InlineAction action={convertRound} fields={{ roundId: r.id }} variant="utama">{t("bidding.convert")}</InlineAction>}
            {view.can.additionalRound && (
              <SpecForm action={additionalRound} hidden={{ roundId: r.id }} idPrefix="additional-round" variant="garis" summary={t("bidding.additional")} submitLabel={t("bidding.additional")} intro={t("bidding.additional_intro")}
                fields={[{ name: "deadline", label: t("bidding.field_deadline"), kind: "datetime", required: true, hint: t("bidding.field_deadline_hint") }]} />
            )}
            {view.can.endWithoutAward && <ReasonAction action={closeWithoutAward} fields={{ roundId: r.id }} idPrefix="no-award" summary={t("bidding.end_without_award")} submitLabel={t("bidding.end_without_award")} reasonHint={t("bidding.end_without_award_hint")} />}
            {view.can.withdrawAward && <ReasonAction action={withdrawSelection} fields={{ roundId: r.id }} idPrefix="award-withdraw" summary={t("bidding.withdraw_award")} submitLabel={t("bidding.withdraw_award")} reasonHint={t("bidding.withdraw_award_hint")} />}
            {view.can.cancel && <ReasonAction action={cancelRoundAction} fields={round} idPrefix="round-cancel" summary={t("bidding.cancel")} submitLabel={t("bidding.cancel")} reasonHint={t("bidding.cancel_hint")} />}
          </div>
        </Card>
      )}
      {r.status === "draft" && view.can.cancel && (
        <Card title={t("bidding.cancel")}>
          <ReasonAction action={cancelRoundAction} fields={round} idPrefix="round-cancel" summary={t("bidding.cancel")} submitLabel={t("bidding.cancel")} reasonHint={t("bidding.cancel_hint")} />
        </Card>
      )}

      {view.awards.length > 0 && (
        <Card title={t("bidding.awards_title")} description={t("bidding.awards_text")}>
          <ul className="grid gap-3 text-sm" data-awards>
            {view.awards.map((a) => (
              <li key={a.id} data-award={a.organizationName} data-award-state={a.status}>
                <span className="font-semibold">{a.organizationName}</span> <Badge tone={a.status === "accepted" ? "success" : a.status === "selected" ? "warning" : "neutral"}>{t.dynamic(`bidding.award.${a.status}`)}</Badge>
                {a.rank !== null && <span className="text-xs text-abu"> • {t("bidding.award_rank", { rank: a.rank })}{a.recommended ? ` • ${t("bidding.recommended")}` : ` • ${t("bidding.not_recommended")}`}</span>}
                <span className="block text-xs text-abu">{formatDateTime(a.at, t.locale)}{a.actorName ? ` • ${a.actorName}` : ""}</span>
                <span className="block" data-award-reason>{t("bidding.award_reason")}: {a.reason}</span>
                {a.acceptedAt && <span className="block text-xs text-abu">{t("bidding.award_accepted_at", { at: formatDateTime(a.acceptedAt, t.locale) })}</span>}
                {a.withdrawnAt && <span className="block text-xs" data-award-withdrawn={a.withdrawnSide ?? ""}>{t.dynamic(`bidding.award_withdrawn_by.${a.withdrawnSide ?? "system"}`)} • {formatDateTime(a.withdrawnAt, t.locale)}{a.withdrawnReason ? ` • ${a.withdrawnReason}` : ""}</span>}
              </li>
            ))}
          </ul>
          {award?.status === "accepted" && <p className="mt-3 text-sm">{t("bidding.accepted_next")}</p>}
        </Card>
      )}

      {assessment && (
        <Card title={<span className="flex items-center gap-2">{t("offers.compare_title")} <Badge tone="neutral" icon="lock">{t("pipeline.internal")}</Badge> <SimulationBadge t={t} /></span>} description={t("bidding.compare_text")}>
          <OfferComparisonTable comparison={assessment} t={t} />
        </Card>
      )}
    </>
  );
}

function Participant({ view, t }: { view: RoundParticipantView; t: Translate }) {
  const r = view.round;
  const bid = view.bid;
  const current = bid?.versions.find((v) => v.state === "current" || v.state === "agreed") ?? null;
  const rentOf = (unitId: string): string => String(current?.units.find((u) => u.unitId === unitId)?.annualRent ?? "");
  const tone = view.result === "won" ? "success" : view.result === "selected" ? "warning" : view.result === "pending" ? "info" : "neutral";

  return (
    <>
      <Card title={t("bidding.my_result")}>
        <div data-result={view.result} data-invitation-state={view.invitation.state}>
          <Alert tone={tone} title={t.dynamic(`bidding.result.${view.result}`)}>{t.dynamic(`bidding.result_text.${view.result}`)}</Alert>
          {view.invitation.state === "declined" && <p className="mt-2 text-sm text-abu">{t("bidding.declined_text")}</p>}
          <p className="mt-2 text-sm"><Link href={`/dashboard/pipeline/${view.invitation.opportunityId}`} className="font-semibold text-tautan hover:underline">{t("bidding.see_case")}</Link></p>
          {(view.can.accept || view.can.withdrawAward) && (
            <div className="mt-3 grid gap-2" data-award-actions>
              {view.can.accept && current && <InlineAction action={acceptSelection} fields={{ roundId: r.id, bid: current.id }} variant="utama">{t("bidding.accept", { rent: formatCurrency(current.annualRent, t.locale) })}</InlineAction>}
              {view.can.withdrawAward && <ReasonAction action={withdrawSelection} fields={{ roundId: r.id }} idPrefix="step-back" summary={t("bidding.step_back")} submitLabel={t("bidding.step_back")} reasonHint={t("bidding.step_back_hint")} />}
            </div>
          )}
        </div>
      </Card>

      <Card title={t("bidding.my_bid")} description={t("bidding.my_bid_text")}>
        {!bid ? <EmptyState icon="envelope-paper" title={t("bidding.no_own_bid")} /> : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse" data-own-bid={bid.status}>
              <thead><tr><th className={tableHead}>{t("offers.col_version")}</th><th className={tableHead}>{t("offers.cmp_rent")}</th><th className={tableHead}>{t("bidding.col_received")}</th></tr></thead>
              <tbody>
                {bid.versions.map((v) => (
                  <tr key={v.id} data-bid-version={v.versionNo} data-version-state={v.state} className={cx(v.state !== "current" && v.state !== "agreed" && "text-abu")}>
                    <td className={tableCell}><span className="font-semibold">{t("offers.version", { version: v.versionNo })}</span> <VersionStateBadge state={v.state} t={t} /></td>
                    <td className={tableCell}><span className="tabular-nums" data-bid-rent={v.annualRent}>{formatCurrency(v.annualRent, t.locale)}</span> <span className="text-xs text-abu">{t("offers.per_year")}</span>
                      {v.units.length > 1 && v.units.map((u) => <span key={u.unitId} className="block text-xs text-abu">{r.units.find((x) => x.unitId === u.unitId)?.code}: {formatCurrency(u.annualRent, t.locale)}</span>)}</td>
                    <td className={tableCell}>{formatDateTime(v.receivedAt, t.locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {view.can.bid && (
          <div className="mt-4 max-w-2xl" data-bid-form>
            <SpecForm action={sendBid} hidden={{ roundId: r.id }} idPrefix="bid" variant="garis" summary={t.dynamic(bid?.status === "open" ? "bidding.revise_bid" : "bidding.send_bid")} submitLabel={t.dynamic(bid?.status === "open" ? "bidding.revise_bid" : "bidding.send_bid")}
              intro={t("bidding.bid_intro", { at: formatDateTime(r.deadline, t.locale) })}
              fields={[
                ...r.units.map((u) => ({ name: `rent.${u.unitId}`, label: t("bidding.field_rent", { unit: u.code }), kind: "number" as const, required: true, value: rentOf(u.unitId), hint: r.minAnnualRent !== null && r.units.length === 1 ? t("bidding.field_rent_min", { amount: formatCurrency(r.minAnnualRent, t.locale) }) : t("bidding.field_rent_hint") })),
                { name: "note", label: t("pipeline.note"), kind: "textarea" as const, maxLength: 1000 },
              ]} />
          </div>
        )}
        {(view.can.withdrawBid || view.can.decline) && (
          <div className="mt-3 grid gap-2">
            {view.can.withdrawBid && <ReasonAction action={takeBackBid} fields={{ roundId: r.id }} idPrefix="bid-withdraw" summary={t("bidding.withdraw_bid")} submitLabel={t("bidding.withdraw_bid")} reasonHint={t("bidding.withdraw_bid_hint")} />}
            {view.can.decline && <ReasonAction action={declineRound} fields={{ roundId: r.id }} idPrefix="decline" summary={t("bidding.decline")} submitLabel={t("bidding.decline")} reasonHint={t("bidding.decline_hint")} />}
          </div>
        )}
      </Card>
    </>
  );
}
