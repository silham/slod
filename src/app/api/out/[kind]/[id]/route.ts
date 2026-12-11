import { after, NextResponse, type NextRequest } from "next/server";
import { db } from "@/server/db";
import { publishedDatasetWhere } from "@/server/modules/catalogue/published";
import { incrementUsage, isLikelyBot } from "@/server/modules/usage/counters";
import { isStorageConfigured, presignGet } from "@/server/lib/storage";

/**
 * Outbound link counter. Looks up a stored URL by SLOD id (never accepts a
 * URL parameter, so it cannot be used as an open redirect), records an
 * external-click or download count, then redirects.
 *
 *   /api/out/repository/<datasetId>
 *   /api/out/distribution/<distributionId>
 *   /api/out/link/<datasetLinkId>      (another platform the dataset is published on)
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/out/[kind]/[id]">) {
  const { kind, id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse(null, { status: 404 });

  let target: string | null = null;
  let datasetId: string | null = null;
  let metric: "EXTERNAL_CLICK" | "DOWNLOAD" = "EXTERNAL_CLICK";

  if (kind === "repository") {
    const dataset = await db.dataset.findFirst({
      where: { ...publishedDatasetWhere, id },
      select: { id: true, repositoryUrl: true },
    });
    target = dataset?.repositoryUrl ?? null;
    datasetId = dataset?.id ?? null;
  } else if (kind === "distribution") {
    const dist = await db.datasetDistribution.findFirst({
      where: { id, dataset: publishedDatasetWhere },
      select: { datasetId: true, accessUrl: true, downloadUrl: true, storageKey: true, title: true, format: true },
    });
    if (dist?.storageKey) {
      // SLOD-hosted file: a fresh, short-lived signed link, still behind the published scope.
      if (!dist.storageKey.startsWith("datasets/") || !isStorageConfigured()) return new NextResponse(null, { status: 404 });
      const ext = dist.storageKey.split(".").pop() ?? dist.format.toLowerCase();
      const name = dist.title.toLowerCase().endsWith(`.${ext}`) ? dist.title : `${dist.title}.${ext}`;
      target = await presignGet(dist.storageKey, name);
      datasetId = dist.datasetId;
      metric = "DOWNLOAD";
    } else if (dist) {
      target = dist.downloadUrl ?? dist.accessUrl;
      datasetId = dist.datasetId;
      metric = dist.downloadUrl ? "DOWNLOAD" : "EXTERNAL_CLICK";
    }
  }

  if (kind === "link") {
    const link = await db.datasetLink.findFirst({
      where: { id, dataset: publishedDatasetWhere },
      select: { datasetId: true, url: true },
    });
    target = link?.url ?? null;
    datasetId = link?.datasetId ?? null;
  }

  if (!target || !/^https?:\/\//i.test(target)) return new NextResponse(null, { status: 404 });

  if (!isLikelyBot(request.headers.get("user-agent"))) {
    after(() => incrementUsage(metric, datasetId).catch(() => undefined));
  }
  return NextResponse.redirect(target, {
    status: 302,
    headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" },
  });
}
