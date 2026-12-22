import { saveAccountProfile } from "@/app/actions/workspace";
import { Card, Facts, PageHeader } from "@/components/ui/basics";
import { AccountProfileForm } from "@/components/workspace/forms";
import { requireWorkspaceActor } from "@/lib/auth";
import { getT } from "@/lib/i18n";

export default async function AccountPage() {
  const actor = await requireWorkspaceActor("/dashboard/account");
  const t = await getT();
  return (
    <>
      <PageHeader title={t("workspace.nav.account")} description={t("account.intro")} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title={t("account.profile_title")}>
          <AccountProfileForm action={saveAccountProfile} name={actor.name} locale={actor.locale} />
        </Card>
        <Card title={t("account.identity_title")} description={t("account.identity_text")}>
          <Facts items={[
            { label: t("field.email"), value: actor.email },
            { label: t("field.role"), value: t.dynamic(`role.${actor.role}`) },
            { label: t("account.organization"), value: actor.organizationName ?? t("common.not_provided") },
            ...(actor.organizationId ? [{ label: t("account.pic"), value: t(actor.isPic ? "common.yes" : "common.no") }] : []),
          ]} />
        </Card>
      </div>
    </>
  );
}
