/**
 * The periodic check of the commercial transactions (M5), in one call so that it can be run from
 * the data quality page and from the command line. Every step is idempotent, and no decision
 * depends on it: bidding deadlines, hold expiry and contract dates are read from the clock of the
 * database server by the use case that needs them.
 */
import type { RequestContext } from "../../platform/index.ts";
import { closeDueRounds } from "./bidding.ts";
import { runContractClock } from "./contracts.ts";
import { expireDueReservations } from "./reservations.ts";

export type TransactionClockResult = { roundsClosed: number; holdsExpired: number; contractsExpired: number; contractsEscalated: number; verificationTasks: number };

export async function runTransactionClock(ctx: RequestContext = {}): Promise<TransactionClockResult> {
  // Holds first: the reservation and its opportunity follow the hold before the ledger rows are swept.
  const holds = await expireDueReservations();
  const contracts = await runContractClock(ctx);
  const roundsClosed = await closeDueRounds();
  return { roundsClosed, holdsExpired: holds.expired, contractsExpired: contracts.expired, contractsEscalated: contracts.escalated, verificationTasks: contracts.verificationTasks };
}
