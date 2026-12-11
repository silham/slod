"""Hugging Face, GitHub, Zenodo and generic HTTP adapters.

Field names follow the captured responses in tests/fixtures/providers/.
"""

from __future__ import annotations

import re
from html.parser import HTMLParser
from urllib.parse import SplitResult, quote, urlsplit

from ..errors import OutcomeError
from ..net.safe_fetch import Limits, SafeFetcher
from .base import (
    MAX_SHORT,
    RemoteFile,
    RepoRef,
    RetrievedMetadata,
    check_status,
    clean_list,
    clean_text,
    get_json,
    html_to_text,
)

_NAME = r"[A-Za-z0-9][A-Za-z0-9._-]{0,99}"


def _host(url: SplitResult) -> str:
    return (url.hostname or "").lower().removeprefix("www.")


# ── Hugging Face ──────────────────────────────────────────────────────────────


class HuggingFace:
    provider = "HUGGING_FACE"
    _path = re.compile(rf"^/datasets/({_NAME})/({_NAME})(?:/.*)?$")

    def recognize(self, url: SplitResult) -> RepoRef | None:
        if _host(url) != "huggingface.co":
            return None
        m = self._path.match(url.path)
        if not m:
            return None
        repo_id = f"{m.group(1)}/{m.group(2)}"
        return RepoRef(self.provider, repo_id, f"https://huggingface.co/datasets/{repo_id}")

    def fetch_metadata(self, ref: RepoRef, fetcher: SafeFetcher) -> RetrievedMetadata:
        data = get_json(fetcher, f"https://huggingface.co/api/datasets/{quote(ref.external_id, safe='/')}")
        if not isinstance(data, dict):
            raise OutcomeError("repository_unavailable")
        if data.get("private") or data.get("disabled"):
            raise OutcomeError("repository_not_public")
        card = data.get("cardData") if isinstance(data.get("cardData"), dict) else {}
        meta = RetrievedMetadata(self.provider, ref.external_id, ref.canonical_url)
        meta.title = clean_text(card.get("pretty_name"), MAX_SHORT) or ref.external_id
        meta.description = clean_text(data.get("description"))
        lic = card.get("license")
        meta.license_hint = clean_text(lic[0] if isinstance(lic, list) and lic else lic, 100)
        if isinstance(data.get("author"), str):
            meta.creators = clean_list([data["author"]])
        meta.last_modified = clean_text(data.get("lastModified"), 40)
        # Free-form tags only; "key:value" tags are Hub facets, not keywords.
        meta.keywords = [t for t in clean_list(data.get("tags")) if ":" not in t]
        siblings = data.get("siblings") if isinstance(data.get("siblings"), list) else []
        meta.files = [
            RemoteFile(name=s["rfilename"][:300])
            for s in siblings
            if isinstance(s, dict) and isinstance(s.get("rfilename"), str) and not s["rfilename"].startswith(".")
        ]
        if data.get("gated"):
            meta.warnings.append("gated_access")
        return meta


# ── GitHub ───────────────────────────────────────────────────────────────────


class GitHub:
    provider = "GITHUB"
    _path = re.compile(rf"^/({_NAME})/({_NAME})(?:/.*)?$")
    _reserved = {"orgs", "settings", "marketplace", "topics", "features", "login", "about", "sponsors", "apps"}

    def recognize(self, url: SplitResult) -> RepoRef | None:
        if _host(url) != "github.com":
            return None
        m = self._path.match(url.path)
        if not m or m.group(1).lower() in self._reserved:
            return None
        repo = m.group(2).removesuffix(".git")
        full = f"{m.group(1)}/{repo}"
        return RepoRef(self.provider, full, f"https://github.com/{full}")

    def fetch_metadata(self, ref: RepoRef, fetcher: SafeFetcher) -> RetrievedMetadata:
        data = get_json(fetcher, f"https://api.github.com/repos/{quote(ref.external_id, safe='/')}")
        if not isinstance(data, dict):
            raise OutcomeError("repository_unavailable")
        if data.get("private") or data.get("visibility") not in (None, "public"):
            raise OutcomeError("repository_not_public")
        full_name = clean_text(data.get("full_name"), MAX_SHORT) or ref.external_id
        meta = RetrievedMetadata(self.provider, full_name, f"https://github.com/{full_name}")
        meta.title = clean_text(data.get("name"), MAX_SHORT)
        meta.description = clean_text(data.get("description"))
        lic = data.get("license")
        if isinstance(lic, dict):
            spdx = lic.get("spdx_id")
            # GitHub reports NOASSERTION when it found a licence file it cannot classify.
            meta.license_hint = clean_text(spdx if spdx and spdx != "NOASSERTION" else "other", 100)
        owner = data.get("owner") if isinstance(data.get("owner"), dict) else {}
        meta.creators = clean_list([owner.get("login")])
        meta.publication_date = clean_text(data.get("created_at"), 40)
        meta.last_modified = clean_text(data.get("pushed_at"), 40)
        meta.keywords = clean_list(data.get("topics"))
        homepage = clean_text(data.get("homepage"), 2048)
        meta.homepage = homepage if homepage and homepage.startswith(("https://", "http://")) else None
        if data.get("archived"):
            meta.warnings.append("repository_archived")
        if lic is None:
            meta.warnings.append("no_license_detected")
        return meta


# ── Zenodo ───────────────────────────────────────────────────────────────────


