"""Checks for uploaded data files (spec §8.2, §17).

Everything here runs on untrusted bytes, so the rules are allowlists:

* the extension must be a supported data format;
* the content signature (libmagic plus format-specific magic bytes) must match
  that extension, and executables are rejected whatever their name;
* archives (ZIP, and XLSX which is a ZIP) are checked against entry-count,
  total-size, compression-ratio and nesting limits before anything is
  decompressed, and paths that could escape a directory are rejected;
* the file must parse as data, and a small report (columns, row count,
  sample rows) is produced.

Failures raise OutcomeError with a code the web app translates
(Submit.errors.*). Nothing is ever executed, and archives are never extracted
to disk under their own names.
"""

from __future__ import annotations

import csv
import io
import json
import tempfile
import zipfile
from dataclasses import dataclass
from pathlib import Path, PurePosixPath
from typing import Any

from ..errors import OutcomeError

DATA_EXTENSIONS = {"csv", "tsv", "json", "geojson", "xlsx", "parquet"}
ALLOWED_EXTENSIONS = DATA_EXTENSIONS | {"zip"}
ARCHIVE_EXTENSIONS = {"zip", "gz", "tgz", "tar", "bz2", "xz", "7z", "rar", "zst"}

EXECUTABLE_MIMES = {
    "application/x-dosexec",
    "application/x-executable",
    "application/x-pie-executable",
    "application/x-sharedlib",
    "application/x-mach-binary",
    "application/x-msdownload",
    "application/vnd.microsoft.portable-executable",
    "application/java-archive",
    "application/x-shellscript",
    "text/x-shellscript",
    "text/x-python",
    "text/x-perl",
    "text/x-php",
    "text/html",
}
TEXT_MIMES = {"text/plain", "text/csv", "application/csv", "text/x-csv", "text/tab-separated-values"}
JSON_MIMES = {"application/json", "application/geo+json", "text/plain"}
ZIP_MIMES = {"application/zip", "application/x-zip-compressed"}
XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
XLSX_MIMES = {XLSX_MIME, "application/octet-stream"} | ZIP_MIMES
PARQUET_MIMES = {"application/vnd.apache.parquet", "application/x-parquet", "application/octet-stream"}

SAMPLE_ROWS = 5
TYPE_ROWS = 1000
MAX_COLUMNS = 500
MAX_CELL = 200
ROW_COUNT_CAP = 50_000_000
SNIFF_BYTES = 64 * 1024


# ClamAV stops scanning past its limits and (unless AlertExceedsMax is on)
# reports the file clean. Archive limits therefore stay inside clamd's
# defaults: MaxFileSize 100M per embedded file, MaxScanSize 400M per scan.
CLAMD_MAX_FILE = 100 * 1024 * 1024
CLAMD_MAX_SCAN = 400 * 1024 * 1024


@dataclass(frozen=True)
class ArchiveLimits:
    max_entries: int = 1000
    max_total_uncompressed: int = CLAMD_MAX_SCAN
    max_entry_uncompressed: int = CLAMD_MAX_FILE
    max_ratio: int = 100
    max_depth: int = 1


def extension(name: str) -> str | None:
    suffix = PurePosixPath(name.replace("\\", "/")).suffix.lower().lstrip(".")
    return suffix or None


def detect_mime(path: Path) -> str:
    import magic

    return magic.from_file(str(path), mime=True) or "application/octet-stream"


# ── Signature ────────────────────────────────────────────────────────────────


def check_signature(path: Path, ext: str, mime: str) -> None:
    """The content must be what the extension claims. Raises file_content_mismatch."""
    if ext not in ALLOWED_EXTENSIONS:
        raise OutcomeError("file_type_not_allowed")
    if mime in EXECUTABLE_MIMES:
        raise OutcomeError("file_content_mismatch")
    head = _head(path)
    if ext in ("csv", "tsv"):
        if mime not in TEXT_MIMES or b"\0" in head:
            raise OutcomeError("file_content_mismatch")
    elif ext in ("json", "geojson"):
        if mime not in JSON_MIMES or b"\0" in head or not head.lstrip(b"\xef\xbb\xbf \t\r\n").startswith((b"{", b"[")):
            raise OutcomeError("file_content_mismatch")
    elif ext == "parquet":
        if mime not in PARQUET_MIMES or not _is_parquet(path):
            raise OutcomeError("file_content_mismatch")
    elif ext == "xlsx":
        if mime not in XLSX_MIMES or not zipfile.is_zipfile(path):
            raise OutcomeError("file_content_mismatch")
    elif ext == "zip":
        if mime not in ZIP_MIMES or not zipfile.is_zipfile(path):
            raise OutcomeError("file_content_mismatch")


