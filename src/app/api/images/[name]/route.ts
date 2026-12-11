import { NextResponse, type NextRequest } from "next/server";
import { getActor } from "@/server/auth/session";
import { readImage } from "@/server/modules/images/service";

/**
 * Streams a stored featured image (the bucket itself is private). The name is
 * unique per upload, so the bytes never change; the public lifetime is kept to
 * a day so an archived dataset's image does not linger in caches.
 */
export async function GET(_request: NextRequest, ctx: RouteContext<"/api/images/[name]">) {
  const { name } = await ctx.params;
  const image = await readImage(name, getActor);
  if (!image) return new NextResponse(null, { status: 404 });
  return new NextResponse(image.bytes, {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": image.isPublic ? "public, max-age=86400" : "private, no-store",
    },
  });
}