class Zenodo:
    provider = "ZENODO"
    _record = re.compile(r"^/records?/(\d{1,12})(?:/.*)?$")
    _doi = re.compile(r"^/10\.5281/zenodo\.(\d{1,12})$", re.IGNORECASE)

    def recognize(self, url: SplitResult) -> RepoRef | None:
        host = _host(url)
        m = None
        if host == "zenodo.org":
            m = self._record.match(url.path)
        elif host in ("doi.org", "dx.doi.org"):
            m = self._doi.match(url.path)
        if not m:
            return None
        rec = m.group(1)
        return RepoRef(self.provider, rec, f"https://zenodo.org/records/{rec}")

    def fetch_metadata(self, ref: RepoRef, fetcher: SafeFetcher) -> RetrievedMetadata:
        data = get_json(fetcher, f"https://zenodo.org/api/records/{ref.external_id}")
        if not isinstance(data, dict) or not isinstance(data.get("metadata"), dict):
            raise OutcomeError("repository_unavailable")
        md = data["metadata"]
        meta = RetrievedMetadata(self.provider, ref.external_id, ref.canonical_url)
        meta.title = clean_text(md.get("title"), MAX_SHORT)
        meta.description = html_to_text(md.get("description"))
        lic = md.get("license")
        meta.license_hint = clean_text(lic.get("id") if isinstance(lic, dict) else lic, 100)
        creators = md.get("creators") if isinstance(md.get("creators"), list) else []
        meta.creators = clean_list([c.get("name") for c in creators if isinstance(c, dict)])
        meta.publication_date = clean_text(md.get("publication_date"), 40)
        meta.last_modified = clean_text(data.get("modified"), 40)
        meta.keywords = clean_list(md.get("keywords"))
        files = data.get("files") if isinstance(data.get("files"), list) else []
        for f in files:
            if not isinstance(f, dict) or not isinstance(f.get("key"), str):
                continue
            link = (f.get("links") or {}).get("self") if isinstance(f.get("links"), dict) else None
            size = f.get("size")
            meta.files.append(
                RemoteFile(
                    name=f["key"][:300],
                    size=size if isinstance(size, int) else None,
                    url=link if isinstance(link, str) and link.startswith("https://zenodo.org/") else None,
                )
            )
        rtype = md.get("resource_type")
        if isinstance(rtype, dict) and rtype.get("type") != "dataset":
            meta.warnings.append("not_a_dataset_record")
        if md.get("access_right") not in (None, "open"):
            meta.warnings.append("restricted_access")
        return meta


# ── Generic HTTP(S) ──────────────────────────────────────────────────────────

HTML_LIMITS = Limits(max_bytes=1024 * 1024)


class _HeadParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.title: str | None = None
        self.meta: dict[str, str] = {}
        self._in_title = False

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        a = {k.lower(): (v or "") for k, v in attrs}
        if tag == "title" and self.title is None:
            self._in_title = True
            self.title = ""
        elif tag == "meta":
            key = (a.get("property") or a.get("name") or "").lower()
            if key in ("description", "og:title", "og:description", "keywords", "author") and key not in self.meta:
                self.meta[key] = a.get("content", "")

    def handle_endtag(self, tag: str) -> None:
        if tag == "title":
            self._in_title = False

    def handle_data(self, data: str) -> None:
        if self._in_title and self.title is not None:
            self.title += data


class Http:
    provider = "HTTP"

    def recognize(self, url: SplitResult) -> RepoRef | None:
        return RepoRef(self.provider, url.geturl(), url.geturl())

    def fetch_metadata(self, ref: RepoRef, fetcher: SafeFetcher) -> RetrievedMetadata:
        # HEAD first: a direct file link must not be downloaded just to inspect it.
        head = fetcher.request("HEAD", ref.canonical_url, limits=HTML_LIMITS)
        check_status(head, provider_api=False)
        final = head.url
        ctype = (head.header("content-type") or "").split(";")[0].strip().lower()
        meta = RetrievedMetadata(self.provider, final, final)
        name = urlsplit(final).path.rstrip("/").rsplit("/", 1)[-1] or None
        if ctype not in ("text/html", "application/xhtml+xml"):
            length = head.header("content-length")
            meta.title = clean_text(name, MAX_SHORT)
            meta.files = [
                RemoteFile(name=name or final, size=int(length) if length and length.isdigit() else None, url=final)
            ]
            meta.warnings.append("direct_file_link")
            return meta
        page = fetcher.get(final, accept="text/html", limits=HTML_LIMITS)
        check_status(page, provider_api=False)
        parser = _HeadParser()
        charset = "utf-8"
        m = re.search(r"charset=([\w-]+)", page.header("content-type") or "", re.IGNORECASE)
        if m:
            charset = m.group(1)
        try:
            parser.feed(page.body.decode(charset, errors="replace"))
        except LookupError:
            parser.feed(page.body.decode("utf-8", errors="replace"))
        meta.title = clean_text(parser.meta.get("og:title") or parser.title, MAX_SHORT)
        meta.description = clean_text(parser.meta.get("og:description") or parser.meta.get("description"))
        meta.keywords = clean_list([k.strip() for k in parser.meta.get("keywords", "").split(",")])
        if parser.meta.get("author"):
            meta.creators = clean_list([parser.meta["author"]])
        return meta


ADAPTERS = [HuggingFace(), GitHub(), Zenodo(), Http()]


def identify(url: str) -> tuple[object, RepoRef]:
    """First adapter that recognises the URL (Http accepts anything that passed the URL checks)."""
    parts = urlsplit(url.strip())
    for adapter in ADAPTERS:
        ref = adapter.recognize(parts)
        if ref is not None:
            return adapter, ref
    raise OutcomeError("invalid_url")
