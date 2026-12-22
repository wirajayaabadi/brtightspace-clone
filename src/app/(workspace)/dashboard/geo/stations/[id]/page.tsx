import { Fragment } from "react";
import Link from "next/link";
import { keepStation } from "@/app/actions/intelligence";
import { Alert, Badge, Card, EmptyState, Facts, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { Missing, NoAccess } from "@/components/workspace/commercial";
import { InlineAction } from "@/components/workspace/forms";
import { CoverageBadge, distanceText, MARKET_COLOR, MarketQuadrant, ParameterRefs, radiusText, ReasonList, reasonText, ScoreBar, SourceLines } from "@/components/workspace/intelligence";
import { SyntheticBadge } from "@/components/workspace/parts";
import { readable } from "@/lib/access";
import { requestContext, requireRole } from "@/lib/auth";
import { urlSpbu } from "@/lib/format";
import { cx, tombol } from "@/lib/gaya";
import { getT } from "@/lib/i18n";
import {
  activeParameter, ANALYSED_CATEGORIES, type BestUseCategory, getBestUse, getCannibalization, getCompetition, isRadius, listReaderBrands, type PlaceNearby, RADII, savedStationKeys,
} from "@/modules/intelligence/index";
import { PAGE_ROLES } from "@/modules/platform/index";
import { formatNumber } from "@/shared/i18n/index";
import type { Translate } from "@/shared/i18n/translate";

const first = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] ?? "" : v ?? "");

/**
 * Demand–Supply Opportunity Matrix of one station: one point per business category that has both
 * readings. Position carries the reading; the colour repeats the quadrant and every point is
 * numbered against the table below, so nothing depends on colour alone.
 */
function Matrix({ rows, demandHigh, supplyHigh, t }: { rows: BestUseCategory[]; demandHigh: number; supplyHigh: number; t: Translate }) {
  const points = rows.map((c, i) => ({ c, n: i + 1 })).filter((p) => p.c.demand !== null && p.c.supply !== null);
  const W = 520, H = 320, L = 44, B = 34, T = 10, R = 10;
  const x = (v: number) => L + (v / 100) * (W - L - R), y = (v: number) => H - B - (v / 100) * (H - B - T);
  // Categories with the same reading would hide each other: they are set side by side around their true position.
  const stacks = new Map<string, number[]>();
  for (const p of points) { const k = `${Math.round(x(p.c.supply ?? 0))}:${Math.round(y(p.c.demand ?? 0))}`; stacks.set(k, [...(stacks.get(k) ?? []), p.n]); }
  const shift = (p: (typeof points)[number]) => { const stack = stacks.get(`${Math.round(x(p.c.supply ?? 0))}:${Math.round(y(p.c.demand ?? 0))}`) ?? [p.n]; return (stack.indexOf(p.n) - (stack.length - 1) / 2) * 20; };
  return (
    <figure className="min-w-0" data-matrix data-matrix-points={points.length}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t("bestuse.matrix_label")} className="h-auto w-full max-w-[560px]">
        <rect x={L} y={T} width={W - L - R} height={H - B - T} fill="#fff" stroke="#cbd2d9" />
        <line x1={x(supplyHigh)} x2={x(supplyHigh)} y1={T} y2={H - B} stroke="#9aa5b1" strokeDasharray="4 3" />
        <line x1={L} x2={W - R} y1={y(demandHigh)} y2={y(demandHigh)} stroke="#9aa5b1" strokeDasharray="4 3" />
        {([["white_space", L + 6, T + 14, "start"], ["competitive", W - R - 6, T + 14, "end"], ["uncertain", L + 6, H - B - 8, "start"], ["saturation_risk", W - R - 6, H - B - 8, "end"]] as const).map(([q, px, py, anchor]) => (
          <text key={q} x={px} y={py < H / 2 ? py : py - 12} textAnchor={anchor} fontSize="10" fill="#52606d">
            {t.dynamic(`geo.quadrant.${q}`).split(", ").map((line, i, all) => <tspan key={i} x={px} dy={i === 0 ? 0 : 12}>{line}{i < all.length - 1 ? "," : ""}</tspan>)}
          </text>
        ))}
        {[0, 50, 100].map((v) => <text key={`x${v}`} x={x(v)} y={H - B + 13} textAnchor="middle" fontSize="10" fill="#52606d">{v}</text>)}
        {[0, 50, 100].map((v) => <text key={`y${v}`} x={L - 6} y={y(v) + 3} textAnchor="end" fontSize="10" fill="#52606d">{v}</text>)}
        <text x={(L + W - R) / 2} y={H - 4} textAnchor="middle" fontSize="11" fill="#1f2933">{t("bestuse.supply")}</text>
        <text x={12} y={(T + H - B) / 2} textAnchor="middle" fontSize="11" fill="#1f2933" transform={`rotate(-90 12 ${(T + H - B) / 2})`}>{t("bestuse.demand")}</text>
        {points.map((p) => ({ ...p, dx: shift(p) })).map(({ c, n, dx }) => (
          <g key={c.category} data-matrix-point={c.category} transform={`translate(${dx} 0)`}>
            <title>{`${t.dynamic(`business_type.${c.category}`)}: ${t("bestuse.demand")} ${formatNumber(c.demand, t.locale, 1)}, ${t("bestuse.supply")} ${formatNumber(c.supply, t.locale, 1)}`}</title>
            <circle cx={x(c.supply ?? 0)} cy={y(c.demand ?? 0)} r="9" fill={MARKET_COLOR[c.quadrant] ?? "#8a8f98"} stroke="#fff" strokeWidth="2" />
            <text x={x(c.supply ?? 0)} y={y(c.demand ?? 0) + 3.5} textAnchor="middle" fontSize="10" fontWeight="700" fill="#fff">{n}</text>
          </g>
        ))}
      </svg>
      <figcaption className="mt-1 text-xs text-abu">{t("bestuse.matrix_caption", { demand: demandHigh, supply: supplyHigh })}</figcaption>
    </figure>
  );
}

