"""The only way the worker reaches the network.

Every request:
  * allows http(s) on ports 80/443 only, no credentials, no internal hostnames;
  * resolves DNS itself and rejects the request if ANY address is non-public;
  * connects to the vetted IP (pinned), while TLS still verifies the certificate
    against the original hostname (SNI + hostname check), so a DNS change
    between check and connect cannot redirect the connection;
  * follows redirects manually, re-running every check on each hop;
  * caps redirects, total time, and the *decoded* body size (gzip/deflate are
    decompressed here with a hard output limit, not trusted to Content-Length).

Expected failures raise FetchError (an OutcomeError) with a stable code the web
app translates. The resolver and connection opener are injectable for tests.
"""

from __future__ import annotations

import ipaddress
import re
import socket
import time
import zlib
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from pathlib import Path
from typing import BinaryIO, Protocol
from urllib.parse import urljoin, urlsplit

import urllib3
from urllib3.exceptions import (
    ConnectTimeoutError,
    NewConnectionError,
    ProtocolError,
    ReadTimeoutError,
    SSLError,
)

from .. import VERSION
from ..errors import OutcomeError

USER_AGENT = f"SLOD-Worker/{VERSION} (metadata retrieval for a public data catalogue)"
ALLOWED_SCHEMES = {"http", "https"}
ALLOWED_PORTS = {None, 80, 443}
MAX_URL_LENGTH = 2048
REDIRECT_STATUSES = {301, 302, 303, 307, 308}


class FetchError(OutcomeError):
    pass


@dataclass(frozen=True)
class Limits:
    max_bytes: int = 5 * 1024 * 1024
    max_redirects: int = 5
    connect_timeout: float = 5.0
    read_timeout: float = 15.0
    total_timeout: float = 30.0


@dataclass
class Response:
    url: str
    status: int
    headers: dict[str, str]
    body: bytes
    redirects: list[str] = field(default_factory=list)

    def header(self, name: str) -> str | None:
        return self.headers.get(name.lower())


class RawResponse(Protocol):
    status: int
    headers: dict[str, str]

    def stream(self, amt: int) -> Iterator[bytes]: ...

    def release(self) -> None: ...


# (scheme, ip, port, hostname, method, target, headers, limits) -> RawResponse
Opener = Callable[[str, str, int, str, str, str, dict[str, str], Limits], RawResponse]
Resolver = Callable[[str, int], list[str]]


# ── Address and hostname policy (mirrors src/server/lib/url-guard.ts) ─────────

_EXTRA_BLOCKED = [
    ipaddress.ip_network(n)
    for n in (
        "0.0.0.0/8",
        "100.64.0.0/10",
        "192.0.0.0/24",
        "192.0.2.0/24",
        "192.88.99.0/24",
        "198.18.0.0/15",
        "198.51.100.0/24",
        "203.0.113.0/24",
        "224.0.0.0/4",
        "240.0.0.0/4",
        "100::/64",
        "2001:db8::/32",
        "fec0::/10",
        "ff00::/8",
    )
]
_NAT64 = ipaddress.ip_network("64:ff9b::/96")


def _embedded_ipv4(ip: ipaddress.IPv6Address) -> ipaddress.IPv4Address | None:
    if ip.ipv4_mapped is not None:
        return ip.ipv4_mapped
    if ip.sixtofour is not None:
        return ip.sixtofour
    if ip in _NAT64:
        return ipaddress.IPv4Address(int(ip) & 0xFFFFFFFF)
    if ip.teredo is not None:
        return ip.teredo[1]
    return None


def is_blocked_address(address: str) -> bool:
    """True unless `address` is a public unicast IP literal."""
    try:
        ip = ipaddress.ip_address(address)
    except ValueError:
        return True
    if isinstance(ip, ipaddress.IPv6Address):
        embedded = _embedded_ipv4(ip)
        if embedded is not None:
            return is_blocked_address(str(embedded))
    if any(ip in net for net in _EXTRA_BLOCKED if net.version == ip.version):
        return True
    return not ip.is_global or ip.is_multicast


def _is_blocked_hostname(host: str) -> bool:
    h = host.lower().rstrip(".")
    if h == "localhost" or h.endswith(".localhost"):
        return True
    if h.endswith((".local", ".internal", ".home.arpa")):
        return True
    if h in {"metadata", "metadata.google.internal"}:
        return True
    return "." not in h


