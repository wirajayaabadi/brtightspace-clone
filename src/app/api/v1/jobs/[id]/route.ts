import { endpoint } from "@/lib/api";
import { getJob } from "@/modules/intelligence/index";

/** GET /jobs/{id}. State of a job, for the account that asked for it or whoever may read its result. `progress` runs from 0 to 1. */
export const GET = endpoint<{ id: string }>({ auth: true }, async ({ actor, params, ctx }) => {
  const job = await getJob(actor!, params.id, ctx);
  return { state: job.state, progress: job.progress, ...(job.reason ? { reason: job.reason } : {}), ...(job.result ? { result: job.result } : {}) };
});
