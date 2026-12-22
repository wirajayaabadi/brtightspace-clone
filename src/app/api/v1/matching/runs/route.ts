import { endpoint } from "@/lib/api";
import { runMatching } from "@/modules/intelligence/index";
import { AppError } from "@/shared/errors";

/**
 * POST /matching/runs. Evaluates the units against a confirmed brief. The evaluation runs inline:
 * the answer is the contract's 202 with the run and a job that has already finished.
 * `overrides` are accepted for `what_if` only and never change the brief. An official run with
 * unchanged inputs answers with the run that already exists.
 */
export const POST = endpoint({ auth: true, mutation: true, status: 202 }, async ({ actor, body, ctx }) => {
  const ref = await runMatching(actor!, { brief: body.brief, mode: body.mode, units: body.units, overrides: body.overrides }, ctx);
  if (!ref.jobId) throw new AppError("run_state", { detail: "run_without_job" });
  return { run: ref.runId, job: ref.jobId };
});
