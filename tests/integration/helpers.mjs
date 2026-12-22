// Shared helpers for integration tests. They run against brightspace_test with synthetic accounts
// and the sandbox mailbox. Passwords are read from the local credential file and never printed.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as platform from "../../src/modules/platform/index.ts";
import { closePool, db } from "../../src/shared/db.ts";

export { platform, db, closePool };

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
assert.match(process.env.DATABASE_URL ?? "", /\/brightspace_test$/, "integration tests must run against brightspace_test (use npm run test:integration)");

export const seededPassword = (email) => {
  const line = fs.readFileSync(path.join(ROOT, "var/akun-sintetis-uji.txt"), "utf-8").split("\n").find((l) => l.startsWith(email + " "));
  assert.ok(line, `no seeded account ${email}`);
  return line.slice(email.length + 1);
};

/** A fresh, unique synthetic address in the reserved .test domain. */
export const freshEmail = (prefix) => `${prefix}.${crypto.randomBytes(4).toString("hex")}@brightspace.test`;
export const PASSWORD = "Uji-Integrasi-2026x";

export async function signIn(email, password = seededPassword(email)) {
  const { token } = await platform.login({ email, password });
  const actor = await platform.resolveSession(token);
  assert.ok(actor, `session for ${email}`);
  return { token, actor };
}
export const actorOf = async (email, password) => (await signIn(email, password)).actor;

/** Newest sandbox mail of a kind for a recipient. Returns the token from its link. */
export async function mailToken(to, kind) {
  const mail = (await platform.listSandboxMail(to)).find((m) => m.kind === kind);
  assert.ok(mail, `sandbox mail ${kind} for ${to}`);
  return new URL(mail.link).searchParams.get("token");
}
export const mailCount = async (to, kind) => (await platform.listSandboxMail(to)).filter((m) => m.kind === kind).length;

/** Registers, verifies and signs in a new external account. Onboarding is still open. */
export async function newVerifiedAccount(role, prefix = role) {
  const email = freshEmail(prefix);
  await platform.register({ role, name: `Uji ${prefix}`, email, password: PASSWORD });
  await platform.activate({ token: await mailToken(email, "verify_email") });
  return { email, ...(await signIn(email, PASSWORD)) };
}

/** A new external account with a new organisation: onboarding completed, actor is PIC, organisation unverified. */
export async function newOrganizationPic(role, organizationName) {
  const { email, actor } = await newVerifiedAccount(role);
  await platform.saveOrganizationStep(actor, { mode: "new", organizationName });
  await platform.saveProfileStep(actor, role === "dealer"
    ? { businessType: "other_service", scale: "umkm", contactPhone: "+62 21 5550 0999", dealerModel: "dodo" }
    : { businessType: "food_beverage", scale: "umkm", contactPhone: "+62 21 5550 0999", primaryBrand: "Brand Sintetis" });
  await platform.completeOnboarding(actor);
  return { email, ...(await signIn(email, PASSWORD)) };
}

export async function rejectsWith(promise, code) {
  await assert.rejects(promise, (e) => {
    assert.equal(e?.code, code, `expected AppError ${code}, got ${e?.code ?? e}`);
    return true;
  });
}

export const station = async (key) => (await db.query("SELECT id, number FROM station WHERE source_key = $1 AND is_synthetic", [key]))[0];
export const auditCount = async (action, outcome = "success") => (await db.query("SELECT count(*)::int AS n FROM audit_event WHERE action = $1 AND outcome = $2", [action, outcome]))[0].n;
