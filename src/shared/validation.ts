/** Input validation at the boundary of every use case. Failures become AppError("invalid_input"). */
import { z } from "zod";
import { AppError } from "./errors.ts";

export { z };

/**
 * Parses `input` with `schema`. Each schema message is a translation key ("validation.xxx"),
 * so the caller can show it in the reader's language.
 */
export function parse<S extends z.ZodType>(schema: S, input: unknown): z.infer<S> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const fieldErrors: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const field = issue.path.length ? String(issue.path[0]) : "_";
    if (!(field in fieldErrors)) fieldErrors[field] = issue.message.startsWith("validation.") ? issue.message : "validation.invalid";
  }
  throw new AppError("invalid_input", { fieldErrors });
}

const EMAIL = /^[a-z0-9][a-z0-9._+-]*@[a-z0-9-]+(\.[a-z0-9-]+)+$/;

export const email = z.string({ error: "validation.email" }).trim().toLowerCase().max(120, "validation.email").regex(EMAIL, "validation.email");
export const personName = z.string({ error: "validation.name" }).trim().min(2, "validation.name").max(80, "validation.name");
export const uuid = z.string({ error: "validation.invalid" }).regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, "validation.invalid");
export const note = z.string({ error: "validation.note" }).trim().min(10, "validation.note").max(2000, "validation.note");
export const reason = z.string({ error: "validation.reason" }).trim().min(5, "validation.reason").max(500, "validation.reason");
export const locale = z.enum(["id", "en"], { error: "validation.invalid" });
