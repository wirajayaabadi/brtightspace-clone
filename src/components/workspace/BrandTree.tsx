import Link from "next/link";
import type { ReactNode } from "react";
import { addBrand, addFormat, editBrand, editFormat, retireBrand } from "@/app/actions/commercial";
import { Badge, EmptyState } from "@/components/ui/basics";
import { ReasonAction } from "@/components/workspace/forms";
import { SyntheticBadge } from "@/components/workspace/parts";
import { SpecForm } from "@/components/workspace/SpecForm";
import type { BrandView } from "@/modules/partner/index";
import { BUSINESS_TYPES } from "@/modules/platform/index";
import { formatDate } from "@/shared/i18n/index";
import type { Translate } from "@/shared/i18n/translate";

/**
 * One company, its brands, and the business formats of each brand. Shared by the tenant's own
 * page and the partner page of NFR. `editable` only decides which forms are drawn: every change
 * is authorised again on the server.
 */
export function BrandTree({ brands, organizationId, editable, t, extra }: { brands: BrandView[]; organizationId: string; editable: boolean; t: Translate; extra?: (brand: BrandView) => ReactNode }) {
  const categories = BUSINESS_TYPES.map((v) => ({ value: v, label: t.dynamic(`business_type.${v}`) }));
  const brandFields = (b?: BrandView) => [
    { name: "name", label: t("brands.name"), required: true, minLength: 2, maxLength: 80, value: b?.name },
    { name: "category", label: t("brands.category"), kind: "select" as const, required: true, placeholder: t("common.choose"), options: categories, value: b?.category },
    { name: "description", label: t("brands.description"), kind: "textarea" as const, maxLength: 500, rows: 2, value: b?.description ?? "" },
  ];
  const formatFields = (name = "", description = "") => [
    { name: "name", label: t("brands.format_name"), required: true, minLength: 2, maxLength: 80, value: name, hint: t("brands.format_name_hint") },
    { name: "description", label: t("brands.description"), kind: "textarea" as const, maxLength: 500, rows: 2, value: description },
  ];

  return (
    <div className="grid gap-4">
      {brands.length === 0 && <EmptyState icon="tags" title={t("brands.none")}>{t("brands.none_text")}</EmptyState>}
      {brands.map((b) => (
        <section key={b.id} className="rounded-md border border-garis p-4" data-brand={b.name} data-brand-status={b.status} aria-label={b.name}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="font-semibold text-malam">
                {b.name} {b.isSynthetic && <SyntheticBadge t={t} />}
                {b.status === "archived" && <> <Badge tone="neutral">{t("brands.archived_badge")}</Badge></>}
                {b.strategic !== "none" && <> <Badge tone={b.strategic === "strategic" ? "success" : "warning"} icon="star">{t.dynamic(`brands.strategic.${b.strategic}`)}</Badge></>}
              </h3>
              <p className="text-sm text-abu">{t.dynamic(`business_type.${b.category}`)}{b.description ? ` · ${b.description}` : ""}</p>
              {b.status === "active" && <p className="mt-1"><Link href={`/dashboard/brands/${b.id}/outlets`} className="text-sm font-semibold text-tautan hover:underline" data-open-outlets>{t("outlets.manage")}</Link></p>}
            </div>
            {extra?.(b)}
          </div>

          <ul className="mt-3 divide-y divide-garis/70 border-t border-garis/70">
            {b.formats.length === 0 && <li className="py-3 text-sm text-abu">{t("brands.no_format")}</li>}
            {b.formats.map((f) => (
              <li key={f.id} className="py-3" data-format={f.name} data-format-status={f.status} data-format-brief-basis={f.brief.basis ?? undefined}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold">{f.name}{f.status === "archived" && <> <Badge tone="neutral">{t("brands.archived_badge")}</Badge></>}</p>
                    {f.description && <p className="text-sm text-abu">{f.description}</p>}
                    <p className="mt-1 text-xs text-abu">
                      {f.brief.confirmedVersion !== null ? t(f.brief.basis === "recorded_by_nfr" ? "briefs.recorded_tree_line" : "briefs.confirmed_line", { version: f.brief.confirmedVersion, date: formatDate(f.brief.confirmedAt, t.locale) }) : t("briefs.none_confirmed")}
                      {f.brief.hasDraft && <> · <span className="font-semibold text-peringatan">{t.dynamic(`briefs.draft_by.${f.brief.draftBy === "officer" ? "officer" : "tenant"}`)}</span></>}
                    </p>
                  </div>
                  <span className="flex flex-wrap items-center gap-3">
                    <Link href={`/dashboard/brands/formats/${f.id}`} className="text-sm font-semibold text-tautan hover:underline">{t("briefs.open")}</Link>
                    {f.status === "active" && b.status === "active" && <Link href={`/dashboard/matching/formats/${f.id}`} className="text-sm font-semibold text-tautan hover:underline" data-open-matching>{t("matching.open_matching")}</Link>}
                  </span>
                </div>
                {editable && f.status === "active" && b.status === "active" && (
                  <SpecForm action={editFormat} idPrefix={`format-${f.id}`} summary={t("brands.edit_format")} submitLabel={t("common.save")} hidden={{ formatId: f.id }} fields={[
                    ...formatFields(f.name, f.description ?? ""),
                    { name: "archive", label: t("brands.archive_format"), kind: "check" as const, hint: t("brands.archive_format_hint") },
                  ]} />
                )}
              </li>
            ))}
          </ul>

          {editable && b.status === "active" && (
            <div className="mt-1 grid gap-1">
              <SpecForm action={addFormat} idPrefix={`format-new-${b.id}`} summary={t("brands.add_format")} submitLabel={t("brands.add_format")} hidden={{ brandId: b.id }} fields={formatFields()} />
              <SpecForm action={editBrand} idPrefix={`brand-${b.id}`} summary={t("brands.edit")} submitLabel={t("common.save")} hidden={{ brandId: b.id, version: b.version }} fields={brandFields(b)} />
              <ReasonAction action={retireBrand} fields={{ brandId: b.id }} idPrefix={`brand-archive-${b.id}`} summary={t("brands.archive")} submitLabel={t("brands.archive")}>{t("brands.archive_text")}</ReasonAction>
            </div>
          )}
        </section>
      ))}
      {editable && (
        <SpecForm action={addBrand} idPrefix="brand-new" summary={brands.length > 0 ? t("brands.add") : undefined} submitLabel={t("brands.add")} hidden={{ organizationId }} fields={brandFields()} intro={t("brands.add_text")} />
      )}
    </div>
  );
}