def _head(path: Path) -> bytes:
    with path.open("rb") as f:
        return f.read(SNIFF_BYTES)


def _is_parquet(path: Path) -> bool:
    size = path.stat().st_size
    if size < 12:
        return False
    with path.open("rb") as f:
        start = f.read(4)
        f.seek(-4, io.SEEK_END)
        end = f.read(4)
    return start == b"PAR1" and end == b"PAR1"


# ── Archives ─────────────────────────────────────────────────────────────────


def check_archive(path: Path, limits: ArchiveLimits, *, xlsx: bool = False) -> list[zipfile.ZipInfo]:
    """Validate a ZIP's directory without decompressing anything. Returns its file entries.

    Declared sizes can be trusted as an upper bound: Python's zipfile stops a
    member's output at its declared size and fails the CRC check on a mismatch.
    """
    try:
        with zipfile.ZipFile(path) as zf:
            infos = zf.infolist()
    except (zipfile.BadZipFile, OSError) as err:
        raise OutcomeError("file_unreadable") from err
    if len(infos) > limits.max_entries:
        raise OutcomeError("archive_too_many_entries")
    total = 0
    files: list[zipfile.ZipInfo] = []
    for info in infos:
        name = info.filename
        parts = PurePosixPath(name.replace("\\", "/")).parts
        if name.startswith(("/", "\\")) or ".." in parts or (parts and ":" in parts[0]):
            raise OutcomeError("archive_unsafe_path")
        if info.flag_bits & 0x1:  # encrypted
            raise OutcomeError("file_unreadable")
        if info.is_dir():
            continue
        total += info.file_size
        if info.file_size > limits.max_entry_uncompressed or total > limits.max_total_uncompressed:
            raise OutcomeError("archive_too_large")
        if info.file_size > limits.max_ratio * max(info.compress_size, 1) and info.file_size > 1024 * 1024:
            raise OutcomeError("archive_too_large")
        if not xlsx and extension(name) in ARCHIVE_EXTENSIONS and limits.max_depth <= 1:
            raise OutcomeError("archive_nested")
        files.append(info)
    if xlsx and not any(i.filename == "xl/workbook.xml" for i in files):
        raise OutcomeError("file_content_mismatch")
    return files


def _is_metadata_entry(name: str) -> bool:
    p = PurePosixPath(name)
    return p.name.startswith(".") or "__MACOSX" in p.parts


# ── Readability and report ───────────────────────────────────────────────────


def _cell(value: Any) -> str | None:
    if value is None:
        return None
    try:
        import pandas as pd

        if pd.isna(value):
            return None
    except (TypeError, ValueError):
        pass
    text = str(value)
    return text if len(text) <= MAX_CELL else text[: MAX_CELL - 1] + "…"


def _simple_type(dtype: Any) -> str:
    kind = getattr(dtype, "kind", "O")
    return {"i": "integer", "u": "integer", "f": "number", "b": "boolean", "M": "date"}.get(kind, "string")


def _frame_report(frame: Any, row_count: int | None) -> dict[str, Any]:
    frame = frame.iloc[:, :MAX_COLUMNS]
    columns = [{"name": str(name), "type": _simple_type(frame[name].dtype)} for name in frame.columns]
    sample = [[_cell(v) for v in row] for row in frame.head(SAMPLE_ROWS).itertuples(index=False, name=None)]
    return {"columns": columns, "rowCount": row_count, "sample": sample}


def _count_csv_rows(path: Path, delimiter: str, encoding: str) -> int:
    with path.open(newline="", encoding=encoding, errors="replace") as f:
        reader = csv.reader(f, delimiter=delimiter)
        count = -1  # header
        for count, _ in enumerate(reader):
            if count >= ROW_COUNT_CAP:
                break
    return max(count, 0)


def _encoding(path: Path) -> tuple[str, list[str]]:
    head = _head(path)
    try:
        head.decode("utf-8-sig")
        return "utf-8-sig", []
    except UnicodeDecodeError as err:
        if err.start > len(head) - 4:  # a multi-byte character cut by the sniff window
            return "utf-8-sig", []
        return "cp1252", ["not_utf8"]


def read_delimited(path: Path, delimiter: str) -> dict[str, Any]:
    import pandas as pd

    encoding, warnings = _encoding(path)
    try:
        frame = pd.read_csv(
            path, sep=delimiter, nrows=TYPE_ROWS, encoding=encoding, on_bad_lines="error", low_memory=False
        )
    except (ValueError, pd.errors.ParserError, UnicodeDecodeError) as err:
        raise OutcomeError("file_unreadable") from err
    if frame.shape[1] == 0:
        raise OutcomeError("file_unreadable")
    report = _frame_report(frame, _count_csv_rows(path, delimiter, encoding))
    report["warnings"] = warnings
    return report


