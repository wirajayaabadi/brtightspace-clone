import Link from "next/link";
import { addArea, addEntitlement, addUnit, editStation, reportDataIssue } from "@/app/actions/commercial";
import { Alert, Badge, Card, EmptyState, Facts, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { Missing, NoAccess, PublicLabelBadge, quantity, TariffText, UnitFacts } from "@/components/workspace/commercial";
import { SyntheticBadge, VerificationBadge } from "@/components/workspace/parts";
import { SpecForm } from "@/components/workspace/SpecForm";
import { readable } from "@/lib/access";
import { requestContext, requireWorkspaceActor } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { getStationWorkspace, listBeneficiaryOptions } from "@/modules/inventory/index";
import { formatDate, formatNumber } from "@/shared/i18n/index";

/**
 * Asset management of one station: physical areas and cells, commercial units and their four
 * facts, entitlements. Opened by the dealer holding the mandate, or by NFR. A dealer whose mandate
 * ended sees one neutral notice and nothing of the station (CORE-03).
 */
export default async function StationAssetsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requireWorkspaceActor(`/dashboard/stations/${id}`);
  const t = await getT();
  const ctx = await requestContext();
  const back = actor.role === "dealer" ? "/dashboard/stations" : "/dashboard/assets";
  const ws = await readable(() => getStationWorkspace(actor, id, ctx));
  if (!ws) return <NoAccess t={t} back={back} backLabel={t("assets.back_to_list")} />;
  const { station: s, units, areas, can } = ws;
  const active = units.filter((u) => u.lifecycle === "active");
  const beneficiaries = can.manageEntitlement ? await listBeneficiaryOptions(actor, id, ctx) : [];
  const cells = areas.flatMap((a) => a.cells.map((c) => ({ value: c.id, label: `${a.label} / ${c.label}${c.sizeM2 !== null ? ` (${formatNumber(c.sizeM2, t.locale)} m²)` : ""}` })));
  const positions = [{ value: "inside", label: t("units.position.inside") }, { value: "outside", label: t("units.position.outside") }];

  return (
    <>
      <PageHeader title={<>SPBU {s.number} · {s.name}</>} description={t("assets.station_intro")}
        actions={<Link href={back} className="text-sm font-semibold text-tautan hover:underline">{t("assets.back_to_list")}</Link>} />
      <div className="mb-6 flex flex-wrap gap-2">
        {s.isSynthetic && <SyntheticBadge t={t} />}
        <VerificationBadge status={s.verification} t={t} />
        <Badge tone={s.networkStatus === "active" ? "success" : "neutral"}>{t.dynamic(`assets.network.${s.networkStatus}`)}</Badge>
        {ws.openIssues > 0 && <Badge tone="warning" icon="exclamation-triangle">{t("assets.open_issues", { count: ws.openIssues })}</Badge>}
      </div>
      {s.numberConflict && <div className="mb-6"><Alert tone="danger" title={t("stations.number_conflict")}>{t("stations.number_conflict_text")}</Alert></div>}

      <div className="grid gap-6">
        <Card title={t("assets.summary_title")}>
          <Facts items={[
            { label: t("assets.address"), value: s.address ?? <Missing t={t} /> },
            { label: t("assets.city"), value: s.city ?? <Missing t={t} /> },
            { label: t("assets.coordinates"), value: s.latitude !== null && s.longitude !== null ? `${s.latitude}, ${s.longitude}` : <Missing t={t} /> },
            { label: t("assets.units_active"), value: active.length },
            { label: t("assets.physical_area"), value: ws.physicalAreaM2 !== null ? <>{formatNumber(ws.physicalAreaM2, t.locale)} m² <span className="block text-xs text-abu">{t("assets.physical_area_note")}</span></> : <span className="text-abu italic">{t("assets.physical_area_unknown")}</span> },
            ...(ws.unmappedUnits > 0 ? [{ label: t("assets.unmapped_units"), value: <>{ws.unmappedUnits} <span className="block text-xs text-abu">{t("assets.unmapped_note")}</span></> }] : []),
            ...(s.ownershipInferred ? [{ label: t("assets.ownership_inferred"), value: <>{s.ownershipInferred.toUpperCase()} <span className="block text-xs text-abu">{t("assets.ownership_note")}</span></> }] : []),
          ]} />
          {can.editStation && (
            <div className="mt-4">
              <SpecForm action={editStation} idPrefix="station" summary={t("assets.edit_station")} submitLabel={t("common.save")} columns={2} hidden={{ stationId: s.id, version: s.version }} fields={[
                { name: "name", label: t("assets.station_name"), value: s.name, required: true, maxLength: 120 },
                { name: "networkStatus", label: t("assets.network_status"), kind: "select", value: s.networkStatus, options: ["unconfirmed", "active", "inactive"].map((v) => ({ value: v, label: t.dynamic(`assets.network.${v}`) })), hint: t("assets.network_hint") },
                { name: "address", label: t("assets.address"), value: s.address ?? "", wide: true, maxLength: 300 },
                { name: "latitude", label: t("assets.latitude"), kind: "number", value: s.latitude?.toString() ?? "" },
                { name: "longitude", label: t("assets.longitude"), kind: "number", value: s.longitude?.toString() ?? "" },
                { name: "reason", label: t("field.reason"), hint: t("field.reason_hint"), kind: "textarea", required: true, minLength: 5, maxLength: 500, wide: true },
              ]} />
            </div>
          )}
        </Card>

        <Card title={t("assets.units_title", { count: active.length })} description={t("assets.units_text")}>
          {active.length === 0 ? <EmptyState icon="grid" title={t("assets.no_unit")}>{t("assets.no_unit_text")}</EmptyState> : (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[820px] border-collapse">
                <thead><tr>
                  <th className={tableHead}>{t("units.code")}</th><th className={tableHead}>{t("units.size")}</th><th className={tableHead}>{t("units.four_facts")}</th>
                  <th className={tableHead}>{t("units.public_label")}</th><th className={tableHead}>{t("units.tariff")}</th><th className={tableHead}><span className="sr-only">{t("common.actions")}</span></th>
                </tr></thead>
                <tbody>
                  {active.map((u) => (
                    <tr key={u.id} data-unit-code={u.code}>
                      <td className={tableCell}>
                        <span className="font-semibold text-malam">{u.code}</span>{u.label && <span className="block text-abu">{u.label}</span>}
                        <span className="mt-1 flex flex-wrap gap-1">
                          <VerificationBadge status={u.verification} t={t} />
                          {u.onHold && <Badge tone="warning" icon="pause-circle">{t("units.on_hold")}</Badge>}
                        </span>
                      </td>
                      <td className={`${tableCell} whitespace-nowrap`}>{quantity(u.sizeM2, "m²", t)}{u.cells.length > 0 && <span className="block text-xs text-abu">{t("units.cells_of", { cells: u.cells.map((c) => c.label).join(" + ") })}</span>}</td>
                      <td className={tableCell}><UnitFacts unit={u} t={t} /></td>
                      <td className={tableCell}><PublicLabelBadge label={u.publicLabel} t={t} /></td>
                      <td className={tableCell}><TariffText tariff={u.tariff} t={t} /></td>
                      <td className={tableCell}><Link href={`/dashboard/units/${u.id}`} className="font-semibold text-tautan hover:underline">{t("assets.manage_unit")}</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {can.manageUnits && (
            <div className="mt-4">
              <SpecForm action={addUnit} idPrefix="unit-new" summary={t("assets.add_unit")} submitLabel={t("assets.add_unit")} columns={2} hidden={{ stationId: s.id }} intro={t("assets.add_unit_text")} fields={[
                { name: "spaceCode", label: t("units.code"), required: true, maxLength: 80 },
                { name: "label", label: t("units.name"), maxLength: 80 },
                ...(cells.length > 0 ? [{ name: "cellIds", label: t("units.cells"), kind: "checks" as const, options: cells, hint: t("units.cells_hint"), wide: true }] : []),
                { name: "sizeM2", label: t("units.size_m2"), kind: "number" as const, hint: t("units.size_hint") },
                { name: "electricityW", label: t("units.electricity_w"), kind: "number" as const, hint: t("units.optional_unknown") },
                { name: "position", label: t("units.position_label"), kind: "select" as const, options: positions, placeholder: t("common.unknown") },
                { name: "rentPeriod", label: t("units.rent_period"), kind: "select" as const, options: [{ value: "year", label: t("tariffs.period.year") }, { value: "month", label: t("tariffs.period.month") }], placeholder: t("common.unknown") },
                { name: "description", label: t("units.description"), kind: "textarea" as const, maxLength: 1000, wide: true },
              ]} />
            </div>
          )}
        </Card>

        <Card title={t("assets.areas_title")} description={t("assets.areas_text")}>
          {areas.length === 0 ? <EmptyState icon="bounding-box" title={t("assets.no_area")}>{t("assets.no_area_text")}</EmptyState> : (
            <ul className="space-y-4">
              {areas.map((a) => (
                <li key={a.id} className="rounded-md border border-garis p-3" data-area={a.label}>
                  <p className="font-semibold text-malam">{a.label} · {quantity(a.sizeM2, "m²", t)}</p>
                  <p className="text-xs text-abu">{t("assets.area_since", { date: formatDate(a.effectiveFrom, t.locale) })}{a.position ? ` · ${t.dynamic(`units.position.${a.position}`)}` : ""}</p>
                  <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                    {a.cells.map((c) => (
                      <li key={c.id} className="rounded bg-[#f6f8fb] px-3 py-2 text-sm">
                        <span className="font-semibold">{t("assets.cell", { label: c.label })}</span> · {quantity(c.sizeM2, "m²", t)}
                        <span className="block text-xs text-abu">{c.units.length > 0 ? t("assets.cell_used_by", { units: c.units.join(", ") }) : t("assets.cell_unused")}</span>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
          {can.manageUnits && (
            <div className="mt-4">
              <SpecForm action={addArea} idPrefix="area-new" summary={t("assets.add_area")} submitLabel={t("assets.add_area")} columns={2} hidden={{ stationId: s.id }} fields={[
                { name: "label", label: t("assets.area_name"), required: true, maxLength: 80 },
                { name: "position", label: t("units.position_label"), kind: "select", options: positions, placeholder: t("common.unknown") },
                { name: "cells", label: t("assets.cells_field"), kind: "textarea", required: true, rows: 4, hint: t("assets.cells_hint"), placeholder: "A:40\nB:60", wide: true },
              ]} />
            </div>
          )}
        </Card>

        <Card title={t("assets.entitlements_title")} description={t("assets.entitlements_text")}>
          {ws.entitlements.length === 0 ? <EmptyState icon="pie-chart" title={t("assets.no_entitlement")} /> : (
            <ul className="divide-y divide-garis/70">
              {ws.entitlements.map((e) => (
                <li key={e.id} className="py-2 text-sm">
                  <span className="font-semibold text-malam">{e.beneficiary}</span> · {t.dynamic(`assets.basis.${e.basis}`)} <VerificationBadge status={e.verification as "unverified" | "verified"} t={t} />
                  <span className="block text-abu">{e.note} · {formatDate(e.startsOn, t.locale)}{e.endsOn ? ` – ${formatDate(e.endsOn, t.locale)}` : ""}</span>
                </li>
              ))}
            </ul>
          )}
          {can.manageEntitlement && (
            <div className="mt-4">
              <SpecForm action={addEntitlement} idPrefix="entitlement" summary={t("assets.add_entitlement")} submitLabel={t("common.save")} columns={2} hidden={{ stationId: s.id }} fields={[
                { name: "beneficiaryId", label: t("assets.beneficiary"), kind: "select", required: true, options: beneficiaries.map((b) => ({ value: b.id, label: b.name })), placeholder: t("common.choose") },
                { name: "basis", label: t("assets.basis_label"), kind: "select", required: true, options: ["dealer_revenue", "pertamina_contribution", "management_fee", "other"].map((v) => ({ value: v, label: t.dynamic(`assets.basis.${v}`) })), placeholder: t("common.choose") },
                { name: "startsOn", label: t("assets.starts_on"), kind: "date", required: true },
                { name: "endsOn", label: t("assets.ends_on"), kind: "date" },
                { name: "note", label: t("assets.entitlement_note"), kind: "textarea", required: true, minLength: 5, maxLength: 500, wide: true },
              ]} />
            </div>
          )}
        </Card>

        {can.manageUnits && (
          <Card title={t("issues.report_title")} description={t("issues.report_text")}>
            <SpecForm action={reportDataIssue} idPrefix="report" submitLabel={t("issues.report_submit")} hidden={{ stationId: s.id }} fields={[
              { name: "note", label: t("issues.report_note"), kind: "textarea", required: true, minLength: 10, maxLength: 1000 },
            ]} />
            {actor.role !== "dealer" && ws.openIssues > 0 && <p className="mt-3 text-sm"><Link href={`/dashboard/data?stationId=${s.id}`} className="font-semibold text-tautan hover:underline">{t("assets.see_issues", { count: ws.openIssues })}</Link></p>}
          </Card>
        )}
      </div>
    </>
  );
}
