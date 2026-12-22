"use client";
import "leaflet/dist/leaflet.css";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type * as Leaflet from "leaflet";
import { keepStation } from "@/app/actions/intelligence";
import Ikon from "@/components/Ikon";
import { useT } from "@/components/I18nProvider";
import { Badge } from "@/components/ui/basics";
import { InlineAction } from "@/components/workspace/forms";
import { cx, tombol } from "@/lib/gaya";
import type { MapCell, MapLayer, MapStation, MapView } from "@/modules/intelligence/index";
import { formatCurrency, formatNumber } from "@/shared/i18n/index";

type Option = { value: string; label: string };
type Props = {
  layers: MapLayer[]; categories: Option[]; archetypes: Option[]; quadrants: Option[];
  initial: { lat: number; lng: number; zoom: number; layer: MapLayer; category: string; focus: string | null; archetype: string; quadrant: string; vacantOnly: boolean };
  saved: string[]; radii: number[];
};

/**
 * Colours. One blue ramp, light to dark, for every magnitude layer; three validated hues for the
 * market quadrants (validated all-pairs for colour-vision deficiency); gray for "uncertain" and a
 * hollow mark for "no data", so a missing reading is never drawn as a low value.
 */
const RAMP = ["#dbeafe", "#9cc7f5", "#5da2ea", "#257de0", "#0f4fa3"] as const;
const QUADRANT_COLOR: Record<string, string> = { white_space: "#00b894", competitive: "#257de0", saturation_risk: "#f47230", uncertain: "#8a8f98" };
const INK = "#1f2933";
const HOLLOW = "#6b7280";
const MAX_COMPARE = 4;

type Style = { fill: string; hollow: boolean; cls: number | string };
const steps = (n: number): number => (n <= 0 ? -1 : n === 1 ? 1 : n === 2 ? 2 : n <= 4 ? 3 : 4);

function styleOf(s: MapStation, layer: MapLayer, breaks: number[] | null): Style {
  if (layer === "vacancy") { const k = steps(s.vacant); return k < 0 ? { fill: "#fff", hollow: true, cls: "none" } : { fill: RAMP[k], hollow: false, cls: k }; }
  if (layer === "tenants") { const k = steps(s.tenants.length); return k < 0 ? { fill: "#fff", hollow: true, cls: "none" } : { fill: RAMP[k], hollow: false, cls: k }; }
  if (layer === "rental") {
    if (s.ratePerM2 === null || !breaks) return { fill: "#fff", hollow: true, cls: "none" };
    let k = 0;
    while (k < breaks.length && s.ratePerM2 >= breaks[k]) k += 1;
    return { fill: RAMP[Math.min(k, RAMP.length - 1)], hollow: false, cls: k };
  }
  if (layer === "opportunity") {
    const q = s.quadrant ?? "insufficient_data";
    return q === "insufficient_data" ? { fill: "#fff", hollow: true, cls: q } : { fill: QUADRANT_COLOR[q], hollow: false, cls: q };
  }
  return s.vacant > 0 ? { fill: RAMP[3], hollow: false, cls: "vacant" } : { fill: "#fff", hollow: true, cls: "none" };
}

/** Class breaks of the heat cells in view: quintiles of the values shown, so the ramp uses its whole range. */
function cellBreaks(cells: MapCell[]): number[] {
  const sorted = cells.map((c) => c.value).filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (sorted.length < 5) return [];
  return [1, 2, 3, 4].map((i) => sorted[Math.floor((i * sorted.length) / 5)]);
}

/**
 * Geospatial workspace (GEO-02). The map asks the server for what lies inside the current view
 * only: clusters when zoomed out, stations when zoomed in, plus one thematic layer. The list beside
 * the map shows the same stations and is the table view of the map: selecting on either side
 * selects on the other.
 */
