import Link from "next/link";
import { Suspense } from "react";
import Ikon from "@/components/Ikon";
import { Alert, Badge, Card, PageHeader } from "@/components/ui/basics";
import { DashboardSections } from "@/components/workspace/monitoring";
import { StatTile, VerificationBadge } from "@/components/workspace/parts";
import { requireWorkspaceActor, type SessionActor } from "@/lib/auth";
import { tombol } from "@/lib/gaya";
import { getT } from "@/lib/i18n";
import { roleDashboard } from "@/modules/monitoring/index";
import { getMyOrganization, getOverview, isExternal, workspaceNavigation } from "@/modules/platform/index";
import { formatDate } from "@/shared/i18n/index";

/**
 * The figures of the reader's role (M6.3). Rendered inside a Suspense boundary: the page above it is
 * sent first, the figures follow when their queries are done.
 */
async function RoleFigures({ actor }: { actor: SessionActor }) {
  const t = await getT();
  const dashboard = await roleDashboard(actor);
  if (!dashboard) return null;
  return (
    <section className="mt-8" aria-labelledby="bi-title">
      <div className="mb-4">
        <h2 id="bi-title" className="text-xl font-bold text-malam">{t.dynamic(`bi.title_${dashboard.role}`)}</h2>
        <p className="mt-1 max-w-3xl text-sm text-abu">{t("bi.read_on", { date: formatDate(dashboard.asOf, t.locale) })} {t("bi.dash_legend")}</p>
      </div>
      <DashboardSections dashboard={dashboard} t={t} />
    </section>
  );
}

/** Dashboard overview. The figures and the next steps follow the role; nothing here links to a feature that does not exist yet. */
export default async function OverviewPage() {
  const actor = await requireWorkspaceActor();
  const t = await getT();
  const overview = await getOverview(actor);
  const organization = isExternal(actor.role) ? await getMyOrganization(actor) : null;
  const nfr = actor.role === "manager" || actor.role === "officer";
  // The same list the menu uses, so the overview never links to a page the role cannot open.
  const work = workspaceNavigation(actor).filter((i) => ["stations", "brands", "shortlist", "assets", "partners", "data", "reviews"].includes(i.key));

  return (
    <>
      <PageHeader title={t("overview.greeting", { name: actor.name })} description={t.dynamic(`overview.intro_${actor.role}`)}
        actions={<Badge tone="info" icon="person-badge">{t.dynamic(`role.${actor.role}`)}</Badge>} />

      {isExternal(actor.role) && !organization && (
        <div className="mb-6"><Alert tone="warning" title={t("overview.pending_membership_title")}>{t("overview.pending_membership_text")} <Link href="/dashboard/organization" className="font-semibold underline">{t("overview.see_status")}</Link></Alert></div>
      )}
      {organization && organization.verification === "unverified" && (
        <div className="mb-6"><Alert tone="info" title={t("overview.unverified_title")}>{t("overview.unverified_text")}</Alert></div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile icon="bell" label={t("overview.unread")} value={overview.unreadNotifications} href="/dashboard/notifications" linkLabel={t("overview.open_notifications")} />
        {overview.accounts ? (
          <>
            <StatTile icon="people" label={t("overview.accounts_total")} value={overview.accounts.total} href="/dashboard/admin" linkLabel={t("workspace.nav.accounts")} />
            <StatTile icon="envelope-paper" label={t("overview.accounts_invited")} value={overview.accounts.invited} />
            <StatTile icon="person-slash" label={t("overview.accounts_deactivated")} value={overview.accounts.deactivated} />
          </>
        ) : (
          <>
            <StatTile icon="clipboard-check" label={t(nfr ? "overview.claims_to_review" : "overview.my_open_claims")} value={overview.openClaims}
              href={nfr ? "/dashboard/reviews" : actor.role === "dealer" ? "/dashboard/stations" : "/dashboard/organization"} linkLabel={t(nfr ? "workspace.nav.reviews" : "overview.see_status")} />
            {(actor.role === "manager" || actor.role === "tenant") && <StatTile icon="arrow-left-right" label={t("overview.open_transfers")} value={overview.openTransfers} href={actor.role === "manager" ? "/dashboard/reviews" : "/dashboard/organization"} linkLabel={t("overview.see_status")} />}
            {actor.role !== "tenant" && <StatTile icon="key" label={t("overview.active_mandates")} value={overview.activeMandates} href={nfr ? "/dashboard/reviews" : "/dashboard/stations"} linkLabel={t("overview.see_mandates")} />}
          </>
        )}
      </div>

      {actor.role !== "admin" && (
        <Suspense fallback={<p className="mt-8 text-sm text-abu" role="status" data-bi-loading>{t("bi.loading")}</p>}>
          <RoleFigures actor={actor} />
        </Suspense>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        {organization && (
          <Card title={organization.name} actions={<VerificationBadge status={organization.verification} t={t} />}>
            <p className="text-sm text-abu">{t("overview.profile_completion")}</p>
            <div className="mt-2 flex items-center gap-3">
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#e6ebf2]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={organization.completion.percent} aria-label={t("overview.profile_completion")}>
                <div className="h-full rounded-full bg-hijau" style={{ width: `${organization.completion.percent}%` }} />
              </div>
              <span className="text-sm font-bold text-malam tabular-nums" data-profile-completion>{organization.completion.percent}%</span>
            </div>
            <p className="mt-3 text-sm">{organization.completion.missingLevel2.length ? t("overview.profile_missing", { count: organization.completion.missingLevel2.length }) : t("overview.profile_complete")}</p>
            <Link href="/dashboard/organization" className={`${tombol.garis} mt-4`}>{t(actor.isPic ? "overview.complete_profile" : "overview.view_organization")}</Link>
          </Card>
        )}
        {work.length > 0 && (
          <Card title={t("overview.work_title")} description={t("overview.work_text")}>
            <ul className="grid gap-2 sm:grid-cols-2" data-work-links>
              {work.map((l) => (
                <li key={l.href}><Link href={l.href} className="flex items-center gap-2 rounded-md border border-garis px-3 py-2.5 text-sm font-semibold text-malam hover:border-biru hover:text-biru"><Ikon nama={l.icon} />{t.dynamic(`workspace.nav.${l.key}`)}</Link></li>
              ))}
            </ul>
          </Card>
        )}
        <Card title={t("overview.marketplace_title")} description={t("overview.marketplace_text")}>
          <ul className="grid gap-2 sm:grid-cols-3">
            {[{ href: "/explore", icon: "compass", label: t("workspace.nav.explore") }, { href: "/map/lahan", icon: "map", label: t("workspace.nav.map") }, { href: "/mitra", icon: "shop", label: t("workspace.nav.tenants") }].map((l) => (
              <li key={l.href}><Link href={l.href} className="flex items-center gap-2 rounded-md border border-garis px-3 py-2.5 text-sm font-semibold text-malam hover:border-biru hover:text-biru"><Ikon nama={l.icon} />{l.label}</Link></li>
            ))}
          </ul>
        </Card>
        <Card title={t("overview.scope_title")}>
          <p className="text-sm text-abu">{t("overview.scope_text")}</p>
        </Card>
      </div>
    </>
  );
}
