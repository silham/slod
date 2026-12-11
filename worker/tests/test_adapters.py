from __future__ import annotations

import json
from pathlib import Path
from urllib.parse import urlsplit

import pytest

from slod_worker.adapters.providers import GitHub, Http, HuggingFace, Zenodo, identify
from slod_worker.errors import JobError, OutcomeError
from slod_worker.net.safe_fetch import SafeFetcher
from tests.fakes import PUBLIC, FakeOpener, FakeRaw, resolver_for

FIXTURES = Path(__file__).parent / "fixtures" / "providers"


def fixture(name: str) -> bytes:
    return (FIXTURES / name).read_bytes()


def fetcher(routes: dict[tuple[str, str], FakeRaw]) -> SafeFetcher:
    hosts = {h for h, _ in routes} | {"huggingface.co", "api.github.com", "zenodo.org", "data.example.org"}
    return SafeFetcher(resolver_for({h: [PUBLIC] for h in hosts}), FakeOpener(routes))


def ok(body: bytes, headers: dict[str, str] | None = None) -> FakeRaw:
    return FakeRaw(200, headers or {"content-type": "application/json"}, [body])


@pytest.mark.parametrize(
    ("url", "provider", "external_id"),
    [
        ("https://huggingface.co/datasets/stanfordnlp/imdb", "HUGGING_FACE", "stanfordnlp/imdb"),
        ("https://huggingface.co/datasets/stanfordnlp/imdb/tree/main/plain_text", "HUGGING_FACE", "stanfordnlp/imdb"),
        ("https://github.com/datasets/covid-19", "GITHUB", "datasets/covid-19"),
        ("https://www.github.com/datasets/covid-19.git", "GITHUB", "datasets/covid-19"),
        ("https://github.com/datasets/covid-19/tree/main/data", "GITHUB", "datasets/covid-19"),
        ("https://zenodo.org/records/10337741", "ZENODO", "10337741"),
        ("https://zenodo.org/record/10337741", "ZENODO", "10337741"),
        ("https://doi.org/10.5281/zenodo.10337741", "ZENODO", "10337741"),
        # Not dataset repositories on those hosts: fall back to a plain web page.
        ("https://huggingface.co/bert-base-uncased", "HTTP", "https://huggingface.co/bert-base-uncased"),
        ("https://github.com/orgs/datasets", "HTTP", "https://github.com/orgs/datasets"),
        ("http://www.statistics.gov.lk/Population/StaticalInformation", "HTTP", None),
    ],
)
def test_identify(url: str, provider: str, external_id: str | None) -> None:
    _, ref = identify(url)
    assert ref.provider == provider
    if external_id is not None:
        assert ref.external_id == external_id


def test_hugging_face_metadata() -> None:
    f = fetcher({("huggingface.co", "/api/datasets/stanfordnlp/imdb"): ok(fixture("hf-dataset-imdb.json"))})
    ref = HuggingFace().recognize(urlsplit("https://huggingface.co/datasets/stanfordnlp/imdb"))
    meta = HuggingFace().fetch_metadata(ref, f)
    assert meta.title == "IMDB"  # cardData.pretty_name
    assert meta.license_hint == "other"  # a hint only, never applied automatically
    assert meta.creators == ["stanfordnlp"]
    assert meta.keywords == []  # all fixture tags are "key:value" facets
    assert [x.name for x in meta.files] == ["README.md", "plain_text/test-00000-of-00001.parquet"]
    assert meta.description and "Large Movie Review Dataset." in meta.description
    assert "\t" not in meta.description


def test_github_without_detected_license() -> None:
    f = fetcher({("api.github.com", "/repos/datasets/covid-19"): ok(fixture("github-repo-covid-19.json"))})
    meta = GitHub().fetch_metadata(GitHub().recognize(urlsplit("https://github.com/datasets/covid-19")), f)
    assert meta.title == "covid-19"
    assert meta.description == "Novel Coronavirus 2019 time series data on cases"
    assert meta.license_hint is None
    assert "no_license_detected" in meta.warnings
    assert meta.keywords == ["coronavirus", "coronavirus-disease", "covid"]
    assert meta.homepage == "https://datahub.io/core/covid-19"


def test_github_with_license() -> None:
    f = fetcher({("api.github.com", "/repos/datasets/covid-19"): ok(fixture("github-repo-with-license.json"))})
    meta = GitHub().fetch_metadata(GitHub().recognize(urlsplit("https://github.com/datasets/covid-19")), f)
    assert meta.license_hint == "CC-BY-4.0"
    assert "no_license_detected" not in meta.warnings


