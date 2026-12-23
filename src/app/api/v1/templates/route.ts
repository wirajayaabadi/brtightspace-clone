import { endpoint } from "@/lib/api";
import { listTemplates } from "@/modules/pipeline/index";

/** GET /templates. The contract templates, for NFR. A template labelled demo is a sample text, not an approved legal form. */
export const GET = endpoint({ auth: true }, async ({ actor, ctx }) => {
  const items = await listTemplates(actor!, ctx);
  return { items: items.filter((t) => t.status === "published").map((t) => ({ id: t.id, name: t.title, version: t.version })) };
});
