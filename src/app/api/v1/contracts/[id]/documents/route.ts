import { endpoint } from "@/lib/api";
import { recordSignature, reviseContract } from "@/modules/pipeline/index";
import { AppError } from "@/shared/errors";

/**
 * POST /contracts/{id}/documents. NFR adds a document version. `If-Match`: version of the contract.
 * - `kind: "draft"`: a new text before signature, from an uploaded PDF (`file`) or from the template
 *   with other `clauses`. Approvals given to the earlier version do not carry over.
 * - `kind: "signed"`: the signed copy (`file`), with `document` (the approved version it is a copy
 *   of) and `signedOn`. In the same transaction the hold becomes the contract's allocation and the
 *   opportunity becomes Won; when the space cannot be committed nothing is allocated and the
 *   contract is escalated.
 */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true, ifMatch: true, status: 201 }, async ({ actor, body, params, ctx, version }) => {
  if (body.kind === "draft") {
    const made = await reviseContract(actor!, params.id, { file: body.file, clauses: body.clauses, note: body.note }, ctx, version);
    return { document: made.documentId, version: made.versionNo };
  }
  if (body.kind === "signed") {
    const signed = await recordSignature(actor!, params.id, { document: body.document, signedOn: body.signedOn, file: body.file }, ctx, version);
    return { document: signed.documentId, version: signed.documentVersion };
  }
  throw new AppError("invalid_input", { fieldErrors: { kind: "validation.document_kind" } });
});
