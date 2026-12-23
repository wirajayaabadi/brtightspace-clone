"use server";
import { redirect } from "next/navigation";
import { field, runAction } from "@/lib/actions";
import type { FormState } from "@/lib/form-state";
import { ADVANCED_FIELDS, archiveSimulation, createSimulation, grantConsent, REQUIRED_INPUTS, revokeConsent } from "@/modules/pipeline/index";

/** Server Actions of M4: private financial feasibility and the sharing of its results. */

const INPUTS = [...REQUIRED_INPUTS, ...ADVANCED_FIELDS] as const;
const CRITERIA = ["minNpv", "maxPaybackYears", "minIrr"] as const;
/**
 * A typed number, or null for an empty box. Empty is "not filled in" and stays that way: it is
 * never turned into zero. Text that is not a number becomes NaN and is refused by the use case.
 */
const numberOf = (text: string): number | null => {
  const s = text.trim().replace(/\s/g, "");
  if (s === "") return null;
  // Indonesian writing: dots group thousands, a comma marks decimals.
  const plain = /^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s) ? s.replace(/\./g, "").replace(",", ".") : s.replace(",", ".");
  return /^-?\d+(\.\d+)?$/.test(plain) ? Number(plain) : Number.NaN;
};

export async function newSimulation(_p: FormState, form: FormData): Promise<FormState> {
  let id = "";
  const state = await runAction(form, ["name", "brief", "scenarioKind", "flows", ...INPUTS, ...CRITERIA], async (actor, v, ctx) => {
    const inputs = Object.fromEntries(INPUTS.map((k) => [k, numberOf(v[k])]));
    const criteria = Object.fromEntries(CRITERIA.map((k) => [k, numberOf(v[k])]));
    const flows = v.flows.trim() ? v.flows.split(/[;\n]+/).map((x) => numberOf(x)).filter((x) => x !== null) : null;
    const base = { brief: v.brief, name: v.name || undefined, scenarioKind: v.scenarioKind || undefined, opportunity: field(form, "opportunity"), basedOn: field(form, "basedOn"), criteria };
    // Yearly flows typed by hand use the short form; they cannot be mixed with the components.
    const filled = Object.entries(inputs).filter(([k, x]) => x !== null && !["initialInvestment", "discountRate"].includes(k)).length > 0;
    const body = flows ? { ...base, initial: inputs.initialInvestment ?? undefined, flows, discount: inputs.discountRate ?? undefined, ...(filled ? { inputs } : {}) } : { ...base, inputs };
    id = (await createSimulation(actor, body, ctx)).id;
  });
  if (state.ok && id) redirect(`/dashboard/finance/${id}`);
  return state;
}

export async function shareMetrics(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["recipient", "expires"], async (actor, v, ctx, t) => {
    const metrics = form.getAll("metrics").map(String).filter(Boolean);
    // The form asks for a day; the grant ends at the end of that day, Jakarta time.
    const expires = /^\d{4}-\d{2}-\d{2}$/.test(v.expires) ? `${v.expires}T23:59:59+07:00` : v.expires;
    const r = await grantConsent(actor, field(form, "simulationId"), { metrics, recipient: v.recipient, expires }, ctx);
    return t("finance.shared_done", { count: r.grants.length });
  });
}

export async function revokeShare(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, ["reason"], async (actor, v, ctx, t) => {
    await revokeConsent(actor, field(form, "consentId"), { reason: v.reason }, ctx);
    return t("finance.revoked_done");
  });
}

export async function archiveSim(_p: FormState, form: FormData): Promise<FormState> {
  return runAction(form, [], async (actor, _v, ctx, t) => {
    await archiveSimulation(actor, field(form, "simulationId"), ctx);
    return t("finance.archived_done");
  });
}