def read_json(path: Path) -> dict[str, Any]:
    import pandas as pd

    try:
        with path.open(encoding="utf-8-sig") as f:
            data = json.load(f)
    except (ValueError, UnicodeDecodeError) as err:
        raise OutcomeError("file_unreadable") from err
    if isinstance(data, dict) and data.get("type") == "FeatureCollection" and isinstance(data.get("features"), list):
        records = [f.get("properties") or {} for f in data["features"] if isinstance(f, dict)]
    elif isinstance(data, list):
        records = data
    else:
        return {"columns": [], "rowCount": None, "sample": [], "warnings": ["not_tabular"]}
    rows = [r for r in records[:TYPE_ROWS] if isinstance(r, dict)]
    if not rows:
        return {"columns": [], "rowCount": len(records), "sample": [], "warnings": ["not_tabular"]}
    report = _frame_report(pd.DataFrame.from_records(rows), len(records))
    report["warnings"] = []
    return report


def read_parquet(path: Path) -> dict[str, Any]:
    import pyarrow.parquet as pq

    try:
        pf = pq.ParquetFile(path)
        first = next(pf.iter_batches(batch_size=TYPE_ROWS), None)
        frame = first.to_pandas() if first is not None else pf.schema_arrow.empty_table().to_pandas()
        rows = pf.metadata.num_rows
    except Exception as err:  # noqa: BLE001 - pyarrow raises many types for corrupt files
        raise OutcomeError("file_unreadable") from err
    report = _frame_report(frame, rows)
    report["warnings"] = []
    return report


def read_xlsx(path: Path) -> dict[str, Any]:
    import openpyxl
    import pandas as pd

    try:
        wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    except Exception as err:  # noqa: BLE001 - openpyxl raises many types for corrupt files
        raise OutcomeError("file_unreadable") from err
    try:
        ws = wb.worksheets[0] if wb.worksheets else None
        if ws is None:
            raise OutcomeError("file_unreadable")
        rows_iter = ws.iter_rows(values_only=True)
        header = next(rows_iter, None)
        if not header or all(h is None for h in header):
            raise OutcomeError("file_unreadable")
        names = [str(h) if h is not None else f"column_{i + 1}" for i, h in enumerate(header)]
        body: list[tuple[Any, ...]] = []
        count = 0
        for row in rows_iter:
            if count < TYPE_ROWS:
                body.append(row)
            count += 1
            if count >= ROW_COUNT_CAP:
                break
        frame = pd.DataFrame.from_records(body, columns=names) if body else pd.DataFrame(columns=names)
        frame = frame.infer_objects()
        report = _frame_report(frame, count)
        report["warnings"] = ["more_sheets"] if len(wb.worksheets) > 1 else []
        return report
    finally:
        wb.close()


def read_data(path: Path, ext: str) -> dict[str, Any]:
    if ext == "csv":
        return read_delimited(path, ",")
    if ext == "tsv":
        return read_delimited(path, "\t")
    if ext in ("json", "geojson"):
        return read_json(path)
    if ext == "parquet":
        return read_parquet(path)
    if ext == "xlsx":
        return read_xlsx(path)
    raise OutcomeError("file_type_not_allowed")


def read_archive(
    path: Path, entries: list[zipfile.ZipInfo], limits: ArchiveLimits, detect=detect_mime
) -> dict[str, Any]:
    """Check each data file inside a ZIP. Entries are copied to anonymous temp files, never by their own names."""
    data_entries = [
        i for i in entries if extension(i.filename) in DATA_EXTENSIONS and not _is_metadata_entry(i.filename)
    ]
    if not data_entries:
        raise OutcomeError("archive_no_data")
    reports = []
    with zipfile.ZipFile(path) as zf, tempfile.TemporaryDirectory() as tmp:
        for n, info in enumerate(data_entries):
            ext = extension(info.filename) or ""
            target = Path(tmp) / f"entry-{n}.{ext}"
            with zf.open(info) as src, target.open("wb") as out:
                while chunk := src.read(1024 * 1024):
                    out.write(chunk)
            if ext == "xlsx":
                check_archive(target, limits, xlsx=True)
            check_signature(target, ext, detect(target))
            entry = read_data(target, ext)
            entry["name"] = info.filename[:300]
            entry["format"] = ext
            reports.append(entry)
            target.unlink()
    skipped = len([i for i in entries if i not in data_entries and not _is_metadata_entry(i.filename)])
    return {"entries": reports[:50], "entryCount": len(reports), "warnings": ["unsupported_entries"] if skipped else []}
