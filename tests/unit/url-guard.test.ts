import { describe, expect, it } from "vitest";
import { checkPublicUrl, checkUrlSyntax, isBlockedAddress } from "@/server/lib/url-guard";
// Shared with the worker's safe_fetch tests, so the two guards cannot drift apart.
import vectors from "../../worker/tests/fixtures/url-vectors.json";

describe("isBlockedAddress", () => {
  it.each([
    "127.0.0.1",
    "127.1.2.3",
    "0.0.0.0",
    "10.0.0.5",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254", // cloud metadata
    "100.64.0.1", // CGNAT
    "::1",
    "::",
    "fe80::1",
    "fc00::1",
    "fd12:3456::1",
    "::ffff:127.0.0.1", // IPv4-mapped loopback
    "::ffff:169.254.169.254",
    "64:ff9b::a9fe:a9fe", // NAT64 of 169.254.169.254
    "2002:7f00:0001::1", // 6to4 of 127.0.0.1
    "224.0.0.1", // multicast
    "255.255.255.255",
  ])("blocks %s", (address) => {
    expect(isBlockedAddress(address)).toBe(true);
  });

  it.each(["8.8.8.8", "1.1.1.1", "203.94.64.1", "2606:4700:4700::1111"])("allows public %s", (address) => {
    expect(isBlockedAddress(address)).toBe(false);
  });

  it("treats unparseable input as blocked", () => {
    expect(isBlockedAddress("not-an-ip")).toBe(true);
  });
});

describe("checkUrlSyntax", () => {
  it("accepts ordinary https URLs", () => {
    const result = checkUrlSyntax("https://huggingface.co/datasets/example/data");
    expect(result.ok).toBe(true);
  });

  it.each([
    ["file:///etc/passwd", "unsupported_scheme"],
    ["ftp://example.com/data.csv", "unsupported_scheme"],
    ["javascript:alert(1)", "unsupported_scheme"],
    ["gopher://example.com", "unsupported_scheme"],
    ["https://user:pass@example.com/", "credentials_not_allowed"],
    ["https://example.com:8443/", "port_not_allowed"],
    ["http://127.0.0.1/", "private_address"],
    ["http://10.1.2.3/admin", "private_address"],
    ["http://169.254.169.254/latest/meta-data/", "private_address"],
    ["http://[::1]/", "private_address"],
    ["http://[::ffff:127.0.0.1]/", "private_address"],
    ["http://localhost/", "hostname_not_allowed"],
    ["http://foo.localhost/", "hostname_not_allowed"],
    ["http://printer.local/", "hostname_not_allowed"],
    ["http://intranet/", "hostname_not_allowed"],
    ["not a url", "invalid_url"],
  ] as const)("rejects %s (%s)", (input, reason) => {
    const result = checkUrlSyntax(input);
    expect(result).toEqual({ ok: false, reason });
  });

  it("normalises decimal-encoded IPv4 hosts before checking", () => {
    // WHATWG URL parsing turns 2130706433 into 127.0.0.1.
    expect(checkUrlSyntax("http://2130706433/")).toEqual({ ok: false, reason: "private_address" });
  });
});

describe("checkPublicUrl", () => {
  it("rejects a public-looking hostname that resolves to a private address", async () => {
    const result = await checkPublicUrl("https://data.example.com/file.csv", async () => ["10.0.0.7"]);
    expect(result).toEqual({ ok: false, reason: "private_address" });
  });

  it("rejects when any one of several records is private", async () => {
    const result = await checkPublicUrl("https://data.example.com/", async () => ["93.184.216.34", "127.0.0.1"]);
    expect(result).toEqual({ ok: false, reason: "private_address" });
  });

  it("accepts a hostname resolving only to public addresses", async () => {
    const result = await checkPublicUrl("https://data.example.com/", async () => ["93.184.216.34"]);
    expect(result.ok).toBe(true);
  });

  it("reports DNS failures", async () => {
    const failing = async () => {
      throw new Error("ENOTFOUND");
    };
    expect(await checkPublicUrl("https://nope.example.com/", failing)).toEqual({ ok: false, reason: "dns_resolution_failed" });
    expect(await checkPublicUrl("https://nope.example.com/", async () => [])).toEqual({ ok: false, reason: "dns_resolution_failed" });
  });
});

describe("shared URL vectors (worker/tests/fixtures/url-vectors.json)", () => {
  it.each(vectors.blockedAddresses)("blocks %s", (address) => {
    expect(isBlockedAddress(address)).toBe(true);
  });
  it.each(vectors.allowedAddresses)("allows %s", (address) => {
    expect(isBlockedAddress(address)).toBe(false);
  });
  it.each(vectors.rejectedUrls as [string, string][])("rejects %s (%s)", (input, reason) => {
    expect(checkUrlSyntax(input)).toEqual({ ok: false, reason });
  });
  it.each(vectors.acceptedUrls)("accepts %s", (input) => {
    expect(checkUrlSyntax(input).ok).toBe(true);
  });
});
