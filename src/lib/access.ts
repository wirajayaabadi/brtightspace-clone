import "server-only";
import { isAppError } from "@/shared/errors";

/**
 * Runs a read and returns null when the account may not see the object or it does not exist.
 * The page then shows one neutral notice for both cases, so nothing about the object leaks.
 */
export async function readable<T>(work: () => Promise<T>): Promise<T | null> {
  try {
    return await work();
  } catch (e) {
    if (isAppError(e) && (e.code === "forbidden" || e.code === "not_found" || e.code === "invalid_input")) return null;
    throw e;
  }
}
