import Link from "next/link";
import type { ReactNode } from "react";
import Ikon from "@/components/Ikon";
import { Badge, type Tone } from "@/components/ui/basics";
import type { Translate } from "@/shared/i18n/translate";

/** Small read-only pieces shared by the workspace pages. */

export function VerificationBadge({ status, t }: { status: "unverified" | "verified"; t: Translate }) {
  return <Badge tone={status === "verified" ? "success" : "warning"} icon={status === "verified" ? "patch-check-fill" : "hourglass-split"}>{t.dynamic(`verification.${status}`)}</Badge>;
}

const STATUS_TONES: Record<string, Tone> = {
  submitted: "info", requested: "info", accepted: "success", approved: "success", active: "success", rejected: "danger", revoked: "danger", deactivated: "danger",
  withdrawn: "neutral", cancelled: "neutral", expired: "neutral", membership_ended: "neutral", invited: "warning", pending_verification: "warning",
};

/** Status label. `group` picks the dictionary: claim, transfer, mandate or account. */
export function StatusBadge({ group, status, t }: { group: "claim" | "transfer" | "mandate" | "account"; status: string; t: Translate }) {
  return <Badge tone={STATUS_TONES[status] ?? "neutral"}>{t.dynamic(`status.${group}.${status}`)}</Badge>;
}

/** Figure tile of the overview. The value is a real count; a missing value is shown as a dash, never as zero. */
export function StatTile({ icon, label, value, href, linkLabel }: { icon: string; label: ReactNode; value: number | null; href?: string; linkLabel?: ReactNode }) {
  return (
    <div className="rounded-lg border border-garis/70 bg-white p-4 shadow-kartu">
      <div className="flex items-center gap-2 text-sm text-abu"><Ikon nama={icon} className="text-biru" />{label}</div>
      <p className="mt-2 text-[28px] leading-none font-bold text-malam tabular-nums">{value ?? "–"}</p>
      {href && <Link href={href} className="mt-3 inline-block text-sm font-semibold text-tautan hover:underline">{linkLabel}</Link>}
    </div>
  );
}

export function SyntheticBadge({ t }: { t: Translate }) {
  return <Badge tone="neutral" icon="flask">{t("common.synthetic")}</Badge>;
}
