import "server-only";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { ApiError } from "./envelope";

/** Request body size limits. The data dictionary dominates the metadata: 500 rows of long text. */
export const BODY_LIMITS = { metadata: 4 * 1024 * 1024, small: 16 * 1024 };

const JSON_TYPE = /^application\/(?:[\w.+-]+\+)?json\s*(?:;|$)/i;

async function readLimited(request: NextRequest, maxBytes: number): Promise<string> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw tooLarge(maxBytes);
  const stream = request.body;
  if (!stream) return "";
  // A chunked body has no length to check up front: count as it arrives and stop at the limit.
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw tooLarge(maxBytes);
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

const tooLarge = (maxBytes: number) =>
  new ApiError(413, "invalid_body", `The request body is larger than ${Math.round(maxBytes / 1024)} KiB.`);

/** One entry per problem, in the API's shape: `field` is a dotted path, or null for the body as a whole. */
export function issueDetails(error: z.ZodError): { field: string | null; code: string; message: string }[] {
  const out: { field: string | null; code: string; message: string }[] = [];
  for (const issue of error.issues) {
    if (issue.code === "unrecognized_keys") {
      for (const key of issue.keys) {
        out.push({ field: [...issue.path, key].join("."), code: "unknownField", message: "This field is not recognised." });
      }
      continue;
    }
    // Our schemas use short codes ("required", "tooLong") as messages; zod's own wording means "invalid".
    const field = issue.path.join(".") || null;
    const code = /^[a-zA-Z_]+$/.test(issue.message) ? issue.message : "invalid";
    out.push({ field, code, message: code === "invalid" ? issue.message : codeMessage(code) });
  }
  return out;
}

function codeMessage(code: string): string {
  return code === "required" ? "This field is required." : `This value is not valid (${code}).`;
}

/**
 * Read and validate a JSON request body: 415 for another content type, 413 when
 * it is too large, 400 when it is not JSON, 422 when it does not match the schema.
 */
export async function readJson<S extends z.ZodType>(request: NextRequest, schema: S, options: { maxBytes: number }): Promise<z.infer<S>> {
  const type = request.headers.get("content-type") ?? "";
  if (!JSON_TYPE.test(type)) {
    throw new ApiError(415, "invalid_body", "Send the body as JSON with the header Content-Type: application/json.");
  }
  const text = await readLimited(request, options.maxBytes);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ApiError(400, "invalid_body", "The request body is not valid JSON.");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new ApiError(422, "validation_failed", "Some fields are not valid.", issueDetails(parsed.error));
  return parsed.data;
}
