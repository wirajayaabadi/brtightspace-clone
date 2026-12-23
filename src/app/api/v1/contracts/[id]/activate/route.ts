import { endpoint, text } from "@/lib/api";
import { activateContract, getContract } from "@/modules/pipeline/index";
import { AppError } from "@/shared/errors";

/**
 * POST /contracts/{id}/activate. A signed contract becomes active when its signed copy is on
 * record, its space is committed in the ledger and its effective date has come. `evidence` names
 * the signed copy (the document or its file). Without a valid allocation the answer is 409
 * `allocation_missing` and the contract is escalated. `If-Match`: version of the contract.
 */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true, ifMatch: true }, async ({ actor, body, params, ctx, version }) => {
  const evidence = text(body, "evidence")?.toLowerCase();
  if (!evidence) throw new AppError("invalid_input", { fieldErrors: { evidence: "validation.required" } });
  const c = await getContract(actor!, params.id, ctx);
  const signed = c.documents.find((d) => d.kind === "signed");
  if (signed && evidence !== signed.id && evidence !== signed.fileId) throw new AppError("invalid_input", { fieldErrors: { evidence: "validation.evidence_unknown" } });
  return { state: (await activateContract(actor!, params.id, ctx, version)).status };
});
