import { cancelTransfer, requestTransfer, saveBusinessProfile, withdrawMyClaim } from "@/app/actions/workspace";
import { Alert, Badge, Card, EmptyState, Facts, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { InlineAction, Level1Form, Level2Form, TransferRequestForm } from "@/components/workspace/forms";
import { StatusBadge, VerificationBadge } from "@/components/workspace/parts";
import { requireRole } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { BUSINESS_TYPES, can, DEALER_MODELS, getMyOrganization, LEVEL2_FIELDS, listMyClaims, listOrganizationTransfers, PAGE_ROLES, SCALES } from "@/modules/platform/index";
import { formatDate, formatDateTime, formatNumber } from "@/shared/i18n/index";

const asText = (v: unknown): string => (v === undefined || v === null ? "" : String(v));

/**
 * The actor's own organisation: verification status, members, business profile (Level 1 and 2)
 * and, for the PIC of a corporate tenant, the PIC transfer. Other organisations are never shown.
 */
export default async function OrganizationPage() {
  const actor = await requireRole([...PAGE_ROLES["/dashboard/organization"]], "/dashboard/organization");
  const role = actor.role as "tenant" | "dealer";
  const t = await getT();
  const organization = await getMyOrganization(actor);
  const claims = (await listMyClaims(actor)).filter((c) => c.kind !== "station_mandate");

  if (!organization) {
    return (
      <>
        <PageHeader title={t("workspace.nav.organization")} description={t("organization.pending_intro")} />
        <Card title={t("organization.claims_title")}>
          {claims.length === 0 ? <EmptyState icon="building" title={t("organization.no_claim")} /> : (
            <ul className="divide-y divide-garis/70">
              {claims.map((c) => (
                <li key={c.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-malam">{c.organization.name}</p>
                    <p className="text-sm text-abu">{t("organization.claim_sent", { date: formatDateTime(c.createdAt, t.locale) })}</p>
                    {c.decisionReason && <p className="mt-1 text-sm">{t("field.reason")}: {c.decisionReason}</p>}
                  </div>
                  <div className="flex flex-col items-end gap-2">
                    <StatusBadge group="claim" status={c.status} t={t} />
                    {c.status === "submitted" && <InlineAction action={withdrawMyClaim} fields={{ claimId: c.id }}>{t("stations.withdraw")}</InlineAction>}
                  </div>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-4 text-sm text-abu">{t("organization.pending_note")}</p>
        </Card>
      </>
    );
  }

  const canEdit = can(actor, "organization.profile.update", { organizationId: organization.id });
  const canTransfer = can(actor, "pic_transfer.request", { organizationId: organization.id });
  const transfers = role === "tenant" ? await listOrganizationTransfers(actor) : [];
  const openTransfer = transfers.find((x) => x.status === "requested" || x.status === "accepted");
  const level1: Record<string, string> = organization.profile ? { businessType: organization.profile.businessType, scale: organization.profile.scale, ...Object.fromEntries(Object.entries(organization.profile.level1).map(([k, v]) => [k, asText(v)])) } : {};
  const level2: Record<string, string> = Object.fromEntries(Object.entries(organization.profile?.level2 ?? {}).map(([k, v]) => [k, asText(v)]));
  const numeric = new Set(["outletCount", "stationCount"]);
  const snake = (k: string) => k.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);

  return (
    <>
      <PageHeader title={organization.name} description={t.dynamic(`organization.intro_${role}`)} actions={<VerificationBadge status={organization.verification} t={t} />} />
      {organization.verification === "unverified" && <div className="mb-6"><Alert tone="info" title={t("overview.unverified_title")}>{t("overview.unverified_text")}</Alert></div>}

      <div className="grid gap-6">
        <Card title={t("organization.identity_title")}>
          <Facts items={[
            { label: t("organization.kind"), value: t.dynamic(`organization.kind_${organization.kind}`) },
            { label: t("verification.label"), value: <>{t.dynamic(`verification.${organization.verification}`)}{organization.verifiedAt && <span className="text-abu"> · {formatDate(organization.verifiedAt, t.locale)}</span>}</> },
            { label: t("overview.profile_completion"), value: `${organization.completion.percent}%` },
          ]} />
        </Card>

        <Card title={t("organization.members_title")} description={t("organization.members_text")}>
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[480px] border-collapse">
              <thead><tr><th className={tableHead}>{t("field.name")}</th><th className={tableHead}>{t("field.email")}</th><th className={tableHead}>{t("organization.member_since")}</th></tr></thead>
              <tbody>
                {organization.members.map((m) => (
                  <tr key={m.accountId}>
                    <td className={tableCell}>{m.name} {m.isPic && <Badge tone="info" icon="person-check">{t("account.pic")}</Badge>}</td>
                    <td className={tableCell}>{m.email}</td>
                    <td className={tableCell}>{formatDate(m.since, t.locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card title={t("organization.level1_title")} description={t("organization.level1_text")}>
          {canEdit ? <Level1Form action={saveBusinessProfile} role={role} values={level1} businessTypes={[...BUSINESS_TYPES]} scales={[...SCALES]} dealerModels={[...DEALER_MODELS]} /> : (
            <Facts items={[
              { label: t.dynamic(`profile.business_type_${role}`), value: level1.businessType ? t.dynamic(`business_type.${level1.businessType}`) : t("common.not_provided") },
              { label: t("profile.scale"), value: level1.scale ? t.dynamic(`scale.${level1.scale}`) : t("common.not_provided") },
              role === "tenant" ? { label: t("profile.primary_brand"), value: level1.primaryBrand || t("common.not_provided") } : { label: t("profile.dealer_model"), value: level1.dealerModel ? t.dynamic(`dealer_model.${level1.dealerModel}`) : t("common.not_provided") },
              { label: t("profile.contact_phone"), value: level1.contactPhone || t("common.not_provided") },
            ]} />
          )}
        </Card>

        <Card title={t("organization.level2_title")} description={t("organization.level2_text")}>
          {canEdit ? <Level2Form action={saveBusinessProfile} role={role} values={level2} /> : (
            <Facts items={LEVEL2_FIELDS(role).map((k) => ({
              label: t.dynamic(`profile.${snake(k)}`),
              // An empty field is "not provided", never zero (business rule 13).
              value: level2[k] ? (numeric.has(k) ? formatNumber(Number(level2[k]), t.locale) : level2[k]) : <span className="text-abu">{t("common.not_provided")}</span>,
            }))} />
          )}
          <p className="mt-4 text-xs text-abu">{t("organization.level3_note")}</p>
        </Card>

        {role === "tenant" && (
          <Card title={t("transfer.title")} description={t("transfer.text")}>
            {transfers.length > 0 && (
              <ul className="mb-4 divide-y divide-garis/70">
                {transfers.map((x) => (
                  <li key={x.id} className="flex flex-wrap items-start justify-between gap-3 py-3" data-transfer-status={x.status}>
                    <div className="min-w-0">
                      <p className="font-semibold text-malam">{t("transfer.to", { name: x.successor.name, email: x.successor.email })}</p>
                      <p className="text-sm text-abu">{t("transfer.requested_at", { date: formatDateTime(x.createdAt, t.locale) })}</p>
                      <p className="text-sm">{t.dynamic(`transfer.help_${x.status}`)}</p>
                      {x.decisionReason && <p className="mt-1 text-sm">{t("field.reason")}: {x.decisionReason}</p>}
                    </div>
                    <div className="flex flex-col items-end gap-2">
                      <StatusBadge group="transfer" status={x.status} t={t} />
                      {canTransfer && (x.status === "requested" || x.status === "accepted") && <InlineAction action={cancelTransfer} fields={{ transferId: x.id }}>{t("transfer.cancel")}</InlineAction>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {canTransfer ? (openTransfer ? <p className="text-sm text-abu">{t("transfer.one_open")}</p> : <TransferRequestForm action={requestTransfer} />) : <p className="text-sm text-abu">{t("transfer.pic_only")}</p>}
          </Card>
        )}
      </div>
    </>
  );
}
