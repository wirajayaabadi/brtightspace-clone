import Link from "next/link";
import { changeLifecycle, mergePartner, proposeStrategicBrand, undoMerge } from "@/app/actions/commercial";
import { Alert, Badge, Card, EmptyState, Facts, PageHeader } from "@/components/ui/basics";
import { BrandTree } from "@/components/workspace/BrandTree";
import { LIFECYCLE_TONES, NoAccess } from "@/components/workspace/commercial";
import { ReasonAction } from "@/components/workspace/forms";
import { SyntheticBadge, VerificationBadge } from "@/components/workspace/parts";
import { SpecForm } from "@/components/workspace/SpecForm";
import { readable } from "@/lib/access";
import { requestContext, requireRole } from "@/lib/auth";
import { satu } from "@/lib/format";
import { tombol } from "@/lib/gaya";
import { getT } from "@/lib/i18n";
import { getPartner, listBrands, previewMerge, previewRevert } from "@/modules/partner/index";
import { PAGE_ROLES } from "@/modules/platform/index";
import { formatDate, formatDateTime } from "@/shared/i18n/index";

/**
 * One partner as NFR sees it: where the record came from, its stage, its brands and formats,
 * records that look like the same company, and the merges done. A merge moves brands and source
 * keys only, never accounts, and can be reverted after its impact was read.
 */
