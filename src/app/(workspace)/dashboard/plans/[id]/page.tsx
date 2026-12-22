import Link from "next/link";
import { addToPlan, choosePlanItem, choosePlanScenario, dropPlanItem, keepPlanScenario } from "@/app/actions/intelligence";
import { Alert, Badge, Card, EmptyState, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { Missing, NoAccess } from "@/components/workspace/commercial";
import { InlineAction, ReasonAction } from "@/components/workspace/forms";
import { distanceText, EligibilityBadge, PolicyLabel, radiusText } from "@/components/workspace/intelligence";
import { PartialAmount } from "@/components/workspace/portfolio";
import { SyntheticBadge } from "@/components/workspace/parts";
import { SpecForm } from "@/components/workspace/SpecForm";
import { readable } from "@/lib/access";
import { requestContext, requireRole } from "@/lib/auth";
import { getT } from "@/lib/i18n";
import { listReaderBrands } from "@/modules/intelligence/index";
import { getShortlist } from "@/modules/inventory/index";
import { PAGE_ROLES } from "@/modules/platform/index";
import { getPlan, type PlanItem } from "@/modules/strategy/index";
import { formatCurrency, formatDate, formatNumber } from "@/shared/i18n/index";

/**
 * One expansion plan (EXP-01 .. EXP-03): candidates grouped by city, the pairs that cannot both be
 * carried out because they use the same floor in the same period, market overlap between nearby
 * candidates, totals that count every exclusive set once, and saved scenarios with what entered
 * and left between them. An unknown tariff is counted as unknown, never as zero.
 */
export default async function PlanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await requireRole([...PAGE_ROLES["/dashboard/plans"]], `/dashboard/plans/${id}`);
  const t = await getT();
  const ctx = await requestContext();
  const view = await readable(() => getPlan(actor, id, ctx));
  if (!view) return <NoAccess t={t} back="/dashboard/plans" backLabel={t("plans.back")} />;
  const { plan, items, totals } = view;
  const byId = new Map(items.map((i) => [i.id, i]));
  const name = (itemId: string) => { const i = byId.get(itemId); return i ? `${i.unit.code} (SPBU ${i.station.number})` : t("plans.item_gone"); };
  const stationName = (uuid: string) => { const i = items.find((x) => x.station.uuid === uuid); return i ? `SPBU ${i.station.number}` : "–"; };
  const counted = new Set(totals.counted);
  const excluded = new Map(totals.excluded.map((e) => [e.id, e.because]));
  const formats = view.can.manage ? (await listReaderBrands(actor, { prospectsOnly: actor.role !== "tenant" })).find((b) => b.id === plan.brand.id)?.formats ?? [] : [];
  const shortlist = view.can.manage && actor.role === "tenant" ? ((await readable(() => getShortlist(actor, ctx)))?.items ?? []) : [];
  const rent = (i: PlanItem) => (i.annualRent === null ? <Missing t={t} /> : <>{formatCurrency(i.annualRent, t.locale)}{i.rentFinal === false && <span className="text-abu"> ({t("matching.fact_not_final")})</span>}</>);

  return (
    <div data-plan={plan.id} data-plan-items={items.length} data-plan-counted={totals.counted.length} data-plan-conflicts={view.conflicts.length} data-can-manage={view.can.manage}>
      <PageHeader title={plan.name} description={t("plans.detail_intro", { brand: plan.brand.name, region: plan.region, from: formatDate(plan.from, t.locale), to: formatDate(plan.to, t.locale) })}
        actions={<Link href="/dashboard/plans" className="text-sm font-semibold text-tautan hover:underline">{t("plans.back")}</Link>} />
      <div className="grid gap-6">
        <Card title={t("plans.totals_title")} description={t("plans.totals_text")}>
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]" data-plan-totals>
            <dt className="text-abu">{t("plans.total_counted")}</dt><dd data-total="counted">{t("plans.total_counted_value", { counted: totals.counted.length, all: items.length })}</dd>
            <dt className="text-abu">{t("plans.total_stations")}</dt><dd data-total="stations">{t("plans.total_stations_value", { stations: totals.stations, cities: totals.cities })}</dd>
            <dt className="text-abu">{t("plans.total_annual")}</dt><dd data-total="annual"><PartialAmount sum={totals.annualRent} t={t} /></dd>
            <dt className="text-abu">{t("plans.total_period")}</dt><dd data-total="period"><PartialAmount sum={totals.periodRent} t={t} /></dd>
          </dl>
          {totals.excluded.length > 0 && (
            <div className="mt-3" data-plan-excluded={totals.excluded.length}><Alert tone="info" title={t("plans.excluded_title", { count: totals.excluded.length })}>
              <ul className="list-disc pl-4">{totals.excluded.map((e) => <li key={e.id}>{t("plans.excluded_line", { item: name(e.id), other: name(e.because) })}</li>)}</ul>
            </Alert></div>
          )}
          <p className="mt-3 text-xs text-abu">{t("plans.totals_note")}</p>
        </Card>

        {view.conflicts.length > 0 && (
          <Card title={t("plans.conflicts_title", { count: view.conflicts.length })} description={t("plans.conflicts_text")}>
            <ul className="list-disc pl-4 text-sm" data-conflicts>
              {view.conflicts.map((c) => <li key={`${c.a}-${c.b}`} data-conflict={c.reason}>{name(c.a)} ↔ {name(c.b)}: {t.dynamic(`plans.conflict.${c.reason}`)}</li>)}
            </ul>
          </Card>
        )}

        <Card title={t("plans.items_title", { count: items.length })} description={t("plans.items_text")}>
          {items.length === 0 ? <EmptyState icon="pin-map" title={t("plans.items_empty")}>{t("plans.items_empty_text")} <Link href="/dashboard/matching" className="font-semibold text-tautan hover:underline">{t("workspace.nav.matching")}</Link></EmptyState> : view.groups.map((g) => (
            <section key={g.cityKey ?? g.city} className="mb-5 last:mb-0" data-plan-group={g.city} data-group-counted={g.counted} data-group-rent={g.annualRent.known}>
              <h3 className="mb-2 text-sm font-semibold text-malam">{g.city || t("common.unknown")} <span className="font-normal text-abu">• {t("plans.group_line", { items: g.items.length, stations: g.stations, counted: g.counted })} • <PartialAmount sum={g.annualRent} t={t} /> {t("matching.fact_per_year")}</span></h3>
              <div className="relative overflow-x-auto">
                <table className="w-full min-w-[860px] border-collapse">
                  <thead><tr><th className={tableHead}>{t("plans.col_unit")}</th><th className={tableHead}>{t("plans.col_format")}</th><th className={tableHead}>{t("plans.col_size")}</th><th className={tableHead}>{t("plans.col_rent")}</th><th className={tableHead}>{t("plans.col_match")}</th><th className={tableHead}>{t("plans.col_counted")}</th><th className={tableHead}></th></tr></thead>
                  <tbody>
                    {g.items.map((itemId) => byId.get(itemId)).filter((i): i is PlanItem => !!i).map((i) => (
                      <tr key={i.id} data-plan-item={i.unit.code} data-item-id={i.id} data-counted={counted.has(i.id)} data-selected={i.selected} data-origin={i.origin}>
                        <td className={tableCell}><span className="font-semibold">{i.unit.code}</span> {i.unit.synthetic && <SyntheticBadge t={t} />}{!i.unit.current && <Badge tone="neutral">{t("matching.unit_withdrawn")}</Badge>}
                          <span className="block text-xs text-abu">SPBU {i.station.number} • {i.station.name}</span></td>
                        <td className={tableCell}>{i.format.name}<span className="block text-xs text-abu">{t.dynamic(`plans.origin.${i.origin}`)}</span></td>
                        <td className={tableCell}>{i.unit.sizeM2 === null ? <Missing t={t} /> : `${formatNumber(i.unit.sizeM2, t.locale)} m²`}</td>
                        <td className={tableCell}>{rent(i)}</td>
                        <td className={tableCell}>{!i.result ? <span className="text-abu">{t("plans.no_match")}</span> : <>
                          <EligibilityBadge eligibility={i.result.eligibility} t={t} /> {i.result.score !== null && <span className="tabular-nums">{formatNumber(i.result.score, t.locale, 2)}</span>}
                          {i.result.stale && <span className="block text-xs text-abu">{t("plans.match_stale")}</span>}</>}</td>
                        <td className={tableCell}>{counted.has(i.id) ? <Badge tone="success">{t("plans.counted")}</Badge> : <Badge tone="neutral">{t("plans.not_counted")}</Badge>}
                          {i.selected && <span className="block text-xs">{t("plans.selected")}: {i.selectionReason}</span>}
                          {excluded.has(i.id) && <span className="block text-xs text-abu">{t("plans.alternative_of", { other: name(excluded.get(i.id) ?? "") })}</span>}</td>
                        <td className={tableCell}>{view.can.manage && (
                          <span className="flex flex-col items-start gap-1">
                            {i.selected ? <InlineAction action={choosePlanItem} fields={{ itemId: i.id, selected: "false" }}>{t("plans.unselect")}</InlineAction>
                              : <ReasonAction action={choosePlanItem} fields={{ itemId: i.id, selected: "true" }} idPrefix={`pick-${i.id}`} summary={t("plans.select")} submitLabel={t("plans.select")} variant="utama">{t("plans.select_text")}</ReasonAction>}
                            <InlineAction action={dropPlanItem} fields={{ itemId: i.id }}>{t("shortlist.remove")}</InlineAction>
                          </span>
                        )}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
          {view.can.manage && formats.length > 0 && (
            <div className="mt-3 max-w-2xl" data-add-manual>
              {actor.role === "tenant" && shortlist.length === 0 ? <p className="text-sm text-abu">{t("plans.add_manual_empty")}</p> : (
                <SpecForm action={addToPlan} hidden={{ planId: plan.id }} idPrefix="manual" summary={t("plans.add_manual")} submitLabel={t("plans.add")} columns={2} variant="garis" intro={t("plans.add_manual_text")}
                  fields={[
                    actor.role === "tenant"
                      ? { name: "unit", label: t("plans.col_unit"), kind: "select", required: true, options: shortlist.map((s) => ({ value: s.unit.id, label: `${s.unit.kode} • SPBU ${s.station.nomor}` })) }
                      : { name: "unit", label: t("plans.col_unit"), hint: t("plans.unit_hint"), required: true },
                    { name: "format", label: t("plans.col_format"), kind: "select", required: true, value: formats.length === 1 ? formats[0].id : "", options: formats.map((f) => ({ value: f.id, label: f.name })) },
                  ]} />
              )}
            </div>
          )}
        </Card>

        {(view.alternatives.length > 0 || view.overlaps.length > 0) && (
          <Card title={t("plans.overlap_title")} description={t("plans.overlap_text", { radius: radiusText(view.radius) })}>
            {view.alternatives.length > 0 && (
              <div className="mb-3" data-alternatives={view.alternatives.length}>
                <p className="text-sm font-semibold text-malam">{t("plans.alternatives_title")}</p>
                <ul className="list-disc pl-4 text-sm">{view.alternatives.map((a) => <li key={a.station}>{stationName(a.station)}: {a.items.map(name).join(" • ")}</li>)}</ul>
              </div>
            )}
            {view.overlaps.length > 0 && (
              <div data-overlaps={view.overlaps.length}>
                <p className="text-sm font-semibold text-malam">{t("plans.market_overlap_title")}</p>
                <ul className="list-disc pl-4 text-sm">{view.overlaps.map((o) => <li key={`${o.a}-${o.b}`}>{stationName(o.a)} ↔ {stationName(o.b)}: {distanceText(o.distanceM)} • {t("cannibal.share", { share: formatNumber(o.share * 100, t.locale, 0) })}</li>)}</ul>
                <p className="mt-1 text-xs text-abu">{t("plans.market_overlap_note")}</p>
              </div>
            )}
          </Card>
        )}

        {view.feeSimulations && (
          <Card title={t("plans.fee_title")} description={t("plans.fee_text")}>
            <div className="mb-3"><Alert tone="warning" title={t("portfolio.simulation_title")}>{t("portfolio.simulation_text")}</Alert></div>
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse" data-fee-simulations>
                <thead><tr><th className={tableHead}>{t("portfolio.fee_scenario")}</th><th className={tableHead}>{t("plans.total_counted")}</th><th className={tableHead}>{t("portfolio.pertamina_contribution")}</th><th className={tableHead}>{t("portfolio.dealer_income")}</th></tr></thead>
                <tbody>{view.feeSimulations.map((f) => (
                  <tr key={f.scenario} data-fee={f.scenario}>
                    <td className={tableCell}>{f.label} <code className="text-xs text-abu">{f.parameters}</code> <PolicyLabel label={f.parametersLabel} t={t} /></td>
                    <td className={tableCell}>{f.counted.length}</td><td className={tableCell} data-pertamina><PartialAmount sum={f.pertaminaContribution} t={t} /></td><td className={tableCell} data-dealer><PartialAmount sum={f.dealerRentalIncome} t={t} /></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </Card>
        )}

        <Card title={t("plans.scenarios_title", { count: view.scenarios.length })} description={t("plans.scenarios_text")}>
          {view.scenarios.length === 0 ? <p className="text-sm text-abu">{t("plans.scenarios_empty")}</p> : (
            <ul className="divide-y divide-garis/70" data-plan-scenarios>
              {view.scenarios.map((s) => (
                <li key={s.id} className="flex flex-wrap items-start justify-between gap-3 py-3" data-scenario={s.name} data-members={s.members.length} data-counted={s.totals.counted.length} data-selected={s.selected}>
                  <div className="min-w-0">
                    <p className="font-semibold text-malam">{s.name} {s.selected && <Badge tone="success">{t("plans.scenario_chosen")}</Badge>}</p>
                    <p className="text-sm text-abu">{s.assumptions.maxAnnualRent === null ? t("plans.assume_no_ceiling") : t("plans.assume_ceiling", { amount: formatCurrency(s.assumptions.maxAnnualRent, t.locale) })}
                      {s.assumptions.cities ? ` • ${s.assumptions.cities.join(", ")}` : ""} • {formatDate(s.createdAt, t.locale)}</p>
                    <p className="text-sm">{t("plans.scenario_line", { members: s.members.length, counted: s.totals.counted.length })} • <PartialAmount sum={s.totals.annualRent} t={t} /> {t("matching.fact_per_year")}</p>
                    {s.unknownRent.length > 0 && <p className="text-xs text-abu" data-unknown-rent={s.unknownRent.length}>{t("plans.scenario_unknown", { count: s.unknownRent.length })}</p>}
                  </div>
                  {view.can.manage && !s.selected && <InlineAction action={choosePlanScenario} fields={{ planId: plan.id, scenarioId: s.id }}>{t("plans.scenario_choose")}</InlineAction>}
                </li>
              ))}
            </ul>
          )}
          {view.diff && (
            <div className="mt-3 rounded-md border border-garis bg-[#f9fafc] p-3 text-sm" data-scenario-diff data-entered={view.diff.entered.length} data-left={view.diff.left.length}>
              <p className="font-semibold text-malam">{t("plans.diff_title", { base: view.scenarios.find((s) => s.id === view.diff?.base)?.name ?? "", revised: view.scenarios.find((s) => s.id === view.diff?.revised)?.name ?? "" })}</p>
              <p>{t("plans.diff_entered")}: {view.diff.entered.length === 0 ? "–" : view.diff.entered.map(name).join(" • ")}</p>
              <p>{t("plans.diff_left")}: {view.diff.left.length === 0 ? "–" : view.diff.left.map(name).join(" • ")}</p>
              <p className="text-abu">{t("plans.diff_kept", { count: view.diff.kept.length })}</p>
            </div>
          )}
          {view.can.manage && (
            <div className="mt-3 max-w-2xl">
              <SpecForm action={keepPlanScenario} hidden={{ planId: plan.id }} idPrefix="scenario" summary={t("plans.scenario_save")} submitLabel={t("plans.scenario_save")} columns={2} intro={t("plans.scenario_save_text")}
                fields={[{ name: "name", label: t("plans.scenario_name"), required: true, minLength: 2, maxLength: 120 }, { name: "maxAnnualRent", label: t("plans.scenario_ceiling"), hint: t("plans.scenario_ceiling_hint"), placeholder: "70.000.000" },
                  { name: "cities", label: t("plans.scenario_cities"), hint: t("matching.whatif_cities_hint"), wide: true }]} />
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
