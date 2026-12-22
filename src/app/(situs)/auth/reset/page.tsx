import type { Metadata } from "next";
import AuthShell from "@/components/auth/AuthShell";
import { ResetForm } from "@/components/auth/AuthForms";
import { Card } from "@/components/ui/basics";
import { satu } from "@/lib/format";
import { getT } from "@/lib/i18n";

export const metadata: Metadata = { title: "Atur ulang password" };

async function Content({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const token = satu((await searchParams).token);
  const t = await getT();
  return <Card title={t("reset.title")}><ResetForm token={token} /></Card>;
}

export default function ResetPage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return <AuthShell><Content searchParams={props.searchParams} /></AuthShell>;
}
