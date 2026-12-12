import { authedRoute } from "@/server/api/auth-route";
import { notAllowed } from "@/server/api/http";
import { fileDto } from "@/server/api/submission-dto";
import { ownSubmission, unwrap } from "@/server/api/submissions";
import { completeUpload } from "@/server/modules/contributions/uploads";

/** Tell us the PUT is done. The file is checked and scanned in the background: poll the submission for its `files[].status`. */
export const POST = authedRoute<{ id: string; fileId: string }>({ write: true }, async (_request, { actor, params }) => {
  unwrap(await completeUpload(actor, params.id, params.fileId));
  const file = (await ownSubmission(actor, params.id)).files.find((f) => f.id === params.fileId);
  return { status: 202, body: { data: file ? fileDto(file) : null } };
});

export const { GET, PUT, PATCH, DELETE } = notAllowed(["POST"]);
