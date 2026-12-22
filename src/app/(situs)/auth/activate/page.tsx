import type { Metadata } from "next";
import Link from "next/link";
import AuthShell from "@/components/auth/AuthShell";
import { ActivateForm } from "@/components/auth/AuthForms";
import { Alert, Card } from "@/components/ui/basics";
import { satu } from "@/lib/format";
import { tombol } from "@/lib/gaya";
import { getT } from "@/lib/i18n";
import { inspectLink } from "@/modules/platform/index";
import { isAppError } from "@/shared/errors";

export const metadata: Metadata = { title: "Aktivasi akun" };

/** Landing page of a one-time link. Shows what the link does; nothing changes until the visitor confirms. */
async function Content({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const token = satu((await searchParams).token);
  const t = await getT();
  let link: Awaited<ReturnType<typeof inspectLink>> | null = null;
  try {
    link = await inspectLink(token);
  } catch (e) {
    if (!isAppError(e)) throw e;
  }
  if (!link) {
    return (
      <Card title={t("activate.title")}>
        <Alert tone="danger" title={t("error.link_invalid")}>{t("activate.invalid_help")}</Alert>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/auth/recovery" className={tombol.garis}>{t("login.forgot")}</Link>
          <Link href="/register" className={tombol.garis}>{t("login.register")}</Link>
        </div>
      </Card>
    );
  }
  return (
    <Card title={t.dynamic(`activate.title_${link.kind}`)}>
      <ActivateForm token={token} kind={link.kind as "verify_email" | "invitation" | "pic_transfer"} needsPassword={link.needsPassword} needsName={link.needsName} emailHint={link.emailHint} roleLabel={t.dynamic(`role.${link.role}`)} />
    </Card>
  );
}

export default function ActivatePage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <AuthShell><Content searchParams={props.searchParams} /></AuthShell>;
}
