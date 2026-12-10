"""The §8.2 automated checks, as pure functions over a dataset record and its data files.

Each check returns a ``CheckResult``: a stable check key, a severity, an
outcome and a message code (snake_case, no dots: the web app translates it
with ``Quality.messages.<code>``) plus small ``details``. Details hold counts
and column names only, never cell values, because they are shown publicly.

Severity: REQUIRED checks decide whether the latest run can support the
"Data validated" level; OPTIONAL checks inform the reviewer and never block
publication (§8.3).

Outcomes:
  PASS     the check ran and found nothing wrong
  WARN     the check ran and found something worth a reviewer's attention
  FAIL     the check ran and the data or metadata does not meet it
  SKIPPED  nothing was checked (not applicable, no input), never shown as a pass
  ERROR    the check could not be completed (network, storage, time budget)
"""

from __future__ import annotations

import csv
import json
import math
import re
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from ..errors import OutcomeError
from .files import MAX_COLUMNS, _count_csv_rows, _encoding

REQUIRED = "REQUIRED"
OPTIONAL = "OPTIONAL"

PASS, WARN, FAIL, SKIPPED, ERROR = "PASS", "WARN", "FAIL", "SKIPPED", "ERROR"

# Rows analysed per file. Larger files are analysed on their first rows and the
# results say so (details.sampled), so a reader never mistakes a sample for the whole.
MAX_ANALYSIS_ROWS = 100_000
MAX_LISTED_COLUMNS = 20
HIGH_MISSING = 0.5
MIXED_LOW, MIXED_HIGH = 0.05, 0.95
OUTLIER_IQR = 3.0
OUTLIER_MIN_VALUES = 20
EARLIEST_YEAR = 1800
EXTRA_NA = ["-", "—", "..", "n.a.", "N.A."]

DATE_NAME = re.compile(r"(^|[_\s-])(date|time|timestamp|day|month|year|period)($|[_\s-])|date|year", re.IGNORECASE)


@dataclass
class CheckResult:
    key: str
    severity: str
    outcome: str
    message: str
    details: dict[str, Any] = field(default_factory=dict)
    distribution_id: str | None = None

    def for_distribution(self, distribution_id: str | None, entry: str | None = None) -> CheckResult:
        self.distribution_id = distribution_id
        if entry is not None:
            self.details = {"entry": entry[:200]} | self.details
        return self


def _names(columns: list[str]) -> list[str]:
    return [c[:100] for c in columns[:MAX_LISTED_COLUMNS]]


# ── Metadata checks ──────────────────────────────────────────────────────────

REQUIRED_FIELDS = ("title", "summary", "description")
RECOMMENDED_FIELDS = {
    "temporalCoverage": ("temporal_start", "temporal_end", "temporal_coverage_note"),
    "geographicCoverage": ("geographic_coverage",),
    "creatorOrPublisher": ("creator_name", "publisher_name"),
    "methodology": ("extraction_method", "transformation_process", "cleaning_procedures"),
    "dataDictionary": ("data_dictionary",),
}


def _filled(value: Any) -> bool:
    if value is None:
        return False
    if isinstance(value, str):
        return bool(value.strip())
    if isinstance(value, list | dict):
        return bool(value)
    return True


def metadata_completeness(dataset: dict[str, Any], source_count: int) -> CheckResult:
    missing = [f for f in REQUIRED_FIELDS if not _filled(dataset.get(f))]
    if source_count == 0:
        missing.append("sources")
    if missing:
        return CheckResult("metadata_completeness", REQUIRED, FAIL, "metadata_missing_required", {"fields": missing})
    recommended = [k for k, cols in RECOMMENDED_FIELDS.items() if not any(_filled(dataset.get(c)) for c in cols)]
    if recommended:
        return CheckResult(
            "metadata_completeness", REQUIRED, WARN, "metadata_missing_recommended", {"fields": recommended}
        )
    return CheckResult("metadata_completeness", REQUIRED, PASS, "metadata_complete")


def license_information(dataset: dict[str, Any]) -> CheckResult:
    lid = (dataset.get("license_id") or "").strip()
    if not lid:
        return CheckResult("license_information", REQUIRED, FAIL, "licence_missing")
    if lid == "unknown":
        return CheckResult("license_information", REQUIRED, FAIL, "licence_unknown")
    if lid == "custom" and not any(
        _filled(dataset.get(k)) for k in ("license_name", "license_url", "redistribution_notes")
    ):
        return CheckResult("license_information", REQUIRED, WARN, "licence_custom_undocumented")
    return CheckResult("license_information", REQUIRED, PASS, "licence_present", {"licence": lid[:100]})


