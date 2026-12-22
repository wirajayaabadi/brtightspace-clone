import { endpoint } from "@/lib/api";
import { getFormatBriefs, isCriterion, requirementFromForm, saveBriefDraft } from "@/modules/partner/index";
import { AppError } from "@/shared/errors";

/**
 * POST /formats/{id}/briefs. Writes the draft of a format's requirement brief. `value` is text:
 * a number, `min..max` for a range, or names separated by commas. `mandatory: false` is a
 * preference. The draft counts only after POST /briefs/{id}/confirm by the tenant's PIC.
 */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true, ifMatch: true, status: 201 }, async ({ actor, params, body, ctx }) => {
  const list = Array.isArray(body.requirements) ? (body.requirements as Record<string, unknown>[]) : [];
  if (list.length === 0) throw new AppError("invalid_input", { fieldErrors: { requirements: "validation.required" } });
  const requirements = list.map((r) => {
    const criterion = String(r.criterion ?? "");
    if (!isCriterion(criterion)) throw new AppError("invalid_input", { fieldErrors: { [criterion || "criterion"]: "validation.criterion" } });
    const operator = String(r.operator ?? "");
    const value = String(r.value ?? "");
    const [min, max] = value.split("..");
    const built = requirementFromForm(criterion, { operator, value, min, max, kind: r.mandatory === true ? "mandatory" : "preference" });
    if (!built) throw new AppError("invalid_input", { fieldErrors: { [criterion]: "validation.requirement_value" } });
    return built;
  });
  const current = await getFormatBriefs(actor!, params.id, ctx);
  const result = await saveBriefDraft(actor!, params.id, { title: current.draft?.title ?? current.confirmed?.title ?? `${current.brand.name} ${current.format.name}`, requirements }, ctx);
  return { brief: result.id, version: result.versionNo };
});
