import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { BODY_LIMITS, readJson } from "@/server/api/body";
import { apiFieldName, toApiError } from "@/server/api/service-errors";
import { ApiError, notAllowed } from "@/server/api/envelope";

describe("toApiError", () => {
  it.each([
    ["notFound", 404, "not_found"],
    ["forbidden", 403, "forbidden"],
    ["notEditable", 409, "conflict"],
    ["notDeletable", 409, "conflict"],
    ["wrongType", 409, "conflict"],
    ["rateLimited", 429, "rate_limited"],
    ["storageUnavailable", 503, "unavailable"],
  ])("maps %s to %i %s", (code, status, apiCode) => {
    const error = toApiError({ _form: code });
    expect(error.status).toBe(status);
    expect(error.code).toBe(apiCode);
    expect(error.details).toBeUndefined();
  });

  it("maps by code whatever field it arrives under", () => {
    expect(toApiError({ repositoryUrl: "rateLimited" }).status).toBe(429);
    // The resource calls it `repository`; a route whose body spells it differently says so.
    expect(toApiError({ repositoryUrl: "repositoryRequired" }).details).toEqual([expect.objectContaining({ field: "repository" })]);
    expect(toApiError({ repositoryUrl: "private_address" }, { repositoryUrl: "url" }).details).toEqual([
      expect.objectContaining({ field: "url" }),
    ]);
  });

  it("lets a not-found win over validation errors", () => {
    expect(toApiError({ title: "required", _form: "notFound" }).status).toBe(404);
  });

  it("reports other codes as 422 with API field names and messages", () => {
    const error = toApiError({
      categoryId: "required",
      "sources.2.sourceId": "invalid",
      existingSourceId: "required",
      _form: "private_address",
    });
    expect(error.status).toBe(422);
    expect(error.code).toBe("validation_failed");
    const details = error.details as { field: string | null; code: string; message: string }[];
    expect(details.map((d) => d.field)).toEqual(["category", "sources.2.source", "existingSource", null]);
    expect(details.every((d) => d.message.length > 0)).toBe(true);
    expect(details.find((d) => d.field === null)?.code).toBe("private_address");
  });

  it("renames fields only where the API speaks slugs", () => {
    expect(apiFieldName("subcategoryId")).toBe("subcategory");
    expect(apiFieldName("title")).toBe("title");
    expect(apiFieldName("sources.0.name")).toBe("sources.0.name");
  });
});

describe("readJson", () => {
  const schema = z.strictObject({ name: z.string("required") });
  const post = (body: BodyInit | null, headers: Record<string, string> = { "content-type": "application/json" }) =>
    new NextRequest("http://localhost/api/v1/x", { method: "POST", headers, body });
  const fails = async (promise: Promise<unknown>) => {
    try {
      await promise;
    } catch (e) {
      return e as ApiError;
    }
    throw new Error("expected a failure");
  };

  it("parses a valid body", async () => {
    await expect(readJson(post('{"name":"a"}'), schema, { maxBytes: 1000 })).resolves.toEqual({ name: "a" });
  });

  it("accepts +json content types", async () => {
    const request = post('{"name":"a"}', { "content-type": "application/merge-patch+json; charset=utf-8" });
    await expect(readJson(request, schema, { maxBytes: 1000 })).resolves.toEqual({ name: "a" });
  });

  it("rejects another content type with 415", async () => {
    const error = await fails(readJson(post("name=a", { "content-type": "text/plain" }), schema, { maxBytes: 1000 }));
    expect(error.status).toBe(415);
    expect(error.code).toBe("invalid_body");
  });

  it("rejects a body that declares more than the limit with 413", async () => {
    const error = await fails(readJson(post('{"name":"aaaaaaaaaa"}'), schema, { maxBytes: 5 }));
    expect(error.status).toBe(413);
  });

  it("rejects a streamed body over the limit, whatever it declares", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const chunk = new TextEncoder().encode("a".repeat(600));
        for (let i = 0; i < 3; i++) controller.enqueue(chunk);
        controller.close();
      },
    });
    const request = new NextRequest("http://localhost/api/v1/x", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: stream,
      duplex: "half",
    } as ConstructorParameters<typeof NextRequest>[1]);
    const error = await fails(readJson(request, schema, { maxBytes: 1000 }));
    expect(error.status).toBe(413);
  });

  it("rejects invalid JSON with 400", async () => {
    const error = await fails(readJson(post("{nope"), schema, { maxBytes: 1000 }));
    expect(error.status).toBe(400);
    expect(error.code).toBe("invalid_body");
  });

  it("reports unknown keys as 422 unknownField, one per key", async () => {
    const error = await fails(readJson(post('{"name":"a","titel":"x","other":1}'), schema, { maxBytes: 1000 }));
    expect(error.status).toBe(422);
    expect(error.details).toEqual([
      { field: "titel", code: "unknownField", message: expect.any(String) },
      { field: "other", code: "unknownField", message: expect.any(String) },
    ]);
  });

  it("uses a short code from the schema, or 'invalid' for zod's own wording", async () => {
    const missing = await fails(readJson(post("{}"), schema, { maxBytes: 1000 }));
    expect((missing.details as { code: string }[])[0]!.code).toBe("required");
    const wrong = await fails(readJson(post('{"name":5}'), z.strictObject({ name: z.string() }), { maxBytes: 1000 }));
    expect((wrong.details as { code: string }[])[0]!.code).toBe("invalid");
  });

  it("has a metadata limit large enough for a full data dictionary", () => {
    expect(BODY_LIMITS.metadata).toBeGreaterThan(2_500_000);
  });
});

describe("notAllowed", () => {
  it("answers every other method with a JSON 405 and an Allow header", async () => {
    const handlers = notAllowed(["GET", "POST"]);
    expect(Object.keys(handlers).sort()).toEqual(["DELETE", "PATCH", "PUT"]);
    const res = await handlers.PUT();
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET, POST, OPTIONS");
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
    expect((await res.json()).error.code).toBe("method_not_allowed");
  });
});
