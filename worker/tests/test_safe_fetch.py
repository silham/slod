from __future__ import annotations

import gzip
import json
import os
from pathlib import Path

import pytest

from slod_worker.net.safe_fetch import (
    FetchError,
    Limits,
    SafeFetcher,
    check_url,
    is_blocked_address,
    system_resolver,
)
from tests.fakes import PUBLIC, FakeOpener, FakeRaw, resolver_for

VECTORS = json.loads((Path(__file__).parent / "fixtures" / "url-vectors.json").read_text())


# ── Shared vectors (also run by tests/unit/url-guard.test.ts) ────────────────


@pytest.mark.parametrize("address", VECTORS["blockedAddresses"])
def test_blocks_non_public_addresses(address: str) -> None:
    assert is_blocked_address(address)


@pytest.mark.parametrize("address", VECTORS["allowedAddresses"])
def test_allows_public_addresses(address: str) -> None:
    assert not is_blocked_address(address)


@pytest.mark.parametrize(("url", "code"), VECTORS["rejectedUrls"])
def test_rejects_urls(url: str, code: str) -> None:
    with pytest.raises(FetchError) as err:
        check_url(url)
    assert err.value.code == code


@pytest.mark.parametrize("url", VECTORS["acceptedUrls"])
def test_accepts_urls(url: str) -> None:
    check_url(url)


# ── Scripted transport ────────────────────────────────────────────────────────


def test_connects_to_the_vetted_ip_with_original_hostname() -> None:
    opener = FakeOpener({("data.example.org", "/x?y=1"): FakeRaw(200, {}, [b"ok"])})
    res = SafeFetcher(resolver_for({"data.example.org": [PUBLIC]}), opener).get("https://data.example.org/x?y=1")
    assert res.body == b"ok"
    call = opener.calls[0]
    assert call["ip"] == PUBLIC  # pinned
    assert call["hostname"] == "data.example.org"  # used for SNI + certificate check
    assert call["headers"]["Host"] == "data.example.org"


def test_rejects_hostname_resolving_to_private_address() -> None:
    opener = FakeOpener({})
    with pytest.raises(FetchError) as err:
        SafeFetcher(resolver_for({"evil.example.org": ["10.0.0.7"]}), opener).get("https://evil.example.org/")
    assert err.value.code == "private_address"
    assert opener.calls == []  # never connected


def test_rejects_when_any_record_is_private() -> None:
    with pytest.raises(FetchError) as err:
        SafeFetcher(resolver_for({"mixed.example.org": [PUBLIC, "127.0.0.1"]}), FakeOpener({})).get(
            "https://mixed.example.org/"
        )
    assert err.value.code == "private_address"


def test_dns_failure() -> None:
    with pytest.raises(FetchError) as err:
        SafeFetcher(resolver_for({}), FakeOpener({})).get("https://nowhere.example.org/")
    assert err.value.code == "dns_resolution_failed"


def test_redirect_to_internal_address_is_rechecked_and_blocked() -> None:
    opener = FakeOpener(
        {("public.example.org", "/"): FakeRaw(302, {"location": "http://169.254.169.254/latest/meta-data/"}, [])}
    )
    with pytest.raises(FetchError) as err:
        SafeFetcher(resolver_for({"public.example.org": [PUBLIC]}), opener).get("https://public.example.org/")
    assert err.value.code == "private_address"
    assert len(opener.calls) == 1  # the internal hop was never requested


def test_redirect_to_hostname_that_resolves_internally_is_blocked() -> None:
    opener = FakeOpener({("public.example.org", "/"): FakeRaw(301, {"location": "https://rebind.example.org/"}, [])})
    resolve = resolver_for({"public.example.org": [PUBLIC], "rebind.example.org": ["192.168.0.10"]})
    with pytest.raises(FetchError) as err:
        SafeFetcher(resolve, opener).get("https://public.example.org/")
    assert err.value.code == "private_address"


def test_redirect_to_disallowed_scheme_is_blocked() -> None:
    opener = FakeOpener({("public.example.org", "/"): FakeRaw(302, {"location": "file:///etc/passwd"}, [])})
    with pytest.raises(FetchError) as err:
        SafeFetcher(resolver_for({"public.example.org": [PUBLIC]}), opener).get("https://public.example.org/")
    assert err.value.code == "unsupported_scheme"


