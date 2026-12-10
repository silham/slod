"""Is a repository or a link reachable? One answer, shared by availability.check and dataset.validate.

Statuses match the AvailabilityStatus enum:
  AVAILABLE    the provider or server answered with the record or a 2xx
  UNAVAILABLE  the record is gone or not public (404/410, 401, other 4xx), or the host does not resolve or refuses
  ERROR        we could not tell: timeouts, 5xx, rate limits, sites that block automated requests (403),
               responses too large to read. A temporary failure must never look like a removed dataset.

Nothing here changes a catalogue record: the caller stores the probe in
repository_checks and on distributions only (§13.4).
"""

from __future__ import annotations

import time
from dataclasses import dataclass
from typing import Any

from ..adapters.base import check_status
from ..adapters.providers import identify
from ..errors import JobError, OutcomeError
from ..net.safe_fetch import Limits, Response, SafeFetcher, check_url

AVAILABLE, UNAVAILABLE, ERROR = "AVAILABLE", "UNAVAILABLE", "ERROR"

# Outcome codes that mean "it is not there", rather than "we could not tell".
GONE = {
    "repository_not_found",
    "repository_not_public",
    "repository_unavailable",
    "dns_resolution_failed",
    "connection_failed",
    "invalid_url",
    "private_address",
    "hostname_not_allowed",
    "credentials_not_allowed",
    "unsupported_scheme",
    "port_not_allowed",
}

LINK_LIMITS = Limits(max_bytes=64 * 1024, connect_timeout=5.0, read_timeout=10.0, total_timeout=20.0)


@dataclass
class Probe:
    status: str
    code: str | None = None
    http_status: int | None = None
    response_ms: int | None = None
    metadata: dict[str, Any] | None = None


def _classify(code: str) -> str:
    return UNAVAILABLE if code in GONE else ERROR


def probe_repository(url: str, fetcher: SafeFetcher) -> Probe:
    """Fetch the repository's public metadata through its provider adapter."""
    started = time.monotonic()
    try:
        check_url(url)
        adapter, ref = identify(url)
        meta = adapter.fetch_metadata(ref, fetcher)  # type: ignore[attr-defined]
    except OutcomeError as err:
        return Probe(_classify(err.code), err.code, response_ms=_ms(started))
    except JobError as err:  # rate limits, provider outages, bad responses: try again next time
        return Probe(ERROR, err.code, response_ms=_ms(started))
    return Probe(AVAILABLE, None, 200, _ms(started), meta.to_json())


class _Enough(Exception):
    """Raised by the probe sink on the first body bytes: a 2xx with a body is all we need."""


class _FirstChunk:
    def write(self, data: bytes) -> int:
        raise _Enough


def probe_link(url: str, fetcher: SafeFetcher) -> Probe:
    """HEAD the URL; if the server does not answer HEAD usefully, GET it and stop at the first byte."""
    started = time.monotonic()
    try:
        check_url(url)
        res = fetcher.request("HEAD", url, limits=LINK_LIMITS)
        if res.status in (403, 405, 501) or (400 <= res.status < 500 and res.status not in (404, 410)):
            try:
                res = fetcher.request("GET", url, limits=LINK_LIMITS, sink=_FirstChunk())  # type: ignore[arg-type]
            except _Enough:
                return Probe(AVAILABLE, None, 200, _ms(started))
    except OutcomeError as err:
        return Probe(_classify(err.code), err.code, response_ms=_ms(started))
    return _from_status(res, started)


def _from_status(res: Response, started: float) -> Probe:
    ms = _ms(started)
    if 200 <= res.status < 400:
        meta = {k: v for k in ("content-type", "content-length", "last-modified") if (v := res.header(k))}
        return Probe(AVAILABLE, None, res.status, ms, meta or None)
    try:
        check_status(res, provider_api=False)
    except OutcomeError as err:
        return Probe(_classify(err.code), err.code, res.status, ms)
    except JobError as err:
        return Probe(ERROR, err.code, res.status, ms)
    return Probe(ERROR, "unexpected_status", res.status, ms)


def _ms(started: float) -> int:
    return int((time.monotonic() - started) * 1000)