# ── Loading a file for analysis ──────────────────────────────────────────────


@dataclass
class Loaded:
    frame: Any | None  # pandas.DataFrame, or None when the file is not tabular
    encoding: str | None = None  # delimited text only
    sampled: bool = False
    row_count: int | None = None
    ragged_rows: int = 0


def _ragged_rows(path: Path, delimiter: str, encoding: str) -> int:
    """Rows whose field count differs from the header's, among the analysed rows."""
    bad = 0
    with path.open(newline="", encoding=encoding, errors="replace") as f:
        reader = csv.reader(f, delimiter=delimiter)
        header = next(reader, None)
        if header is None:
            return 0
        width = len(header)
        for n, row in enumerate(reader):
            if n >= MAX_ANALYSIS_ROWS:
                break
            if row and len(row) != width:
                bad += 1
    return bad


def load_frame(path: Path, ext: str) -> Loaded:
    """Read up to MAX_ANALYSIS_ROWS rows. Raises OutcomeError("file_unreadable") when the file cannot be parsed."""
    import pandas as pd

    if ext in ("csv", "tsv"):
        delimiter = "," if ext == "csv" else "\t"
        encoding, _ = _encoding(path)
        try:
            frame = pd.read_csv(
                path,
                sep=delimiter,
                nrows=MAX_ANALYSIS_ROWS,
                encoding=encoding,
                encoding_errors="replace",
                on_bad_lines="skip",
                low_memory=False,
                na_values=EXTRA_NA,
            )
        except (ValueError, pd.errors.ParserError, UnicodeDecodeError) as err:
            raise OutcomeError("file_unreadable") from err
        if frame.shape[1] == 0:
            raise OutcomeError("file_unreadable")
        rows = _count_csv_rows(path, delimiter, encoding)
        return Loaded(
            frame.iloc[:, :MAX_COLUMNS],
            encoding=encoding,
            sampled=rows > MAX_ANALYSIS_ROWS,
            row_count=rows,
            ragged_rows=_ragged_rows(path, delimiter, encoding),
        )
    if ext in ("json", "geojson"):
        try:
            with path.open(encoding="utf-8-sig") as f:
                data = json.load(f)
        except (ValueError, UnicodeDecodeError) as err:
            raise OutcomeError("file_unreadable") from err
        features = data.get("features") if isinstance(data, dict) else None
        if isinstance(data, dict) and data.get("type") == "FeatureCollection" and isinstance(features, list):
            records = [f.get("properties") or {} for f in data["features"] if isinstance(f, dict)]
        elif isinstance(data, list):
            records = data
        else:
            return Loaded(None)
        rows = [r for r in records[:MAX_ANALYSIS_ROWS] if isinstance(r, dict)]
        if not rows:
            return Loaded(None, row_count=len(records))
        frame = pd.DataFrame.from_records(rows).iloc[:, :MAX_COLUMNS]
        return Loaded(frame, sampled=len(records) > MAX_ANALYSIS_ROWS, row_count=len(records))
    if ext == "parquet":
        import pyarrow as pa
        import pyarrow.parquet as pq

        try:
            pf = pq.ParquetFile(path)
            batches, taken = [], 0
            for batch in pf.iter_batches(batch_size=10_000):
                batches.append(batch)
                taken += batch.num_rows
                if taken >= MAX_ANALYSIS_ROWS:
                    break
            table = pa.Table.from_batches(batches) if batches else pf.schema_arrow.empty_table()
            frame = table.to_pandas().head(MAX_ANALYSIS_ROWS)
            total = pf.metadata.num_rows
        except Exception as err:  # noqa: BLE001 - pyarrow raises many types for corrupt files
            raise OutcomeError("file_unreadable") from err
        return Loaded(frame.iloc[:, :MAX_COLUMNS], sampled=total > MAX_ANALYSIS_ROWS, row_count=total)
    if ext == "xlsx":
        import openpyxl

        try:
            wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
        except Exception as err:  # noqa: BLE001 - openpyxl raises many types for corrupt files
            raise OutcomeError("file_unreadable") from err
        try:
            ws = wb.worksheets[0] if wb.worksheets else None
            if ws is None:
                raise OutcomeError("file_unreadable")
            it = ws.iter_rows(values_only=True)
            header = next(it, None)
            if not header or all(h is None for h in header):
                raise OutcomeError("file_unreadable")
            names = [str(h) if h is not None else f"column_{i + 1}" for i, h in enumerate(header)]
            body, total = [], 0
            for row in it:
                if total < MAX_ANALYSIS_ROWS:
                    body.append(row)
                total += 1
            frame = pd.DataFrame.from_records(body, columns=names) if body else pd.DataFrame(columns=names)
            frame = frame.replace(EXTRA_NA, None).infer_objects()
        finally:
            wb.close()
        return Loaded(frame.iloc[:, :MAX_COLUMNS], sampled=total > MAX_ANALYSIS_ROWS, row_count=total)
    raise OutcomeError("file_type_not_allowed")