_LEGACY_IPV4 = re.compile(r"^(0x[0-9a-f]+|[0-9]+)(\.(0x[0-9a-f]+|[0-9]+)){0,3}$", re.IGNORECASE)


def _ip_literal(host: str) -> str | None:
    """Normalise IP literals, including legacy decimal/octal/hex IPv4 forms (as browsers and inet_aton do)."""
    try:
        return str(ipaddress.ip_address(host))
    except ValueError:
        pass
    if _LEGACY_IPV4.match(host):
        try:
            return socket.inet_ntoa(socket.inet_aton(host))
        except OSError:
            return None
    return None


@dataclass(frozen=True)
class Target:
    scheme: str
    hostname: str  # as written (lower-case), for SNI / Host
    ip_literal: str | None
    port: int
    target: str  # path + query


def check_url(url: str) -> Target:
    """Syntax and policy checks that need no network. Raises FetchError."""
    if not isinstance(url, str) or not url or len(url) > MAX_URL_LENGTH or any(c.isspace() for c in url.strip()):
        raise FetchError("invalid_url")
    try:
        parts = urlsplit(url.strip())
        port = parts.port
    except ValueError as err:
        raise FetchError("invalid_url") from err
    scheme = parts.scheme.lower()
    if scheme not in ALLOWED_SCHEMES:
        raise FetchError("unsupported_scheme")
    if parts.username is not None or parts.password is not None:
        raise FetchError("credentials_not_allowed")
    if port not in ALLOWED_PORTS:
        raise FetchError("port_not_allowed")
    host = (parts.hostname or "").lower()
    if not host:
        raise FetchError("invalid_url")
    literal = _ip_literal(host)
    if literal is not None:
        if is_blocked_address(literal):
            raise FetchError("private_address")
    elif _is_blocked_hostname(host):
        raise FetchError("hostname_not_allowed")
    target = (parts.path or "/") + (f"?{parts.query}" if parts.query else "")
    return Target(scheme, host, literal, port or (443 if scheme == "https" else 80), target)


# ── Default network plumbing ──────────────────────────────────────────────────


def system_resolver(host: str, port: int) -> list[str]:
    infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    return list(dict.fromkeys(info[4][0] for info in infos))


class _Urllib3Response:
    def __init__(self, resp: urllib3.BaseHTTPResponse) -> None:
        self._resp = resp
        self.status = resp.status
        self.headers = {k.lower(): v for k, v in resp.headers.items()}

    def stream(self, amt: int) -> Iterator[bytes]:
        # decode_content=False: decompression happens in _read_body under our own limit.
        yield from self._resp.stream(amt, decode_content=False)

    def release(self) -> None:
        self._resp.release_conn()


def urllib3_opener(
    scheme: str, ip: str, port: int, hostname: str, method: str, target: str, headers: dict[str, str], limits: Limits
) -> RawResponse:
    timeout = urllib3.Timeout(connect=limits.connect_timeout, read=limits.read_timeout)
    if scheme == "https":
        # Connect to the pinned IP; SNI and certificate hostname checks use the original hostname.
        pool: urllib3.HTTPConnectionPool = urllib3.HTTPSConnectionPool(
            ip, port, timeout=timeout, retries=False, cert_reqs="CERT_REQUIRED",
            server_hostname=hostname, assert_hostname=hostname,
        )  # fmt: skip
    else:
        pool = urllib3.HTTPConnectionPool(ip, port, timeout=timeout, retries=False)
    resp = pool.urlopen(
        method, target, headers=headers, redirect=False, retries=False, preload_content=False, decode_content=False
    )
    return _Urllib3Response(resp)


# ── Fetch ─────────────────────────────────────────────────────────────────────


