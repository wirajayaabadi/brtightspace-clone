import Link from "next/link";
import { dropFromShortlist, seenTariff } from "@/app/actions/commercial";
import { Alert, Badge, Card, EmptyState, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { Missing, PublicLabelBadge } from "@/components/workspace/commercial";
import { InlineAction } from "@/components/workspace/forms";
import { SyntheticBadge } from "@/components/workspace/parts";
import { readable } from "@/lib/access";
import { requestContext, requireRole } from "@/lib/auth";
import { urlLahan, urlSpbu } from "@/lib/format";
import { tombol } from "@/lib/gaya";
import { getT } from "@/lib/i18n";
import { COMPARE_LIMIT, compareUnits, getShortlist, SHORTLIST_LIMIT } from "@/modules/inventory/index";
import { PAGE_ROLES } from "@/modules/platform/index";
import { formatCurrency, formatDate, formatNumber } from "@/shared/i18n/index";

/**
 * The tenant's saved locations and their comparison. The comparison puts facts side by side on
 * a yearly basis and in the order chosen; it does not rank, score or recommend. A value that is
 * not on record is said to be unknown, and a tariff "on request" is never shown as an amount.
 */
export default async function ShortlistPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const actor = await requireRole([...PAGE_ROLES["/dashboard/shortlist"]], "/dashboard/shortlist");
  const t = await getT();
  const list = await getShortlist(actor, await requestContext());
  const raw = (await searchParams).banding;
  const asked = [...new Set((Array.isArray(raw) ? raw : raw ? [raw] : []).filter((x) => list.items.some((i) => i.unit.id === x)))];
  const tooMany = asked.length > COMPARE_LIMIT;
  const rows = asked.length >= 2 && !tooMany ? (await readable(() => compareUnits(asked))) ?? [] : [];
  const n = (v: number | null, unit: string) => (v === null ? <Missing t={t} /> : `${formatNumber(v, t.locale)} ${unit}`);

  return (
    <>
      <PageHeader title={t("workspace.nav.shortlist")} description={t("shortlist.intro", { limit: SHORTLIST_LIMIT })}
        actions={<Link href="/list/lahan" className={tombol.garis}>{t("shortlist.browse")}</Link>} />
      <div className="grid gap-6">
        {list.withdrawn > 0 && <Alert tone="info">{t("shortlist.withdrawn", { count: list.withdrawn })}</Alert>}
        <Card title={t("shortlist.list_title", { count: list.items.length })} description={t("shortlist.list_text", { limit: COMPARE_LIMIT })}>
          {list.items.length === 0 ? <EmptyState icon="bookmark-heart" title={t("shortlist.empty")}>{t("shortlist.empty_text")} <Link href="/list/lahan" className="font-semibold text-tautan hover:underline">{t("shortlist.browse")}</Link></EmptyState> : (
            <form method="get" action="/dashboard/shortlist" id="compare-form">
              {tooMany && <div className="mb-3"><Alert tone="warning">{t("shortlist.too_many", { limit: COMPARE_LIMIT })}</Alert></div>}
              <ul className="divide-y divide-garis/70">
                {list.items.map((i) => (
                  <li key={i.unit.id} className="flex flex-wrap items-start justify-between gap-3 py-3" data-shortlist-unit={i.unit.kode} data-tariff-changed={i.tariffChanged}>
                    <label className="flex min-w-0 flex-1 items-start gap-3">
                      <input type="checkbox" name="banding" value={i.unit.id} defaultChecked={asked.includes(i.unit.id)} className="mt-1 size-4" aria-label={t("shortlist.pick", { code: i.unit.kode })} />
                      <span className="min-w-0">
                        <span className="font-semibold text-malam">{i.unit.kode}</span> · SPBU {i.station.nomor} {i.station.nama} {i.unit.simulasi && <SyntheticBadge t={t} />} <PublicLabelBadge label={i.unit.label} t={t} />
                        <span className="block text-sm text-abu">{i.station.kota || t("common.unknown")} · {t("shortlist.added_on", { date: formatDate(i.addedAt, t.locale) })}</span>
                        {i.tariffChanged && <span className="mt-1 block"><Badge tone="warning" icon="exclamation-triangle">{t("shortlist.tariff_changed")}</Badge></span>}
                      </span>
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={urlLahan(i.station.id, i.unit.id)} className="text-sm font-semibold text-tautan hover:underline">{t("shortlist.open")}</Link>
                    </div>
                  </li>
                ))}
              </ul>
              <button type="submit" className={`${tombol.gelap} mt-4`}>{t("shortlist.compare")}</button>
            </form>
          )}
          {list.items.length > 0 && (
            <details className="mt-4">
              <summary className="cursor-pointer text-sm font-semibold text-tautan hover:underline">{t("shortlist.manage")}</summary>
              <ul className="mt-2 divide-y divide-garis/70">
                {list.items.map((i) => (
                  <li key={i.unit.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <span>{i.unit.kode} · SPBU {i.station.nomor}</span>
                    <span className="flex flex-wrap gap-2">
                      {i.tariffChanged && <InlineAction action={seenTariff} fields={{ unitId: i.unit.id }} pendingLabel={t("common.saving")}>{t("shortlist.acknowledge")}</InlineAction>}
                      <InlineAction action={dropFromShortlist} fields={{ unitId: i.unit.id }} variant="merah" pendingLabel={t("common.saving")}>{t("shortlist.remove")}</InlineAction>
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </Card>

        {rows.length >= 2 && (
          <Card title={t("shortlist.compare_title", { count: rows.length })} description={t("shortlist.compare_text")}>
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse" data-compare-table>
                <thead><tr><th className={tableHead}>{t("shortlist.fact")}</th>{rows.map((r) => <th key={r.unit.id} className={tableHead} scope="col"><Link href={urlLahan(r.station.id, r.unit.id)} className="text-tautan hover:underline">{r.unit.kode}</Link></th>)}</tr></thead>
                <tbody>
                  <tr><th scope="row" className={`${tableCell} text-left font-semibold`}>SPBU</th>{rows.map((r) => <td key={r.unit.id} className={tableCell}><Link href={urlSpbu(r.station.id)} className="text-tautan hover:underline">{r.station.nomor}</Link> · {r.station.nama}</td>)}</tr>
                  <tr><th scope="row" className={`${tableCell} text-left font-semibold`}>{t("assets.city")}</th>{rows.map((r) => <td key={r.unit.id} className={tableCell}>{r.station.kota || <Missing t={t} />}</td>)}</tr>
                  <tr><th scope="row" className={`${tableCell} text-left font-semibold`}>{t("units.public_label")}</th>{rows.map((r) => <td key={r.unit.id} className={tableCell}><PublicLabelBadge label={r.unit.label} t={t} /></td>)}</tr>
                  <tr><th scope="row" className={`${tableCell} text-left font-semibold`}>{t("units.size")}</th>{rows.map((r) => <td key={r.unit.id} className={tableCell}>{n(r.unit.luas, "m²")}</td>)}</tr>
                  <tr><th scope="row" className={`${tableCell} text-left font-semibold`}>{t("units.electricity_w")}</th>{rows.map((r) => <td key={r.unit.id} className={tableCell}>{n(r.unit.daya, "W")}</td>)}</tr>
                  <tr><th scope="row" className={`${tableCell} text-left font-semibold`}>{t("units.position_label")}</th>{rows.map((r) => <td key={r.unit.id} className={tableCell}>{r.unit.posisi || <Missing t={t} />}</td>)}</tr>
                  <tr data-compare-row="annual"><th scope="row" className={`${tableCell} text-left font-semibold`}>{t("shortlist.annual")}</th>{rows.map((r) => (
                    <td key={r.unit.id} className={tableCell} data-tariff-state={r.tariffState}>
                      {r.tariffState === "on_request" ? t("tariffs.mode.on_request") : r.annual === null ? <Missing t={t} /> : <>{r.unit.tarif && r.unit.tarif.mode !== "fixed" && r.unit.tarif.mode !== "range" && <span className="text-abu">{t.dynamic(`tariffs.mode.${r.unit.tarif.mode}`)} </span>}{formatCurrency(r.annual, t.locale)}{r.annualUpper !== null && ` – ${formatCurrency(r.annualUpper, t.locale)}`}</>}
                    </td>
                  ))}</tr>
                  <tr data-compare-row="per-m2"><th scope="row" className={`${tableCell} text-left font-semibold`}>{t("shortlist.annual_per_m2")}</th>{rows.map((r) => <td key={r.unit.id} className={tableCell}>{r.annualPerM2 === null ? <Missing t={t} /> : formatCurrency(r.annualPerM2, t.locale)}</td>)}</tr>
                  <tr><th scope="row" className={`${tableCell} text-left font-semibold`}>{t("shortlist.verified")}</th>{rows.map((r) => <td key={r.unit.id} className={tableCell}><Badge tone={r.unit.terverifikasi ? "success" : "warning"}>{t.dynamic(`verification.${r.unit.terverifikasi ? "verified" : "unverified"}`)}</Badge></td>)}</tr>
                  <tr><th scope="row" className={`${tableCell} text-left font-semibold`}>{t("quality.source")}</th>{rows.map((r) => <td key={r.unit.id} className={`${tableCell} text-sm text-abu`}>{r.unit.sumber}{r.unit.tanggalSumber ? ` · ${formatDate(r.unit.tanggalSumber, t.locale)}` : ""}</td>)}</tr>
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-abu">{t("shortlist.compare_note")}</p>
          </Card>
        )}
      </div>
    </>
  );
}
