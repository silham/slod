import { describe, expect, it } from "vitest";
import { parseDataDictionary, parseSamplePreview } from "@/server/modules/catalogue/json-fields";

describe("parseDataDictionary", () => {
  it("accepts well-formed fields", () => {
    expect(parseDataDictionary([{ name: "date", type: "date", description: "Week ending" }])).toHaveLength(1);
  });

  it("degrades malformed values to empty", () => {
    expect(parseDataDictionary(null)).toEqual([]);
    expect(parseDataDictionary({ name: "x" })).toEqual([]);
    expect(parseDataDictionary([{ type: "string" }])).toEqual([]);
  });
});

describe("parseSamplePreview", () => {
  it("accepts rectangular previews", () => {
    expect(parseSamplePreview({ columns: ["a", "b"], rows: [[1, "x"]] })).not.toBeNull();
  });

  it("rejects ragged rows, empty previews and nested values", () => {
    expect(parseSamplePreview({ columns: ["a", "b"], rows: [[1]] })).toBeNull();
    expect(parseSamplePreview({ columns: ["a"], rows: [] })).toBeNull();
    expect(parseSamplePreview({ columns: ["a"], rows: [[{ evil: true }]] })).toBeNull();
  });
});
