import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import messages from "../../messages/en.json";

/**
 * The worker stores check keys and message codes; the web app translates them
 * from the `Quality` namespace. Every literal code the worker can write must
 * have a message, or it would reach readers as the "see the details" fallback.
 */

const WORKER = join(__dirname, "../../worker/slod_worker");
const sources = ["validate/checks.py", "jobs/dataset_validate.py"].map((f) => readFileSync(join(WORKER, f), "utf8"));

function workerCodes() {
  const keys = new Set<string>();
  const codes = new Set<string>();
  for (const src of sources) {
    for (const m of src.matchAll(/CheckResult\(\s*"(\w+)",\s*[\w.]+,\s*[\w.]+,\s*(?:"(\w+)")?/g)) {
      keys.add(m[1]!);
      if (m[2]) codes.add(m[2]);
    }
    // Conditional codes, `"a" if cond else "b"`, on lines that build a result (or continue one) or set its message.
    for (const line of src.split("\n").filter((l) => /CheckResult\(|message = |^\s+"\w+"(?: if |, )/.test(l))) {
      for (const m of line.matchAll(/"(\w+)" if .+? else "(\w+)"/g)) {
        codes.add(m[1]!);
        codes.add(m[2]!);
      }
    }
    for (const m of src.matchAll(/skipped_file\(\s*"(\w+)"/g)) codes.add(m[1]!);
  }
  return { keys, codes };
}

describe("quality codes", () => {
  const { keys, codes } = workerCodes();

  it("finds the worker's checks (guards the parser itself)", () => {
    expect(keys.size).toBeGreaterThanOrEqual(12);
    expect(codes.size).toBeGreaterThanOrEqual(40);
    expect([...codes]).toEqual(expect.arrayContaining(["schema_well_formed", "too_few_values", "signature_ok", "file_limit"]));
  });

  it("every check key has a label", () => {
    const missing = [...keys].filter((k) => !(k in messages.Quality.checks));
    expect(missing).toEqual([]);
  });

  it("every message code has a message", () => {
    const missing = [...codes].filter((c) => !(c in messages.Quality.messages));
    expect(missing).toEqual([]);
  });
});