@dataclass
class SafeFetcher:
    resolver: Resolver = system_resolver
    opener: Opener = urllib3_opener
    limits: Limits = field(default_factory=Limits)

    def get(self, url: str, *, accept: str = "*/*", limits: Limits | None = None) -> Response:
        return self.request("GET", url, accept=accept, limits=limits)

    def download(self, url: str, dest: Path, *, limits: Limits) -> Response:
        """GET ``url`` into the file ``dest`` (never into memory), with the same checks as ``get``."""
        with dest.open("wb") as sink:
            return self.request("GET", url, limits=limits, sink=sink)

    def request(
        self,
        method: str,
        url: str,
        *,
        accept: str = "*/*",
        limits: Limits | None = None,
        sink: BinaryIO | None = None,
    ) -> Response:
        lim = limits or self.limits
        deadline = time.monotonic() + lim.total_timeout
        redirects: list[str] = []
        current = url
        while True:
            target = check_url(current)
            ip = self._pick_address(target)
            # Ports are restricted to 80/443, so Host never needs one; IPv6 literals need brackets.
            host_header = f"[{target.hostname}]" if ":" in target.hostname else target.hostname
            headers = {
                "Host": host_header,
                "User-Agent": USER_AGENT,
                "Accept": accept,
                "Accept-Encoding": "gzip, deflate",
                "Connection": "close",
            }
            raw = self._open(target, ip, method, headers, lim)
            try:
                if raw.status in REDIRECT_STATUSES and raw.headers.get("location"):
                    if len(redirects) >= lim.max_redirects:
                        raise FetchError("too_many_redirects")
                    redirects.append(current)
                    current = urljoin(current, raw.headers["location"])
                    if raw.status == 303 and method != "HEAD":
                        method = "GET"
                    continue
                if method == "HEAD" or (sink is not None and not 200 <= raw.status < 300):
                    body = b""  # a download's error page is not needed, only its status
                elif sink is not None:
                    _read_body(raw, lim.max_bytes, deadline, sink)
                    body = b""
                else:
                    body = _read_body(raw, lim.max_bytes, deadline)
                return Response(current, raw.status, dict(raw.headers), body, redirects)
            finally:
                raw.release()

    def _pick_address(self, target: Target) -> str:
        if target.ip_literal is not None:
            return target.ip_literal
        try:
            addresses = self.resolver(target.hostname, target.port)
        except (OSError, UnicodeError) as err:
            raise FetchError("dns_resolution_failed") from err
        if not addresses:
            raise FetchError("dns_resolution_failed")
        if any(is_blocked_address(a) for a in addresses):
            raise FetchError("private_address")
        return addresses[0]

    def _open(self, target: Target, ip: str, method: str, headers: dict[str, str], lim: Limits) -> RawResponse:
        try:
            return self.opener(target.scheme, ip, target.port, target.hostname, method, target.target, headers, lim)
        except SSLError as err:
            raise FetchError("tls_error") from err
        except (ConnectTimeoutError, ReadTimeoutError, TimeoutError) as err:
            raise FetchError("timeout") from err
        except (NewConnectionError, ProtocolError, ConnectionError, OSError) as err:
            raise FetchError("connection_failed") from err
        except urllib3.exceptions.HTTPError as err:
            raise FetchError("connection_failed") from err


def _read_body(raw: RawResponse, max_bytes: int, deadline: float, sink: BinaryIO | None = None) -> bytes:
    """Read the (decoded) body, capped at ``max_bytes``: into memory, or written to ``sink`` when given."""
    encoding = (raw.headers.get("content-encoding") or "identity").strip().lower()
    if encoding in ("identity", ""):
        decoder = None
    elif encoding in ("gzip", "x-gzip"):
        decoder = zlib.decompressobj(16 + zlib.MAX_WBITS)
    elif encoding == "deflate":
        decoder = zlib.decompressobj(zlib.MAX_WBITS | 32)  # zlib or gzip header, auto-detected
    else:
        raise FetchError("unsupported_encoding")

    out = bytearray()
    total = 0

    def emit(data: bytes) -> None:
        nonlocal total
        total += len(data)
        if total > max_bytes:
            raise FetchError("too_large")
        if sink is not None:
            sink.write(data)
        else:
            out.extend(data)

    try:
        for chunk in raw.stream(16 * 1024):
            if time.monotonic() > deadline:
                raise FetchError("timeout")
            if decoder is None:
                emit(chunk)
            else:
                data = chunk
                while data:
                    # Never let one compressed chunk expand past the remaining budget.
                    emit(decoder.decompress(data, max_bytes - total + 1))
                    data = decoder.unconsumed_tail
        if decoder is not None:
            emit(decoder.flush())
    except zlib.error as err:
        raise FetchError("bad_encoding") from err
    except (ReadTimeoutError, TimeoutError) as err:
        raise FetchError("timeout") from err
    except (ProtocolError, OSError) as err:
        raise FetchError("connection_failed") from err
    return bytes(out)
