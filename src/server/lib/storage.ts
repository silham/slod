import "server-only";
import { AwsClient } from "aws4fetch";

/**
 * Object storage (Cloudflare R2 in production, an S3 gateway locally) over the S3 API.
 *
 * Browsers upload straight to storage with a short-lived presigned PUT into
 * `quarantine/`; the web app never proxies file bytes (request body limits).
 * The signature covers Content-Type and the declared Content-Length, so a
 * body of any other size is refused by the store (verified against the local
 * gateway; the browser sets Content-Length from the file itself). The size is
 * still checked after the upload, by `headObject` on completion and again by
 * the worker, in case a store does not enforce a signed length. Only the
 * worker promotes files out of quarantine.
 */

const DEFAULT_MAX_BYTES = 100 * 1024 * 1024;
const PUT_EXPIRES_SECONDS = 15 * 60;
/** Every upload is signed for this type; the worker identifies the real type from the bytes. */
export const UPLOAD_CONTENT_TYPE = "application/octet-stream";

export const ALLOWED_EXTENSIONS = ["csv", "tsv", "json", "geojson", "xlsx", "parquet", "zip"] as const;
export type AllowedExtension = (typeof ALLOWED_EXTENSIONS)[number];

export function uploadLimits() {
  const raw = Number(process.env.UPLOAD_MAX_BYTES);
  return {
    maxBytes: Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_MAX_BYTES,
    maxFilesPerSubmission: 10,
    extensions: ALLOWED_EXTENSIONS,
  };
}

/** Lower-cased extension if it is allowed, else null. "data.CSV" -> "csv"; "x.csv.exe" -> null. */
export function allowedExtension(fileName: string): AllowedExtension | null {
  const match = /\.([A-Za-z0-9]+)$/.exec(fileName.trim());
  const ext = match?.[1]?.toLowerCase();
  return (ALLOWED_EXTENSIONS as readonly string[]).includes(ext ?? "") ? (ext as AllowedExtension) : null;
}

/** Server-generated key: nothing from the client's file name reaches the object key. */
export function quarantineKey(submissionId: string, fileId: string, ext: AllowedExtension): string {
  return `quarantine/${submissionId}/${fileId}.${ext}`;
}

type StorageConfig = { endpoint: string; bucket: string; client: AwsClient };

function config(): StorageConfig | null {
  const endpoint = process.env.S3_ENDPOINT?.replace(/\/+$/, "");
  const bucket = process.env.S3_BUCKET;
  const accessKeyId = process.env.S3_ACCESS_KEY_ID;
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY;
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return null;
  const client = new AwsClient({ accessKeyId, secretAccessKey, service: "s3", region: process.env.S3_REGION || "auto" });
  return { endpoint, bucket, client };
}

export function isStorageConfigured(): boolean {
  return config() !== null;
}

function objectUrl(c: StorageConfig, key: string): URL {
  // Path-style addressing works for both R2 and the local S3 gateway.
  const encoded = key.split("/").map(encodeURIComponent).join("/");
  return new URL(`${c.endpoint}/${encodeURIComponent(c.bucket)}/${encoded}`);
}

function required(): StorageConfig {
  const c = config();
  if (!c) throw new Error("Object storage is not configured (S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY)");
  return c;
}

/** A presigned PUT for one key. The client must send `Content-Type: application/octet-stream`. */
export async function presignPut(
  key: string,
  size: number,
): Promise<{ url: string; headers: Record<string, string>; expiresInSeconds: number }> {
  const c = required();
  const url = objectUrl(c, key);
  url.searchParams.set("X-Amz-Expires", String(PUT_EXPIRES_SECONDS));
  // Content-Length is signed but not returned: browsers set it themselves and refuse a page that tries to.
  const headers = { "Content-Type": UPLOAD_CONTENT_TYPE, "Content-Length": String(size) };
  const signed = await c.client.sign(new Request(url, { method: "PUT", headers }), {
    aws: { signQuery: true, allHeaders: true },
  });
  return { url: signed.url, headers: { "Content-Type": UPLOAD_CONTENT_TYPE }, expiresInSeconds: PUT_EXPIRES_SECONDS };
}

const GET_EXPIRES_SECONDS = 5 * 60;

/**
 * A short-lived presigned GET for a published file. The response is forced to
 * download as an attachment with a neutral type, so stored bytes are never
 * rendered by the browser on the storage origin.
 */
export async function presignGet(key: string, fileName: string): Promise<string> {
  const c = required();
  const url = objectUrl(c, key);
  url.searchParams.set("X-Amz-Expires", String(GET_EXPIRES_SECONDS));
  const safeName = fileName.replace(/[^\w.\- ]+/g, "_").slice(0, 150) || "download";
  url.searchParams.set("response-content-disposition", `attachment; filename="${safeName}"`);
  url.searchParams.set("response-content-type", UPLOAD_CONTENT_TYPE);
  const signed = await c.client.sign(new Request(url, { method: "GET" }), { aws: { signQuery: true } });
  return signed.url;
}

/** Object size, or null when the object does not exist. */
export async function headObject(key: string): Promise<{ size: number } | null> {
  const c = required();
  const res = await c.client.fetch(objectUrl(c, key), { method: "HEAD" });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HEAD ${key} failed with ${res.status}`);
  return { size: Number(res.headers.get("content-length") ?? "NaN") };
}

export async function deleteObject(key: string): Promise<void> {
  const c = required();
  const res = await c.client.fetch(objectUrl(c, key), { method: "DELETE" });
  if (!res.ok && res.status !== 404) throw new Error(`DELETE ${key} failed with ${res.status}`);
}

/** Server-side write, for bytes the app produced itself (re-encoded images). */
export async function putObject(key: string, body: Uint8Array, contentType: string): Promise<void> {
  const c = required();
  const res = await c.client.fetch(objectUrl(c, key), {
    method: "PUT",
    headers: { "Content-Type": contentType, "Content-Length": String(body.byteLength) },
    body: new Uint8Array(body),
  });
  if (!res.ok) throw new Error(`PUT ${key} failed with ${res.status}`);
}

/** Object bytes, or null when it does not exist. */
export async function getObject(key: string): Promise<ArrayBuffer | null> {
  const c = required();
  const res = await c.client.fetch(objectUrl(c, key));
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GET ${key} failed with ${res.status}`);
  return res.arrayBuffer();
}
