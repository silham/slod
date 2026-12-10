/**
 * Local development only: create the uploads bucket on the compose S3 service
 * and give it the CORS rule browsers need for presigned PUTs.
 *
 * On Cloudflare R2 the bucket and its CORS rule are created in the dashboard
 * instead (the same rule is in the README). This script refuses non-local
 * endpoints.
 *
 *   docker compose --profile storage up -d && pnpm storage:init
 */
import "dotenv/config";
import { createHash } from "node:crypto";
import { AwsClient } from "aws4fetch";

const endpoint = (process.env.S3_ENDPOINT ?? "").replace(/\/+$/, "");
const bucket = process.env.S3_BUCKET ?? "";
const accessKeyId = process.env.S3_ACCESS_KEY_ID ?? "";
const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY ?? "";

function origins(): string[] {
  const list = new Set(["http://localhost:3000", "http://localhost:3200"]);
  if (process.env.NEXT_PUBLIC_SITE_URL) list.add(new URL(process.env.NEXT_PUBLIC_SITE_URL).origin);
  return [...list];
}

const escapeXml = (s: string) => s.replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`);

async function main() {
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    throw new Error("Set S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY (see .env.example).");
  }
  const host = new URL(endpoint).hostname;
  if (!["localhost", "127.0.0.1", "s3"].includes(host)) throw new Error(`Refusing to configure non-local storage host "${host}".`);

  const client = new AwsClient({ accessKeyId, secretAccessKey, service: "s3", region: process.env.S3_REGION || "auto" });
  const base = `${endpoint}/${encodeURIComponent(bucket)}`;

  const head = await client.fetch(base, { method: "HEAD" });
  if (head.status === 404) {
    const region = process.env.S3_REGION || "auto";
    const created = await client.fetch(base, {
      method: "PUT",
      headers: { "Content-Type": "application/xml" },
      body: `<CreateBucketConfiguration><LocationConstraint>${escapeXml(region)}</LocationConstraint></CreateBucketConfiguration>`,
    });
    if (!created.ok) throw new Error(`CreateBucket failed: ${created.status} ${await created.text()}`);
    console.log(`Created bucket ${bucket}`);
  } else if (!head.ok) {
    throw new Error(`HeadBucket failed: ${head.status}`);
  } else {
    console.log(`Bucket ${bucket} exists`);
  }

  const rules = origins()
    .map((o) => `<AllowedOrigin>${escapeXml(o)}</AllowedOrigin>`)
    .join("");
  const body = `<CORSConfiguration><CORSRule>${rules}<AllowedMethod>PUT</AllowedMethod><AllowedHeader>Content-Type</AllowedHeader><ExposeHeader>ETag</ExposeHeader><MaxAgeSeconds>3600</MaxAgeSeconds></CORSRule></CORSConfiguration>`;
  const cors = await client.fetch(`${base}?cors`, {
    method: "PUT",
    headers: { "Content-Type": "application/xml", "Content-MD5": createHash("md5").update(body).digest("base64") },
    body,
  });
  if (!cors.ok) throw new Error(`PutBucketCors failed: ${cors.status} ${await cors.text()}`);
  console.log(`CORS allows PUT from ${origins().join(", ")}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
