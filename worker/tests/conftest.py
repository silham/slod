"""Shared test setup.

Database tests skip when no database is available, which is convenient
locally. In CI (``CI`` set) a skipped database test would hide a broken
setup, so it fails instead.
"""

from __future__ import annotations

import os

import pytest


def require_db(reason: str) -> None:
    if os.environ.get("CI"):
        pytest.fail(f"database test cannot run in CI: {reason}")
    pytest.skip(reason)
