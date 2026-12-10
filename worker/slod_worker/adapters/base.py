"""Provider adapter contract.

An adapter recognises URLs it owns, identifies the repository, and retrieves
public metadata through SafeFetcher. Everything retrieved is untrusted text:
it is length-capped here and shown to the contributor as editable suggestions.
A licence is only ever a *hint* — the contributor must still choose a licence.
"""

from __future__ import annotations

import json
import re
from dataclasses import asdict, dataclass, field
from html.parser import HTMLParser
from typing import Any, Protocol
from urllib.parse import SplitResult

from ..errors import JobError, OutcomeError
from ..net.safe_fetch import Limits, Response, SafeFetcher

MAX_TEXT = 20_000
MAX_SHORT = 500
MAX_LIST = 50
API_LIMITS = Limits(max_bytes=2 * 1024 * 1024)


@dataclass(frozen=True)
class RepoRef:
    provider: str  # HostingProvider enum value
    external_id: str
    canonical_url: str


@dataclass
class RemoteFile:
    name: str
    size: int | None = None
    url: str | None = None


@dataclass
class RetrievedMetadata:
    provider: str
    external_id: str
    canonical_url: str
    title: str | None = None
    description: str | None = None
    license_hint: str | None = None
    creators: list[str] = field(default_factory=list)
    publication_date: str | None = None
    last_modified: str | None = None
    keywords: list[str] = field(default_factory=list)
    homepage: str | None = None
    files: list[RemoteFile] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)

    def to_json(self) -> dict[str, Any]:
        data = asdict(self)
        data["files"] = data["files"][:MAX_LIST]
        return data


class Adapter(Protocol):
    provider: str

    def recognize(self, url: SplitResult) -> RepoRef | None: ...

    def fetch_metadata(self, ref: RepoRef, fetcher: SafeFetcher) -> RetrievedMetadata: ...


# ── Helpers shared by adapters ───────────────────────────────────────────────


def get_json(fetcher: SafeFetcher, url: str) -> Any:
    """GET a provider API URL and map HTTP failures to outcome codes / retryable job errors."""
    res = fetcher.get(url, accept="application/json", limits=API_LIMITS)
    check_status(res)
    try:
        return json.loads(res.body)
    except (ValueError, UnicodeDecodeError) as err:
        raise JobError("provider_bad_response", retryable=True) from err


def check_status(res: Response, *, provider_api: bool = True) -> None:
    """Map an HTTP status to an outcome code or a retryable job error.

    On a plain web page (``provider_api=False``) a 403 usually means the site
    blocks automated requests (common on government sites), not that the
    content is private, so it gets its own code.
    """
    if res.status == 404 or res.status == 410:
        raise OutcomeError("repository_not_found")
    if res.status == 403 and not provider_api:
        raise OutcomeError("site_refused")
    if res.status in (401, 403):
        # GitHub uses 403 for rate limiting too.
        if res.header("x-ratelimit-remaining") == "0":
            raise JobError("provider_rate_limited", retryable=True)
        raise OutcomeError("repository_not_public")
    if res.status == 429:
        raise JobError("provider_rate_limited", retryable=True)
    if res.status >= 500:
        raise JobError("provider_unavailable", retryable=True)
    if res.status >= 400:
        raise OutcomeError("repository_unavailable")


_WS = re.compile(r"[ \t\r\f\v]+")
_BLANKS = re.compile(r"\n{3,}")


def clean_text(value: Any, limit: int = MAX_TEXT) -> str | None:
    if not isinstance(value, str):
        return None
    text = "".join(ch for ch in value if ch in "\n\t" or ch.isprintable())
    text = _BLANKS.sub("\n\n", _WS.sub(" ", text).replace(" \n", "\n").replace("\n ", "\n")).strip()
    return text[:limit] or None


def clean_list(values: Any, limit: int = MAX_LIST) -> list[str]:
    if not isinstance(values, list):
        return []
    out: list[str] = []
    for v in values:
        t = clean_text(v, 100)
        if t and t not in out:
            out.append(t)
        if len(out) >= limit:
            break
    return out


class _TextExtractor(HTMLParser):
    BLOCK = {"p", "br", "div", "li", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "table"}

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self._skip = 0

    def handle_starttag(self, tag: str, attrs: list) -> None:
        if tag in ("script", "style"):
            self._skip += 1
        elif tag in self.BLOCK:
            self.parts.append("\n")

    def handle_endtag(self, tag: str) -> None:
        if tag in ("script", "style") and self._skip:
            self._skip -= 1
        elif tag in self.BLOCK:
            self.parts.append("\n")

    def handle_data(self, data: str) -> None:
        if not self._skip:
            self.parts.append(data)


def html_to_text(value: Any, limit: int = MAX_TEXT) -> str | None:
    """Plain text from provider HTML (e.g. Zenodo descriptions). Markup is dropped, never rendered."""
    if not isinstance(value, str):
        return None
    parser = _TextExtractor()
    parser.feed(value)
    parser.close()
    return clean_text("".join(parser.parts), limit)
