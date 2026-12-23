// Dictionaries and locale formatting. Run: npm test
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { dictionaries, formatCurrency, formatDate, formatDateTime, formatNumber, translator } from "../../src/shared/i18n/index.ts";
import { CLIENT_FAMILIES, clientMessages } from "../../src/shared/i18n/client.ts";
import { ROLES } from "../../src/modules/platform/domain/roles.ts";
import { BUSINESS_TYPES, DEALER_MODELS, SCALES } from "../../src/modules/platform/domain/profile.ts";
import { NAV_SECTIONS, workspaceNavigation } from "../../src/modules/platform/domain/navigation.ts";
import { ACTIONS } from "../../src/modules/platform/domain/policy.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const { id, en } = dictionaries;
const placeholders = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");

function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx)$/.test(e.name) && !full.includes(`${path.sep}i18n${path.sep}`) ? [full] : [];
  });
}

test("both languages carry the same keys, no empty text, the same parameters", () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(id).sort());
  for (const key of Object.keys(id)) {
    assert.ok(id[key].trim() && en[key].trim(), `empty text: ${key}`);
    assert.equal(placeholders(en[key]), placeholders(id[key]), `parameters differ: ${key}`);
  }
});

test("every message key written in the source exists in the dictionary", () => {
  const families = "validation|error|notification|mail|status|role|verification|workspace|overview|onboarding|profile|register|activate|recovery|reset|login|field|common|nav|language|account|accounts|security|organization|transfer|stations|mandate|reviews|audit|notifications|mailbox|business_type|scale|dealer_model|detail|assets|units|tariffs|quality|issues|partners|brands|briefs|shortlist|geo|bestuse|competition|cannibal|outlets|gap|matching|analysis|portfolio|plans|pipeline|finance|proposals|inbox";
  const pattern = new RegExp(`["'\`]((?:${families})\\.[a-z0-9_.]+)["'\`]`, "g");
  const missing = new Set();
  for (const file of sourceFiles(path.join(ROOT, "src"))) {
    for (const m of fs.readFileSync(file, "utf-8").matchAll(pattern)) {
      const key = m[1];
      if (key.endsWith(".") || key.endsWith("_") || key === "validation.xxx" || /\.(ts|tsx|json|css)$/.test(key)) continue;
      // Policy actions ("account.list") and audit actions share prefixes with message keys; they are not messages.
      if (ACTIONS.includes(key)) continue;
      if (file.includes(`${path.sep}modules${path.sep}`) && !/^(validation|notification|error)\./.test(key)) continue;
      if (!(key in id)) missing.add(`${key} (${path.relative(ROOT, file)})`);
    }
  }
  assert.deepEqual([...missing], []);
});

test("keys built at run time are complete: roles, statuses, errors, enums, navigation, mail", () => {
  const need = [];
  for (const r of ROLES) need.push(`role.${r}`, `overview.intro_${r}`);
  for (const v of BUSINESS_TYPES) need.push(`business_type.${v}`);
  for (const v of SCALES) need.push(`scale.${v}`);
  for (const v of DEALER_MODELS) need.push(`dealer_model.${v}`);
  for (const s of NAV_SECTIONS) need.push(`workspace.section.${s}`);
  for (const r of ROLES) for (const item of workspaceNavigation({ accountId: "a", role: r, state: "active", organizationId: null, organizationKind: null, membershipId: null, isPic: false, onboardingCompleted: true })) need.push(`workspace.nav.${item.key}`);
  const errors = fs.readFileSync(path.join(ROOT, "src/shared/errors.ts"), "utf-8").split("const STATUS")[0];
  const codes = [...errors.matchAll(/\| "([a-z_]+)"|^\s+\| "([a-z_]+)"/gm)].map((m) => m[1] ?? m[2]);
  assert.ok(codes.length >= 30, `error codes found: ${codes.length}`);
  for (const c of codes) need.push(`error.${c}`);
  for (const p of ["too_short", "too_long", "needs_letter_and_digit", "contains_identity"]) need.push(`validation.password_${p}`);
  for (const k of ["verify_email", "invitation", "password_reset", "pic_transfer", "password_changed"]) need.push(`mail.${k}.subject`, `mail.${k}.body`, `mail.${k}.action`);
  for (const k of ["verify_email", "invitation", "pic_transfer"]) need.push(`activate.title_${k}`, `activate.intro_${k}`, `activate.submit_${k}`);
  for (const s of ["submitted", "accepted", "rejected", "withdrawn"]) need.push(`status.claim.${s}`);
  for (const s of ["requested", "accepted", "approved", "rejected", "cancelled", "expired"]) need.push(`status.transfer.${s}`, `transfer.help_${s}`);
  for (const s of ["active", "expired", "revoked", "membership_ended"]) need.push(`status.mandate.${s}`);
  for (const s of ["pending_verification", "invited", "active", "deactivated"]) need.push(`status.account.${s}`);
  for (const k of ["organization_identity", "organization_membership", "station_mandate"]) need.push(`reviews.kind_${k}`);
  for (const k of ["corporate_tenant", "dealer", "pertamina_nfr"]) need.push(`organization.kind_${k}`);
  for (const k of ["outlet_count", "target_cities", "preferred_formats", "website", "station_count", "service_notes"]) need.push(`profile.${k}`);
  for (const r of ["tenant", "dealer"]) need.push(`onboarding.intro_${r}`, `onboarding.org_name_${r}`, `onboarding.org_new_text_${r}`, `organization.intro_${r}`, `profile.business_type_${r}`);
  for (const k of ["success", "denied", "failed"]) need.push(`audit.outcome_${k}`);
  for (const k of ["accepted", "rejected"]) need.push(`reviews.claim_${k}`);
  for (const k of ["approved", "rejected"]) need.push(`transfer.decided_${k}`);
  for (const k of ["active", "deactivated"]) need.push(`accounts.status_${k}`);
  assert.deepEqual(need.filter((k) => !(k in id)), []);
});

