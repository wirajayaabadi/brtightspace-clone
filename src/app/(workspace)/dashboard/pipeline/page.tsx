import Link from "next/link";
import { promoteCandidates } from "@/app/actions/pipeline";
import { Alert, Badge, Card, EmptyState, PageHeader, tableCell, tableHead } from "@/components/ui/basics";
import { SyntheticBadge } from "@/components/workspace/parts";
import { OpportunityStateBadge, RentSum } from "@/components/workspace/pipeline";
import { SpecForm } from "@/components/workspace/SpecForm";
import { readable } from "@/lib/access";
import { requestContext, requireRole } from "@/lib/auth";
import { cx, tombol } from "@/lib/gaya";
import { Pager } from "@/components/workspace/commercial";
import { getT } from "@/lib/i18n";
import { pageOf } from "@/lib/paging";
import { type Candidate, listCandidates, listOpportunities, listOwners, type OpportunitySummary, PIPELINE_COLUMNS } from "@/modules/pipeline/index";
import { PAGE_ROLES } from "@/modules/platform/index";
import { formatCurrency, formatDate, formatNumber } from "@/shared/i18n/index";

/**
 * Commercial pipeline (OPP-01, MAT-10): the cases the reader is a party to, as a list or as a board
 * by lifecycle state, and the candidates that matching found. A candidate is not an opportunity:
 * it becomes one only when a person promotes it with a period, an owner and a next action.
 */
