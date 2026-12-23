import Link from "next/link";
import { Alert, Badge, Card, EmptyState, PageHeader } from "@/components/ui/basics";
import { readable } from "@/lib/access";
import { requestContext, requireRole } from "@/lib/auth";
import { cx } from "@/lib/gaya";
import { getT } from "@/lib/i18n";
import { listThreads } from "@/modules/pipeline/index";
import { PAGE_ROLES } from "@/modules/platform/index";
import { formatDateTime } from "@/shared/i18n/index";

/** Inbox (MSG-01): the conversations the reader takes part in, latest first. A conversation is opened from an opportunity. */
export default async function InboxPage() {
  const actor = await requireRole([...PAGE_ROLES["/dashboard/inbox"]], "/dashboard/inbox");
  const t = await getT();
  const threads = (await readable(async () => listThreads(actor, {}, await requestContext()))) ?? [];
  return (
    <div data-inbox data-unread={threads.reduce((n, x) => n + x.unread, 0)}>
      <PageHeader title={t("workspace.nav.inbox")} description={t("inbox.intro")} />
      <div className="grid gap-6">
        <Alert tone="info">{t("inbox.not_approval")}</Alert>
        <Card title={t("inbox.list_title", { count: threads.length })}>
          {threads.length === 0 ? <EmptyState icon="chat-dots" title={t("inbox.empty")}>{t("inbox.empty_text")}</EmptyState> : (
            <ul className="space-y-2" data-thread-list>
              {threads.map((x) => (
                <li key={x.id} data-thread={x.subject} data-thread-unread={x.unread}>
                  <Link href={`/dashboard/inbox/${x.id}`} className="block rounded-md border border-garis p-3 hover:bg-[#f6f8fb]">
                    <span className="flex flex-wrap items-center gap-2"><span className={cx("text-sm", x.unread > 0 ? "font-bold text-malam" : "font-semibold")}>{x.subject}</span>{x.unread > 0 && <Badge tone="info">{t("inbox.unread", { count: x.unread })}</Badge>}{x.closed && <Badge tone="neutral">{t("inbox.closed")}</Badge>}</span>
                    <span className="mt-1 block text-xs text-abu">{x.opportunityLabel} • {t("inbox.participants", { count: x.participants })}{x.lastMessageAt && <> • {formatDateTime(x.lastMessageAt, t.locale)}</>}</span>
                    {x.lastBody && <span className="mt-1 block truncate text-sm">{x.lastAuthor}: {x.lastBody}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
