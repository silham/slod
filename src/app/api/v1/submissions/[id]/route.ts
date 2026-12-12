import { authedRoute } from "@/server/api/auth-route";
import { BODY_LIMITS, readJson } from "@/server/api/body";
import { notAllowed } from "@/server/api/http";
import { submissionDto } from "@/server/api/submission-dto";
import { patchBodySchema } from "@/server/api/submission-schemas";
import { ownSubmission, parseMetadata, patchDraft, unwrap } from "@/server/api/submissions";
import { deleteDraft } from "@/server/modules/contributions/service";

export const GET = authedRoute<{ id: string }>({ write: false }, async (_request, { actor, params }) => {
  return { status: 200, body: { data: await submissionDto(await ownSubmission(actor, params.id)) } };
});

export const PATCH = authedRoute<{ id: string }>({ write: true }, async (request, { actor, params }) => {
  const submission = await ownSubmission(actor, params.id);
  const body = await readJson(request, patchBodySchema, { maxBytes: BODY_LIMITS.metadata });
  await patchDraft(actor, submission, parseMetadata(submission.type, body.metadata));
  return { status: 200, body: { data: await submissionDto(await ownSubmission(actor, params.id)) } };
});

export const DELETE = authedRoute<{ id: string }>({ write: true }, async (_request, { actor, params }) => {
  unwrap(await deleteDraft(actor, params.id));
  return { status: 204 };
});

export const { POST, PUT } = notAllowed(["GET", "PATCH", "DELETE"]);