# ── Data checks ──────────────────────────────────────────────────────────────


def readability(loaded: Loaded) -> CheckResult:
    if loaded.frame is None:
        return CheckResult("file_readability", REQUIRED, WARN, "not_tabular", {"rows": loaded.row_count})
    return CheckResult(
        "file_readability",
        REQUIRED,
        PASS,
        "readable",
        {"rows": loaded.row_count, "columns": int(loaded.frame.shape[1]), "sampled": loaded.sampled},
    )


def encoding(loaded: Loaded) -> CheckResult:
    if loaded.encoding is None:
        return CheckResult("encoding", OPTIONAL, SKIPPED, "not_applicable")
    if loaded.encoding.startswith("utf-8"):
        return CheckResult("encoding", OPTIONAL, PASS, "utf8")
    return CheckResult("encoding", OPTIONAL, WARN, "not_utf8", {"encoding": loaded.encoding})


def _dictionary(dictionary: Any) -> dict[str, str]:
    """Column name -> declared type text, from the dataset's data dictionary."""
    out: dict[str, str] = {}
    if isinstance(dictionary, list):
        for f in dictionary:
            if isinstance(f, dict) and isinstance(f.get("name"), str) and f["name"].strip():
                out[f["name"].strip()] = str(f.get("type") or "")
    return out


def schema_consistency(loaded: Loaded, dictionary: Any) -> CheckResult:
    frame = loaded.frame
    columns = [str(c) for c in frame.columns]
    problems: dict[str, Any] = {}
    unnamed = [c for c in columns if not c.strip() or c.startswith("Unnamed: ")]
    if unnamed:
        problems["unnamedColumns"] = len(unnamed)
    duplicated = sorted({c.split(".")[0] for c in columns if re.search(r"\.\d+$", c) and c.split(".")[0] in columns})
    if duplicated:
        problems["duplicateColumnNames"] = _names(duplicated)
    if loaded.ragged_rows:
        problems["raggedRows"] = loaded.ragged_rows
    declared = _dictionary(dictionary)
    if declared:
        normalized = {c.strip().lower(): c for c in columns}
        missing = [name for name in declared if name.lower() not in normalized]
        undocumented = [c for c in columns if c.strip().lower() not in {n.lower() for n in declared}]
        if missing:
            problems["missingFromFile"] = _names(missing)
        if undocumented:
            problems["notInDictionary"] = _names(undocumented)
    if problems:
        return CheckResult("schema_consistency", OPTIONAL, WARN, "schema_inconsistent", problems)
    return CheckResult(
        "schema_consistency",
        OPTIONAL,
        PASS,
        "schema_matches_dictionary" if declared else "schema_well_formed",
        {"columns": len(columns)},
    )


TYPE_WORDS = {
    "integer": ("int", "integer", "whole", "count", "bigint", "smallint"),
    "number": ("number", "numeric", "float", "double", "decimal", "real", "percent", "percentage"),
    "date": ("date", "datetime", "timestamp", "time"),
    "boolean": ("bool", "boolean", "yes/no", "flag"),
    "string": ("string", "text", "str", "category", "categorical", "varchar", "char", "code", "name"),
}


def declared_kind(text: str) -> str | None:
    t = text.strip().lower()
    for kind, words in TYPE_WORDS.items():
        if t in words or t.split("(")[0].strip() in words:
            return kind
    return None


def _found_kind(series: Any) -> str:
    import pandas as pd

    s = series.dropna()
    if s.empty:
        return "empty"
    if pd.api.types.is_bool_dtype(s):
        return "boolean"
    if pd.api.types.is_integer_dtype(s):
        return "integer"
    if pd.api.types.is_float_dtype(s):
        return "integer" if (s % 1 == 0).all() else "number"
    if pd.api.types.is_datetime64_any_dtype(s):
        return "date"
    return "string"


def _numeric_share(series: Any) -> float:
    import pandas as pd

    s = series.dropna()
    if s.empty:
        return 0.0
    converted = pd.to_numeric(s.astype(str).str.replace(",", "", regex=False).str.strip(), errors="coerce")
    return float(converted.notna().mean())


