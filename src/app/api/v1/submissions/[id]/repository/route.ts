import { authedRoute } from "@/server/api/auth-route";
import { BODY_LIMITS, readJson } from "@/server/api/body";
import { notAllowed } from "@/server/api/http";
import { submissionDto } from "@/server/api/submission-dto";
import { repositoryBodySchema } from "@/server/api/submission-schemas";
import { ownSubmission, unwrap } from "@/server/api/submissions";
import { setRepositoryUrl } from "@/server/modules/contributions/service";

/** Point the submission at its repository. The worker inspects it; poll the submission for `repository.inspection`. */
export const PUT = authedRoute<{ id: string }>({ write: true }, async (request, { actor, params }) => {
  await ownSubmission(actor, params.id);
  const body = await readJson(request, repositoryBodySchema, { maxBytes: BODY_LIMITS.small });
  unwrap(await setRepositoryUrl(actor, params.id, body.url), { repositoryUrl: "url" });
  return { status: 202, body: { data: await submissionDto(await ownSubmission(actor, params.id)) } };
});

export const { GET, POST, PATCH, DELETE } = notAllowed(["PUT"]);
