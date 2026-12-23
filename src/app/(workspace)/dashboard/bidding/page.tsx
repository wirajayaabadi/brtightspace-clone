import Link from "next/link";
import { Card, EmptyState, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { RoundStateBadge } from "@/components/workspace/transactions";
import { readable } from "@/lib/access";
import { requestContext, requireRole } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { listRounds } from "@/modules/pipeline/index";
import { PAGE_ROLES } from "@/modules/platform/index";
import { formatDate, formatDateTime } from "@/shared/i18n/index";

/**
 * Invitation-based bidding (NEG-02 .. NEG-05). NFR reads every round, a dealer those of the
 * stations it holds the mandate for, a tenant those it was invited to once they are open. There is
 * no open bidding: a round is only ever seen by the people on its list.
 */
export default async function BiddingPage() {
  const actor = await requireRole([...PAGE_ROLES["/dashboard/bidding"]], "/dashboard/bidding");
  const t = await getT();
  const rounds = (await readable(async () => listRounds(actor, await requestContext()))) ?? [];
  const tenant = actor.role === "tenant";
  return (
    <div data-bidding>
      <PageHeader title={t("workspace.nav.bidding")} description={t.dynamic(tenant ? "bidding.intro_tenant" : "bidding.intro_organizer")} />
      <Card title={t("bidding.list_title", { count: rounds.length })} description={tenant ? undefined : t("bidding.list_text")}>
        {rounds.length === 0 ? <EmptyState icon="envelope-paper" title={t("bidding.empty")}>{t.dynamic(tenant ? "bidding.empty_text_tenant" : "bidding.empty_text_organizer")}</EmptyState> : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse" data-round-list>
              <thead><tr><th className={tableHead}>{t("bidding.col_round")}</th><th className={tableHead}>{t("bidding.col_object")}</th><th className={tableHead}>{t("bidding.col_deadline")}</th><th className={tableHead}>{t("bidding.col_state")}</th><th className={tableHead}></th></tr></thead>
              <tbody>
                {rounds.map((r) => (
                  <tr key={r.id} data-round={r.title} data-round-state={r.status}>
                    <td className={tableCell}><span className="font-semibold">{r.title}</span></td>
                    <td className={tableCell}>SPBU {r.stationNumber} • {t("bidding.unit_count", { count: r.units })}<span className="block text-xs text-abu">{r.stationName} • {formatDate(r.from, t.locale)} – {formatDate(r.to, t.locale)}</span></td>
                    <td className={tableCell}>{formatDateTime(r.deadline, t.locale)}</td>
                    <td className={tableCell}><RoundStateBadge state={r.status} t={t} />{r.outcome && <span className="block text-xs text-abu">{t.dynamic(`bidding.outcome.${r.outcome}`)}</span>}</td>
                    <td className={tableCell}><Link href={`/dashboard/bidding/${r.id}`} className="font-semibold text-tautan hover:underline">{t("common.open")}</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
