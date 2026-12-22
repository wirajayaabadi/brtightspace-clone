import { changeMyPassword, endOtherSessions, endSession } from "@/app/actions/workspace";
import { Badge, Card, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { InlineAction, PasswordForm } from "@/components/workspace/forms";
import { requireWorkspaceActor } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { listSessions, PASSWORD_MIN } from "@/modules/platform/index";
import { formatDateTime } from "@/shared/i18n/index";

/** Reduces a user-agent string to a short, readable device label. */
function deviceLabel(userAgent: string | null, unknown: string): string {
  if (!userAgent) return unknown;
  const browser = /Edg\//.test(userAgent) ? "Edge" : /Chrome\//.test(userAgent) ? "Chrome" : /Firefox\//.test(userAgent) ? "Firefox" : /Safari\//.test(userAgent) ? "Safari" : null;
  const system = /Windows/.test(userAgent) ? "Windows" : /Android/.test(userAgent) ? "Android" : /iPhone|iPad/.test(userAgent) ? "iOS" : /Mac OS X/.test(userAgent) ? "macOS" : /Linux/.test(userAgent) ? "Linux" : null;
  return [browser, system].filter(Boolean).join(" · ") || unknown;
}

export default async function SecurityPage() {
  const actor = await requireWorkspaceActor("/dashboard/security");
  const t = await getT();
  const sessions = await listSessions(actor);
  return (
    <>
      <PageHeader title={t("workspace.nav.security")} description={t("security.intro")} />
      <div className="grid gap-6">
        <Card title={t("security.change_password")}>
          <PasswordForm action={changeMyPassword} min={PASSWORD_MIN} />
        </Card>
        <Card title={t("security.sessions_title")} description={t("security.sessions_text")}
          actions={sessions.length > 1 ? <InlineAction action={endOtherSessions}>{t("security.end_others")}</InlineAction> : undefined}>
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse">
              <thead><tr><th className={tableHead}>{t("security.device")}</th><th className={tableHead}>{t("security.signed_in")}</th><th className={tableHead}>{t("security.last_seen")}</th><th className={tableHead}>{t("security.expires")}</th><th className={tableHead}><span className="sr-only">{t("common.actions")}</span></th></tr></thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id} data-session={s.current ? "current" : "other"}>
                    <td className={tableCell}>{deviceLabel(s.userAgent, t("security.unknown_device"))} {s.current && <Badge tone="success">{t("security.this_session")}</Badge>}</td>
                    <td className={tableCell}>{formatDateTime(s.createdAt, t.locale)}</td>
                    <td className={tableCell}>{formatDateTime(s.lastSeenAt, t.locale)}</td>
                    <td className={tableCell}>{formatDateTime(s.expiresAt, t.locale)}</td>
                    <td className={tableCell}>{!s.current && <InlineAction action={endSession} fields={{ sessionId: s.id }}>{t("security.end_session")}</InlineAction>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </>
  );
}
