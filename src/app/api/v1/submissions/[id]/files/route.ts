import { authedRoute } from "@/server/api/auth-route";
import { BODY_LIMITS, readJson } from "@/server/api/body";
import { notAllowed } from "@/server/api/http";
import { uploadTicketDto } from "@/server/api/submission-dto";
import { uploadBodySchema } from "@/server/api/submission-schemas";
import { ownSubmission, unwrap } from "@/server/api/submissions";
import { db } from "@/server/db";
import { requestUpload } from "@/server/modules/contributions/uploads";

/** Ask to upload a file. The reply carries a presigned URL: PUT exactly `byteSize` bytes to it, then call `complete`. */
export const POST = authedRoute<{ id: string }>({ write: true }, async (request, { actor, params }) => {
  await ownSubmission(actor, params.id);
  const body = await readJson(request, uploadBodySchema, { maxBytes: BODY_LIMITS.small });
  const ticket = unwrap(await requestUpload(actor, params.id, body));
  const file = await db.submissionFile.findUniqueOrThrow({
    where: { id: ticket.fileId },
    select: { id: true, originalName: true, byteSize: true },
  });
  return {
    status: 201,
    body: {
      data: uploadTicketDto({
        submissionId: params.id,
        file,
        url: ticket.url,
        headers: ticket.headers,
        expiresInSeconds: ticket.expiresInSeconds,
      }),
    },
  };
});

export const { GET, PUT, PATCH, DELETE } = notAllowed(["POST"]);
