import { cookies } from "next/headers";
import { KUKI } from "@/lib/kuki";
import { exportMetricsCsv } from "@/modules/pipeline/index";
import { resolveSession } from "@/modules/platform/index";
import { isAppError } from "@/shared/errors";

/**
 * CSV of the metrics the signed-in reader may see at this moment (FIN-04). Built by the same read
 * as the screen and logged as an export: a metric whose grant was revoked is not in a new file.
 */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const token = (await cookies()).get(KUKI)?.value;
  const actor = token ? await resolveSession(token) : null;
  if (!actor) return new Response(null, { status: 401 });
  try {
    const { filename, csv } = await exportMetricsCsv(actor, (await context.params).id, {});
    return new Response(csv, { status: 200, headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  } catch (e) {
    if (isAppError(e)) return new Response(null, { status: e.status });
    throw e;
  }
}
