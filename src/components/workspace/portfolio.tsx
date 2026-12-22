import { Badge, type Tone } from "@/components/ui/basics";
import type { FieldSpec } from "@/components/workspace/SpecForm";
import type { RubricCriterion } from "@/modules/strategy/index";
import { formatCurrency, formatNumber } from "@/shared/i18n/index";
import type { Translate } from "@/shared/i18n/translate";

const QUADRANT_TONE: Record<string, Tone> = { prioritize: "success", resolve_barriers: "warning", review_strategic_value: "info", defer: "neutral", withheld: "neutral" };
export function PortfolioQuadrant({ quadrant, t }: { quadrant: string; t: Translate }) {
  return <span data-quadrant={quadrant}><Badge tone={QUADRANT_TONE[quadrant] ?? "neutral"} icon={quadrant === "withheld" ? "hourglass-split" : undefined}>{t.dynamic(`portfolio.quadrant.${quadrant}`)}</Badge></span>;
}

export function StageBadge({ stage, t }: { stage: string; t: Translate }) {
  return <Badge tone={stage === "validated" ? "success" : "warning"} icon={stage === "validated" ? "patch-check-fill" : "pencil"}>{t.dynamic(`portfolio.stage.${stage}`)}</Badge>;
}

export type QuadrantPoint = { n: number; label: string; x: number | null; y: number | null; validated: boolean };

/**
 * Portfolio quadrant: Economic Contribution across, Partnership Viability up, the threshold as
 * dashed lines. Position carries the quadrant, so every point has one colour; a validated
 * assessment is a filled mark and a preliminary one is hollow. Points are numbered against the
 * table beside the chart. An assessment whose quadrant is withheld has no position and is not drawn.
 */
export function QuadrantChart({ points, threshold, t }: { points: QuadrantPoint[]; threshold: number; t: Translate }) {
  const W = 380, H = 300, L = 46, B = 36, T = 10, R = 12;
  const x = (v: number) => L + (v / 100) * (W - L - R), y = (v: number) => H - B - (v / 100) * (H - B - T);
  const drawn = points.filter((p) => p.x !== null && p.y !== null);
  return (
    <figure className="min-w-0" data-quadrant-chart data-points={drawn.length} data-threshold={threshold}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t("portfolio.chart_label")} className="h-auto w-full max-w-[460px]">
        <rect x={L} y={T} width={W - L - R} height={H - B - T} fill="#fff" stroke="#cbd2d9" />
        <line x1={x(threshold)} x2={x(threshold)} y1={T} y2={H - B} stroke="#9aa5b1" strokeDasharray="4 3" />
        <line x1={L} x2={W - R} y1={y(threshold)} y2={y(threshold)} stroke="#9aa5b1" strokeDasharray="4 3" />
        {([["review_strategic_value", L + 6, T + 14, "start"], ["prioritize", W - R - 6, T + 14, "end"], ["defer", L + 6, H - B - 8, "start"], ["resolve_barriers", W - R - 6, H - B - 8, "end"]] as const).map(([q, px, py, anchor]) => (
          // One word per line: with a threshold near 70 the right-hand quadrants are narrow.
          <text key={q} x={px} y={py < H / 2 ? py : py - 12 * (t.dynamic(`portfolio.quadrant.${q}`).split(" ").length - 1)} textAnchor={anchor} fontSize="10" fill="#52606d">
            {t.dynamic(`portfolio.quadrant.${q}`).split(" ").map((word, i) => <tspan key={i} x={px} dy={i === 0 ? 0 : 12}>{word}</tspan>)}
          </text>
        ))}
        {[0, 50, 100].map((v) => <text key={`x${v}`} x={x(v)} y={H - B + 13} textAnchor="middle" fontSize="10" fill="#52606d">{v}</text>)}
        {[0, 50, 100].map((v) => <text key={`y${v}`} x={L - 6} y={y(v) + 3} textAnchor="end" fontSize="10" fill="#52606d">{v}</text>)}
        <text x={(L + W - R) / 2} y={H - 4} textAnchor="middle" fontSize="11" fill="#1f2933">{t("portfolio.axis.x")}</text>
        <text x={12} y={(T + H - B) / 2} textAnchor="middle" fontSize="11" fill="#1f2933" transform={`rotate(-90 12 ${(T + H - B) / 2})`}>{t("portfolio.axis.y")}</text>
        {drawn.map((p) => (
          <g key={p.n} data-point={p.n} data-validated={p.validated}>
            <title>{`${p.label}: X ${formatNumber(p.x, t.locale, 2)}, Y ${formatNumber(p.y, t.locale, 2)}`}</title>
            <circle cx={x(p.x ?? 0)} cy={y(p.y ?? 0)} r="10" fill={p.validated ? "#0f4fa3" : "#fff"} stroke="#0f4fa3" strokeWidth="2" />
            <text x={x(p.x ?? 0)} y={y(p.y ?? 0) + 3.5} textAnchor="middle" fontSize="10" fontWeight="700" fill={p.validated ? "#fff" : "#0f4fa3"}>{p.n}</text>
          </g>
        ))}
      </svg>
      <figcaption className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-abu">
        <span className="inline-flex items-center gap-1.5"><span aria-hidden className="inline-block size-3 rounded-full bg-[#0f4fa3]" />{t("portfolio.stage.validated")}</span>
        <span className="inline-flex items-center gap-1.5"><span aria-hidden className="inline-block size-3 rounded-full border-2 border-[#0f4fa3] bg-white" />{t("portfolio.stage.preliminary")}</span>
        <span>{t("portfolio.chart_caption", { threshold: formatNumber(threshold, t.locale, 2) })}</span>
      </figcaption>
    </figure>
  );
}

/** Form fields of the factors of a rubric: a value from 0 to 100, how the value was obtained and the evidence behind it. */
export function factorFields(criteria: { x: RubricCriterion[]; y: RubricCriterion[] }, t: Translate, current: (axis: "x" | "y", key: string) => { value: number | null; valueKind: string; evidence: string | null } | undefined = () => undefined): FieldSpec[] {
  const kinds = ["reported", "derived", "estimated", "simulated"].map((k) => ({ value: k, label: t.dynamic(`portfolio.value_kind.${k}`) }));
  const out: FieldSpec[] = [];
  for (const axis of ["x", "y"] as const) {
    for (const c of criteria[axis]) {
      const now = current(axis, c.key);
      const name = `${axis}.${c.key}`;
      out.push({ name, label: `${t.dynamic(`portfolio.axis_short.${axis}`)} • ${c.label}${c.mandatory ? ` (${t("briefs.kind.mandatory")})` : ""}`, hint: t("portfolio.factor_hint"), value: now?.value === null || now?.value === undefined ? "" : String(now.value), placeholder: "0–100" });
      out.push({ name: `${name}.kind`, label: t("portfolio.value_kind"), kind: "select", options: kinds, value: now?.valueKind ?? "estimated" });
      out.push({ name: `${name}.evidence`, label: t("portfolio.evidence"), hint: t("portfolio.evidence_hint"), kind: "textarea", rows: 2, maxLength: 1000, value: now?.evidence ?? "", wide: true });
    }
  }
  return out;
}

/** A total with its unknown part: what is known is summed, what is unknown is counted, never taken as zero. */
export function PartialAmount({ sum, t }: { sum: { known: number; unknown: number }; t: Translate }) {
  return <span data-known={sum.known} data-unknown={sum.unknown}>{formatCurrency(sum.known, t.locale)}{sum.unknown > 0 && <span className="text-abu"> + {t("plans.unknown_count", { count: sum.unknown })}</span>}</span>;
}
