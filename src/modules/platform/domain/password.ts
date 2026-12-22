/**
 * Passwords chosen by the user. Only a salted scrypt hash is stored: "scrypt$<salt hex>$<hash hex>".
 * Pure module (node:crypto only) so the app, the seed script and the tests share it.
 */
import crypto from "node:crypto";

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

export type PasswordProblem = "too_short" | "too_long" | "needs_letter_and_digit" | "contains_identity";

/** Returns the first problem found, or null when the password is acceptable. */
export function checkPasswordPolicy(password: string, identity: { email?: string; name?: string } = {}): PasswordProblem | null {
  if (password.length < PASSWORD_MIN) return "too_short";
  if (password.length > PASSWORD_MAX) return "too_long";
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) return "needs_letter_and_digit";
  const lower = password.toLowerCase();
  const local = identity.email?.split("@")[0]?.toLowerCase() ?? "";
  if (local.length >= 4 && lower.includes(local)) return "contains_identity";
  return null;
}

const KEY_LENGTH = 64;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password.normalize("NFKC"), salt, KEY_LENGTH);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

/** Constant-time comparison. A missing or malformed stored hash still costs one scrypt run. */
export function verifyPassword(password: string, stored: string | null | undefined): boolean {
  const [scheme, saltHex, hashHex] = (stored ?? "").split("$");
  const valid = scheme === "scrypt" && /^[0-9a-f]{32}$/.test(saltHex ?? "") && /^[0-9a-f]{128}$/.test(hashHex ?? "");
  const salt = Buffer.from(valid ? saltHex : "00".repeat(16), "hex");
  const expected = Buffer.from(valid ? hashHex : "00".repeat(KEY_LENGTH), "hex");
  const actual = crypto.scryptSync(password.normalize("NFKC"), salt, KEY_LENGTH);
  return crypto.timingSafeEqual(actual, expected) && valid;
}

/** Random password for synthetic accounts created by the seed script. */
export function generatePassword(): string {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  const pick = (n: number) => [...crypto.randomBytes(n)].map((b) => alphabet[b % alphabet.length]).join("");
  return `${pick(6)}-${pick(6)}-${crypto.randomInt(10, 99)}a`;
}