export function GeoWorkspace({ layers, categories, archetypes, quadrants, initial, saved, radii }: Props) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const r = useRef({ L: null as typeof Leaflet | null, map: null as Leaflet.Map | null, marks: null as Leaflet.LayerGroup | null, heat: null as Leaflet.LayerGroup | null, rings: null as Leaflet.LayerGroup | null,
    abort: undefined as AbortController | undefined, timer: 0, focusDone: false });
  const [layer, setLayer] = useState<MapLayer>(initial.layer);
  const [category, setCategory] = useState(initial.category);
  const [filters, setFilters] = useState({ q: "", archetype: initial.archetype, quadrant: initial.quadrant, vacantOnly: initial.vacantOnly });
  const [view, setView] = useState<MapView | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [selected, setSelected] = useState<string | null>(initial.focus);
  const [ring, setRing] = useState<number[]>(radii.slice(0, 2));
  const [picked, setPicked] = useState<string[]>([]);
  const kept = useMemo(() => new Set(saved), [saved]);
  const needsCategory = layer === "opportunity" || layer === "competitors" || filters.quadrant !== "";
  const query = useMemo(() => ({ layer, category, ...filters }), [layer, category, filters]);
  const queryRef = useRef(query);
  queryRef.current = query;

  const load = useCallback(() => {
    const c = r.current;
    if (!c.map) return;
    const b = c.map.getBounds(), q = queryRef.current;
    const p = new URLSearchParams({ west: b.getWest().toFixed(5), south: b.getSouth().toFixed(5), east: b.getEast().toFixed(5), north: b.getNorth().toFixed(5), zoom: String(Math.round(c.map.getZoom())), layer: q.layer });
    const withCategory = q.layer === "opportunity" || q.layer === "competitors" || q.quadrant !== "";
    if (withCategory || q.category) p.set("category", q.category);
    if (q.q) p.set("q", q.q);
    if (q.archetype) p.set("archetype", q.archetype);
    if (q.quadrant) p.set("quadrant", q.quadrant);
    if (q.vacantOnly) p.set("vacantOnly", "1");
    c.abort?.abort();
    const abort = (c.abort = new AbortController());
    setState("loading");
    fetch(`/api/v1/geo/map?${p}`, { signal: abort.signal, headers: { accept: "application/json" } })
      .then(async (res) => { if (!res.ok) throw new Error(String(res.status)); return (await res.json()) as MapView; })
      .then((data) => { setView(data); setState("ready"); })
      .catch((e: unknown) => { if ((e as { name?: string }).name !== "AbortError") setState("error"); });
    const centre = c.map.getCenter();
    const url = new URL(window.location.href);
    url.searchParams.set("lat", centre.lat.toFixed(5)); url.searchParams.set("lng", centre.lng.toFixed(5)); url.searchParams.set("zoom", String(Math.round(c.map.getZoom())));
    url.searchParams.set("layer", q.layer); url.searchParams.set("category", q.category);
    // Filters travel with the address, so a shared or reloaded link shows the same selection.
    for (const [k, v] of [["archetype", q.archetype], ["quadrant", q.quadrant], ["vacant", q.vacantOnly ? "1" : ""]]) { if (v) url.searchParams.set(k, v); else url.searchParams.delete(k); }
    window.history.replaceState(null, "", url);
  }, []);

  // The map is created once and driven imperatively; React owns the list and the controls.
  useEffect(() => {
    let alive = true;
    const c = r.current;
    void import("leaflet").then((L) => {
      if (!alive || !box.current || c.map) return;
      c.L = L;
      const map = (c.map = L.map(box.current, { minZoom: 4, maxZoom: 18, preferCanvas: true }).setView([initial.lat, initial.lng], initial.zoom));
      map.attributionControl.setPrefix(false);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap" }).addTo(map);
      c.heat = L.layerGroup().addTo(map); c.rings = L.layerGroup().addTo(map); c.marks = L.layerGroup().addTo(map);
      map.on("moveend", () => { window.clearTimeout(c.timer); c.timer = window.setTimeout(load, 220); });
      load();
    });
    return () => { alive = false; window.clearTimeout(c.timer); c.abort?.abort(); c.map?.remove(); c.map = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { if (r.current.map) load(); }, [query, load]);

  const stations = view?.stations ?? [];
  const chosen = stations.find((s) => s.key === selected) ?? null;
  const heatBreaks = useMemo(() => (view?.cells ? cellBreaks(view.cells) : []), [view]);

  // Draws what the server returned. Marks are cheap canvas circles, so a redraw per answer is fine.
  useEffect(() => {
    const c = r.current, L = c.L;
    if (!L || !c.map || !c.marks || !c.heat || !view) return;
    c.marks.clearLayers(); c.heat.clearLayers();
    if (view.cells) {
      for (const cell of view.cells) {
        let k = 0;
        while (k < heatBreaks.length && cell.value >= heatBreaks[k]) k += 1;
        L.rectangle([[cell.south, cell.west], [cell.north, cell.east]], { stroke: false, fillColor: RAMP[Math.min(k, 4)], fillOpacity: 0.6, interactive: false }).addTo(c.heat);
      }
    }
    for (const p of view.places ?? []) {
      L.circleMarker([p.lat, p.lng], { radius: 4, color: "#fff", weight: 1, fillColor: INK, fillOpacity: 0.9 })
        .bindTooltip(`${p.name ?? t("geo.place_unnamed")}${p.brand ? ` (${p.brand})` : ""}`).addTo(c.heat);
    }
    for (const g of view.clusters) {
      const size = g.stations >= 500 ? 52 : g.stations >= 100 ? 44 : 36;
      const icon = L.divIcon({ className: "", iconSize: [size, size], iconAnchor: [size / 2, size / 2],
        html: `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${RAMP[3]};color:#fff;border:2px solid #fff;box-shadow:0 1px 4px rgb(0 0 0/.3);display:flex;align-items:center;justify-content:center;font:600 12px/1 system-ui">${g.stations}</div>` });
      L.marker([g.lat, g.lng], { icon, title: t("geo.cluster_title", { count: g.stations, vacant: g.vacant }), keyboard: true })
        .on("click", () => c.map?.fitBounds([[g.south, g.west], [g.north, g.east]], { padding: [40, 40], maxZoom: 14 })).addTo(c.marks);
    }
    const thematic = view.layer === "population" || view.layer === "places" || view.layer === "competitors";
    for (const s of view.stations) {
      const st = styleOf(s, view.layer, view.rateBreaks);
      const on = s.key === selected;
      L.circleMarker([s.lat, s.lng], { radius: on ? 10 : thematic ? 5 : 8, color: on ? INK : st.hollow ? HOLLOW : "#fff", weight: on ? 3 : 2, dashArray: st.hollow && st.cls === "insufficient_data" ? "3 3" : undefined,
        fillColor: thematic ? RAMP[4] : st.fill, fillOpacity: 1 })
        .bindTooltip(`SPBU ${s.number} • ${s.name}`).on("click", () => setSelected(s.key)).addTo(c.marks);
    }
  }, [view, selected, heatBreaks, t]);

  // Radius rings around the selected station.
  useEffect(() => {
    const c = r.current, L = c.L;
    if (!L || !c.rings) return;
    c.rings.clearLayers();
    if (!chosen) return;
    for (const m of ring) {
      L.circle([chosen.lat, chosen.lng], { radius: m, color: INK, weight: 1.5, dashArray: "6 4", fill: false, interactive: false }).addTo(c.rings);
    }
  }, [chosen, ring, view]);

  // A station named in the address (?focus=) is selected once it arrives; a selection made here is written back to it.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (selected) url.searchParams.set("focus", selected); else url.searchParams.delete("focus");
    window.history.replaceState(null, "", url);
    if (!selected) return;
    document.querySelector(`[data-station="${CSS.escape(selected)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [selected, view]);

  const go = (s: MapStation) => { setSelected(s.key); r.current.map?.setView([s.lat, s.lng], Math.max(r.current.map.getZoom(), 14)); };
  const pick = (key: string) => setPicked((p) => (p.includes(key) ? p.filter((x) => x !== key) : p.length >= MAX_COMPARE ? p : [...p, key]));
  const select = "isian py-1.5 text-sm";
  const rate = (v: number | null) => (v === null ? t("geo.rate_unknown") : t("geo.rate_per_m2", { amount: formatCurrency(v, t.locale) }));

  const legend: { color: string; hollow?: boolean; dashed?: boolean; label: string }[] =
    layer === "opportunity" ? [...["white_space", "competitive", "saturation_risk", "uncertain"].map((q) => ({ color: QUADRANT_COLOR[q], label: t.dynamic(`geo.quadrant.${q}`) })), { color: "#fff", hollow: true, dashed: true, label: t("geo.quadrant.insufficient_data") }]
    : layer === "vacancy" || layer === "tenants" ? [{ color: "#fff", hollow: true, label: t.dynamic(`geo.legend.${layer}_none`) }, ...["1", "2", "3–4", "5+"].map((x, i) => ({ color: RAMP[i + 1], label: x }))]
    : layer === "rental" ? [{ color: "#fff", hollow: true, label: t("geo.rate_unknown") }, ...RAMP.map((color, i) => ({ color, label: t.dynamic(`geo.legend.quintile_${i + 1}`) }))]
    : layer === "population" || layer === "places" ? RAMP.map((color, i) => ({ color, label: t.dynamic(`geo.legend.quintile_${i + 1}`) }))
    : layer === "competitors" ? [{ color: INK, label: t("geo.legend.competitor") }, { color: RAMP[4], label: t("geo.legend.station") }]
    : [{ color: RAMP[3], label: t("geo.legend.station_vacant") }, { color: "#fff", hollow: true, label: t("geo.legend.station_full") }];

  return (
    <div data-geo-workspace data-map-state={state} data-map-mode={view?.mode ?? ""} data-map-matched={view?.matched ?? ""} data-layer={layer} data-layer-note={view?.layerNote ?? ""}>
      <form className="mb-3 grid gap-2 rounded-lg border border-garis/70 bg-white p-3 shadow-kartu sm:grid-cols-2 lg:grid-cols-6" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); setFilters((x) => ({ ...x, q: String(f.get("q") ?? "").trim() })); }}>
        <label className="text-xs font-semibold text-abu lg:col-span-2">{t("geo.filter_search")}
          <span className="mt-1 flex gap-1"><input name="q" defaultValue={filters.q} maxLength={60} placeholder={t("geo.filter_search_hint")} className={cx(select, "w-full")} />
            <button type="submit" className={cx(tombol.gelap, "px-3 py-1 text-sm")} aria-label={t("common.search")}><Ikon nama="search" /></button></span>
        </label>
        <label className="text-xs font-semibold text-abu">{t("geo.filter_layer")}
          <select id="geo-layer" value={layer} onChange={(e) => setLayer(e.target.value as MapLayer)} className={cx(select, "isian-pilih mt-1 w-full")}>
            {layers.map((x) => <option key={x} value={x}>{t.dynamic(`geo.layer.${x}`)}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold text-abu">{t("geo.filter_category")}
          <select id="geo-category" value={category} onChange={(e) => setCategory(e.target.value)} className={cx(select, "isian-pilih mt-1 w-full")}>
            {categories.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold text-abu">{t("geo.filter_archetype")}
          <select id="geo-archetype" value={filters.archetype} onChange={(e) => setFilters((x) => ({ ...x, archetype: e.target.value }))} className={cx(select, "isian-pilih mt-1 w-full")}>
            <option value="">{t("geo.filter_all")}</option>
            {archetypes.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold text-abu">{t("geo.filter_quadrant")}
          <select id="geo-quadrant" value={filters.quadrant} onChange={(e) => setFilters((x) => ({ ...x, quadrant: e.target.value }))} className={cx(select, "isian-pilih mt-1 w-full")}>
            <option value="">{t("geo.filter_all")}</option>
            {quadrants.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm sm:col-span-2 lg:col-span-6">
          <input id="geo-vacant" type="checkbox" checked={filters.vacantOnly} onChange={(e) => setFilters((x) => ({ ...x, vacantOnly: e.target.checked }))} className="size-4" />{t("geo.filter_vacant")}
          {needsCategory && <span className="text-xs text-abu">{t("geo.category_applies", { category: categories.find((x) => x.value === category)?.label ?? category })}</span>}
        </label>
      </form>

      <div className="grid gap-3 lg:grid-cols-[minmax(300px,380px)_1fr]">
        <section className="order-2 flex max-h-[640px] min-h-[320px] flex-col rounded-lg border border-garis/70 bg-white shadow-kartu lg:order-1" aria-label={t("geo.list_title")}>
          <header className="border-b border-garis px-3 py-2">
            <p className="text-sm font-semibold text-malam" role="status" data-geo-count>
              {state === "error" ? t("geo.load_failed") : !view ? t("geo.loading") : view.mode === "clusters" ? t("geo.count_clusters", { count: formatNumber(view.matched, t.locale) }) : t("geo.count_stations", { count: formatNumber(view.matched, t.locale) })}
            </p>
            {view?.truncated && <p className="text-xs text-abu">{t("geo.truncated", { shown: view.stations.length })}</p>}
            {picked.length > 0 && (
              <p className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                <span>{t("geo.picked", { count: picked.length, limit: MAX_COMPARE })}</span>
                {picked.length >= 2 && <Link href={`/dashboard/geo/compare?s=${picked.map(encodeURIComponent).join(",")}`} className="font-semibold text-tautan hover:underline" data-geo-compare>{t("geo.compare")}</Link>}
                <button type="button" className="text-abu underline" onClick={() => setPicked([])}>{t("geo.clear")}</button>
              </p>
            )}
          </header>
          <ul className="min-h-0 flex-1 divide-y divide-garis/70 overflow-y-auto" data-geo-list>
            {view?.mode === "clusters" && stations.length === 0 && <li className="px-3 py-6 text-center text-sm text-abu">{t("geo.zoom_for_list")}</li>}
            {view && view.mode === "stations" && stations.length === 0 && <li className="px-3 py-6 text-center text-sm text-abu">{t("geo.none_in_view")}</li>}
            {stations.map((s) => {
              const st = styleOf(s, layer, view?.rateBreaks ?? null);
              return (
                <li key={s.key} data-station={s.key} data-vacant={s.vacant} data-class={st.cls} data-selected={s.key === selected} className={cx("px-3 py-2", s.key === selected && "bg-[#eef5fd]")}>
                  <div className="flex items-start gap-2">
                    <input type="checkbox" className="mt-1 size-4" checked={picked.includes(s.key)} onChange={() => pick(s.key)} aria-label={t("geo.pick", { number: s.number })} disabled={!picked.includes(s.key) && picked.length >= MAX_COMPARE} />
                    <button type="button" className="min-w-0 flex-1 text-left" onClick={() => go(s)}>
                      <span className="flex items-center gap-2 text-sm font-semibold text-malam">
                        <span aria-hidden className="inline-block size-3 shrink-0 rounded-full" style={{ background: st.fill, border: `2px ${st.cls === "insufficient_data" ? "dashed" : "solid"} ${st.hollow ? HOLLOW : "#fff"}`, boxShadow: st.hollow ? undefined : "0 0 0 1px #cbd2d9" }} />
                        SPBU {s.number}{s.synthetic && <Badge tone="neutral" icon="flask">{t("common.synthetic")}</Badge>}
                      </span>
                      <span className="block truncate text-xs text-abu">{s.name} • {s.city}</span>
                      <span className="block text-xs text-tinta">
                        {t("geo.item_units", { vacant: s.vacant, total: s.total })} • {rate(s.ratePerM2)}
                        {s.archetype && s.archetype !== "unclassified" && <> • {t.dynamic(`geo.archetype.${s.archetype}`)}</>}
                        {s.quadrant && <> • {t.dynamic(`geo.quadrant.${s.quadrant}`)}</>}
                      </span>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        <div className="order-1 min-w-0 lg:order-2">
          <div ref={box} className="h-[420px] w-full rounded-lg border border-garis/70 bg-[#e8eef4] lg:h-[560px]" role="application" aria-label={t("geo.map_label")} data-geo-map />
          <div className="mt-2 rounded-lg border border-garis/70 bg-white p-3 text-xs shadow-kartu" data-legend={layer}>
            <p className="mb-1.5 font-semibold text-malam">{t.dynamic(`geo.layer.${layer}`)}: <span className="font-normal text-abu">{t.dynamic(`geo.layer_text.${layer}`)}</span></p>
            <ul className="flex flex-wrap gap-x-4 gap-y-1">
              {legend.map((x, i) => (
                <li key={i} className="flex items-center gap-1.5">
                  <span aria-hidden className="inline-block size-3 rounded-full" style={{ background: x.color, border: x.hollow ? `2px ${x.dashed ? "dashed" : "solid"} ${HOLLOW}` : "1px solid #cbd2d9" }} />{x.label}
                </li>
              ))}
            </ul>
            {view?.layerNote && <p className="mt-2 font-semibold text-[#8a4b00]" role="status">{t.dynamic(`geo.note.${view.layerNote}`)}</p>}
            {layer === "rental" && view?.rateBreaks && <p className="mt-2 text-abu">{t("geo.legend.rate_breaks", { values: view.rateBreaks.map((v) => formatCurrency(v, t.locale)).join(" • ") })}</p>}
            {(layer === "population" || layer === "places" || layer === "competitors") && view && (
              <p className="mt-2 text-abu" data-geo-source>
                {t("geo.source")}: {layer === "population" ? view.sources.population ?? t("geo.source_none") : view.sources.places ?? t("geo.source_none")}
                {view.sources.synthetic && <> • {t("geo.source_synthetic")}</>}
              </p>
            )}
            {layer === "population" && <p className="mt-1 text-abu">{t("geo.population_not_footfall")}</p>}
          </div>
        </div>
      </div>

      {chosen && (
        <section className="mt-3 rounded-lg border border-garis/70 bg-white p-4 shadow-kartu" data-geo-selected={chosen.key} aria-live="polite">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-lg font-semibold text-malam">SPBU {chosen.number} • {chosen.name}</h2>
              <p className="text-sm text-abu">{chosen.city} • {t("geo.item_units", { vacant: chosen.vacant, total: chosen.total })} • {rate(chosen.ratePerM2)}</p>
              {chosen.tenants.length > 0 && <p className="mt-1 text-sm">{t("geo.tenants_here")}: {chosen.tenants.slice(0, 8).join(", ")}{chosen.tenants.length > 8 ? ` +${chosen.tenants.length - 8}` : ""}</p>}
              {chosen.quadrant && <p className="mt-1 text-sm">{t("geo.reading_line", { category: categories.find((x) => x.value === category)?.label ?? category, quadrant: t.dynamic(`geo.quadrant.${chosen.quadrant}`),
                demand: chosen.demand === null ? t("common.unknown") : formatNumber(chosen.demand, t.locale, 1), supply: chosen.supply === null ? t("common.unknown") : formatNumber(chosen.supply, t.locale, 1) })}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link href={`/dashboard/geo/stations/${encodeURIComponent(chosen.key)}?category=${encodeURIComponent(category)}`} className={cx(tombol.utama, "px-3 py-1.5 text-sm")} data-geo-open>{t("geo.open_analysis")}</Link>
              {kept.has(chosen.uuid) ? <Badge tone="success" icon="bookmark-check">{t("geo.saved")}</Badge> : (
                <InlineAction key={chosen.key} action={keepStation} fields={{ station: chosen.key }}>{t("geo.save")}</InlineAction>
              )}
            </div>
          </div>
          <fieldset className="mt-3 flex flex-wrap items-center gap-3 text-sm">
            <legend className="mb-1 text-xs font-semibold text-abu">{t("geo.rings")}</legend>
            {radii.map((m) => (
              <label key={m} className="flex items-center gap-1.5"><input type="checkbox" className="size-4" checked={ring.includes(m)} onChange={() => setRing((x) => (x.includes(m) ? x.filter((y) => y !== m) : [...x, m]))} />{m >= 1000 ? `${m / 1000} km` : `${m} m`}</label>
            ))}
          </fieldset>
        </section>
      )}
    </div>
  );
}
