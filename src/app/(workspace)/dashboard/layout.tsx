import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import I18nProvider from "@/components/I18nProvider";
import WorkspaceShell from "@/components/workspace/WorkspaceShell";
import { requireWorkspaceActor } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { NAV_SECTIONS, unreadNotificationCount, workspaceNavigation } from "@/modules/platform/index";
import { clientMessages } from "@/shared/i18n/client";

export const metadata: Metadata = { title: "Dashboard" };

/**
 * Commercial Workspace frame, shared by every role. The session is read here once per request
 * (`getActor` is cached); every page and every action checks it again on its own.
 */
async function Shell({ children }: { children: ReactNode }) {
  const actor = await requireWorkspaceActor();
  const t = await getT();
  const unread = await unreadNotificationCount(actor);
  const items = workspaceNavigation(actor).map((item) => ({ ...item, label: t.dynamic(`workspace.nav.${item.key}`) }));
  const sections = Object.fromEntries(NAV_SECTIONS.map((s) => [s, t.dynamic(`workspace.section.${s}`)]));
  return (
    <I18nProvider locale={t.locale} messages={clientMessages(t.locale)}>
      <WorkspaceShell items={items} sections={sections} unread={unread}
        user={{ name: actor.name, email: actor.email, roleLabel: t.dynamic(`role.${actor.role}`), organizationName: actor.organizationName, verification: actor.organizationVerification }}>
        {children}
      </WorkspaceShell>
    </I18nProvider>
  );
}

function ShellSkeleton() {
  return (
    <div className="min-h-screen bg-[#f3f5f9] lg:pl-[264px]" aria-busy="true">
      <div className="fixed inset-y-0 left-0 hidden w-[264px] bg-dongker lg:block" />
      <div className="h-16 border-b border-garis/70 bg-white" />
      <div className="mx-auto max-w-[1180px] px-4 py-8 sm:px-6"><div className="h-8 w-64 animate-pulse rounded bg-black/10 motion-reduce:animate-none" /></div>
    </div>
  );
}

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return <Suspense fallback={<ShellSkeleton />}><Shell>{children}</Shell></Suspense>;
}
