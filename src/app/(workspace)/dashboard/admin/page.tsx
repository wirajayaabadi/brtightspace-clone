import { changeAccountStatus, inviteUser, resendInvite, sendAccountReset } from "@/app/actions/workspace";
import { Alert, Card, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { InlineAction, InviteForm, ReasonAction } from "@/components/workspace/forms";
import { StatusBadge, SyntheticBadge } from "@/components/workspace/parts";
import { requestContext, requireRole } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { listAccounts, PAGE_ROLES, ROLES } from "@/modules/platform/index";
import { formatDateTime } from "@/shared/i18n/index";

/**
 * Technical administration of accounts (ADM-01): invite, resend, deactivate, reactivate, send a
 * reset link. The administrator sets no password for anyone and has no business rights.
 */
export default async function AccountsPage() {
  const actor = await requireRole([...PAGE_ROLES["/dashboard/admin"]], "/dashboard/admin");
  const t = await getT();
  const accounts = await listAccounts(actor, await requestContext());
  return (
    <>
      <PageHeader title={t("workspace.nav.accounts")} description={t("accounts.intro")} />
      <div className="mb-6"><Alert tone="info" title={t("accounts.scope_title")}>{t("accounts.scope_text")}</Alert></div>
      <Card title={t("accounts.invite_title")} description={t("accounts.invite_text")} className="mb-6">
        <InviteForm action={inviteUser} roles={[...ROLES]} />
      </Card>
      <Card title={t("accounts.list_title", { count: accounts.length })}>
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[860px] border-collapse">
            <thead><tr><th className={tableHead}>{t("field.name")}</th><th className={tableHead}>{t("field.role")}</th><th className={tableHead}>{t("account.organization")}</th><th className={tableHead}>{t("accounts.state")}</th><th className={tableHead}>{t("accounts.created")}</th><th className={tableHead}>{t("common.actions")}</th></tr></thead>
            <tbody>
              {accounts.map((a) => {
                const self = a.id === actor.accountId;
                return (
                  <tr key={a.id} data-account-email={a.email}>
                    <td className={tableCell}><span className="font-semibold text-malam">{a.name}</span> {a.isSynthetic && <SyntheticBadge t={t} />}<span className="block text-xs text-abu">{a.email}</span></td>
                    <td className={tableCell}>{t.dynamic(`role.${a.role}`)}</td>
                    <td className={tableCell}>{a.organizationName ?? "–"}{a.isPic && <span className="block text-xs text-abu">{t("account.pic")}</span>}</td>
                    <td className={tableCell}><StatusBadge group="account" status={a.state} t={t} />{a.state === "invited" && a.invitationExpiresAt && <span className="mt-1 block text-xs text-abu">{t("accounts.invite_expires", { date: formatDateTime(a.invitationExpiresAt, t.locale) })}</span>}</td>
                    <td className={`${tableCell} whitespace-nowrap`}>{formatDateTime(a.createdAt, t.locale)}</td>
                    <td className={tableCell}>
                      <div className="flex min-w-[190px] flex-col items-start gap-2">
                        {a.state === "invited" && <InlineAction action={resendInvite} fields={{ accountId: a.id }} pendingLabel={t("common.sending")}>{t("accounts.resend_invite")}</InlineAction>}
                        {a.state === "active" && <InlineAction action={sendAccountReset} fields={{ accountId: a.id }} pendingLabel={t("common.sending")}>{t("accounts.send_reset")}</InlineAction>}
                        {a.state === "active" && !self && <ReasonAction action={changeAccountStatus} fields={{ accountId: a.id, active: "false", version: a.version }} idPrefix={`off-${a.id}`} summary={t("accounts.deactivate")} submitLabel={t("accounts.deactivate")} />}
                        {a.state === "deactivated" && <ReasonAction action={changeAccountStatus} fields={{ accountId: a.id, active: "true", version: a.version }} idPrefix={`on-${a.id}`} summary={t("accounts.reactivate")} submitLabel={t("accounts.reactivate")} variant="utama" />}
                        {self && <span className="text-xs text-abu">{t("accounts.self")}</span>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
