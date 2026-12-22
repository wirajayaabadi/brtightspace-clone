import Link from "next/link";
import { changeAvailability, confirmUnit, editUnit, noteOccupancy, reportDataIssue, setTariff } from "@/app/actions/commercial";
import { Alert, Badge, Card, EmptyState, Facts, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { Missing, NoAccess, plainValue, Provenance, PublicLabelBadge, quantity, TariffText, UnitFacts } from "@/components/workspace/commercial";
import { SyntheticBadge, VerificationBadge } from "@/components/workspace/parts";
import { SpecForm } from "@/components/workspace/SpecForm";
import { readable } from "@/lib/access";
import { requestContext, requireWorkspaceActor } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { getUnitWorkspace, TARIFF_MODES } from "@/modules/inventory/index";
import { formatDate, formatDateTime } from "@/shared/i18n/index";

/**
 * One commercial unit: specification, the four facts, tariff, and where every value comes from.
 * Occupancy, contract, availability and reservation are shown and changed separately; changing
 * one never rewrites another.
 */
export default async function UnitPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requireWorkspaceActor(`/dashboard/units/${id}`);
  const t = await getT();
  const ctx = await requestContext();
  const ws = await readable(() => getUnitWorkspace(actor, id, ctx));
  if (!ws) return <NoAccess t={t} back={actor.role === "dealer" ? "/dashboard/stations" : "/dashboard/assets"} backLabel={t("assets.back_to_list")} />;
  const { unit: u, station: s, can } = ws;
  const retired = u.lifecycle !== "active";
  const periods = [{ value: "year", label: t("tariffs.period.year") }, { value: "month", label: t("tariffs.period.month") }];
  const text = (v: number | null) => (v === null ? "" : String(v));

  return (
    <>
      <PageHeader title={<>{u.code}{u.label ? ` · ${u.label}` : ""}</>} description={<>SPBU {s.number} · {s.name}</>}
        actions={<Link href={`/dashboard/stations/${s.id}`} className="text-sm font-semibold text-tautan hover:underline">{t("units.back_to_station")}</Link>} />
      <div className="mb-6 flex flex-wrap gap-2">
        {u.isSynthetic && <SyntheticBadge t={t} />}
        <VerificationBadge status={u.verification} t={t} />
        <PublicLabelBadge label={u.publicLabel} t={t} />
        {retired && <Badge tone="neutral">{t("units.retired")}</Badge>}
      </div>
      {u.onHold && (
        <div className="mb-6">
          <Alert tone="warning" title={t("units.on_hold")}>
            {t("units.on_hold_text")}{" "}
            {actor.role !== "dealer" && ws.openIssues.map((i) => <Link key={i.id} href={`/dashboard/data/issues/${i.id}`} className="mr-2 font-semibold underline">{t.dynamic(`issues.kind.${i.kind}`)}</Link>)}
          </Alert>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title={t("units.spec_title")} description={u.missing.length > 0 ? t("units.missing_fields", { fields: u.missing.map((f) => t.dynamic(`units.field.${f}`, undefined, f)).join(", ") }) : t("units.spec_complete")}>
          <Facts items={[
            { label: t("units.size_m2"), value: <>{quantity(u.sizeM2, "m²", t)}{u.cells.length > 0 && !ws.sizeEditable && <span className="block text-xs text-abu">{t("units.size_derived", { cells: u.cells.map((c) => `${c.areaLabel} / ${c.label}`).join(" + ") })}</span>}</> },
            { label: t("units.electricity_w"), value: quantity(u.electricityW, "W", t) },
            { label: t("units.height_m"), value: quantity(u.heightM, "m", t) },
            { label: t("units.dimensions"), value: u.lengthM !== null && u.widthM !== null ? `${u.lengthM} × ${u.widthM} m` : <Missing t={t} /> },
            { label: t("units.floor"), value: u.floor ?? <Missing t={t} /> },
            { label: t("units.position_label"), value: u.position ? t.dynamic(`units.position.${u.position}`) : <Missing t={t} /> },
            { label: t("units.description"), value: u.description ?? <Missing t={t} /> },
            { label: t("units.origin"), value: t.dynamic(`units.origin.${u.origin}`) },
          ]} />
          {can.manageUnits && !retired && (
            <div className="mt-4 space-y-3">
              <SpecForm action={editUnit} idPrefix="unit-edit" summary={t("units.correct")} submitLabel={t("common.save")} columns={2} hidden={{ unitId: u.id, version: u.version }} intro={t("units.correct_text")} fields={[
                { name: "label", label: t("units.name"), value: u.label ?? "", maxLength: 80 },
                ...(ws.sizeEditable ? [{ name: "sizeM2", label: t("units.size_m2"), kind: "number" as const, value: text(u.sizeM2), hint: t("units.size_review_hint") }] : []),
                { name: "electricityW", label: t("units.electricity_w"), kind: "number" as const, value: text(u.electricityW) },
                { name: "heightM", label: t("units.height_m"), kind: "number" as const, value: text(u.heightM) },
                { name: "lengthM", label: t("units.length_m"), kind: "number" as const, value: text(u.lengthM) },
                { name: "widthM", label: t("units.width_m"), kind: "number" as const, value: text(u.widthM) },
                { name: "floor", label: t("units.floor"), value: u.floor ?? "", maxLength: 40 },
                { name: "position", label: t("units.position_label"), kind: "select" as const, value: u.position ?? "", options: [{ value: "inside", label: t("units.position.inside") }, { value: "outside", label: t("units.position.outside") }], placeholder: t("common.unknown") },
                { name: "description", label: t("units.description"), kind: "textarea" as const, value: u.description ?? "", maxLength: 1000, wide: true },
                { name: "effectiveDate", label: t("units.effective_date"), kind: "date" as const, hint: t("units.effective_date_hint") },
                { name: "reason", label: t("field.reason"), hint: t("field.reason_hint"), kind: "textarea" as const, required: true, minLength: 5, maxLength: 500, wide: true },
              ]} />
              {can.verify && u.verification !== "verified" && (
                <SpecForm action={confirmUnit} idPrefix="unit-verify" summary={t("units.verify")} submitLabel={t("units.verify")} hidden={{ unitId: u.id }} intro={t("units.verify_text")} fields={[
                  { name: "note", label: t("units.verify_note"), kind: "textarea", required: true, minLength: 10, maxLength: 1000 },
                ]} />
              )}
            </div>
          )}
        </Card>

        <div className="grid content-start gap-6">
          <Card title={t("units.status_title")} description={t("units.status_text")}>
            <UnitFacts unit={u} t={t} />
            <ul className="mt-3 space-y-1 text-sm text-abu">
              {u.occupancy === "occupied" && u.occupantLabel && <li>{t("units.occupant", { name: u.occupantLabel })}</li>}
              {u.contractEnds && <li>{t("units.contract_ends", { date: formatDate(u.contractEnds, t.locale) })}</li>}
              {u.availability === "upcoming" && u.availabilityFrom && <li data-upcoming={u.availabilityVerified ? "verified" : "indicative"}>{t(u.availabilityVerified ? "units.available_from" : "units.available_from_indicative", { date: formatDate(u.availabilityFrom, t.locale) })}</li>}
              {!u.availabilityVerified && <li>{t("units.availability_unverified")}</li>}
            </ul>
            {!retired && (
              <div className="mt-4 space-y-3">
                {can.setAvailability && (
                  <SpecForm action={changeAvailability} idPrefix="availability" summary={t("units.set_availability")} submitLabel={t("common.save")} hidden={{ unitId: u.id, version: u.version }} intro={t("units.set_availability_text")} fields={[
                    { name: "availability", label: t("units.fact_availability"), kind: "select", required: true, value: u.availability, options: ["available", "upcoming", "needs_confirmation", "not_offered"].map((v) => ({ value: v, label: t.dynamic(`units.availability.${v}`) })) },
                    { name: "availableFrom", label: t("units.available_from_field"), kind: "date", value: u.availabilityFrom ?? "", hint: t("units.available_from_hint") },
                    { name: "note", label: t("units.note"), maxLength: 300 },
                  ]} />
                )}
                {can.verify && (
                  <SpecForm action={noteOccupancy} idPrefix="occupancy" summary={t("units.record_occupancy")} submitLabel={t("common.save")} hidden={{ unitId: u.id }} intro={t("units.record_occupancy_text")} fields={[
                    { name: "state", label: t("units.fact_occupancy"), kind: "select", required: true, value: u.occupancy, options: ["occupied", "vacant", "unknown"].map((v) => ({ value: v, label: t.dynamic(`units.occupancy.${v}`) })) },
                    { name: "occupantLabel", label: t("units.occupant_field"), value: u.occupantLabel ?? "", maxLength: 120 },
                    { name: "observedOn", label: t("units.observed_on"), kind: "date", hint: t("units.observed_on_hint") },
                    { name: "note", label: t("units.note"), maxLength: 300 },
                  ]} />
                )}
              </div>
            )}
          </Card>

          <Card title={t("units.tariff")} description={t("units.tariff_text")}>
            <p className="text-lg" data-tariff-mode={u.tariff?.mode ?? "none"}><TariffText tariff={u.tariff} t={t} /></p>
            {u.tariff && (
              <div className="mt-2 space-y-1">
                <Provenance kind={u.tariff.valueKind} verification={u.tariff.verification} source={u.tariff.sourceLabel} date={u.tariff.effectiveFrom} t={t} />
                {u.tariff.mode !== "fixed" && u.tariff.mode !== "on_request" && <p className="text-xs text-abu">{t("tariffs.not_final")}</p>}
                {u.tariff.freshness === "stale" && <p className="text-xs text-[#664d03]">{t("tariffs.stale")}</p>}
              </div>
            )}
            {can.publishTariff && !retired ? (
              <div className="mt-4">
                <SpecForm action={setTariff} idPrefix="tariff" summary={t("units.publish_tariff")} submitLabel={t("units.publish_tariff")} columns={2} hidden={{ unitId: u.id }} intro={t("units.publish_tariff_text")} fields={[
                  { name: "mode", label: t("tariffs.mode_label"), kind: "select", required: true, value: u.tariff && u.tariff.mode !== "listed" ? u.tariff.mode : "fixed", options: TARIFF_MODES.map((m) => ({ value: m, label: t.dynamic(`tariffs.mode.${m}`) })) },
                  { name: "period", label: t("units.rent_period"), kind: "select", value: u.tariff?.period ?? u.rentPeriod ?? "", options: periods, placeholder: t("common.choose") },
                  { name: "amount", label: t("tariffs.amount"), kind: "number", value: u.tariff?.amount?.toString() ?? "", hint: t("tariffs.amount_hint") },
                  { name: "upperAmount", label: t("tariffs.upper_amount"), kind: "number", value: u.tariff?.upperAmount?.toString() ?? "", hint: t("tariffs.upper_hint") },
                  { name: "effectiveFrom", label: t("tariffs.effective_from"), kind: "date" },
                  { name: "note", label: t("units.note"), maxLength: 300 },
                ]} />
              </div>
            ) : !retired && <p className="mt-3 text-xs text-abu">{t("units.tariff_dealer_only")}</p>}
          </Card>
        </div>
      </div>

      <div className="mt-6 grid gap-6">
        <Card title={t("quality.evidence_title")} description={t("quality.evidence_text")}>
          {ws.evidence.length === 0 ? <EmptyState icon="file-earmark-text" title={t("quality.no_evidence")}>{t("quality.no_evidence_text")}</EmptyState> : (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse">
                <thead><tr><th className={tableHead}>{t("quality.attribute")}</th><th className={tableHead}>{t("quality.value")}</th><th className={tableHead}>{t("quality.source")}</th><th className={tableHead}>{t("quality.effective")}</th><th className={tableHead}>{t("quality.reference")}</th></tr></thead>
                <tbody>
                  {ws.evidence.map((e) => (
                    <tr key={e.id} data-evidence-field={e.field} data-reference={e.isReference}>
                      <td className={tableCell}>{t.dynamic(`units.field.${e.field}`, undefined, e.field)}</td>
                      <td className={tableCell}>{plainValue(e.value, t)}</td>
                      <td className={tableCell}><Provenance kind={e.valueKind} verification={e.verification} source={e.sourceLabel} date={null} t={t} />{e.note && <span className="block text-xs text-abu">{e.note}</span>}</td>
                      <td className={`${tableCell} whitespace-nowrap`}>{formatDate(e.effectiveDate, t.locale)}<span className="block text-xs text-abu">{t("quality.recorded", { date: formatDateTime(e.recordedAt, t.locale) })}</span></td>
                      <td className={tableCell}>{e.isReference ? <><Badge tone="success" icon="check2-circle">{t("quality.is_reference")}</Badge><span className="block text-xs text-abu">{e.referenceReason}</span></> : "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title={t("quality.history_title")} description={t("quality.history_text")}>
          {ws.history.length === 0 ? <EmptyState icon="clock-history" title={t("quality.no_history")} /> : (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse">
                <thead><tr><th className={tableHead}>{t("quality.attribute")}</th><th className={tableHead}>{t("quality.old_value")}</th><th className={tableHead}>{t("quality.new_value")}</th><th className={tableHead}>{t("quality.effective")}</th><th className={tableHead}>{t("quality.by")}</th></tr></thead>
                <tbody>
                  {ws.history.map((h) => (
                    <tr key={h.id} data-history-field={h.field} data-history-kind={h.kind}>
                      <td className={tableCell}>{t.dynamic(`units.field.${h.field}`, undefined, h.field)}<span className="block text-xs text-abu">{t.dynamic(`quality.change.${h.kind}`)}</span></td>
                      <td className={tableCell}>{plainValue(h.oldValue, t)}</td>
                      <td className={tableCell}>{plainValue(h.newValue, t)}</td>
                      <td className={`${tableCell} whitespace-nowrap`}>{formatDate(h.effectiveDate, t.locale)}<span className="block text-xs text-abu">{t("quality.recorded", { date: formatDateTime(h.recordedAt, t.locale) })}</span></td>
                      <td className={tableCell}>{h.actorName ?? t.dynamic(`quality.actor.${h.actorRole ?? "system"}`, undefined, t("quality.actor.system"))}{h.reason && <span className="block text-xs text-abu">{h.reason}</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {can.manageUnits && !retired && (
          <Card title={t("issues.report_title")} description={t("issues.report_text")}>
            <SpecForm action={reportDataIssue} idPrefix="report" submitLabel={t("issues.report_submit")} hidden={{ stationId: s.id, unitId: u.id }} fields={[
              { name: "note", label: t("issues.report_note"), kind: "textarea", required: true, minLength: 10, maxLength: 1000 },
            ]} />
          </Card>
        )}
      </div>
    </>
  );
}
