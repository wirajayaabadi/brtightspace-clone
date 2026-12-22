/**
 * Runtime configuration, read once from environment variables and validated.
 * Business parameters (weights, thresholds, hold durations) do not belong here.
 */
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required. Run: npm run db:init"),
  APP_BASE_URL: z.string().url().default("http://localhost:3220"),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(24 * 30).default(12),
  AUTH_LINK_TTL_MINUTES: z.coerce.number().int().min(5).max(24 * 60).default(60),
  INVITATION_TTL_HOURS: z.coerce.number().int().min(1).max(24 * 14).default(72),
  /** "outbox": mail is written to the local sandbox mailbox and never sent. No other mode exists yet. */
  MAIL_MODE: z.enum(["outbox"]).default("outbox"),
  DEFAULT_LOCALE: z.enum(["id", "en"]).default("id"),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error", "silent"]).default("info"),
});

export type Config = {
  env: "development" | "test" | "production";
  databaseUrl: string;
  appBaseUrl: string;
  sessionTtlHours: number;
  authLinkTtlMinutes: number;
  invitationTtlHours: number;
  mailMode: "outbox";
  defaultLocale: "id" | "en";
  logLevel: "debug" | "info" | "warn" | "error" | "silent";
  /** The sandbox mailbox page is only reachable outside production. */
  sandboxMailboxEnabled: boolean;
};

let cached: Config | undefined;

export function config(): Config {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const detail = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid configuration. ${detail}`);
  }
  const e = parsed.data;
  cached = {
    env: e.NODE_ENV,
    databaseUrl: e.DATABASE_URL,
    appBaseUrl: e.APP_BASE_URL.replace(/\/$/, ""),
    sessionTtlHours: e.SESSION_TTL_HOURS,
    authLinkTtlMinutes: e.AUTH_LINK_TTL_MINUTES,
    invitationTtlHours: e.INVITATION_TTL_HOURS,
    mailMode: e.MAIL_MODE,
    defaultLocale: e.DEFAULT_LOCALE,
    logLevel: e.LOG_LEVEL,
    sandboxMailboxEnabled: e.MAIL_MODE === "outbox" && e.NODE_ENV !== "production",
  };
  return cached;
}

/** Tests only: forget the cached configuration after changing process.env. */
export function resetConfigForTests(): void {
  cached = undefined;
}