export default async function PipelinePage({ searchParams }: { searchParams: Promise<{ view?: string; closed?: string; hal?: string }> }) {
  const actor = await requireRole([...PAGE_ROLES["/dashboard/pipeline"]], "/dashboard/pipeline");
  const t = await getT();
  const query = await searchParams;
  const board = query.view === "board";
  const ctx = await requestContext();
  const nfr = actor.role === "officer" || actor.role === "manager";
  const dealer = actor.role === "dealer";
  const mayPromote = nfr || (actor.role === "tenant" && actor.isPic);
  // The two hundred cases that changed last. When there are more, the page says so (M6.5): the cap used to be silent.
  const read = await readable(async () => listOpportunities(actor, { limit: 200 }, ctx));
  const all = read?.items ?? [];
  const capped = (read?.next ?? null) !== null;
  const shown = pageOf(all, query.hal);
  const open = all.filter((o) => !["won", "lost", "cancelled"].includes(o.state));
  const closed = all.filter((o) => ["lost", "cancelled"].includes(o.state));
  const candidates = mayPromote ? (await readable(async () => listCandidates(actor, {}, ctx))) ?? [] : [];
  const owners = nfr ? await listOwners(actor, ctx) : [];
  const groups = new Map<string, Candidate[]>();
  for (const c of candidates) groups.set(c.briefId, [...(groups.get(c.briefId) ?? []), c]);

  const card = (o: OpportunitySummary) => (
    <li key={o.id} className="rounded-md border border-garis bg-white p-3 shadow-kartu" data-card={o.id} data-card-state={o.state}>
      <Link href={`/dashboard/pipeline/${o.id}`} className="font-semibold text-tautan hover:underline">{o.brand.name} • {o.format.name}</Link>
      {!dealer && nfr && <span className="block text-xs text-abu">{o.organization.name}</span>}
      <span className="mt-1 block text-xs">{o.units.map((u) => u.code).join(", ")}</span>
      <span className="mt-1 block text-xs text-abu">{o.nextAction}{o.nextActionDue && <> • <span className={cx(o.overdue && "font-semibold text-bahaya")}>{formatDate(o.nextActionDue, t.locale)}</span></>}</span>
      {o.unitsPending > 0 && <span className="mt-1 block"><Badge tone="warning">{t("pipeline.units_pending", { count: o.unitsPending })}</Badge></span>}
    </li>
  );

  return (
    <div data-pipeline data-view={board ? "board" : "list"}>
      <PageHeader title={t("workspace.nav.pipeline")} description={t.dynamic(`pipeline.intro_${dealer ? "dealer" : nfr ? "nfr" : "tenant"}`)}
        actions={<nav className="flex gap-2" aria-label={t("pipeline.view")}>
          <Link href="/dashboard/pipeline" aria-current={board ? undefined : "page"} className={cx(board ? tombol.garis : tombol.utama, "px-3 py-1.5 text-sm")} data-view-link="list">{t("pipeline.view_list")}</Link>
          <Link href="/dashboard/pipeline?view=board" aria-current={board ? "page" : undefined} className={cx(board ? tombol.utama : tombol.garis, "px-3 py-1.5 text-sm")} data-view-link="board">{t("pipeline.view_board")}</Link>
        </nav>} />
      <div className="grid gap-6">
        {board ? (
          <Card title={t("pipeline.board_title")} description={t("pipeline.board_text")}>
            <div className="relative overflow-x-auto">
              <div className="grid min-w-[1180px] grid-cols-7 gap-3" data-board>
                {PIPELINE_COLUMNS.map((column) => {
                  const items = column === "candidate" ? [] : all.filter((o) => o.state === column);
                  const count = column === "candidate" ? candidates.length : items.length;
                  return (
                    <section key={column} className="rounded-md bg-[#f6f8fb] p-2" data-column={column} data-count={count} aria-label={t.dynamic(`pipeline.state.${column}`)}>
                      <h3 className="mb-2 flex items-center justify-between px-1 text-xs font-semibold tracking-wide text-abu uppercase">{t.dynamic(`pipeline.state.${column}`)} <span className="rounded-full bg-white px-2 py-0.5 text-malam tabular-nums">{count}</span></h3>
                      {column === "candidate" ? (
                        <p className="px-1 text-xs text-abu">{mayPromote ? <>{t("pipeline.board_candidates")} <a href="#candidates" className="font-semibold text-tautan hover:underline">{t("pipeline.candidates_open")}</a></> : t("pipeline.board_candidates_dealer")}</p>
                      ) : items.length === 0 ? <p className="px-1 text-xs text-abu">{["selected", "reserved", "won"].includes(column) ? t("pipeline.board_later") : t("pipeline.board_empty")}</p> : <ul className="grid gap-2">{items.map(card)}</ul>}
                    </section>
                  );
                })}
              </div>
            </div>
            {closed.length > 0 && (
              <details className="mt-4" data-closed={closed.length}>
                <summary className="cursor-pointer text-sm font-semibold text-tautan hover:underline">{t("pipeline.closed_title", { count: closed.length })}</summary>
                <ul className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{closed.map((o) => <li key={o.id} className="rounded-md border border-garis p-3 text-sm" data-card={o.id} data-card-state={o.state}>
                  <Link href={`/dashboard/pipeline/${o.id}`} className="font-semibold text-tautan hover:underline">{o.brand.name} • {o.format.name}</Link> <OpportunityStateBadge state={o.state} t={t} />
                  {o.closedReasonCode && <span className="block text-xs text-abu">{t.dynamic(`pipeline.reason.${o.closedReasonCode}`)}</span>}</li>)}</ul>
              </details>
            )}
            {capped && <p className="mt-2 text-xs text-abu" data-list-capped>{t("pipeline.list_capped", { count: all.length })}</p>}
          </Card>
        ) : (
          <Card title={t("pipeline.list_title", { count: all.length })} description={t("pipeline.list_text", { open: open.length })}>
            {all.length === 0 ? <EmptyState icon="kanban" title={t("pipeline.empty")}>{t.dynamic(`pipeline.empty_${dealer ? "dealer" : "other"}`)}</EmptyState> : (
              <div className="relative overflow-x-auto">
                <table className="w-full min-w-[920px] border-collapse" data-opportunity-list data-total={all.length} data-page={shown.page} data-capped={capped}>
                  <thead><tr><th className={tableHead}>{t("pipeline.col_case")}</th><th className={tableHead}>{t("pipeline.col_units")}</th><th className={tableHead}>{t("pipeline.col_state")}</th><th className={tableHead}>{t("pipeline.col_period")}</th><th className={tableHead}>{t("pipeline.col_rent")}</th><th className={tableHead}>{t("pipeline.col_next")}</th><th className={tableHead}></th></tr></thead>
                  <tbody>
                    {shown.rows.map((o) => (
                      <tr key={o.id} data-opportunity={o.id} data-state={o.state}>
                        <td className={tableCell}><span className="font-semibold">{o.brand.name} • {o.format.name}</span> {o.synthetic && <SyntheticBadge t={t} />}<span className="block text-xs text-abu">{nfr ? `${o.organization.name} • ` : ""}{t.dynamic(`pipeline.source.${o.leadSource}`)}</span></td>
                        <td className={tableCell}>{o.units.map((u) => <span key={u.id} className={cx("block text-sm", u.state !== "active" && "text-abu line-through")}>{u.code} <span className="text-xs text-abu">• {u.stationName}</span></span>)}
                          {o.unitsPending > 0 && <Badge tone="warning">{t("pipeline.units_pending", { count: o.unitsPending })}</Badge>}</td>
                        <td className={tableCell}><OpportunityStateBadge state={o.state} t={t} />{o.closedReasonCode && <span className="block text-xs text-abu">{t.dynamic(`pipeline.reason.${o.closedReasonCode}`)}</span>}</td>
                        <td className={tableCell}>{formatDate(o.from, t.locale)} – {formatDate(o.to, t.locale)}</td>
                        <td className={tableCell}><RentSum sum={o.annualRent} t={t} /></td>
                        <td className={tableCell}>{o.nextAction}<span className="block text-xs text-abu">{o.owner.name}{o.nextActionDue && <> • <span className={cx(o.overdue && "font-semibold text-bahaya")}>{formatDate(o.nextActionDue, t.locale)}</span></>}</span></td>
                        <td className={tableCell}><Link href={`/dashboard/pipeline/${o.id}`} className="font-semibold text-tautan hover:underline">{t("matching.open")}</Link></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pager page={shown.page} pageSize={shown.pageSize} total={shown.total} t={t} href={(p) => `/dashboard/pipeline${p > 1 ? `?hal=${p}` : ""}`} />
            {capped && <p className="mt-2 text-xs text-abu" data-list-capped>{t("pipeline.list_capped", { count: all.length })}</p>}
          </Card>
        )}

        {mayPromote && (
          <div id="candidates" data-candidates={candidates.length}>
            <Card title={t("pipeline.candidates_title", { count: candidates.length })} description={t("pipeline.candidates_text")}>
              <Alert tone="info">{t("pipeline.candidates_rule")}</Alert>
              {groups.size === 0 ? <div className="mt-3"><EmptyState icon="bullseye" title={t("pipeline.candidates_empty")}>{t("pipeline.candidates_empty_text")} <Link href="/dashboard/matching" className="font-semibold text-tautan hover:underline">{t("workspace.nav.matching")}</Link></EmptyState></div>
                : [...groups.entries()].map(([briefId, list]) => (
                  <section key={briefId} className="mt-5" data-candidate-group={list[0].format.name}>
                    <h3 className="text-sm font-semibold text-malam">{list[0].brand.name} • {list[0].format.name} {nfr && <span className="font-normal text-abu">• {list[0].organization.name}</span>}</h3>
                    <div className="relative mt-2 overflow-x-auto">
                      <table className="w-full min-w-[720px] border-collapse">
                        <thead><tr><th className={tableHead}>{t("pipeline.col_unit")}</th><th className={tableHead}>{t("pipeline.col_station")}</th><th className={tableHead}>{t("pipeline.col_score")}</th><th className={tableHead}>{t("pipeline.col_rent")}</th><th className={tableHead}>{t("pipeline.col_ready")}</th></tr></thead>
                        <tbody>{list.map((c) => (
                          <tr key={c.resultId} data-candidate={c.unit.code} data-holds={c.holds.join(",")}>
                            <td className={tableCell}><span className="font-semibold">{c.unit.code}</span> {c.unit.synthetic && <SyntheticBadge t={t} />}<span className="block text-xs text-abu">{c.unit.sizeM2 === null ? t("common.unknown") : `${formatNumber(c.unit.sizeM2, t.locale)} m²`}</span></td>
                            <td className={tableCell}>SPBU {c.station.number}<span className="block text-xs text-abu">{c.station.name}{c.station.city ? ` • ${c.station.city}` : ""}</span></td>
                            <td className={tableCell}>{c.score === null ? <span className="text-abu italic">{t("common.unknown")}</span> : <span className="tabular-nums">{formatNumber(c.score, t.locale, 2)}</span>}{c.rank !== null && <span className="block text-xs text-abu">{t("pipeline.rank", { rank: c.rank })}</span>}</td>
                            <td className={tableCell}>{c.annualRent === null ? <span className="text-abu italic">{t("pipeline.rent_unknown")}</span> : <>{formatCurrency(c.annualRent, t.locale)}<span className="block text-xs text-abu">{t(c.rentFinal ? "pipeline.rent_final" : "pipeline.rent_indicative")}</span></>}</td>
                            <td className={tableCell}>{c.holds.length === 0 ? <Badge tone="success">{t("pipeline.ready")}</Badge> : c.holds.map((h) => <span key={h} className="block text-xs text-bahaya">{t.dynamic(`validation.hold.${h.split(":")[0]}`)}</span>)}</td>
                          </tr>
                        ))}</tbody>
                      </table>
                    </div>
                    <div className="mt-3 max-w-3xl">
                      <SpecForm action={promoteCandidates} hidden={{ brief: briefId }} idPrefix={`promote-${briefId}`} summary={t("pipeline.promote")} submitLabel={t("pipeline.promote_submit")} columns={2} intro={t("pipeline.promote_text")}
                        fields={[
                          { name: "units", label: t("pipeline.promote_units"), kind: "checks", wide: true, hint: t("pipeline.promote_units_hint"), options: list.filter((c) => c.holds.length === 0).map((c) => ({ value: c.unit.id, label: `${c.unit.code} • SPBU ${c.station.number}` })) },
                          { name: "start", label: t("pipeline.start"), kind: "date", required: true, hint: t("pipeline.start_hint") }, { name: "end", label: t("pipeline.end"), kind: "date", required: true, hint: t("pipeline.end_hint") },
                          ...(nfr ? [{ name: "owner", label: t("pipeline.owner"), kind: "select" as const, required: true, value: actor.accountId, options: owners.map((o) => ({ value: o.id, label: `${o.name} • ${t.dynamic(`role.${o.role}`)}` })), wide: true }] : []),
                          { name: "action", label: t("pipeline.next_action"), required: true, minLength: 3, maxLength: 300, placeholder: t("pipeline.next_action_hint"), wide: true },
                          { name: "actionDue", label: t("pipeline.next_due"), kind: "date" },
                        ]} />
                    </div>
                  </section>
                ))}
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}
