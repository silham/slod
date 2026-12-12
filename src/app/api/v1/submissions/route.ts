import { authedRoute } from "@/server/api/auth-route";
import { BODY_LIMITS, readJson } from "@/server/api/body";
import { ApiError } from "@/server/api/envelope";
import { DEFAULT_PAGE_SIZE, apiUrl, notAllowed, pagination, paged, parseQuery } from "@/server/api/http";
import { submissionDto, submissionSummaryDto } from "@/server/api/submission-dto";
import { createBodySchema } from "@/server/api/submission-schemas";
import {
  assertDraftValid,
  buildDraft,
  ownPublishedDatasetId,
  ownSubmission,
  parseMetadata,
  patchDraft,
  unwrap,
} from "@/server/api/submissions";
import { createSubmission, createUpdateSubmission, listOwnSubmissions } from "@/server/modules/contributions/service";

export const GET = authedRoute({ write: false }, async (request, { actor }) => {
  const query = parseQuery(request, pagination);
  const page = query.page ?? 1;
  const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;
  const rows = await listOwnSubmissions(actor);
  const slice = rows.slice((page - 1) * pageSize, page * pageSize);
  const { meta, links } = paged("/submissions", { pageSize }, page, pageSize, rows.length);
  return { status: 200, body: { data: slice.map(submissionSummaryDto), meta, links } };
});

export const POST = authedRoute({ write: true }, async (request, { actor }) => {
  const body = await readJson(request, createBodySchema, { maxBytes: BODY_LIMITS.metadata });
  if ((body.type === undefined) === (body.dataset === undefined)) {
    throw new ApiError(422, "validation_failed", "Give either type (a new submission) or dataset (an update to one of yours).", [
      { field: "type", code: "required", message: "Give either type or dataset, not both." },
    ]);
  }

  let id: string;
  let reused = false;
  if (body.dataset !== undefined) {
    const datasetId = await ownPublishedDatasetId(actor.userId, body.dataset);
    if (!datasetId) throw new ApiError(404, "not_found", "No published dataset of yours has this slug.");
    const created = unwrap(await createUpdateSubmission(actor, datasetId));
    id = created.id;
    reused = created.reused;
  } else {
    // Validate the metadata first, so a bad body does not leave an empty draft behind.
    if (body.metadata) assertDraftValid(body.type!, await buildDraft(body.type!, {}, parseMetadata(body.type!, body.metadata)));
    id = unwrap(await createSubmission(actor, body.type!)).id;
  }

  let submission = await ownSubmission(actor, id);
  if (body.metadata) {
    await patchDraft(actor, submission, parseMetadata(submission.type, body.metadata));
    submission = await ownSubmission(actor, id);
  }
  return { status: reused ? 200 : 201, body: { data: await submissionDto(submission) }, location: apiUrl(`/submissions/${id}`) };
});

export const { PUT, PATCH, DELETE } = notAllowed(["GET", "POST"]);
