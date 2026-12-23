import Link from "next/link";
import { closeThreadAction, dropParticipant, inviteParticipant, readThread, sendMessage } from "@/app/actions/inbox";
import { Alert, Badge, Card, PageHeader } from "@/components/ui/basics";
import { NoAccess } from "@/components/workspace/commercial";
import { InlineAction } from "@/components/workspace/forms";
import { MessageForm } from "@/components/workspace/SimulationForm";
import { SpecForm } from "@/components/workspace/SpecForm";
import { readable } from "@/lib/access";
import { requestContext, requireRole } from "@/lib/auth";
import { cx } from "@/lib/gaya";
import { getT } from "@/lib/i18n";
import { FILE_MEDIA_TYPES, getThread, listEligibleParticipants } from "@/modules/pipeline/index";
import { PAGE_ROLES } from "@/modules/platform/index";
import { formatDateTime } from "@/shared/i18n/index";

/**
 * One conversation (MSG-01, MSG-02): its messages, who takes part, and the message box. Only
 * participants who are still a party of the opportunity get here. Nothing written here approves,
 * reserves or changes anything: formal steps are on the opportunity and on the proposal.
 */
export default async function ThreadPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireRole([...PAGE_ROLES["/dashboard/inbox"]], "/dashboard/inbox");
  const t = await getT();
  const { id } = await params;
  const ctx = await requestContext();
  const thread = await readable(async () => getThread(actor, id, { limit: 200 }, ctx));
  if (!thread) return <NoAccess t={t} back="/dashboard/inbox" backLabel={t("workspace.nav.inbox")} />;
  const unread = thread.messages.filter((m) => m.unread).length;
  const present = thread.participants.filter((p) => p.active);
  const invitable = thread.can.manage ? (await listEligibleParticipants(actor, thread.opportunityId, ctx)).filter((p) => !present.some((x) => x.id === p.id)) : [];
  return (
    <div data-thread-page={thread.id} data-closed={String(thread.closed)} data-unread={unread}>
      <PageHeader title={thread.subject} description={thread.opportunityLabel}
        actions={<span className="flex flex-wrap items-center gap-3 text-sm">{thread.closed && <Badge tone="neutral">{t("inbox.closed")}</Badge>}<Link href={`/dashboard/pipeline/${thread.opportunityId}`} className="font-semibold text-tautan hover:underline">{t("inbox.to_opportunity")}</Link><Link href="/dashboard/inbox" className="font-semibold text-tautan hover:underline">{t("workspace.nav.inbox")}</Link></span>} />
      <div className="grid gap-6">
        <Alert tone="info">{t("inbox.not_approval")}</Alert>
        <Card title={t("inbox.messages_title", { count: thread.messages.length })} actions={unread > 0 ? <InlineAction action={readThread} fields={{ threadId: thread.id }}>{t("inbox.mark_read", { count: unread })}</InlineAction> : undefined}>
          <ol className="grid gap-3" data-messages>
            {thread.messages.map((m) => (
              <li key={m.id} className={cx("max-w-2xl rounded-md border p-3", m.mine ? "ml-auto border-biru/30 bg-[#f1f6ff]" : "border-garis", m.unread && "border-l-4 border-l-biru")} data-message data-mine={String(m.mine)} data-message-unread={String(m.unread)}>
                <p className="text-xs text-abu"><strong className="text-malam">{m.author.name}</strong>{m.author.party && <> • {t.dynamic(`inbox.party.${m.author.party}`)}</>} • {formatDateTime(m.sentAt, t.locale)}</p>
                <p className="mt-1 text-sm whitespace-pre-line" data-body>{m.body}</p>
                {m.file && <p className="mt-2 text-sm"><a href={`/api/v1/files/${m.file.id}/content`} className="font-semibold text-tautan hover:underline" data-attachment={m.file.name}>{m.file.name}</a> <span className="text-xs text-abu">({Math.max(1, Math.round(m.file.size / 1024))} KB)</span></p>}
              </li>
            ))}
          </ol>
          {thread.nextCursor && <p className="mt-3 text-xs text-abu">{t("inbox.more_messages")}</p>}
          <div className="mt-4 max-w-2xl border-t border-garis pt-4">
            {thread.can.post ? <MessageForm action={sendMessage} threadId={thread.id} accept={Object.keys(FILE_MEDIA_TYPES).join(",")} /> : <p className="text-sm text-abu" data-thread-closed>{t("inbox.closed_text")}</p>}
          </div>
        </Card>
        <Card title={t("inbox.participants_title", { count: present.length })} description={t("inbox.participants_text")}>
          <ul className="grid gap-2 text-sm" data-participants>
            {thread.participants.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2" data-participant={p.name} data-active={String(p.active)} data-still-party={String(p.stillParty)}>
                <span className={cx("font-semibold", !p.active && "text-abu line-through")}>{p.name}</span><Badge tone="neutral">{t.dynamic(`inbox.party.${p.party}`)}</Badge>{p.organizationName && <span className="text-xs text-abu">{p.organizationName}</span>}
                {!p.active && <span className="text-xs text-abu">{t("inbox.left")}</span>}{p.active && !p.stillParty && <Badge tone="warning">{t("inbox.no_longer_party")}</Badge>}
                {p.active && p.lastReadAt && <span className="text-xs text-abu">{t("inbox.read_until", { date: formatDateTime(p.lastReadAt, t.locale) })}</span>}
                {p.active && present.length > 2 && (thread.can.manage || p.id === actor.accountId) && <InlineAction action={dropParticipant} fields={{ threadId: thread.id, account: p.id, self: String(p.id === actor.accountId) }}>{t.dynamic(p.id === actor.accountId ? "inbox.leave" : "inbox.remove")}</InlineAction>}
              </li>
            ))}
          </ul>
          {thread.can.manage && (
            <div className="mt-4 flex max-w-xl flex-col items-start gap-3" data-manage-thread>
              {invitable.length > 0 && <SpecForm action={inviteParticipant} hidden={{ threadId: thread.id }} idPrefix="invite" summary={t("inbox.invite")} submitLabel={t("inbox.invite")} variant="garis"
                fields={[{ name: "account", label: t("inbox.participant"), kind: "select", required: true, hint: t("inbox.invite_hint"), options: invitable.map((x) => ({ value: x.id, label: `${x.name} • ${t.dynamic(`inbox.party.${x.party}`)}${x.organizationName ? ` • ${x.organizationName}` : ""}` })) }]} />}
              <InlineAction action={closeThreadAction} fields={{ threadId: thread.id }}>{t("inbox.close")}</InlineAction>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
