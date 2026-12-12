import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ENDPOINTS, openApiDocument } from "@/server/api/openapi";
import { datasetQueryShape } from "@/server/api/params";
import { ERROR_CODES } from "@/server/api/envelope";
import { pagination } from "@/server/api/http";

// The spec imports the API helpers, which reach the database client; nothing here queries it.
vi.mock("@/server/db", () => ({ db: {} }));

/** The OpenAPI document must describe exactly the routes that exist, with the parameters they accept. */

const API_DIR = path.resolve(import.meta.dirname, "../../src/app/api/v1");

function routePaths(dir: string, prefix = ""): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return routePaths(full, `${prefix}/${name}`);
    return name === "route.ts" ? [prefix] : [];
  });
}

type Op = {
  operationId: string;
  parameters?: { name: string; in: string; required: boolean }[];
  security?: unknown[];
  tags?: string[];
  requestBody?: unknown;
  responses: Record<string, unknown>;
};
const METHODS = ["get", "post", "put", "patch", "delete"] as const;
const doc = openApiDocument();
/** Every operation in the document: one per method of each path. */
const all = Object.entries(doc.paths).flatMap(([p, item]) =>
  METHODS.filter((m) => m in item).map((method) => ({ path: p, method, op: (item as Record<string, Op>)[method]! })),
);
const ops = all.filter((o) => o.method === "get");
const submissionOps = all.filter((o) => o.path.startsWith("/submissions"));

describe("OpenAPI document", () => {
  it("has one path per endpoint route file", () => {
    const fromFiles = routePaths(API_DIR)
      // The index, the spec itself and the JSON 404 catch-all are not endpoints.
      .filter((p) => p !== "" && p !== "/openapi.json" && !p.includes("[..."))
      .map((p) => p.replace(/\[([^\]]+)\]/g, "{$1}"))
      .sort();
    expect([...ENDPOINTS].sort()).toEqual(fromFiles);
    expect(Object.keys(doc.paths).sort()).toEqual(fromFiles);
  });

  it("documents exactly the dataset query parameters the API accepts", () => {
    for (const p of ["/datasets", "/search"]) {
      const names = ops
        .find((o) => o.path === p)!
        .op.parameters!.map((x) => x.name)
        .sort();
      expect(names, p).toEqual(Object.keys(datasetQueryShape).sort());
    }
    expect(ops.find((o) => o.path === "/search")!.op.parameters!.find((x) => x.name === "q")!.required).toBe(true);
    for (const p of ["/sources", "/contributors"]) {
      const names = ops
        .find((o) => o.path === p)!
        .op.parameters!.map((x) => x.name)
        .sort();
      expect(names, p).toEqual(Object.keys(pagination).sort());
    }
  });

  it("declares path parameters and unique operation ids", () => {
    for (const { path: p, method, op } of all) {
      const declared = (op.parameters ?? []).filter((x) => x.in === "path").map((x) => x.name);
      const inPath = [...p.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]);
      expect(declared, `${method} ${p}`).toEqual(inPath);
    }
    const idList = all.map((o) => o.op.operationId);
    expect(new Set(idList).size).toBe(idList.length);
  });

  it("documents exactly the methods each route file implements", () => {
    // `export const X = apiRoute(` or `= authedRoute(`; the JSON 405 stubs (`readOnly`, `notAllowed`) are not endpoints.
    const implemented = /^export const (GET|POST|PUT|PATCH|DELETE) = (?:apiRoute|authedRoute)\b/gm;
    for (const endpoint of ENDPOINTS) {
      const file = path.join(
        API_DIR,
        ...endpoint
          .replace(/\{([^}]+)\}/g, "[$1]")
          .split("/")
          .filter(Boolean),
        "route.ts",
      );
      const fromFile = [...readFileSync(file, "utf8").matchAll(implemented)].map((m) => m[1]!.toLowerCase()).sort();
      const documented = METHODS.filter((m) => m in (doc.paths[endpoint] as object)).sort();
      expect(documented, endpoint).toEqual(fromFile);
    }
  });

  it("tags every operation, and secures exactly the submission endpoints", () => {
    for (const { path: p, method, op } of all) {
      const label = `${method} ${p}`;
      expect(op.tags, label).toEqual([p.startsWith("/submissions") ? "Submissions" : "Catalogue"]);
    }
    for (const { path: p, method, op } of all.filter((o) => !o.path.startsWith("/submissions"))) {
      expect(op.security, `${method} ${p}`).toBeUndefined();
    }
    expect(submissionOps.length).toBeGreaterThan(0);
    for (const { path: p, method, op } of submissionOps) {
      const label = `${method} ${p}`;
      expect(op.security, label).toEqual([{ personalAccessToken: [] }]);
      expect(op.responses, label).toHaveProperty("401");
      expect(op.responses, label).toHaveProperty("429");
    }
    expect(doc.components.securitySchemes.personalAccessToken).toMatchObject({ type: "http", scheme: "bearer" });
  });

  it("gives every write operation with a body a request schema, and no read one", () => {
    for (const { path: p, method, op } of all) {
      const label = `${method} ${p}`;
      const hasBody = ["post", "put", "patch"].includes(method) && !p.endsWith("/submit") && !p.endsWith("/complete");
      expect(Boolean(op.requestBody), label).toBe(hasBody);
    }
  });

  it("resolves every schema reference, with none left pointing outside the components", () => {
    const text = JSON.stringify(doc);
    const refs = [...text.matchAll(/"\$ref":"#\/components\/schemas\/([^"]+)"/g)].map((m) => m[1]!);
    expect(refs.length).toBeGreaterThan(0);
    for (const ref of new Set(refs)) expect(doc.components.schemas, ref).toHaveProperty(ref);
    // Request schemas come from zod: none may carry its own $defs or $schema into the document.
    expect(text).not.toContain("#/$defs");
    expect(text).not.toContain('"$schema"');
  });

  it("describes the submission request bodies from the schemas the server validates with", () => {
    const schemas = doc.components.schemas as Record<string, { properties?: Record<string, unknown>; additionalProperties?: unknown }>;
    // Strict: an unknown key is refused, and the document says so.
    expect(schemas.DatasetMetadata!.additionalProperties).toBe(false);
    expect(schemas.DatasetMetadata!.properties).toHaveProperty("category");
    expect(schemas.DatasetMetadata!.properties).not.toHaveProperty("categoryId");
    expect(schemas.SuggestionMetadata!.properties).toHaveProperty("existingSource");
    expect(schemas.SubmissionCreate!.properties).toHaveProperty("dataset");
    expect(schemas.SubmissionPatch!.properties).toHaveProperty("metadata");
  });

  it("lists every error code the API can return", () => {
    const schemas = doc.components.schemas as unknown as { Error: { properties: { error: { properties: { code: { enum: string[] } } } } } };
    expect(schemas.Error.properties.error.properties.code.enum).toEqual([...ERROR_CODES]);
  });
});
