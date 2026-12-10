import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ENDPOINTS, openApiDocument } from "@/server/api/openapi";
import { datasetQueryShape } from "@/server/api/params";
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

type Op = { operationId: string; parameters?: { name: string; in: string; required: boolean }[] };
const doc = openApiDocument();
const ops = Object.entries(doc.paths).map(([p, item]) => ({ path: p, op: (item as { get: Op }).get }));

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
    for (const { path: p, op } of ops) {
      const declared = (op.parameters ?? []).filter((x) => x.in === "path").map((x) => x.name);
      const inPath = [...p.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]);
      expect(declared, p).toEqual(inPath);
    }
    const idList = ops.map((o) => o.op.operationId);
    expect(new Set(idList).size).toBe(idList.length);
  });

  it("resolves every schema reference", () => {
    const refs = [...JSON.stringify(doc).matchAll(/"\$ref":"#\/components\/schemas\/([^"]+)"/g)].map((m) => m[1]!);
    for (const ref of new Set(refs)) expect(doc.components.schemas, ref).toHaveProperty(ref);
  });
});
