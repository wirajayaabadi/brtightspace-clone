import { Badge, Card, EmptyState, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { requestContext, requireRole } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { listAuditEvents, PAGE_ROLES } from "@/modules/platform/index";
import { formatDateTime } from "@/shared/i18n/index";

/** Audit trail (ADM-02). The administrator sees technical events, the Manager sees review decisions. */
export default async function AuditPage() {
  const actor = await requireRole([...PAGE_ROLES["/dashboard/audit"]], "/dashboard/audit");
  const t = await getT();
  const events = await listAuditEvents(actor, 100, await requestContext());
  return (
    <>
      <PageHeader title={t("workspace.nav.audit")} description={t.dynamic(`audit.intro_${actor.role}`)} />
      <Card>
        {events.length === 0 ? <EmptyState icon="journal" title={t("audit.empty")} /> : (
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse">
              <thead><tr><th className={tableHead}>{t("audit.time")}</th><th className={tableHead}>{t("audit.actor")}</th><th className={tableHead}>{t("audit.action")}</th><th className={tableHead}>{t("audit.object")}</th><th className={tableHead}>{t("audit.outcome")}</th><th className={tableHead}>{t("field.reason")}</th></tr></thead>
              <tbody>
                {events.map((e) => (
                  <tr key={e.id}>
                    <td className={`${tableCell} whitespace-nowrap`}>{formatDateTime(e.recordedAt, t.locale)}</td>
                    <td className={tableCell}>{e.actorName ?? t("audit.no_actor")}{e.actorRole && <span className="block text-xs text-abu">{t.dynamic(`role.${e.actorRole}`, undefined, e.actorRole)}</span>}</td>
                    <td className={tableCell}><code className="text-[13px]">{e.action}</code></td>
                    <td className={tableCell}>{e.objectType}{e.objectId && <span className="block text-xs text-abu">{e.objectId.slice(0, 8)}</span>}</td>
                    <td className={tableCell}><Badge tone={e.outcome === "success" ? "success" : "danger"}>{t.dynamic(`audit.outcome_${e.outcome}`, undefined, e.outcome)}</Badge></td>
                    <td className={tableCell}>{e.reason ?? "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