function Places({ title, group, t }: { title: string; group: { items: PlaceNearby[]; total: number }; t: Translate }) {
  return (
    <div className="min-w-0" data-competition-total={group.total}>
      <p className="text-sm font-semibold text-malam">{title} <span className="font-normal text-abu">({formatNumber(group.total, t.locale, 0)})</span></p>
      {group.items.length === 0 ? <p className="text-sm text-abu">{t("geo.none_found")}</p> : (
        <ul className="mt-1 space-y-0.5 text-sm">
          {group.items.slice(0, 8).map((p, i) => <li key={i} className="truncate">{p.name ?? t("geo.place_unnamed")} <span className="text-abu">• {distanceText(p.distanceM)}</span></li>)}
          {group.total > 8 && <li className="text-abu">{t("geo.and_more", { count: group.total - 8 })}</li>}
        </ul>
      )}
    </div>
  );
}

/**
 * Location Intelligence and the enhanced Best Use reading of one station (GEO-01, GEO-03 .. GEO-08).
 * Every figure names its source, how far the source covers the circle and what the reading cannot
 * say. Population is an estimate of residents: it is never presented as footfall.
 */
export default async function StationIntelligencePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const actor = await requireRole([...PAGE_ROLES["/dashboard/geo"]], `/dashboard/geo/stations/${id}`);
  const t = await getT();
  const sp = await searchParams;
  const ctx = await requestContext();
  const asked = Number(first(sp.radius));
  const bestUse = await readable(() => getBestUse(actor, id, { radius: isRadius(asked) ? asked : undefined }, ctx));
  if (!bestUse) return <NoAccess t={t} back="/dashboard/geo" backLabel={t("geo.back_to_map")} />;
  const { intelligence: view, radius } = bestUse;
  const s = view.station;
  const category = ANALYSED_CATEGORIES.includes(first(sp.category)) ? first(sp.category) : bestUse.recommended[0] ?? "food_beverage";
  const competition = view.state === "ready" ? await readable(() => getCompetition(actor, id, category, radius, ctx)) : null;
  const brands = actor.role === "tenant" || actor.role === "officer" ? await listReaderBrands(actor, { prospectsOnly: actor.role === "officer" }) : [];
  const brandId = brands.find((b) => b.id === first(sp.brand))?.id ?? (brands.length === 1 ? brands[0].id : "");
  const cannibal = brandId ? await readable(() => getCannibalization(actor, brandId, id, radius, ctx)) : null;
  const saved = (await savedStationKeys(actor.accountId)).has(s.id);
  const self = `/dashboard/geo/stations/${encodeURIComponent(s.key)}`;
  const link = (over: Record<string, string | number>) => `${self}?${new URLSearchParams({ radius: String(radius), category, ...(brandId ? { brand: brandId } : {}), ...Object.fromEntries(Object.entries(over).map(([k, v]) => [k, String(v)])) })}`;
  const n = (v: number | null, digits = 0) => (v === null ? <Missing t={t} /> : formatNumber(v, t.locale, digits));
  const marketRef = view.parameters.market ?? "";
  const market = (await activeParameter("market")).params;
  const thresholds = { demandHigh: market.demandHigh, supplyHigh: market.supplyHigh };
  const selected = bestUse.categories.find((c) => c.category === category);

  return (
    <div data-station-intelligence={s.key} data-state={view.state} data-radius={radius}>
      <PageHeader title={<>SPBU {s.number} • {s.name} {s.synthetic && <SyntheticBadge t={t} />}</>} description={<>{s.address}{s.city ? ` • ${s.city}` : ""}</>}
        actions={<span className="flex flex-wrap items-center gap-3">
          {s.lat !== null && s.lng !== null && <Link href={`/dashboard/geo?lat=${s.lat}&lng=${s.lng}&zoom=14&focus=${encodeURIComponent(s.key)}`} className="text-sm font-semibold text-tautan hover:underline">{t("geo.show_on_map")}</Link>}
          {saved ? <Badge tone="success" icon="bookmark-check">{t("geo.saved")}</Badge> : <InlineAction action={keepStation} fields={{ station: s.key }}>{t("geo.save")}</InlineAction>}
        </span>} />

      <div className="grid gap-6">
        {view.state !== "ready" && <Alert tone="warning" title={t("geo.not_ready_title")}><ReasonList codes={view.limitations} t={t} /></Alert>}

        <Card title={t("geo.catchment_title")} description={t("geo.catchment_text")}>
          {view.radii.length === 0 ? <EmptyState icon="bullseye" title={t("geo.no_catchment")}>{t("geo.no_catchment_text")}</EmptyState> : (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse" data-catchment-table>
                <thead><tr>
                  <th className={tableHead}>{t("geo.radius")}</th><th className={tableHead}>{t("geo.places_cumulative")}</th><th className={tableHead}>{t("geo.places_band")}</th><th className={tableHead}>{t("geo.places_coverage")}</th>
                  <th className={tableHead}>{t("geo.population_cumulative")}</th><th className={tableHead}>{t("geo.population_band")}</th><th className={tableHead}>{t("geo.population_density")}</th><th className={tableHead}>{t("geo.population_coverage")}</th>
                </tr></thead>
                <tbody>
                  {view.radii.map((r) => (
                    <tr key={r.radius} data-radius-row={r.radius} data-poi-total={r.poi.total ?? ""} data-poi-band={r.poi.band ?? ""} data-poi-coverage={r.poi.coverage} data-population-coverage={r.population.coverage} data-population-total={r.population.total === null ? "" : Math.round(r.population.total)}>
                      <td className={cx(tableCell, "font-semibold")}>{radiusText(r.radius)}</td>
                      <td className={tableCell}>{n(r.poi.total)}</td><td className={tableCell}>{n(r.poi.band)}</td>
                      <td className={tableCell}><CoverageBadge coverage={r.poi.coverage} share={r.poi.share} t={t} /></td>
                      <td className={tableCell}>{n(r.population.total)}{r.population.gridLimited && r.population.total !== null && <span className="text-abu" title={t("geo.grid_limited")}> *</span>}</td>
                      <td className={tableCell}>{n(r.population.band)}</td>
                      <td className={tableCell}>{r.population.densityKm2 === null ? <Missing t={t} /> : t("geo.per_km2", { value: formatNumber(r.population.densityKm2, t.locale, 0) })}</td>
                      <td className={tableCell}><CoverageBadge coverage={r.population.coverage} share={r.population.share} t={t} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-xs text-abu">{t("geo.catchment_note")}</p>
            </div>
          )}
        </Card>

        <Card title={t("geo.character_title")} description={t("geo.character_text", { radius: radiusText(view.analysisRadius) })}>
          {!view.profile ? <p className="text-sm text-abu">{t("geo.no_profile")}</p> : (
            <div className="grid gap-6 lg:grid-cols-2" data-archetype={view.profile.archetype}>
              <div>
                <Facts items={[
                  { label: t("geo.archetype_label"), value: <><span className="font-semibold">{t.dynamic(`geo.archetype.${view.profile.archetype}`)}</span>{view.profile.secondary && <> • {t("geo.archetype_secondary", { name: t.dynamic(`geo.archetype.${view.profile.secondary}`) })}</>}</> },
                  { label: t("geo.archetype_evidence"), value: <ReasonList codes={view.profile.evidence} t={t} family="geo.evidence." empty={t("geo.archetype_no_evidence")} /> },
                  { label: t("geo.comparison_group"), value: t.dynamic(view.profile.comparisonGroup === "all" ? "geo.group_all" : "geo.group_city", { count: view.profile.groupSize }) },
                  { label: t("geo.mobility"), value: view.profile.mobilityEvidence ? t("common.yes") : t("geo.mobility_none") },
                ]} />
                {view.profile.limitations.length > 0 && <div className="mt-3 text-abu"><ReasonList codes={view.profile.limitations} t={t} /></div>}
              </div>
              <div>
                <p className="mb-1 text-sm font-semibold text-malam">{t("geo.generators_title")}</p>
                {!view.generators || view.generators.length === 0 ? <p className="text-sm text-abu">{t("geo.generators_none")}</p> : (
                  <table className="w-full border-collapse" data-generators>
                    <thead><tr><th className={tableHead}>{t("geo.generator_group")}</th><th className={tableHead}>{t("geo.generator_count", { radius: radiusText(view.analysisRadius) })}</th><th className={tableHead}>{t("geo.generator_nearest")}</th></tr></thead>
                    <tbody>{view.generators.map((g) => (
                      <tr key={g.group} data-generator={g.group}><td className={tableCell}>{t.dynamic(`geo.group.${g.group}`, undefined, g.group)}</td><td className={tableCell}>{formatNumber(g.count, t.locale, 0)}</td><td className={tableCell}>{g.nearestM === null ? <Missing t={t} /> : distanceText(g.nearestM)}</td></tr>
                    ))}</tbody>
                  </table>
                )}
              </div>
            </div>
          )}
        </Card>

        <Card title={t("bestuse.title")} description={t("bestuse.text")}
          actions={<span className="flex flex-wrap items-center gap-1 text-sm" data-radius-switch>{RADII.map((r) => <Link key={r} href={link({ radius: r })} className={cx("rounded px-2 py-0.5", r === radius ? "bg-tautan font-semibold text-white" : "text-tautan hover:underline")} aria-current={r === radius ? "true" : undefined}>{radiusText(r)}</Link>)}</span>}>
          <div data-best-use data-recommended={bestUse.recommended.join(",")}>
            {bestUse.recommended.length > 0
              ? <Alert tone="success" title={t("bestuse.recommended_title")}>{t("bestuse.recommended_text", { list: bestUse.recommended.map((c) => t.dynamic(`business_type.${c}`)).join(", ") })}</Alert>
              : <Alert tone="info" title={t("bestuse.none_title")}>{t("bestuse.none_text")}</Alert>}
            <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,560px)_1fr]">
              <Matrix rows={bestUse.categories} demandHigh={thresholds.demandHigh} supplyHigh={thresholds.supplyHigh} t={t} />
              <div className="min-w-0">
                <p className="mb-1 text-sm font-semibold text-malam">{t("bestuse.formats_title")}</p>
                {bestUse.vacant.total === 0 ? <p className="text-sm text-abu">{t("bestuse.formats_no_vacancy")}</p> : bestUse.formats.length === 0 ? <p className="text-sm text-abu">{t("bestuse.formats_no_size", { count: bestUse.vacant.total })}</p> : (
                  <ul className="list-disc pl-4 text-sm" data-formats>{bestUse.formats.map((f) => <li key={f.key} data-format-band={f.key}>{t("bestuse.format_line", { name: t.dynamic(`bestuse.format.${f.key}`, undefined, f.key), count: f.units })}</li>)}</ul>
                )}
                <p className="mt-2 text-xs text-abu">{t("bestuse.formats_note", { known: bestUse.vacant.sizeKnown, total: bestUse.vacant.total })}</p>
                <p className="mt-4 text-sm"><Link href={urlSpbu(s.key)} className="font-semibold text-tautan hover:underline" data-legacy-benchmark>{t("bestuse.legacy_link")}</Link></p>
                <p className="text-xs text-abu">{t("bestuse.legacy_text")}</p>
              </div>
            </div>
            <div className="relative mt-4 overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse" data-best-use-table>
                <thead><tr>
                  <th className={tableHead}>#</th><th className={tableHead}>{t("bestuse.category")}</th><th className={tableHead}>{t("bestuse.demand")}</th><th className={tableHead}>{t("bestuse.supply")}</th><th className={tableHead}>{t("bestuse.reading")}</th>
                  <th className={tableHead}>{t("bestuse.actual_expected")}</th><th className={tableHead}>{t("bestuse.gap")}</th>
                </tr></thead>
                <tbody>
                  {bestUse.categories.map((c, i) => (
                    <Fragment key={c.category}>
                    <tr className="[&>td]:border-b-0" data-category={c.category} data-quadrant={c.quadrant} data-demand={c.demand ?? ""} data-supply={c.supply ?? ""} data-gap={c.gap?.defined ? c.gap.gapPct.toFixed(2) : c.gap ? "undefined" : ""} data-recommended={c.recommended}>
                      <td className={tableCell}>{i + 1}</td>
                      <td className={cx(tableCell, "font-semibold")}>{t.dynamic(`business_type.${c.category}`)}</td>
                      <td className={tableCell}><ScoreBar value={c.demand} t={t} /></td>
                      <td className={tableCell}><ScoreBar value={c.supply} t={t} color="#52606d" /></td>
                      <td className={tableCell}><MarketQuadrant quadrant={c.quadrant} t={t} /></td>
                      <td className={tableCell}>{c.gap ? `${formatNumber(c.gap.actual, t.locale, 0)} / ${formatNumber(c.gap.expected, t.locale, 1)}` : <Missing t={t} />}</td>
                      <td className={tableCell}>{!c.gap ? <Missing t={t} /> : c.gap.defined ? `${c.gap.gapPct > 0 ? "+" : ""}${formatNumber(c.gap.gapPct, t.locale, 2)}%` : <span className="text-abu">{t("bestuse.gap_undefined")}</span>}</td>
                    </tr>
                    <tr data-factors={c.category}>
                      <td className={cx(tableCell, "pt-0")} /><td className={cx(tableCell, "pt-0")} colSpan={6}>
                        <div className="grid gap-x-6 gap-y-2 text-abu md:grid-cols-2">
                          <div><p className="text-xs font-semibold text-tinta">{t("bestuse.supporting")}</p><ReasonList codes={c.supporting} t={t} empty="–" /></div>
                          <div><p className="text-xs font-semibold text-tinta">{t("bestuse.limiting")}</p><ReasonList codes={c.limiting} t={t} empty="–" /></div>
                        </div>
                      </td>
                    </tr>
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-abu">{t("bestuse.method_note", { radius: radiusText(radius) })}</p>
            <div className="mt-2"><ParameterRefs refs={bestUse.parameters} labels={view.parameterLabels} t={t} /></div>
            <span hidden data-market-ref={marketRef} />
          </div>
        </Card>

        <Card title={t("competition.title", { category: t.dynamic(`business_type.${category}`), radius: radiusText(radius) })} description={t("competition.text")}
          actions={<form method="get" action={self} className="flex items-center gap-2">
            <input type="hidden" name="radius" value={radius} />{brandId && <input type="hidden" name="brand" value={brandId} />}
            <label htmlFor="competition-category" className="sr-only">{t("bestuse.category")}</label>
            <select id="competition-category" name="category" defaultValue={category} className="isian isian-pilih py-1.5 text-sm">{ANALYSED_CATEGORIES.map((c) => <option key={c} value={c}>{t.dynamic(`business_type.${c}`)}</option>)}</select>
            <button type="submit" className={cx(tombol.garis, "px-3 py-1 text-sm")}>{t("competition.show")}</button>
          </form>}>
          {!competition || !competition.available ? <p className="text-sm text-abu" data-competition="unavailable">{t("competition.unavailable")}</p> : (
            <div data-competition={category}>
              {selected && <p className="mb-3 text-sm">{t("competition.intensity")}: <ScoreBar value={selected.supply} t={t} color="#52606d" /> • <MarketQuadrant quadrant={selected.quadrant} t={t} /></p>}
              <div className="grid gap-4 md:grid-cols-3">
                <Places title={t("competition.direct")} group={competition.direct} t={t} />
                <Places title={t("competition.indirect")} group={competition.indirect} t={t} />
                <Places title={t("competition.complementary")} group={competition.complementary} t={t} />
              </div>
              <div className="mt-4" data-brand-penetration={competition.brands.length}>
                <p className="text-sm font-semibold text-malam">{t("competition.brands_title")}</p>
                {competition.brands.length === 0 ? <p className="text-sm text-abu">{t("competition.brands_none")}</p>
                  : <p className="text-sm">{competition.brands.slice(0, 12).map((b) => `${b.brand} (${b.places})`).join(" • ")}</p>}
                <p className="mt-1 text-xs text-abu">{t("competition.brands_note")}</p>
              </div>
            </div>
          )}
        </Card>

        {brands.length > 0 && (
          <Card title={t("cannibal.title")} description={t("cannibal.text", { radius: radiusText(radius) })}
            actions={brands.length > 1 ? <form method="get" action={self} className="flex items-center gap-2">
              <input type="hidden" name="radius" value={radius} /><input type="hidden" name="category" value={category} />
              <label htmlFor="cannibal-brand" className="sr-only">{t("cannibal.brand")}</label>
              <select id="cannibal-brand" name="brand" defaultValue={brandId} className="isian isian-pilih py-1.5 text-sm"><option value="">{t("common.choose")}</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
              <button type="submit" className={cx(tombol.garis, "px-3 py-1 text-sm")}>{t("competition.show")}</button>
            </form> : undefined}>
            {!cannibal ? <p className="text-sm text-abu">{t("cannibal.choose")}</p> : (
              <div data-cannibalization={cannibal.state} data-highest-share={cannibal.highestShare ?? ""}>
                {cannibal.state === "no_outlets_declared" && <Alert tone="info" title={t("cannibal.unknown_title")}>{t("cannibal.no_outlets", { brand: cannibal.brand.name })} <Link href={`/dashboard/brands/${cannibal.brand.id}/outlets`} className="font-semibold text-tautan hover:underline">{t("outlets.manage")}</Link></Alert>}
                {cannibal.state === "no_coordinates" && <Alert tone="warning" title={t("cannibal.unknown_title")}>{reasonText("station_without_valid_coordinates", t)}</Alert>}
                {cannibal.state === "computed" && (cannibal.overlaps.length === 0
                  ? <p className="text-sm">{t("cannibal.none", { brand: cannibal.brand.name, count: cannibal.outletsDeclared, radius: radiusText(radius) })}</p>
                  : <>
                    <p className="mb-2 text-sm">{t("cannibal.found", { brand: cannibal.brand.name, count: cannibal.overlaps.length, share: formatNumber((cannibal.highestShare ?? 0) * 100, t.locale, 0) })}</p>
                    <ul className="list-disc pl-4 text-sm">{cannibal.overlaps.map((o) => <li key={o.outlet.id} data-overlap={o.outlet.name}>{o.outlet.name} • {distanceText(o.distanceM)} • {t("cannibal.share", { share: formatNumber(o.share * 100, t.locale, 0) })}</li>)}</ul>
                  </>)}
                <p className="mt-2 text-xs text-abu">{t("cannibal.note")}</p>
              </div>
            )}
          </Card>
        )}

        <Card title={t("geo.sources_title")} description={t("geo.sources_text")}>
          <SourceLines source={view.source} t={t} />
          <div className="mt-3" data-limitations={view.limitations.join(",")}>
            <p className="mb-1 text-sm font-semibold text-malam">{t("geo.limitations_title")}</p>
            <ReasonList codes={view.limitations} t={t} empty={t("geo.limitations_none")} />
          </div>
        </Card>
      </div>
    </div>
  );
}
