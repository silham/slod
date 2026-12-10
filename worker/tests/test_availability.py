"""Availability probes and streaming downloads, with scripted network responses."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path

import pytest

from slod_worker.monitor.availability import probe_link, probe_repository
from slod_worker.net.safe_fetch import FetchError, Limits, SafeFetcher
from tests.fakes import PUBLIC, FakeRaw, resolver_for


@dataclass
class MethodOpener:
    """Like FakeOpener, but routes on (method, hostname, target)."""

    routes: dict[tuple[str, str, str], FakeRaw]
    calls: list[str] = field(default_factory=list)

    def __call__(self, scheme, ip, port, hostname, method, target, headers, limits):  # noqa: ANN001
        self.calls.append(method)
        return self.routes[(method, hostname, target)]


def fetcher(routes: dict[tuple[str, str, str], FakeRaw]) -> tuple[SafeFetcher, MethodOpener]:
    opener = MethodOpener(routes)
    return SafeFetcher(resolver=resolver_for({"data.example.org": [PUBLIC]}), opener=opener), opener


def raw(status: int, body: bytes = b"", headers: dict[str, str] | None = None) -> FakeRaw:
    return FakeRaw(status, headers or {}, [body] if body else [])


def test_link_available_on_head() -> None:
    f, opener = fetcher({("HEAD", "data.example.org", "/a.csv"): raw(200, headers={"content-type": "text/csv"})})
    p = probe_link("https://data.example.org/a.csv", f)
    assert (p.status, p.http_status) == ("AVAILABLE", 200)
    assert p.metadata == {"content-type": "text/csv"}
    assert opener.calls == ["HEAD"]


def test_link_gone() -> None:
    f, _ = fetcher({("HEAD", "data.example.org", "/a.csv"): raw(404)})
    p = probe_link("https://data.example.org/a.csv", f)
    assert (p.status, p.code, p.http_status) == ("UNAVAILABLE", "repository_not_found", 404)


def test_head_refused_falls_back_to_get_and_stops_at_the_first_byte() -> None:
    body = FakeRaw(200, {}, [b"x" * 1024] * 1000)
    f, opener = fetcher(
        {
            ("HEAD", "data.example.org", "/big.csv"): raw(405),
            ("GET", "data.example.org", "/big.csv"): body,
        }
    )
    p = probe_link("https://data.example.org/big.csv", f)
    assert p.status == "AVAILABLE"
    assert opener.calls == ["HEAD", "GET"]
    assert body.released


def test_site_that_blocks_robots_is_undetermined_not_gone() -> None:
    f, _ = fetcher(
        {
            ("HEAD", "data.example.org", "/page"): raw(403),
            ("GET", "data.example.org", "/page"): raw(403),
        }
    )
    p = probe_link("https://data.example.org/page", f)
    assert (p.status, p.code) == ("ERROR", "site_refused")


def test_server_error_is_undetermined() -> None:
    f, _ = fetcher({("HEAD", "data.example.org", "/a.csv"): raw(503)})
    assert probe_link("https://data.example.org/a.csv", f).status == "ERROR"


def test_unknown_host_is_unavailable() -> None:
    f, _ = fetcher({})
    p = probe_link("https://nowhere.example.org/a.csv", f)
    assert (p.status, p.code) == ("UNAVAILABLE", "dns_resolution_failed")


def test_private_address_is_never_fetched() -> None:
    f, opener = fetcher({})
    p = probe_link("http://169.254.169.254/latest/meta-data", f)
    assert (p.status, p.code) == ("UNAVAILABLE", "private_address")
    assert opener.calls == []


def test_repository_probe_returns_metadata() -> None:
    html = b"<html><head><title>Rainfall records</title></head></html>"
    f, _ = fetcher(
        {
            ("HEAD", "data.example.org", "/rainfall"): raw(200, headers={"content-type": "text/html"}),
            ("GET", "data.example.org", "/rainfall"): raw(200, html, {"content-type": "text/html"}),
        }
    )
    p = probe_repository("https://data.example.org/rainfall", f)
    assert p.status == "AVAILABLE"
    assert p.metadata["title"] == "Rainfall records"


def test_repository_gone() -> None:
    f, _ = fetcher({("HEAD", "data.example.org", "/rainfall"): raw(410)})
    assert probe_repository("https://data.example.org/rainfall", f).status == "UNAVAILABLE"


# ── Streaming downloads ──────────────────────────────────────────────────────


def test_download_streams_to_a_file(tmp_path: Path) -> None:
    f, _ = fetcher({("GET", "data.example.org", "/a.csv"): FakeRaw(200, {}, [b"a,b\n", b"1,2\n"])})
    dest = tmp_path / "a.csv"
    res = f.download("https://data.example.org/a.csv", dest, limits=Limits(max_bytes=100))
    assert res.status == 200 and res.body == b""
    assert dest.read_bytes() == b"a,b\n1,2\n"


def test_download_is_capped(tmp_path: Path) -> None:
    f, _ = fetcher({("GET", "data.example.org", "/a.csv"): FakeRaw(200, {}, [b"x" * 60, b"x" * 60])})
    with pytest.raises(FetchError) as err:
        f.download("https://data.example.org/a.csv", tmp_path / "a.csv", limits=Limits(max_bytes=100))
    assert err.value.code == "too_large"


def test_download_error_page_is_not_read(tmp_path: Path) -> None:
    f, _ = fetcher({("GET", "data.example.org", "/a.csv"): FakeRaw(404, {}, [b"x" * 10_000])})
    res = f.download("https://data.example.org/a.csv", tmp_path / "a.csv", limits=Limits(max_bytes=100))
    assert res.status == 404
    assert (tmp_path / "a.csv").read_bytes() == b""
