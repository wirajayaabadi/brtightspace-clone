import { binaryEndpoint, fileResponse } from "@/lib/api";
import { FILE_MAX_BYTES, readFile, receiveContent } from "@/modules/pipeline/index";
import { AppError } from "@/shared/errors";

/** GET /files/{id}/content (outside the published contract). The content, if the caller may read the file at this moment. Each attempt is logged. */
export const GET = binaryEndpoint<{ id: string }>({}, async ({ actor, params, ctx }) => {
  const { file, bytes } = await readFile(actor, params.id, ctx);
  return fileResponse(bytes, file);
});

/** PUT /files/{id}/content (outside the published contract). The content of a file its owner announced with POST /files. */
export const PUT = binaryEndpoint<{ id: string }>({ write: true }, async ({ actor, params, request, ctx }) => {
  // Refused by the announced length before anything is read, and again by what actually arrived.
  if (Number(request.headers.get("content-length") ?? "0") > FILE_MAX_BYTES) throw new AppError("file_rejected", { detail: "size", fieldErrors: { size: "validation.file_size" } });
  const bytes = Buffer.from(await request.arrayBuffer());
  if (bytes.length > FILE_MAX_BYTES) throw new AppError("file_rejected", { detail: "size", fieldErrors: { size: "validation.file_size" } });
  await receiveContent(actor, params.id, bytes, ctx);
  return new Response(null, { status: 204 });
});
