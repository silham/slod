import { after, NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/server/db";
import { publishedDatasetWhere } from "@/server/modules/catalogue/published";
import { incrementUsage, isLikelyBot } from "@/server/modules/usage/counters";

const bodySchema = z.object({
  metric: z.literal("DATASET_VIEW"),
  slug: z.string().regex(/^[a-z0-9][a-z0-9-]{0,199}$/),
});

/** Page-view beacon for dataset pages. Accepts only known published slugs. */
export async function POST(request: NextRequest) {
  if (isLikelyBot(request.headers.get("user-agent"))) return new NextResponse(null, { status: 204 });
  let body: unknown;
  try {
    body = JSON.parse(await request.text());
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return new NextResponse(null, { status: 400 });

  const dataset = await db.dataset.findFirst({
    where: { ...publishedDatasetWhere, slug: parsed.data.slug },
    select: { id: true },
  });
  if (!dataset) return new NextResponse(null, { status: 204 });
  after(() => incrementUsage("DATASET_VIEW", dataset.id).catch(() => undefined));
  return new NextResponse(null, { status: 204 });
}
