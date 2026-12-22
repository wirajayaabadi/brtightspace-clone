import Link from "next/link";
import { Alert, Card, PageHeader } from "@/components/ui/basics";
import { BrandTree } from "@/components/workspace/BrandTree";
import { requestContext, requireRole } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { listBrands } from "@/modules/partner/index";
import { PAGE_ROLES } from "@/modules/platform/index";

/**
 * Corporate tenant: one company, several brands, several business formats per brand. Each format
 * carries its own requirement brief, because a kiosk and a café of the same brand need different
 * space. Only the official PIC changes this; other members read it.
 */
export default async function BrandsPage() {
  const actor = await requireRole([...PAGE_ROLES["/dashboard/brands"]], "/dashboard/brands");
  const t = await getT();
  if (!actor.organizationId) {
    return (
      <>
        <PageHeader title={t("workspace.nav.brands")} description={t("brands.intro")} />
        <Alert tone="warning" title={t("brands.no_organization_title")}>{t("brands.no_organization_text")} <Link href="/dashboard/organization" className="font-semibold text-tautan hover:underline">{t("workspace.nav.organization")}</Link></Alert>
      </>
    );
  }
  const brands = await listBrands(actor, actor.organizationId, await requestContext(), { includeArchived: true });

  return (
    <>
      <PageHeader title={t("workspace.nav.brands")} description={t("brands.intro")} />
      <div className="grid gap-6">
        {!actor.isPic && <Alert tone="info">{t("brands.pic_only")}</Alert>}
        <Card title={t("brands.list_title")} description={t("brands.list_text")}>
          <BrandTree brands={brands} organizationId={actor.organizationId} editable={actor.isPic} t={t} />
        </Card>
      </div>
    </>
  );
}
