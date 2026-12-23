import { binaryEndpoint, fileResponse } from "@/lib/api";
import { previewPdf } from "@/modules/pipeline/index";

/**
 * GET /proposals/{id}/pdf (outside the published contract). NFR's own check of the document as the
 * recipient would get it. Built at each request and not stored; the recipient reads the stored
 * document of a sent version through /files/{id}/access.
 */
export const GET = binaryEndpoint<{ id: string }>({}, async ({ actor, params, ctx }) => {
  const pdf = await previewPdf(actor, params.id, ctx);
  return fileResponse(pdf.bytes, { name: pdf.filename, mediaType: "application/pdf" });
});
