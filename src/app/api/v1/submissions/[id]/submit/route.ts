import { authedRoute } from "@/server/api/auth-route";
import { notAllowed } from "@/server/api/http";
import { submissionDto } from "@/server/api/submission-dto";
import { ownSubmission, unwrap } from "@/server/api/submissions";
import { submitSubmission } from "@/server/modules/contributions/service";

/** Send the submission for review. No Turnstile here: the token, the account limits and the human review stand in for it. */
export const POST = authedRoute<{ id: string }>({ write: true }, async (_request, { actor, params }) => {
  await ownSubmission(actor, params.id);
  unwrap(await submitSubmission(actor, params.id));
  return { status: 200, body: { data: await submissionDto(await ownSubmission(actor, params.id)) } };
});

export const { GET, PUT, PATCH, DELETE } = notAllowed(["POST"]);
