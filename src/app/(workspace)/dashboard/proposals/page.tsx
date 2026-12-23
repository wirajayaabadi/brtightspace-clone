import Link from "next/link";
import { Alert, Badge, Card, EmptyState, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { ProposalStateBadge } from "@/components/workspace/pipeline";
import { SyntheticBadge } from "@/components/workspace/parts";
import { readable } from "@/lib/access";
import { requestContext, requireRole } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { listProposals } from "@/modules/pipeline/index";
import { PAGE_ROLES } from "@/modules/platform/index";
import { formatDateTime } from "@/shared/i18n/index";

/**
 * Proposals (PRP-01 .. PRP-03). NFR sees every version it wrote, with those that need another
 * look first. A Corporate Tenant sees the versions that were sent to its organisation.
 */
export default async function ProposalsPage() {
  const actor = await requireRole([...PAGE_ROLES["/dashboard/proposals"]], "/dashboard/proposals");
  const t = await getT();
  const all = (await readable(async () => listProposals(actor, {}, await requestContext()))) ?? [];
  const nfr = actor.role !== "tenant";
  const review = all.filter((p) => p.needsReview);
  return (
    <div data-proposals>
      <PageHeader title={t("workspace.nav.proposals")} description={t.dynamic(nfr ? "proposals.intro_nfr" : "proposals.intro_tenant")} />
      <div className="grid gap-6">
        {nfr && review.length > 0 && (
          <Alert tone="warning" title={t("proposals.review_title", { count: review.length })}>
            <ul className="list-disc pl-4" data-review-queue>{review.map((p) => <li key={p.id}><Link href={`/dashboard/proposals/${p.id}`} className="font-semibold text-tautan hover:underline">{p.title}</Link> • {t("proposals.version", { version: p.version })}</li>)}</ul>
          </Alert>
        )}
        <Card title={t("proposals.list_title", { count: all.length })} description={nfr ? t("proposals.list_text_nfr") : undefined}>
          {all.length === 0 ? <EmptyState icon="file-earmark-richtext" title={t("proposals.empty")}>{t.dynamic(nfr ? "proposals.empty_text_nfr" : "proposals.empty_text_tenant")}</EmptyState> : (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse" data-proposal-list>
                <thead><tr><th className={tableHead}>{t("proposals.col_proposal")}</th>{nfr && <th className={tableHead}>{t("proposals.col_recipient")}</th>}<th className={tableHead}>{t("proposals.col_state")}</th><th className={tableHead}>{t("proposals.col_responses")}</th><th className={tableHead}>{t("proposals.col_sent")}</th><th className={tableHead}></th></tr></thead>
                <tbody>
                  {all.map((p) => (
                    <tr key={p.id} data-proposal={p.title} data-proposal-state={p.status} data-version={p.version}>
                      <td className={tableCell}><span className="font-semibold">{p.title}</span> <span className="text-xs text-abu">{t("proposals.version", { version: p.version })}</span>{p.synthetic && <> <SyntheticBadge t={t} /></>}{p.needsReview && <> <Badge tone="warning">{t("proposals.needs_review")}</Badge></>}</td>
                      {nfr && <td className={tableCell}>{p.recipientName}</td>}
                      <td className={tableCell}><ProposalStateBadge state={p.status} t={t} /></td>
                      <td className={tableCell}>{t("proposals.response_counts", { locations: p.locations, pending: p.pending, accepted: p.accepted, rejected: p.rejected, revision: p.revision })}</td>
                      <td className={tableCell}>{p.sentAt ? formatDateTime(p.sentAt, t.locale) : <span className="text-abu">{t("proposals.not_sent")}</span>}</td>
                      <td className={tableCell}><Link href={`/dashboard/proposals/${p.id}`} className="font-semibold text-tautan hover:underline">{t("common.open")}</Link></td>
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