def test_zenodo_metadata() -> None:
    f = fetcher({("zenodo.org", "/api/records/10337741"): ok(fixture("zenodo-record-10337741.json"))})
    meta = Zenodo().fetch_metadata(Zenodo().recognize(urlsplit("https://zenodo.org/records/10337741")), f)
    assert meta.title == "Sri Lanka"
    assert meta.license_hint == "cc-by-4.0"
    assert meta.creators == ["SpaceXRAcademy"]
    assert meta.publication_date == "2022-02-03"
    assert len(meta.files) == 3 and meta.files[1].size == 3493500
    assert meta.files[0].url == "https://zenodo.org/api/records/10337741/files/thumb2.jpeg/content"
    assert meta.warnings == []


def test_zenodo_html_description_becomes_text() -> None:
    body = json.loads(fixture("zenodo-record-10337741.json"))
    body["metadata"]["description"] = "<p>Rainfall <b>daily</b></p><script>alert(1)</script><p>Second &amp; last</p>"
    body["metadata"]["resource_type"] = {"type": "publication"}
    f = fetcher({("zenodo.org", "/api/records/1"): ok(json.dumps(body).encode())})
    meta = Zenodo().fetch_metadata(Zenodo().recognize(urlsplit("https://zenodo.org/records/1")), f)
    assert meta.description == "Rainfall daily\n\nSecond & last"
    assert "not_a_dataset_record" in meta.warnings


@pytest.mark.parametrize(
    ("status", "headers", "expected"),
    [
        (404, {}, ("outcome", "repository_not_found")),
        (403, {}, ("outcome", "repository_not_public")),
        (403, {"x-ratelimit-remaining": "0"}, ("job", "provider_rate_limited")),
        (429, {}, ("job", "provider_rate_limited")),
        (503, {}, ("job", "provider_unavailable")),
    ],
)
def test_http_failures_map_to_codes(status: int, headers: dict, expected: tuple[str, str]) -> None:
    f = fetcher({("api.github.com", "/repos/a/b"): FakeRaw(status, headers, [b"{}"])})
    kind, code = expected
    with pytest.raises(OutcomeError if kind == "outcome" else JobError) as err:
        GitHub().fetch_metadata(GitHub().recognize(urlsplit("https://github.com/a/b")), f)
    assert err.value.code == code


def test_http_page_metadata() -> None:
    html = b"""<html><head><title> Rainfall statistics </title>
      <meta name="description" content="Monthly rainfall by district.">
      <meta name="keywords" content="rainfall, climate , rainfall"></head><body>x</body></html>"""
    f = fetcher(
        {
            ("data.example.org", "/rain"): FakeRaw(200, {"content-type": "text/html; charset=utf-8"}, [html]),
        }
    )
    meta = Http().fetch_metadata(Http().recognize(urlsplit("https://data.example.org/rain")), f)
    assert meta.title == "Rainfall statistics"
    assert meta.description == "Monthly rainfall by district."
    assert meta.keywords == ["rainfall", "climate"]


def test_http_direct_file_is_not_downloaded() -> None:
    opener = FakeOpener(
        {("data.example.org", "/prices.csv"): FakeRaw(200, {"content-type": "text/csv", "content-length": "4096"}, [])}
    )
    f = SafeFetcher(resolver_for({"data.example.org": [PUBLIC]}), opener)
    meta = Http().fetch_metadata(Http().recognize(urlsplit("https://data.example.org/prices.csv")), f)
    assert [c["method"] for c in opener.calls] == ["HEAD"]
    assert meta.files[0].name == "prices.csv" and meta.files[0].size == 4096
    assert "direct_file_link" in meta.warnings


def test_http_page_403_means_site_refused_not_private() -> None:
    # Government sites often answer automated requests with 403; that says
    # nothing about whether the content is public.
    opener = FakeOpener({("data.example.org", "/rain"): FakeRaw(403, {"content-type": "text/html"}, [])})
    f = SafeFetcher(resolver_for({"data.example.org": [PUBLIC]}), opener)
    with pytest.raises(OutcomeError) as err:
        Http().fetch_metadata(Http().recognize(urlsplit("https://data.example.org/rain")), f)
    assert err.value.code == "site_refused"
