// Password policy, profile completion and the return-path rule. Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkPasswordPolicy, hashPassword, PASSWORD_MIN, verifyPassword } from "../../src/modules/platform/domain/password.ts";
import { containsLevel3, level1Schema, level2Schema, organizationNameKey, organizationStepSchema, profileCompletion } from "../../src/modules/platform/domain/profile.ts";
import { safeReturnPath } from "../../src/shared/return-path.ts";

test("password policy: length, letters and digits, no email name", () => {
  assert.equal(PASSWORD_MIN, 10);
  assert.equal(checkPasswordPolicy("pendek1"), "too_short");
  assert.equal(checkPasswordPolicy("a1".repeat(70)), "too_long");
  assert.equal(checkPasswordPolicy("hanyahurufsaja"), "needs_letter_and_digit");
  assert.equal(checkPasswordPolicy("12345678901234"), "needs_letter_and_digit");
  assert.equal(checkPasswordPolicy("budi.santoso-2026", { email: "budi.santoso@brightspace.test" }), "contains_identity");
  assert.equal(checkPasswordPolicy("Lahan-Uji-2026x", { email: "budi.santoso@brightspace.test" }), null);
});

test("password hash: salted, verifiable, never the plain text", () => {
  const a = hashPassword("Lahan-Uji-2026x");
  const b = hashPassword("Lahan-Uji-2026x");
  assert.match(a, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  assert.notEqual(a, b, "a fresh salt every time");
  assert.equal(verifyPassword("Lahan-Uji-2026x", a), true);
  assert.equal(verifyPassword("Lahan-Uji-2026y", a), false);
  assert.equal(verifyPassword("Lahan-Uji-2026x", null), false);
  assert.equal(verifyPassword("Lahan-Uji-2026x", "not-a-hash"), false);
});

test("profile completion: an empty field is not provided, never zero (business rule 13)", () => {
  const level1 = { businessType: "food_beverage", scale: "national", contactPhone: "0812 3456 7890", primaryBrand: "Brand Uji" };
  assert.deepEqual(profileCompletion("tenant", {}, {}), { percent: 0, level1Done: false, missingLevel2: ["outletCount", "targetCities", "preferredFormats", "website"] });
  assert.equal(profileCompletion("tenant", level1, {}).percent, 70);
  assert.equal(profileCompletion("tenant", level1, {}).level1Done, true);
  // Zero outlets is an answer; an empty string is not.
  assert.deepEqual(profileCompletion("tenant", level1, { outletCount: 0 }).missingLevel2, ["targetCities", "preferredFormats", "website"]);
  assert.deepEqual(profileCompletion("tenant", level1, { outletCount: "" }).missingLevel2, ["outletCount", "targetCities", "preferredFormats", "website"]);
  assert.equal(profileCompletion("tenant", level1, { outletCount: 12, targetCities: "Bandung", preferredFormats: "kios", website: "contoh.test" }).percent, 100);
  assert.equal(profileCompletion("dealer", { businessType: "auto_care", scale: "regional", contactPhone: "0812 3456 7890", dealerModel: "dodo" }, { stationCount: 2, serviceNotes: "x" }).percent, 100);
});

test("profile schemas: role-specific Level 1, optional Level 2, Level 3 refused (AC-011)", () => {
  assert.equal(level1Schema("tenant").safeParse({ businessType: "food_beverage", scale: "national", contactPhone: "081234567890", primaryBrand: "Brand" }).success, true);
  assert.equal(level1Schema("tenant").safeParse({ businessType: "food_beverage", scale: "national", contactPhone: "081234567890" }).success, false, "tenant needs a brand");
  assert.equal(level1Schema("dealer").safeParse({ businessType: "auto_care", scale: "regional", contactPhone: "081234567890", dealerModel: "codo" }).success, true);
  assert.equal(level1Schema("dealer").safeParse({ businessType: "unknown", scale: "regional", contactPhone: "081234567890", dealerModel: "codo" }).success, false);
  const empty = level2Schema("tenant").parse({ outletCount: "", targetCities: "", preferredFormats: "", website: "" });
  assert.deepEqual(Object.values(empty).filter((v) => v !== undefined), [], "empty input stays undefined");
  assert.equal(level2Schema("tenant").parse({ outletCount: "0" }).outletCount, 0);
  assert.equal(level2Schema("tenant").safeParse({ outletCount: "-1" }).success, false);
  assert.equal(level2Schema("tenant").safeParse({ capex: 100 }).success, false, "unknown keys are refused");
  assert.equal(containsLevel3({ outletCount: 3, capex: 1 }), true);
  assert.equal(containsLevel3({ outletCount: 3 }), false);
  assert.equal(organizationStepSchema.safeParse({ mode: "new", organizationName: "A" }).success, false);
  assert.equal(organizationStepSchema.safeParse({ mode: "existing", organizationId: "00000000-0000-4000-8000-000000000101", evidenceNote: "Saya staf legal perusahaan ini." }).success, true);
});

test("organisation name key: legal forms and punctuation do not hide a look-alike (AC-010)", () => {
  assert.equal(organizationNameKey("PT. Brand Uji Satu, Tbk"), "brand uji satu");
  assert.equal(organizationNameKey("  pt brand   UJI satu "), "brand uji satu");
  assert.notEqual(organizationNameKey("PT Brand Uji Dua"), organizationNameKey("PT Brand Uji Satu"));
});

test("return path after sign-in: same-site paths only (AC-001)", () => {
  assert.equal(safeReturnPath("/detail/lahan?id=1&spbuId=2"), "/detail/lahan?id=1&spbuId=2");
  assert.equal(safeReturnPath("/dashboard/stations?cari=99"), "/dashboard/stations?cari=99");
  assert.equal(safeReturnPath("/explore?masuk=1&kembali=%2Fx"), "/explore", "sign-in parameters are dropped");
  for (const bad of ["https://evil.example/", "//evil.example/x", "/\\evil.example", "javascript:alert(1)", "dashboard", "", null, undefined, 42, "/" + "a".repeat(700), "/a\nb"]) assert.equal(safeReturnPath(bad), null, String(bad).slice(0, 30));
});
