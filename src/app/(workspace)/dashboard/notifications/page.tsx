import Link from "next/link";
import { readNotifications } from "@/app/actions/workspace";
import { Card, EmptyState, PageHeader } from "@/components/ui/basics";
import { InlineAction } from "@/components/workspace/forms";
import { requireWorkspaceActor } from "@/lib/auth";
import { cx } from "@/lib/gaya";
import { getT } from "@/lib/i18n";
import { listNotifications } from "@/modules/platform/index";
import { formatDateTime } from "@/shared/i18n/index";

/** In-app notifications. The text is rendered from a message key, so it follows the chosen language. */
export default async function NotificationsPage() {
  const actor = await requireWorkspaceActor("/dashboard/notifications");
  const t = await getT();
  const items = await listNotifications(actor);
  const unread = items.filter((n) => !n.readAt).length;
  return (
    <>
      <PageHeader title={t("workspace.nav.notifications")} description={t("notifications.intro")}
        actions={unread > 0 ? <InlineAction action={readNotifications}>{t("notifications.mark_all")}</InlineAction> : undefined} />
      <Card>
        {items.length === 0 ? <EmptyState icon="bell-slash" title={t("notifications.empty")}>{t("notifications.empty_text")}</EmptyState> : (
          <ul className="divide-y divide-garis/70">
            {items.map((n) => (
              <li key={n.id} className="flex flex-wrap items-start gap-3 py-3" data-notification={n.readAt ? "read" : "unread"}>
                <span className={cx("mt-2 size-2 shrink-0 rounded-full", n.readAt ? "bg-garis" : "bg-merah")} aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className={cx("text-base", !n.readAt && "font-semibold text-malam")}>{t.dynamic(n.messageKey, n.params)}{!n.readAt && <span className="sr-only"> ({t("notifications.unread")})</span>}</p>
                  <p className="text-xs text-abu">{formatDateTime(n.createdAt, t.locale)}</p>
                </div>
                {n.link && <Link href={n.link} className="text-sm font-semibold text-tautan hover:underline">{t("notifications.open")}</Link>}
                {!n.readAt && <InlineAction action={readNotifications} fields={{ notificationId: n.id }}>{t("notifications.mark_one")}</InlineAction>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