test("translator: parameters, fallback to Indonesian, unknown keys stay visible", () => {
  const t = translator("en");
  assert.equal(t("overview.greeting", { name: "Tenant Uji 01" }), "Hello, Tenant Uji 01");
  assert.equal(translator("id")("overview.greeting", { name: "Tenant Uji 01" }), "Halo, Tenant Uji 01");
  assert.equal(t.dynamic("role.manager"), "NFR Manager");
  assert.equal(t.dynamic("no.such.key"), "no.such.key");
  assert.equal(t.dynamic("no.such.key", undefined, "fallback"), "fallback");
  assert.equal(t.locale, "en");
});

test("language changes presentation only: the value, the unit and the instant stay the same (AC-002)", () => {
  const rent = 60000000;
  assert.equal(formatCurrency(rent, "id"), "Rp 60.000.000");
  assert.equal(formatCurrency(rent, "en"), "IDR 60,000,000");
  const digits = (s) => Number(s.replace(/\D/g, ""));
  assert.equal(digits(formatCurrency(rent, "id")), digits(formatCurrency(rent, "en")));
  assert.equal(formatNumber(3.75, "id"), "3,75");
  assert.equal(formatNumber(3.75, "en"), "3.75");
  assert.equal(formatNumber(1234567, "id"), "1.234.567");
  // Missing stays missing: no zero is invented (business rule 13).
  for (const empty of [null, undefined, Number.NaN]) {
    assert.equal(formatCurrency(empty, "id"), "");
    assert.equal(formatNumber(empty, "en"), "");
  }
  assert.equal(formatCurrency(0, "id"), "Rp 0", "a real zero is shown as zero");
  const instant = new Date("2026-12-22T03:15:00Z");
  assert.equal(formatDate(instant, "id"), "22 Desember 2026");
  assert.equal(formatDate(instant, "en"), "22 December 2026");
  assert.match(formatDateTime(instant, "id"), /^22 Des 2026.*10:15 WIB$/);
  assert.match(formatDateTime(instant, "en"), /^22 Dec 2026.*10:15 WIB$/);
  assert.equal(formatDate(null, "id"), "");
});

test("client components only use message families that are sent to the browser (M6.5)", () => {
  // The browser receives a part of the dictionary. A component that calls useT() may only ask for that part.
  const clients = sourceFiles(path.join(ROOT, "src")).filter((file) => fs.readFileSync(file, "utf-8").includes("useT()"));
  assert.ok(clients.length >= 10, "the client components were found");
  const outside = [];
  const sent = clientMessages("id");
  for (const file of clients) {
    const text = fs.readFileSync(file, "utf-8");
    const where = path.relative(ROOT, file);
    for (const m of text.matchAll(/(?<![\w.])t\(\s*"([^"]+)"/g)) if (!(m[1] in sent)) outside.push(`${m[1]} (${where})`);
    for (const m of text.matchAll(/(?<![\w.])t\.dynamic\(\s*`([a-z_]+)\./g)) if (!CLIENT_FAMILIES.includes(m[1])) outside.push(`${m[1]}.* (${where})`);
    // A key that is neither a literal nor a template with a literal family cannot be checked here: none is allowed.
    for (const m of text.matchAll(/(?<![\w.])t(?:\.dynamic)?\(\s*([^"`\s)][^,)]*)/g)) outside.push(`unchecked key expression ${m[1]} (${where})`);
  }
  assert.deepEqual(outside, []);
  for (const locale of ["id", "en"]) {
    const part = clientMessages(locale);
    assert.deepEqual(Object.keys(part).filter((key) => part[key] !== dictionaries[locale][key]), [], "the part holds the same text");
    assert.ok(Object.keys(part).length < Object.keys(dictionaries[locale]).length / 2, "the part is well under half of the dictionary");
  }
  assert.deepEqual(Object.keys(clientMessages("en")).sort(), Object.keys(sent).sort());
});
