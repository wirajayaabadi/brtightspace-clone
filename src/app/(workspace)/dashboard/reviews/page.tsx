import { decideClaim, decideTransfer, endMandate } from "@/app/actions/workspace";
import { Alert, Badge, Card, EmptyState, Facts, PageHeader } from "@/components/ui/basics";
import { DecisionForm, ReasonAction } from "@/components/workspace/forms";
import { StatusBadge, SyntheticBadge, VerificationBadge } from "@/components/workspace/parts";
import { requestContext, requireRole } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { can, listClaimsForReview, listMandates, listTransfersForReview, PAGE_ROLES } from "@/modules/platform/index";
import { formatDate, formatDateTime } from "@/shared/i18n/index";

/**
 * NFR review queue: organisation and station claims, PIC transfers (Manager only) and mandates.
 * A decision always carries a reason and is written to the audit trail. An approval here is a
 * governance decision; it does not replace the commercial authority of the parties (business rule 24).
 */
export default async function ReviewsPage() {
  const actor = await requireRole([...PAGE_ROLES["/dashboard/reviews"]], "/dashboard/reviews");
  const t = await getT();
  const ctx = await requestContext();
  const claims = await listClaimsForReview(actor, "submitted", ctx);
  const reviewsTransfers = can(actor, "pic_transfer.review");
  const transfers = reviewsTransfers ? (await listTransfersForReview(actor, ctx)).filter((x) => x.status === "requested" || x.status === "accepted") : [];
  const mandates = (await listMandates(actor)).filter((m) => m.status === "active");

  return (
    <>
      <PageHeader title={t("workspace.nav.reviews")} description={t("reviews.intro")} />
      <div className="grid gap-6">
        <Card title={t("reviews.claims_title", { count: claims.length })} description={t("reviews.claims_text")}>
          {claims.length === 0 ? <EmptyState icon="clipboard-check" title={t("reviews.no_claim")} /> : (
            <ul className="space-y-4">
              {claims.map((c) => (
                <li key={c.id} className="rounded-md border border-garis p-4" data-claim-kind={c.kind} data-claim-organization={c.organization.name}>
                  <div className="mb-3 flex flex-wrap items-center gap-2">
                    <Badge tone="info">{t.dynamic(`reviews.kind_${c.kind}`)}</Badge>
                    <span className="font-semibold text-malam">{c.organization.name}</span>
                    <VerificationBadge status={c.organization.verification} t={t} />
                    <span className="text-sm text-abu">{formatDateTime(c.createdAt, t.locale)}</span>
                  </div>
                  <Facts items={[
                    { label: t("reviews.claimant"), value: <>{c.claimant.name} <span className="text-abu">({c.claimant.email})</span></> },
                    ...(c.station ? [{ label: "SPBU", value: <>{c.station.number} · {c.station.name}{c.station.city ? ` · ${c.station.city}` : ""} {c.station.isSynthetic && <SyntheticBadge t={t} />}</> }] : []),
                    { label: t("reviews.evidence"), value: <span className="whitespace-pre-line">{c.evidenceNote}</span> },
                  ]} />
                  <div className="my-3 space-y-2">
                    {c.lookalikeOrganizations > 0 && <Alert tone="warning">{t("reviews.lookalikes", { count: c.lookalikeOrganizations })}</Alert>}
                    {c.competingClaims > 0 && <Alert tone="warning">{t("reviews.competing", { count: c.competingClaims })}</Alert>}
                    {c.station?.numberConflict && <Alert tone="danger">{t("stations.number_conflict_text")}</Alert>}
                  </div>
                  <DecisionForm action={decideClaim} fields={{ claimId: c.id, version: c.version }} idPrefix={`claim-${c.id}`} acceptValue="accept" acceptLabel={t("reviews.accept")} rejectLabel={t("reviews.reject")} withValidity={c.kind === "station_mandate"} />
                </li>
              ))}
            </ul>
          )}
        </Card>

        {reviewsTransfers && (
          <Card title={t("reviews.transfers_title", { count: transfers.length })} description={t("reviews.transfers_text")}>
            {transfers.length === 0 ? <EmptyState icon="arrow-left-right" title={t("reviews.no_transfer")} /> : (
              <ul className="space-y-4">
                {transfers.map((x) => (
                  <li key={x.id} className="rounded-md border border-garis p-4" data-transfer-status={x.status} data-transfer-organization={x.organization.name}>
                    <div className="mb-3 flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-malam">{x.organization.name}</span>
                      <StatusBadge group="transfer" status={x.status} t={t} />
                      <span className="text-sm text-abu">{formatDateTime(x.createdAt, t.locale)}</span>
                    </div>
                    <Facts items={[
                      { label: t("reviews.current_pic"), value: <>{x.currentPic.name} <span className="text-abu">({x.currentPic.email})</span></> },
                      { label: t("reviews.successor"), value: <>{x.successor.name} <span className="text-abu">({x.successor.email})</span></> },
                      { label: t("reviews.successor_proof"), value: x.acceptedAt ? t("reviews.successor_accepted", { date: formatDateTime(x.acceptedAt, t.locale) }) : t("reviews.successor_waiting") },
                      { label: t("reviews.evidence"), value: <span className="whitespace-pre-line">{x.evidenceNote}</span> },
                    ]} />
                    <div className="mt-3">
                      <DecisionForm action={decideTransfer} fields={{ transferId: x.id, version: x.version }} idPrefix={`transfer-${x.id}`} acceptValue="approve" acceptLabel={t("reviews.approve_transfer")} rejectLabel={t("reviews.reject")}
                        canAccept={x.status === "accepted"} acceptBlockedNote={t("reviews.approve_blocked")} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}

        <Card title={t("reviews.mandates_title", { count: mandates.length })} description={t("reviews.mandates_text")}>
          {mandates.length === 0 ? <EmptyState icon="key" title={t("stations.no_mandate")} /> : (
            <ul className="divide-y divide-garis/70">
              {mandates.map((m) => (
                <li key={m.id} className="flex flex-wrap items-start justify-between gap-3 py-3" data-mandate-station={m.station.number}>
                  <div className="min-w-0">
                    <p className="font-semibold text-malam">SPBU {m.station.number} · {m.station.name} {m.station.isSynthetic && <SyntheticBadge t={t} />}</p>
                    <p className="text-sm text-abu">{m.organizationName} · {t("mandate.holder", { name: m.holderName })}</p>
                    <p className="text-sm text-abu">{t("mandate.validity", { from: formatDate(m.startsAt, t.locale), until: m.endsAt ? formatDate(m.endsAt, t.locale) : t("mandate.until_revoked") })}</p>
                  </div>
                  <div className="w-full max-w-sm"><ReasonAction action={endMandate} fields={{ mandateId: m.id }} idPrefix={`revoke-${m.id}`} summary={t("mandate.revoke")} submitLabel={t("mandate.revoke")} /></div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
