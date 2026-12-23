import { endpoint, text } from "@/lib/api";
import { draftContract, listContracts, listTemplates, opportunityOfReservation } from "@/modules/pipeline/index";
import { AppError } from "@/shared/errors";

/** GET /contracts (not in contract 0.9.0). The contracts the reader is a party to, optionally of one opportunity: a renewal is found here. */
export const GET = endpoint({ auth: true }, async ({ actor, url, ctx }) => {
  const items = await listContracts(actor!, { status: url.searchParams.get("state") ?? undefined, opportunity: url.searchParams.get("opportunity") ?? undefined }, ctx);
  return { items: items.map((c) => ({ id: c.id, number: c.number, state: c.status, effective: c.from, end: c.to, opportunity: c.opportunityId, ...(c.renewalOf ? { renewalOf: c.renewalOf } : {}) })) };
});

/**
 * POST /contracts. NFR drafts the contract of a held opportunity from a published template. The
 * commercial terms are copied from the agreed version and cannot be set here: `effective` must be
 * the first day of the agreed period.
 */
export const POST = endpoint({ auth: true, mutation: true, status: 201 }, async ({ actor, body, ctx }) => {
  // Reading the templates is NFR's: anybody else is refused here, before any id is looked up.
  const template = (await listTemplates(actor!, ctx)).find((t) => t.id === text(body, "template")?.toLowerCase() && t.status === "published");
  if (!template) throw new AppError("invalid_input", { fieldErrors: { template: "validation.template_unknown" } });
  const at = await opportunityOfReservation(body.reservation);
  if (text(body, "effective") !== at.from) throw new AppError("invalid_input", { fieldErrors: { effective: "validation.effective_date" } });
  const made = await draftContract(actor!, at.opportunityId, { template: template.key, clauses: body.clauses }, ctx);
  return { contract: made.id, state: "draft" };
});
