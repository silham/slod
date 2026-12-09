import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { Tx } from "@/server/db";

/** Job types consumed by the Python worker (worker/). Keep in sync with worker/slod_worker/jobs. */
export const JOB_TYPES = ["repo.inspect", "repo.sync_metadata", "file.validate", "dataset.validate", "availability.check"] as const;
export type JobType = (typeof JOB_TYPES)[number];

/**
 * Enqueue background work inside the caller's transaction (transactional
 * outbox): the job exists if and only if the business change committed.
 * Long-running work never runs inside an HTTP request.
 */
export async function enqueueJob(
  tx: Tx,
  type: JobType,
  payload: Prisma.InputJsonObject,
  options: { runAfter?: Date; maxAttempts?: number } = {},
) {
  return tx.job.create({
    data: {
      type,
      payload,
      runAfter: options.runAfter ?? new Date(),
      maxAttempts: options.maxAttempts ?? 5,
    },
    select: { id: true },
  });
}
