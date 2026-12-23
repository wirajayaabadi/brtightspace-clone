import { endpoint } from "@/lib/api";
import { createReservation, opportunityOfAgreedVersion } from "@/modules/pipeline/index";

/**
 * POST /reservations. Holds every unit of the agreement `versionId` for the configured hold
 * duration, in one transaction: all cells of all units, or none. The version must be the agreed
 * version in force of its opportunity, with the approvals of both sides complete. A conflict
 * answers 409 `allocation_conflict` and leaves nothing behind. The same request again returns the
 * hold that exists; it never makes a second one.
 */
export const POST = endpoint({ auth: true, mutation: true, status: 201 }, async ({ actor, body, ctx }) => {
  const made = await createReservation(actor!, await opportunityOfAgreedVersion(body.versionId), ctx);
  return { reservation: made.id, expires: made.holdExpiresAt.toISOString() };
});
