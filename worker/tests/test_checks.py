"""The §8.2 check functions on small files: each problem is found, and clean data passes."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

import pytest

from slod_worker.errors import OutcomeError
from slod_worker.validate import checks as c

SECRET = "Jayawardena-cell-value-42"  # a cell value that must never reach result details


def write(tmp_path: Path, name: str, text: str, encoding: str = "utf-8") -> Path:
    path = tmp_path / name
    path.write_bytes(text.encode(encoding))
    return path


def by_key(results: list[c.CheckResult]) -> dict[str, c.CheckResult]:
    return {r.key: r for r in results}


def clean_csv(rows: int = 40) -> str:
    lines = ["district,date,population,rate"]
    for i in range(rows):
        lines.append(f"D{i},2024-01-{i % 28 + 1:02d},{1000 + i * 10},{0.5 + i / 100:.2f}")
    return "\n".join(lines) + "\n"


DICTIONARY = [
    {"name": "district", "type": "text"},
    {"name": "date", "type": "date"},
    {"name": "population", "type": "integer"},
    {"name": "rate", "type": "decimal"},
]


# ── Metadata ─────────────────────────────────────────────────────────────────


def full_metadata() -> dict:
    return {
        "title": "Rainfall",
        "summary": "Monthly rainfall",
        "description": "Long description",
        "temporal_start": "2020-01-01",
        "geographic_coverage": "Sri Lanka",
        "publisher_name": "Department of Meteorology",
        "extraction_method": "Typed from bulletins",
        "data_dictionary": DICTIONARY,
        "license_id": "CC-BY-4.0",
    }


def test_metadata_complete() -> None:
    r = c.metadata_completeness(full_metadata(), source_count=1)
    assert (r.severity, r.outcome, r.message) == ("REQUIRED", "PASS", "metadata_complete")


def test_metadata_missing_required_fails() -> None:
    meta = full_metadata() | {"description": "  "}
    r = c.metadata_completeness(meta, source_count=0)
    assert r.outcome == "FAIL"
    assert r.details["fields"] == ["description", "sources"]


def test_metadata_missing_recommended_warns() -> None:
    meta = full_metadata() | {"data_dictionary": [], "geographic_coverage": None}
    r = c.metadata_completeness(meta, source_count=2)
    assert (r.outcome, r.message) == ("WARN", "metadata_missing_recommended")
    assert set(r.details["fields"]) == {"dataDictionary", "geographicCoverage"}


@pytest.mark.parametrize(
    ("meta", "outcome", "message"),
    [
        ({"license_id": None}, "FAIL", "licence_missing"),
        ({"license_id": "unknown"}, "FAIL", "licence_unknown"),
        ({"license_id": "custom"}, "WARN", "licence_custom_undocumented"),
        ({"license_id": "custom", "license_url": "https://example.org/terms"}, "PASS", "licence_present"),
        ({"license_id": "CC-BY-4.0"}, "PASS", "licence_present"),
    ],
)
def test_license_information(meta: dict, outcome: str, message: str) -> None:
    r = c.license_information(meta)
    assert (r.severity, r.outcome, r.message) == ("REQUIRED", outcome, message)


# ── Data ─────────────────────────────────────────────────────────────────────


def test_clean_csv_passes_every_check(tmp_path: Path) -> None:
    loaded = c.load_frame(write(tmp_path, "a.csv", clean_csv()), "csv")
    results = by_key(c.data_checks(loaded, DICTIONARY))
    assert results["file_readability"].outcome == "PASS"
    assert results["file_readability"].details == {"rows": 40, "columns": 4, "sampled": False}
    for key in ("encoding", "schema_consistency", "column_types", "missing_values", "duplicate_records"):
        assert results[key].outcome == "PASS", (key, results[key])
    assert results["schema_consistency"].message == "schema_matches_dictionary"
    assert results["date_validity"].outcome == "PASS"
    assert results["numeric_anomalies"].outcome == "PASS"


def test_problems_are_found(tmp_path: Path) -> None:
    lines = ["district,date,population,notes,empty"]
    for i in range(40):
        pop = 999_999_999 if i == 7 else 1000 + i
        day = "2024-02-31" if i == 3 else ("2150-01-01" if i == 4 else f"2024-01-{i % 28 + 1:02d}")
        notes = SECRET if i < 5 else ""
        lines.append(f"D{i},{day},{pop},{notes},")
    lines.append(lines[-1])  # a duplicate row
    lines.append("D99,2024-01-01")  # a short (ragged) row
    loaded = c.load_frame(write(tmp_path, "b.csv", "\n".join(lines) + "\n"), "csv")
    results = by_key(c.data_checks(loaded, DICTIONARY))

    schema = results["schema_consistency"]
    assert schema.outcome == "WARN"
    assert schema.details["raggedRows"] == 1
    assert schema.details["missingFromFile"] == ["rate"]
    assert schema.details["notInDictionary"] == ["notes", "empty"]

    missing = results["missing_values"]
    assert missing.outcome == "WARN"
    assert missing.details["emptyColumns"] == ["empty"]
    assert missing.details["mostlyMissing"][0]["name"] == "notes"

    assert results["duplicate_records"].details["count"] == 1
    dates = results["date_validity"]
    assert dates.outcome == "WARN"
    assert dates.details["columns"][0] == {"name": "date", "unparseable": 1, "outOfRange": 1}
    numeric = results["numeric_anomalies"]
    assert numeric.outcome == "WARN"
    assert {"name": "population", "outliers": 1, "infinite": 0} in numeric.details["columns"]

    assert SECRET not in json.dumps([r.details for r in results.values()])


def test_declared_types_are_compared(tmp_path: Path) -> None:
    text = "district,population\n" + "".join(f"D{i},{'many' if i % 2 else i}\n" for i in range(30))
    loaded = c.load_frame(write(tmp_path, "c.csv", text), "csv")
    r = c.column_types(loaded, [{"name": "population", "type": "Integer"}])
    assert r.outcome == "WARN"
    assert r.details["mismatches"] == [{"name": "population", "declared": "integer", "found": "string"}]
    assert r.details["mixedColumns"] == ["population"]


def test_numbers_with_thousand_separators_match_a_numeric_type(tmp_path: Path) -> None:
    text = "district,population\n" + "".join(f'D{i},"1,{i:03d}"\n' for i in range(30))
    loaded = c.load_frame(write(tmp_path, "d.csv", text), "csv")
    assert c.column_types(loaded, [{"name": "population", "type": "number"}]).outcome == "PASS"


def test_without_a_dictionary_schema_checks_are_structural(tmp_path: Path) -> None:
    loaded = c.load_frame(write(tmp_path, "e.csv", clean_csv()), "csv")
    assert c.schema_consistency(loaded, None).message == "schema_well_formed"
    assert c.column_types(loaded, None).message == "types_consistent"


def test_non_utf8_text_warns(tmp_path: Path) -> None:
    text = "district,name\n" + "".join(f"D{i},Café {i}\n" for i in range(5))
    loaded = c.load_frame(write(tmp_path, "f.csv", text, encoding="cp1252"), "csv")
    r = c.encoding(loaded)
    assert (r.outcome, r.message) == ("WARN", "not_utf8")


def test_year_columns_are_range_checked(tmp_path: Path) -> None:
    text = "year,value\n" + "".join(f"{1700 if i == 0 else 2000 + i},{i}\n" for i in range(25))
    loaded = c.load_frame(write(tmp_path, "g.csv", text), "csv")
    r = c.date_validity(loaded, None, now=datetime(2026, 1, 1, tzinfo=UTC))
    assert r.outcome == "WARN"
    assert r.details["columns"] == [{"name": "year", "outOfRange": 1}]


def test_json_that_is_not_a_table(tmp_path: Path) -> None:
    loaded = c.load_frame(write(tmp_path, "h.json", '{"answer": 42}'), "json")
    results = c.data_checks(loaded, None)
    assert results[0].outcome == "WARN" and results[0].message == "not_tabular"
    assert {r.outcome for r in results[2:]} == {"SKIPPED"}


def test_geojson_properties_are_analysed(tmp_path: Path) -> None:
    features = [{"type": "Feature", "properties": {"name": f"P{i}", "value": i}} for i in range(25)]
    path = write(tmp_path, "i.geojson", json.dumps({"type": "FeatureCollection", "features": features}))
    loaded = c.load_frame(path, "geojson")
    assert loaded.frame.shape == (25, 2)


def test_unreadable_csv_raises(tmp_path: Path) -> None:
    with pytest.raises(OutcomeError) as err:
        c.load_frame(write(tmp_path, "j.csv", ""), "csv")
    assert err.value.code == "file_unreadable"


def test_large_files_are_sampled(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(c, "MAX_ANALYSIS_ROWS", 10)
    loaded = c.load_frame(write(tmp_path, "k.csv", clean_csv(40)), "csv")
    assert loaded.sampled and loaded.row_count == 40 and loaded.frame.shape[0] == 10
    assert c.readability(loaded).details["sampled"] is True


def test_summary_counts_required_failures() -> None:
    results = [
        c.CheckResult("license_information", c.REQUIRED, c.FAIL, "licence_missing"),
        c.CheckResult("file_readability", c.REQUIRED, c.ERROR, "download_failed"),
        c.CheckResult("missing_values", c.OPTIONAL, c.FAIL, "x"),
        c.CheckResult("encoding", c.OPTIONAL, c.SKIPPED, "not_applicable"),
        c.CheckResult("duplicate_records", c.OPTIONAL, c.PASS, "no_duplicates"),
    ]
    s = c.summarize(results)
    assert s == {
        "checks": 5,
        "passed": 1,
        "warnings": 0,
        "failed": 2,
        "skipped": 1,
        "errors": 1,
        "requiredFailed": 2,
    }


def test_message_codes_have_no_dots() -> None:
    """The web app looks messages up by key path; a dot would split the key."""
    import re

    source = Path(c.__file__).read_text() + (Path(c.__file__).parents[1] / "jobs" / "dataset_validate.py").read_text()
    codes = re.findall(r'CheckResult\(\s*"[a-z_]+",\s*[^,]+,\s*[^,]+,\s*"([^"]+)"', source)
    assert codes and all("." not in code for code in codes)


def test_short_numeric_columns_are_not_reported_as_missing(tmp_path: Path) -> None:
    loaded = c.load_frame(write(tmp_path, "h.csv", "district,value\nA,1\nB,2\nC,9000\n"), "csv")
    assert c.numeric_anomalies(loaded).message == "too_few_values"
    loaded = c.load_frame(write(tmp_path, "i.csv", "district,name\nA,x\nB,y\n"), "csv")
    assert c.numeric_anomalies(loaded).message == "no_numeric_columns"