def column_types(loaded: Loaded, dictionary: Any) -> CheckResult:
    frame = loaded.frame
    mismatches, mixed = [], []
    declared = {k.lower(): v for k, v in _dictionary(dictionary).items()}
    for col in frame.columns:
        series = frame[col]
        found = _found_kind(series)
        if found == "string":
            share = _numeric_share(series)
            if MIXED_LOW < share < MIXED_HIGH:
                mixed.append(str(col))
        want = declared_kind(declared.get(str(col).strip().lower(), ""))
        if want is None or found == "empty":
            continue
        compatible = want == found or (want == "number" and found == "integer")
        if want == "date" and found == "string":
            compatible = _date_share(series) >= MIXED_HIGH
        if want in ("integer", "number") and found == "string":
            compatible = _numeric_share(series) >= MIXED_HIGH  # numbers stored with separators
        if not compatible:
            mismatches.append({"name": str(col)[:100], "declared": want, "found": found})
    details: dict[str, Any] = {}
    if mismatches:
        details["mismatches"] = mismatches[:MAX_LISTED_COLUMNS]
    if mixed:
        details["mixedColumns"] = _names(mixed)
    if details:
        return CheckResult("column_types", OPTIONAL, WARN, "types_inconsistent", details)
    return CheckResult("column_types", OPTIONAL, PASS, "types_match_dictionary" if declared else "types_consistent", {})


def missing_values(loaded: Loaded) -> CheckResult:
    import numpy as np

    frame = loaded.frame
    if frame.shape[0] == 0:
        return CheckResult("missing_values", OPTIONAL, SKIPPED, "no_rows")
    blank = frame.replace(r"^\s*$", np.nan, regex=True)
    share = blank.isna().mean()
    empty = [str(c) for c, v in share.items() if v >= 1.0]
    high = [
        {"name": str(c)[:100], "percent": round(float(v) * 100, 1)} for c, v in share.items() if HIGH_MISSING < v < 1
    ]
    overall = round(float(blank.isna().to_numpy().mean()) * 100, 1)
    if empty or high:
        details: dict[str, Any] = {"overallPercent": overall}
        if empty:
            details["emptyColumns"] = _names(empty)
        if high:
            details["mostlyMissing"] = high[:MAX_LISTED_COLUMNS]
        return CheckResult("missing_values", OPTIONAL, WARN, "missing_values_high", details)
    return CheckResult("missing_values", OPTIONAL, PASS, "missing_values_low", {"overallPercent": overall})


def duplicate_records(loaded: Loaded) -> CheckResult:
    frame = loaded.frame
    if frame.shape[0] == 0:
        return CheckResult("duplicate_records", OPTIONAL, SKIPPED, "no_rows")
    try:
        count = int(frame.duplicated().sum())
    except TypeError:  # unhashable cells (nested JSON): compare their text form
        count = int(frame.astype(str).duplicated().sum())
    if count:
        pct = round(count / frame.shape[0] * 100, 1)
        return CheckResult("duplicate_records", OPTIONAL, WARN, "duplicate_rows", {"count": count, "percent": pct})
    return CheckResult("duplicate_records", OPTIONAL, PASS, "no_duplicates")


def _date_share(series: Any) -> float:
    import pandas as pd

    s = series.dropna().astype(str).str.strip()
    s = s[s != ""]
    if s.empty:
        return 0.0
    parsed = pd.to_datetime(s, errors="coerce", format="mixed", dayfirst=False)
    return float(parsed.notna().mean())


