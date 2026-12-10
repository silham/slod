"""file.validate end to end against the database, with in-memory storage and scanner."""

from __future__ import annotations

import os
from collections.abc import Iterator

import psycopg
import pytest
from psycopg.types.json import Jsonb

from slod_worker import queue
from slod_worker.config import Config
from slod_worker.jobs import load_all
from slod_worker.loop import run_one
from tests.conftest import require_db
from tests.fakes import FakeScanner, FakeStore
from tests.test_file_checks import CSV, EXE

pytestmark = pytest.mark.db

DB_URL = os.environ.get("DATABASE_URL", "")


@pytest.fixture
def conn() -> Iterator[psycopg.Connection]:
    if not DB_URL:
        require_db("DATABASE_URL not set")
    c = queue.connect(DB_URL)
    yield c
    c.close()


@pytest.fixture
def submission(conn: psycopg.Connection) -> Iterator[str]:
    user = conn.execute("SELECT id FROM users ORDER BY created_at LIMIT 1").fetchone()
    if user is None:
        require_db("needs at least one user (run the seed or pnpm e2e:users)")
    row = conn.execute(
        """INSERT INTO submissions (type, submitter_id, updated_at)
           VALUES ('DIRECT_UPLOAD', %s, now() AT TIME ZONE 'UTC') RETURNING id::text""",
        (user["id"],),
    ).fetchone()
    yield row["id"]
    conn.execute("DELETE FROM jobs WHERE payload->>'submissionId' = %s", (row["id"],))
    conn.execute("DELETE FROM submissions WHERE id = %s", (row["id"],))


def add_file(conn: psycopg.Connection, sid: str, ext: str, size: int) -> tuple[str, str]:
    fid = conn.execute("SELECT gen_random_uuid()::text AS id").fetchone()["id"]
    key = f"quarantine/{sid}/{fid}.{ext}"
    conn.execute(
        """INSERT INTO submission_files (id, submission_id, original_name, storage_key, byte_size, status, updated_at)
           VALUES (%s, %s, %s, %s, %s, 'QUARANTINED', now() AT TIME ZONE 'UTC')""",
        (fid, sid, f"upload.{ext}", key, size),
    )
    conn.execute(
        """INSERT INTO jobs (type, payload, max_attempts, updated_at)
           VALUES ('file.validate', %s, 2, now() AT TIME ZONE 'UTC')""",
        (Jsonb({"fileId": fid, "submissionId": sid}),),
    )
    return fid, key


def run(conn: psycopg.Connection, store: FakeStore, scanner: FakeScanner) -> str | None:
    config = Config(database_url=DB_URL, worker_id="test-file-validate")
    handlers = {"file.validate": load_all()["file.validate"]}
    return run_one(conn, config, handlers, {"store": store, "scanner": scanner})


def file_row(conn: psycopg.Connection, fid: str) -> dict:
    return conn.execute("SELECT * FROM submission_files WHERE id = %s", (fid,)).fetchone()


def job_row(conn: psycopg.Connection, fid: str) -> dict:
    return conn.execute("SELECT * FROM jobs WHERE payload->>'fileId' = %s", (fid,)).fetchone()


def test_clean_csv_is_accepted_and_promoted(conn: psycopg.Connection, submission: str) -> None:
    fid, key = add_file(conn, submission, "csv", len(CSV))
    store, scanner = FakeStore({key: CSV}), FakeScanner()
    assert run(conn, store, scanner) == "SUCCEEDED"
    row = file_row(conn, fid)
    assert row["status"] == "ACCEPTED" and row["rejection_reason"] is None
    assert row["storage_key"] == f"datasets/{submission}/{fid}.csv"
    assert row["report"]["rowCount"] == 3 and row["report"]["format"] == "csv"
    assert len(row["checksum_sha256"]) == 64
    assert scanner.scanned == 1
    assert set(store.objects) == {row["storage_key"]}  # quarantine copy removed


def test_renamed_executable_is_rejected_and_deleted(conn: psycopg.Connection, submission: str) -> None:
    fid, key = add_file(conn, submission, "csv", len(EXE))
    store = FakeStore({key: EXE})
    assert run(conn, store, FakeScanner()) == "SUCCEEDED"  # the job ran; the file failed
    row = file_row(conn, fid)
    assert row["status"] == "REJECTED" and row["rejection_reason"] == "file_content_mismatch"
    assert store.objects == {}


def test_infected_file_is_rejected(conn: psycopg.Connection, submission: str) -> None:
    data = b"name,note\nx," + FakeScanner.EICAR + b"\n"
    fid, key = add_file(conn, submission, "csv", len(data))
    store = FakeStore({key: data})
    run(conn, store, FakeScanner())
    row = file_row(conn, fid)
    assert row["status"] == "REJECTED" and row["rejection_reason"] == "file_infected"
    assert store.objects == {}


def test_size_mismatch_is_rejected(conn: psycopg.Connection, submission: str) -> None:
    fid, key = add_file(conn, submission, "csv", len(CSV) + 10)
    run(conn, FakeStore({key: CSV}), FakeScanner())
    assert file_row(conn, fid)["rejection_reason"] == "upload_size_mismatch"


def test_scanner_down_never_accepts(conn: psycopg.Connection, submission: str) -> None:
    fid, key = add_file(conn, submission, "csv", len(CSV))
    store, scanner = FakeStore({key: CSV}), FakeScanner(down=True)

    assert run(conn, store, scanner) == "FAILED"  # retried later
    assert file_row(conn, fid)["status"] == "VALIDATING"
    assert key in store.objects

    conn.execute("UPDATE jobs SET run_after = now() AT TIME ZONE 'UTC' WHERE payload->>'fileId' = %s", (fid,))
    assert run(conn, store, scanner) == "DEAD"  # max_attempts = 2
    row = file_row(conn, fid)
    assert row["status"] == "REJECTED" and row["rejection_reason"] == "scan_unavailable"
    assert job_row(conn, fid)["last_error"] == "scan_unavailable"


def test_file_removed_during_validation_is_skipped(conn: psycopg.Connection, submission: str) -> None:
    fid, key = add_file(conn, submission, "csv", len(CSV))
    conn.execute("DELETE FROM submission_files WHERE id = %s", (fid,))
    assert run(conn, FakeStore({key: CSV}), FakeScanner()) == "SUCCEEDED"
    assert job_row(conn, fid)["result"] == {"outcome": "skipped", "reason": "file_missing"}


class SwappingStore(FakeStore):
    """Replaces the quarantine object right after it is downloaded, as a client
    holding a still-valid presigned PUT could."""

    def __init__(self, objects: dict[str, bytes], key: str, replacement: bytes) -> None:
        super().__init__(objects)
        self.key, self.replacement = key, replacement

    def download(self, key, dest, max_bytes):  # noqa: ANN001
        size = super().download(key, dest, max_bytes)
        if key == self.key:
            self.objects[key] = self.replacement
        return size


def test_promotes_the_scanned_bytes_not_a_later_overwrite(conn: psycopg.Connection, submission: str) -> None:
    fid, key = add_file(conn, submission, "csv", len(CSV))
    store = SwappingStore({key: CSV}, key, EXE)
    assert run(conn, store, FakeScanner()) == "SUCCEEDED"
    row = file_row(conn, fid)
    assert row["status"] == "ACCEPTED"
    assert store.objects[row["storage_key"]] == CSV
    assert key not in store.objects
