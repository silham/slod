import { BlockList, isIP } from "node:net";
import { lookup } from "node:dns/promises";

/**
 * URL validation and SSRF pre-check for contributor-supplied URLs (spec §17).
 *
 * This is the web app's first line of defence: it rejects URLs that are
 * malformed, use a disallowed scheme/port, embed credentials, or point at
 * private, loopback, link-local, metadata or otherwise non-public addresses.
 *
 * It is NOT sufficient on its own — DNS can change between check and use.
 * All outbound fetching happens in the Python worker, whose `safe_fetch`
 * resolves, pins and re-checks every address (including each redirect).
 */

export type UrlCheckFailure =
  | "invalid_url"
  | "unsupported_scheme"
  | "credentials_not_allowed"
  | "port_not_allowed"
  | "hostname_not_allowed"
  | "private_address"
  | "dns_resolution_failed";

export type UrlCheckResult = { ok: true; url: URL } | { ok: false; reason: UrlCheckFailure };

const ALLOWED_PROTOCOLS = new Set(["https:", "http:"]);
const ALLOWED_PORTS = new Set(["", "80", "443"]);
const MAX_URL_LENGTH = 2048;

const blockedV4 = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8], // "this" network
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // carrier-grade NAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local, incl. cloud metadata 169.254.169.254
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.0.2.0", 24], // TEST-NET-1
  ["192.88.99.0", 24], // 6to4 relay anycast
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // TEST-NET-2
  ["203.0.113.0", 24], // TEST-NET-3
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved, incl. broadcast
] as const) {
  blockedV4.addSubnet(net, prefix, "ipv4");
}

const blockedV6 = new BlockList();
for (const [net, prefix] of [
  ["::", 128], // unspecified
  ["::1", 128], // loopback
  ["100::", 64], // discard-only
  ["2001:db8::", 32], // documentation
  ["fc00::", 7], // unique local
  ["fe80::", 10], // link-local
  ["fec0::", 10], // deprecated site-local
  ["ff00::", 8], // multicast
] as const) {
  blockedV6.addSubnet(net, prefix, "ipv6");
}

/** Extract an embedded IPv4 address from IPv4-mapped, NAT64 or 6to4 IPv6 forms. */
function embeddedIPv4(address: string): string | null {
  const lower = address.toLowerCase();
  // ::ffff:a.b.c.d (mapped) and 64:ff9b::a.b.c.d (NAT64), dotted form
  const dotted = lower.match(/^(?:::ffff:|64:ff9b::)(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted) return dotted[1];
  // ::ffff:xxxx:yyyy and 64:ff9b::xxxx:yyyy, hex form
  const hex = lower.match(/^(?:::ffff:|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hex) return hexPairToIPv4(hex[1], hex[2]);
  // 2002:xxxx:yyyy::/16 (6to4)
  const sixToFour = lower.match(/^2002:([0-9a-f]{1,4}):([0-9a-f]{1,4}):/);
  if (sixToFour) return hexPairToIPv4(sixToFour[1], sixToFour[2]);
  return null;
}

function hexPairToIPv4(hi: string, lo: string): string {
  const a = parseInt(hi, 16);
  const b = parseInt(lo, 16);
  return [a >> 8, a & 0xff, b >> 8, b & 0xff].join(".");
}

/** True when an IP literal is not a public unicast address. */
export function isBlockedAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return blockedV4.check(address, "ipv4");
  if (family === 6) {
    const v4 = embeddedIPv4(address);
    if (v4) return blockedV4.check(v4, "ipv4");
    return blockedV6.check(address, "ipv6");
  }
  // Not an IP literal: callers must resolve it first.
  return true;
}

function isBlockedHostname(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/\.$/, "");
  if (h === "localhost" || h.endsWith(".localhost")) return true;
  if (h.endsWith(".local") || h.endsWith(".internal") || h.endsWith(".home.arpa")) return true;
  if (h === "metadata" || h === "metadata.google.internal") return true;
  // Single-label hostnames resolve via local search domains.
  if (!h.includes(".") && isIP(h) === 0) return true;
  return false;
}

function stripBrackets(hostname: string): string {
  return hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;
}

/**
 * Validate a URL's syntax and target without network access.
 * Hostnames are accepted here and must be resolved with `checkPublicUrl`.
 */
export function checkUrlSyntax(input: string): UrlCheckResult {
  if (typeof input !== "string" || input.length === 0 || input.length > MAX_URL_LENGTH) {
    return { ok: false, reason: "invalid_url" };
  }
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return { ok: false, reason: "invalid_url" };
  }
  if (!ALLOWED_PROTOCOLS.has(url.protocol)) return { ok: false, reason: "unsupported_scheme" };
  if (url.username || url.password) return { ok: false, reason: "credentials_not_allowed" };
  if (!ALLOWED_PORTS.has(url.port)) return { ok: false, reason: "port_not_allowed" };

  const host = stripBrackets(url.hostname);
  if (!host) return { ok: false, reason: "invalid_url" };
  if (isIP(host) !== 0) {
    // The WHATWG parser has already normalised decimal/octal/hex IPv4 forms.
    return isBlockedAddress(host) ? { ok: false, reason: "private_address" } : { ok: true, url };
  }
  if (isBlockedHostname(host)) return { ok: false, reason: "hostname_not_allowed" };
  return { ok: true, url };
}

type Resolver = (hostname: string) => Promise<string[]>;

const defaultResolver: Resolver = async (hostname) => (await lookup(hostname, { all: true, verbatim: true })).map((r) => r.address);

/**
 * Full pre-check: syntax plus DNS resolution. Rejects if ANY resolved address
 * is non-public (a host must not be able to smuggle an internal address in a
 * multi-record answer).
 */
export async function checkPublicUrl(input: string, resolver: Resolver = defaultResolver): Promise<UrlCheckResult> {
  const syntax = checkUrlSyntax(input);
  if (!syntax.ok) return syntax;
  const host = stripBrackets(syntax.url.hostname);
  if (isIP(host) !== 0) return syntax;

  let addresses: string[];
  try {
    addresses = await resolver(host);
  } catch {
    return { ok: false, reason: "dns_resolution_failed" };
  }
  if (addresses.length === 0) return { ok: false, reason: "dns_resolution_failed" };
  if (addresses.some(isBlockedAddress)) return { ok: false, reason: "private_address" };
  return syntax;
}