def date_validity(loaded: Loaded, dictionary: Any, now: datetime | None = None) -> CheckResult:
    import pandas as pd

    frame = loaded.frame
    now = now or datetime.now(UTC)
    declared = {k.lower(): declared_kind(v) for k, v in _dictionary(dictionary).items()}
    checked, problems = 0, []
    for col in frame.columns:
        name = str(col)
        series = frame[col].dropna()
        if series.empty:
            continue
        is_declared_date = declared.get(name.strip().lower()) == "date"
        if pd.api.types.is_datetime64_any_dtype(series):
            parsed, invalid = series, 0
        elif pd.api.types.is_integer_dtype(series) or pd.api.types.is_float_dtype(series):
            if not re.search(r"year", name, re.IGNORECASE):
                continue
            checked += 1
            years = series.astype(float)
            out = int(((years < EARLIEST_YEAR) | (years > now.year + 1) | (years % 1 != 0)).sum())
            if out:
                problems.append({"name": name[:100], "outOfRange": out})
            continue
        elif is_declared_date or (DATE_NAME.search(name) and _date_share(series) >= 0.5):
            text = series.astype(str).str.strip()
            text = text[text != ""]
            parsed = pd.to_datetime(text, errors="coerce", format="mixed")
            invalid = int(parsed.isna().sum())
            parsed = parsed.dropna()
        else:
            continue
        checked += 1
        if getattr(parsed.dt, "tz", None) is not None:
            parsed = parsed.dt.tz_convert(None)
        upper = pd.Timestamp(now.replace(tzinfo=None) + timedelta(days=366))
        lower = pd.Timestamp(year=EARLIEST_YEAR, month=1, day=1)
        out = int(((parsed > upper) | (parsed < lower)).sum())
        if invalid or out:
            problems.append({"name": name[:100], "unparseable": invalid, "outOfRange": out})
    if checked == 0:
        return CheckResult("date_validity", OPTIONAL, SKIPPED, "no_date_columns")
    if problems:
        return CheckResult("date_validity", OPTIONAL, WARN, "dates_invalid", {"columns": problems[:MAX_LISTED_COLUMNS]})
    return CheckResult("date_validity", OPTIONAL, PASS, "dates_valid", {"columns": checked})


def numeric_anomalies(loaded: Loaded) -> CheckResult:
    import numpy as np
    import pandas as pd

    frame = loaded.frame
    checked, flagged, too_few = 0, [], 0
    for col in frame.columns:
        series = frame[col]
        if pd.api.types.is_bool_dtype(series) or not pd.api.types.is_numeric_dtype(series):
            continue
        values = series.astype(float)
        infinite = int(np.isinf(values).sum())
        finite = values[np.isfinite(values)]
        if len(finite) < OUTLIER_MIN_VALUES:
            too_few += 1
            if infinite:
                flagged.append({"name": str(col)[:100], "outliers": 0, "infinite": infinite})
            continue
        checked += 1
        q1, q3 = finite.quantile(0.25), finite.quantile(0.75)
        iqr = q3 - q1
        outliers = 0
        if iqr > 0 and math.isfinite(iqr):
            outliers = int(((finite < q1 - OUTLIER_IQR * iqr) | (finite > q3 + OUTLIER_IQR * iqr)).sum())
        if outliers or infinite:
            flagged.append({"name": str(col)[:100], "outliers": outliers, "infinite": infinite})
    if checked == 0 and not flagged:
        # Numeric columns with too few values for quartiles are not "no numeric columns".
        return CheckResult(
            "numeric_anomalies", OPTIONAL, SKIPPED, "too_few_values" if too_few else "no_numeric_columns"
        )
    if flagged:
        return CheckResult(
            "numeric_anomalies", OPTIONAL, WARN, "numeric_outliers", {"columns": flagged[:MAX_LISTED_COLUMNS]}
        )
    return CheckResult("numeric_anomalies", OPTIONAL, PASS, "no_numeric_outliers", {"columns": checked})


TABULAR_KEYS = (
    "schema_consistency",
    "column_types",
    "missing_values",
    "duplicate_records",
    "date_validity",
    "numeric_anomalies",
)


def data_checks(loaded: Loaded, dictionary: Any) -> list[CheckResult]:
    """Readability, encoding and every tabular check for one loaded file."""
    results = [readability(loaded), encoding(loaded)]
    if loaded.frame is None:
        results += [CheckResult(k, OPTIONAL, SKIPPED, "not_tabular") for k in TABULAR_KEYS]
        return results
    results += [
        schema_consistency(loaded, dictionary),
        column_types(loaded, dictionary),
        missing_values(loaded),
        duplicate_records(loaded),
        date_validity(loaded, dictionary),
        numeric_anomalies(loaded),
    ]
    return results


def skipped_file(code: str, details: dict[str, Any] | None = None) -> list[CheckResult]:
    """Results for a file that could not be analysed at all (too large, no download link…)."""
    return [CheckResult("file_readability", REQUIRED, SKIPPED, code, details or {})]


def summarize(results: list[CheckResult]) -> dict[str, int]:
    counts = {"checks": len(results), "passed": 0, "warnings": 0, "failed": 0, "skipped": 0, "errors": 0}
    names = {PASS: "passed", WARN: "warnings", FAIL: "failed", SKIPPED: "skipped", ERROR: "errors"}
    for r in results:
        counts[names[r.outcome]] += 1
    counts["requiredFailed"] = sum(1 for r in results if r.severity == REQUIRED and r.outcome in (FAIL, ERROR))
    return counts
