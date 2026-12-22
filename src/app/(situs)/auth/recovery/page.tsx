import type { Metadata } from "next";
import AuthShell from "@/components/auth/AuthShell";
import { RecoveryForm } from "@/components/auth/AuthForms";
import { Card } from "@/components/ui/basics";
import { getT } from "@/lib/i18n";
import { config } from "@/shared/config";

export const metadata: Metadata = { title: "Lupa password" };

async function Content() {
  const t = await getT();
  return <Card title={t("recovery.title")}><RecoveryForm mailboxEnabled={config().sandboxMailboxEnabled} /></Card>;
}

export default function RecoveryPage() {
  return <AuthShell><Content /></AuthShell>;
}
