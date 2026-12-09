import "server-only";
import { Prisma } from "@/generated/prisma/client";
import type { UsageMetric } from "@/generated/prisma/enums";
import { db } from "@/server/db";

const BOT_UA = /bot|crawl|spider|slurp|facebookexternalhit|preview|monitor|curl|wget|python-requests|headless/i;

export function isLikelyBot(userAgent: string | null): boolean {
  return !userAgent || BOT_UA.test(userAgent);
}

/**
 * Increment a privacy-light daily counter (spec §24). Stores no IP address,
 * user id or user agent — only (day, metric, dataset) → count.
 */
export async function incrementUsage(metric: UsageMetric, datasetId: string | null) {
  const scope = datasetId ?? "_global";
  await db.$executeRaw(Prisma.sql`
    INSERT INTO usage_counters (id, day, metric, scope, dataset_id, count)
    VALUES (gen_random_uuid(), (now() AT TIME ZONE 'Asia/Colombo')::date, ${metric}::"UsageMetric", ${scope}, ${datasetId}::uuid, 1)
    ON CONFLICT (day, metric, scope) DO UPDATE SET count = usage_counters.count + 1
  `);
}