def test_relative_redirects_are_followed_and_recorded() -> None:
    opener = FakeOpener(
        {
            ("a.example.org", "/start"): FakeRaw(303, {"location": "/next"}, []),
            ("a.example.org", "/next"): FakeRaw(200, {}, [b"done"]),
        }
    )
    res = SafeFetcher(resolver_for({"a.example.org": [PUBLIC]}), opener).get("https://a.example.org/start")
    assert res.body == b"done"
    assert res.url == "https://a.example.org/next"
    assert res.redirects == ["https://a.example.org/start"]


def test_redirect_limit() -> None:
    routes = {("loop.example.org", f"/{i}"): FakeRaw(302, {"location": f"/{i + 1}"}, []) for i in range(10)}
    with pytest.raises(FetchError) as err:
        SafeFetcher(resolver_for({"loop.example.org": [PUBLIC]}), FakeOpener(routes), Limits(max_redirects=3)).get(
            "https://loop.example.org/0"
        )
    assert err.value.code == "too_many_redirects"


def test_plain_body_over_limit() -> None:
    opener = FakeOpener({("big.example.org", "/"): FakeRaw(200, {}, [b"x" * 600, b"x" * 600])})
    with pytest.raises(FetchError) as err:
        SafeFetcher(resolver_for({"big.example.org": [PUBLIC]}), opener, Limits(max_bytes=1000)).get(
            "https://big.example.org/"
        )
    assert err.value.code == "too_large"


def test_gzip_bomb_is_stopped_by_decoded_size() -> None:
    bomb = gzip.compress(b"\0" * (50 * 1024 * 1024))  # 50 MiB of zeros, ~50 KiB compressed
    assert len(bomb) < 100 * 1024
    chunks = [bomb[i : i + 16384] for i in range(0, len(bomb), 16384)]
    # Content-Length is irrelevant: the decoded size is what is capped.
    opener = FakeOpener(
        {("bomb.example.org", "/"): FakeRaw(200, {"content-encoding": "gzip", "content-length": "10"}, chunks)}
    )
    with pytest.raises(FetchError) as err:
        SafeFetcher(resolver_for({"bomb.example.org": [PUBLIC]}), opener, Limits(max_bytes=1024 * 1024)).get(
            "https://bomb.example.org/"
        )
    assert err.value.code == "too_large"


def test_gzip_body_is_decoded() -> None:
    payload = json.dumps({"ok": True}).encode()
    opener = FakeOpener({("gz.example.org", "/"): FakeRaw(200, {"content-encoding": "gzip"}, [gzip.compress(payload)])})
    res = SafeFetcher(resolver_for({"gz.example.org": [PUBLIC]}), opener).get("https://gz.example.org/")
    assert json.loads(res.body) == {"ok": True}


def test_unsupported_content_encoding() -> None:
    opener = FakeOpener({("br.example.org", "/"): FakeRaw(200, {"content-encoding": "br"}, [b"\x00"])})
    with pytest.raises(FetchError) as err:
        SafeFetcher(resolver_for({"br.example.org": [PUBLIC]}), opener).get("https://br.example.org/")
    assert err.value.code == "unsupported_encoding"


def test_responses_are_released() -> None:
    raw = FakeRaw(200, {}, [b"ok"])
    SafeFetcher(resolver_for({"r.example.org": [PUBLIC]}), FakeOpener({("r.example.org", "/"): raw})).get(
        "https://r.example.org/"
    )
    assert raw.released


# ── Real network: pinning must not weaken TLS verification ───────────────────


# Any public HTTPS host with a valid certificate. Override where example.com is unreachable.
NETWORK_HOST = os.environ.get("NETWORK_TEST_HOST", "example.com")


@pytest.mark.network
def test_real_https_fetch_with_pinned_ip() -> None:
    res = SafeFetcher().get(f"https://{NETWORK_HOST}/")
    assert res.status < 500
    assert res.body


@pytest.mark.network
def test_pinned_ip_with_wrong_hostname_fails_tls() -> None:
    # Connect to NETWORK_HOST's address but claim another hostname: the certificate
    # check must fail, proving SNI/verification use the hostname, not the IP.
    ip = system_resolver(NETWORK_HOST, 443)[0]
    fetcher = SafeFetcher(resolver=lambda host, port: [ip])
    with pytest.raises(FetchError) as err:
        fetcher.get("https://not-example.invalid-host.org/")
    assert err.value.code == "tls_error"
