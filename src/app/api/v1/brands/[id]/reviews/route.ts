import { endpoint, text } from "@/lib/api";
import { decideStrategic, listReviews, proposeStrategic } from "@/modules/partner/index";
import { AppError } from "@/shared/errors";

/**
 * POST /brands/{id}/reviews. Strategic partner classification: an Officer proposes
 * (`outcome: "propose"`), the Manager approves or rejects the open proposal. Always with a reason.
 */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true, ifMatch: true, status: 201 }, async ({ actor, params, body, ctx }) => {
  const outcome = text(body, "outcome");
  const reason = text(body, "reason");
  if (outcome === "propose") {
    const result = await proposeStrategic(actor!, params.id, { reason }, ctx);
    return { review: result.id, state: "proposed" };
  }
  if (outcome !== "approve" && outcome !== "reject") throw new AppError("invalid_input", { fieldErrors: { outcome: "validation.invalid" } });
  const [open] = await listReviews(actor!, { status: "proposed", brandId: params.id }, ctx);
  if (!open) throw new AppError("not_found");
  await decideStrategic(actor!, open.id, { decision: outcome, reason }, ctx);
  return { review: open.id, state: outcome === "approve" ? "approved" : "rejected" };
});
