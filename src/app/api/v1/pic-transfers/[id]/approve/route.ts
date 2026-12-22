import { endpoint, text } from "@/lib/api";
import { decidePicTransfer } from "@/modules/platform/index";

/** POST /pic-transfers/{id}/approve. NFR Manager only, after the successor has accepted. */
export const POST = endpoint<{ id: string }>({ auth: true, mutation: true, ifMatch: true }, async ({ actor, params, body, ctx, version }) =>
  decidePicTransfer(actor!, params.id, { decision: "approve", reason: text(body, "reason") }, ctx, version));