export default async function PartnerPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const actor = await requireRole([...PAGE_ROLES["/dashboard/partners"]], `/dashboard/partners/${id}`);
  const t = await getT();
  const ctx = await requestContext();
  const partner = await readable(() => getPartner(actor, id, ctx));
  if (!partner) return <NoAccess t={t} back="/dashboard/partners" backLabel={t("partners.back")} />;
  const query = await searchParams;
  const officer = actor.role === "officer";
  const brands = await listBrands(actor, partner.id, ctx, { includeArchived: true });
  const mergeWith = satu(query.gabung);
  const impact = officer && mergeWith ? await readable(() => previewMerge(actor, partner.id, mergeWith, ctx)) : null;
  const revertId = satu(query.batal);
  const revert = officer && revertId ? await readable(() => previewRevert(actor, revertId, ctx)) : null;
  const here = `/dashboard/partners/${partner.id}`;

  return (
    <>
      <PageHeader title={<>{partner.name} {partner.isSynthetic && <SyntheticBadge t={t} />}</>} description={t.dynamic(`partners.kind.${partner.kind}`)}
        actions={<Link href="/dashboard/partners" className="text-sm font-semibold text-tautan hover:underline">{t("partners.back")}</Link>} />
      <div className="grid gap-6">
        {partner.mergedInto && (
          <Alert tone="warning" title={t("partners.merged_title")}>
            {t("partners.merged_text")} <Link href={`/dashboard/partners/${partner.mergedInto.id}`} className="font-semibold text-tautan hover:underline">{partner.mergedInto.name}</Link>
          </Alert>
        )}

        <Card title={t("partners.record_title")}>
          <Facts items={[
            { label: t("partners.lifecycle_label"), value: <><Badge tone={LIFECYCLE_TONES[partner.lifecycle]}>{t.dynamic(`partners.lifecycle.${partner.lifecycle}`)}</Badge> <span className="text-sm text-abu">{t.dynamic(`partners.lifecycle_help.${partner.lifecycle}`)}</span></> },
            { label: t("partners.verification"), value: <VerificationBadge status={partner.verification} t={t} /> },
            { label: t("partners.origin_label"), value: <>{t.dynamic(`partners.origin.${partner.origin}`, undefined, partner.origin)} · {formatDate(partner.createdAt, t.locale)}</> },
            { label: t("partners.members_count"), value: partner.members },
            { label: t("partners.note"), value: partner.note ?? <span className="text-abu italic">{t("common.unknown")}</span> },
            { label: t("partners.sources"), value: partner.sources.length === 0 ? <span className="text-abu italic">{t("partners.no_source")}</span> : (
              <ul className="space-y-0.5 text-sm">{partner.sources.map((s) => <li key={`${s.source}|${s.externalKey}`}><span className="font-semibold">{s.source}</span> · <span className="font-mono text-xs">{s.externalKey}</span>{s.batch ? ` · ${s.batch}` : ""}</li>)}</ul>
            ) },
          ]} />
          {officer && partner.lifecycle !== "merged" && (
            <SpecForm action={changeLifecycle} idPrefix="lifecycle" summary={t("partners.set_lifecycle")} submitLabel={t("common.save")} hidden={{ partnerId: partner.id }} intro={t("partners.set_lifecycle_text")} fields={[
              { name: "lifecycle", label: t("partners.lifecycle_label"), kind: "select", required: true, placeholder: t("common.choose"), options: (["registered", "active", "inactive"] as const).filter((v) => v !== partner.lifecycle).map((v) => ({ value: v, label: t.dynamic(`partners.lifecycle.${v}`) })) },
              { name: "reason", label: t("field.reason"), hint: t("field.reason_hint"), kind: "textarea", required: true, minLength: 5, maxLength: 500 },
            ]} />
          )}
        </Card>

        <Card title={t("partners.brands_title")} description={t.dynamic(partner.lifecycle === "prospect" ? "partners.brands_text_prospect" : "partners.brands_text_registered")}>
          <BrandTree brands={brands} organizationId={partner.id} editable={officer && partner.lifecycle === "prospect"} t={t}
            extra={(b) => officer && b.status === "active" && b.strategic === "none" ? (
              <div className="w-full max-w-sm"><ReasonAction action={proposeStrategicBrand} fields={{ brandId: b.id }} idPrefix={`strategic-${b.id}`} summary={t("partners.propose_strategic")} submitLabel={t("partners.propose_strategic")} variant="utama">{t("partners.propose_strategic_text")}</ReasonAction></div>
            ) : null} />
        </Card>

        {partner.lifecycle !== "merged" && (
          <Card title={t("partners.candidates_title", { count: partner.candidates.length })} description={t("partners.candidates_text")}>
            {partner.candidates.length === 0 ? <EmptyState icon="check2-circle" title={t("partners.no_candidate")} /> : (
              <ul className="divide-y divide-garis/70">
                {partner.candidates.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-3" data-candidate={c.name}>
                    <div><Link href={`/dashboard/partners/${c.id}`} className="font-semibold text-tautan hover:underline">{c.name}</Link> <Badge tone={LIFECYCLE_TONES[c.lifecycle]}>{t.dynamic(`partners.lifecycle.${c.lifecycle}`)}</Badge>
                      <span className="block text-xs text-abu">{t.dynamic(c.exact ? "partners.match_exact" : "partners.match_similar")}</span></div>
                    {officer && <Link href={`${here}?gabung=${c.id}#gabung`} className={tombol.garis}>{t("partners.preview_merge")}</Link>}
                  </li>
                ))}
              </ul>
            )}
            {impact && (
              <div id="gabung" className="mt-4 rounded-md border border-garis bg-[#f9fafc] p-4" data-merge-preview>
                <h3 className="font-semibold text-malam">{t("partners.merge_title", { merged: impact.merged.name, survivor: impact.survivor.name })}</h3>
                <p className="mt-1 text-sm text-abu">{t("partners.merge_text")}</p>
                <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
                  <li>{t("partners.merge_brands", { count: impact.brands.length })}{impact.brands.length > 0 && `: ${impact.brands.map((b) => `${b.name}${b.conflict ? ` (${t("partners.merge_conflict")})` : ""}`).join(", ")}`}</li>
                  <li>{t("partners.merge_formats", { formats: impact.formats, briefs: impact.briefs })}</li>
                  <li>{t("partners.merge_keys", { count: impact.sourceKeys })}</li>
                </ul>
                {impact.blockers.length > 0 ? (
                  <Alert tone="danger" title={t("partners.merge_blocked")}><ul className="list-disc pl-5">{impact.blockers.map((b) => <li key={b}>{t.dynamic(`partners.blocker.${b}`, undefined, b)}</li>)}</ul></Alert>
                ) : (
                  <div className="mt-3">
                    <SpecForm action={mergePartner} idPrefix="merge" variant="merah" submitLabel={t("partners.merge_submit")} hidden={{ survivorId: impact.survivor.id, mergedId: impact.merged.id }} fields={[
                      { name: "reason", label: t("field.reason"), hint: t("partners.merge_reason_hint"), kind: "textarea", required: true, minLength: 5, maxLength: 500 },
                    ]} />
                  </div>
                )}
                <p className="mt-2 text-sm"><Link href={`/dashboard/partners/${impact.merged.id}?gabung=${impact.survivor.id}#gabung`} className="font-semibold text-tautan hover:underline">{t("partners.merge_other_way")}</Link> · <Link href={here} className="font-semibold text-tautan hover:underline">{t("common.cancel")}</Link></p>
              </div>
            )}
          </Card>
        )}

        {partner.merges.length > 0 && (
          <Card title={t("partners.merges_title")} description={t("partners.merges_text")}>
            <ul className="divide-y divide-garis/70">
              {partner.merges.map((m) => (
                <li key={m.id} className="py-3" data-merge-status={m.status}>
                  <p className="font-semibold text-malam">
                    {t.dynamic(m.role === "survivor" ? "partners.merge_received" : "partners.merge_given")} <Link href={`/dashboard/partners/${m.other.id}`} className="text-tautan hover:underline">{m.other.name}</Link>{" "}
                    <Badge tone={m.status === "merged" ? "info" : "neutral"}>{t.dynamic(`partners.merge_status.${m.status}`)}</Badge>
                  </p>
                  <p className="text-sm text-abu">{formatDateTime(m.mergedAt, t.locale)} · {m.mergedBy ?? "–"} · {t("field.reason")}: {m.reason}</p>
                  {m.revertedAt && <p className="text-sm text-abu">{t("partners.reverted_on", { date: formatDateTime(m.revertedAt, t.locale) })} · {t("field.reason")}: {m.revertReason}</p>}
                  {officer && m.status === "merged" && m.role === "survivor" && revert?.mergeId !== m.id && <p className="mt-2"><Link href={`${here}?batal=${m.id}#batal`} className={tombol.garis}>{t("partners.preview_revert")}</Link></p>}
                  {revert?.mergeId === m.id && (
                    <div id="batal" className="mt-3 rounded-md border border-garis bg-[#f9fafc] p-4" data-revert-preview>
                      <h3 className="font-semibold text-malam">{t("partners.revert_title", { merged: revert.merged.name })}</h3>
                      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
                        <li>{t("partners.revert_brands", { count: revert.brandsReturning.length })}{revert.brandsReturning.length > 0 && `: ${revert.brandsReturning.map((b) => `${b.name}${b.changedSince ? ` (${t("partners.revert_changed")})` : ""}`).join(", ")}`}</li>
                        <li>{t("partners.merge_keys", { count: revert.sourceKeysReturning })}</li>
                      </ul>
                      {revert.blockers.length > 0 ? (
                        <Alert tone="danger" title={t("partners.revert_blocked")}><ul className="list-disc pl-5">{revert.blockers.map((b) => <li key={b}>{t.dynamic(`partners.blocker.${b}`, undefined, b)}</li>)}</ul></Alert>
                      ) : (
                        <div className="mt-3">
                          <SpecForm action={undoMerge} idPrefix="revert" variant="merah" submitLabel={t("partners.revert_submit")} hidden={{ mergeId: m.id }} fields={[
                            { name: "impactReviewed", label: t("partners.impact_reviewed"), kind: "check", required: true },
                            { name: "reason", label: t("field.reason"), hint: t("field.reason_hint"), kind: "textarea", required: true, minLength: 5, maxLength: 500 },
                          ]} />
                        </div>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </>
  );
}
