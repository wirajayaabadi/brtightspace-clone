import type { Metadata } from "next";
import { io } from "next/cache";
import { notFound } from "next/navigation";
import AuthShell from "@/components/auth/AuthShell";
import { Alert, Badge, Card, EmptyState } from "@/components/ui/basics";
import { satu } from "@/lib/format";
import { getT } from "@/lib/i18n";
import { listSandboxMail } from "@/modules/platform/index";
import { config } from "@/shared/config";
import { formatDateTime } from "@/shared/i18n/index";

export const metadata: Metadata = { title: "Kotak surat sandbox" };

/**
 * Local sandbox mailbox. No mail is ever sent from this prototype: verification, invitation and
 * reset mail is listed here instead. The page does not exist in production.
 */
async function Content({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const to = satu((await searchParams).to);
  await io();
  if (!config().sandboxMailboxEnabled) notFound();
  const t = await getT();
  const mails = await listSandboxMail(to || undefined);
  return (
    <Card title={t("mailbox.title")} description={t("mailbox.intro")}>
      <Alert tone="warning" title={t("mailbox.warning_title")}>{t("mailbox.warning_text")}</Alert>
      {to && <p className="mt-4 text-sm text-abu">{t("mailbox.filtered", { email: to })}</p>}
      {mails.length === 0 ? <div className="mt-4"><EmptyState icon="envelope" title={t("mailbox.empty")} /></div> : (
        <ul className="mt-4 space-y-3">
          {mails.map((m) => (
            <li key={m.id} className="rounded-md border border-garis p-3" data-mail-kind={m.kind} data-mail-to={m.to}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-malam">{t.dynamic(`mail.${m.kind}.subject`, m.params)}</span>
                <Badge tone="info">{formatDateTime(m.createdAt, t.locale)}</Badge>
              </div>
              <p className="text-sm text-abu">{t("mailbox.to")}: <code>{m.to}</code></p>
              <p className="mt-2 text-sm">{t.dynamic(`mail.${m.kind}.body`, { name: m.name, ...m.params, role: m.params.role ? t.dynamic(`role.${m.params.role}`) : "" })}</p>
              {m.link && <p className="mt-2"><a href={m.link} className="text-tautan underline" data-mail-link>{t.dynamic(`mail.${m.kind}.action`)}</a></p>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export default function MailboxPage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <AuthShell wide><Content searchParams={props.searchParams} /></AuthShell>;
}
