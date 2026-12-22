/**
 * Onboarding and business profile rules. Pure module.
 *
 * Level 1: mandatory basic profile, asked during onboarding.
 * Level 2: optional personalisation, asked later in the workspace.
 * Level 3: financial simulation input. NOT part of the profile and never accepted here (BR-011).
 *
 * The field lists for Level 2 are a proposal (status U) until the product owner confirms them.
 */
import { z } from "zod";
import type { Role } from "./roles.ts";

/** The eleven Pertamina business categories. Labels live in the translation dictionary. */
export const BUSINESS_TYPES = [
  "food_beverage", "convenience_store", "auto_care", "advertising", "activation", "financial_service",
  "office", "ebt_facility", "pertamina_product", "umkm", "other_service",
] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];

export const SCALES = ["international", "national", "regional", "umkm"] as const;
export type Scale = (typeof SCALES)[number];

export const DEALER_MODELS = ["dodo", "codo", "coco", "unknown"] as const;

export const ONBOARDING_STEPS = ["organization", "profile", "review"] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];
export const isOnboardingStep = (v: unknown): v is OnboardingStep => typeof v === "string" && (ONBOARDING_STEPS as readonly string[]).includes(v);

const text = (max: number) => z.string({ error: "validation.required" }).trim().min(1, "validation.required").max(max, "validation.too_long");
const optionalText = (max: number) => z.string().trim().max(max, "validation.too_long").optional().transform((v) => (v ? v : undefined));
const optionalCount = z.union([z.literal(""), z.coerce.number().int("validation.number").min(0, "validation.number").max(100000, "validation.number")])
  .optional().transform((v) => (v === "" || v === undefined ? undefined : v));

/** Step "organization": create a new organisation or ask to join an existing one. */
export const organizationStepSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("new"), organizationName: z.string({ error: "validation.organization_name" }).trim().min(2, "validation.organization_name").max(120, "validation.organization_name") }),
  z.object({ mode: z.literal("existing"), organizationId: z.string().uuid("validation.invalid"), evidenceNote: z.string({ error: "validation.note" }).trim().min(10, "validation.note").max(2000, "validation.note") }),
], { error: "validation.required" });

const level1Base = {
  businessType: z.enum(BUSINESS_TYPES, { error: "validation.business_type" }),
  scale: z.enum(SCALES, { error: "validation.scale" }),
  contactPhone: z.string({ error: "validation.phone" }).trim().regex(/^\+?[0-9][0-9 -]{7,17}$/, "validation.phone"),
};
/** Level 1 adapts to the role: a tenant names its main brand, a dealer states its cooperation model. */
export const level1Schema = (role: Role) =>
  role === "dealer"
    ? z.object({ ...level1Base, dealerModel: z.enum(DEALER_MODELS, { error: "validation.required" }) })
    : z.object({ ...level1Base, primaryBrand: text(80) });

export const level2Schema = (role: Role) =>
  role === "dealer"
    ? z.object({ stationCount: optionalCount, serviceNotes: optionalText(500) }).strict()
    : z.object({ outletCount: optionalCount, targetCities: optionalText(300), preferredFormats: optionalText(300), website: optionalText(200) }).strict();

/** Keys that belong to Level 3. Sent to the profile they are rejected, never silently stored. */
export const LEVEL3_KEYS = ["capex", "opex", "revenue", "margin", "npv", "irr", "rentBudget", "salesProjection", "cashflow"] as const;
export const containsLevel3 = (input: Record<string, unknown>): boolean => Object.keys(input).some((k) => (LEVEL3_KEYS as readonly string[]).includes(k));

export const LEVEL1_FIELDS = (role: Role): string[] => (role === "dealer" ? ["businessType", "scale", "contactPhone", "dealerModel"] : ["businessType", "scale", "contactPhone", "primaryBrand"]);
export const LEVEL2_FIELDS = (role: Role): string[] => (role === "dealer" ? ["stationCount", "serviceNotes"] : ["outletCount", "targetCities", "preferredFormats", "website"]);

const filled = (v: unknown): boolean => v !== undefined && v !== null && v !== "";

/**
 * Profile completion in percent. An empty field is "not provided", never zero (business rule 13).
 * Level 1 weighs 70, Level 2 weighs 30.
 */
export function profileCompletion(role: Role, level1: Record<string, unknown>, level2: Record<string, unknown>): { percent: number; level1Done: boolean; missingLevel2: string[] } {
  const f1 = LEVEL1_FIELDS(role);
  const f2 = LEVEL2_FIELDS(role);
  const done1 = f1.filter((k) => filled(level1[k])).length;
  const missingLevel2 = f2.filter((k) => !filled(level2[k]));
  const percent = Math.round((done1 / f1.length) * 70 + ((f2.length - missingLevel2.length) / f2.length) * 30);
  return { percent, level1Done: done1 === f1.length, missingLevel2 };
}

/** Normalised organisation name used to list look-alike candidates. Similarity never grants access (BR-010). */
export function organizationNameKey(name: string): string {
  return name.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/\b(pt|cv|tbk|persero|ud|firma|fa|koperasi|yayasan|inc|ltd|llc|corp|co)\b\.?/g, " ")
    .replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}
