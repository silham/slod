"""Job handlers, keyed by the job types the web app enqueues (src/server/lib/jobs.ts JOB_TYPES).

A handler does its slow work (fetching, scanning, parsing) with no database
transaction open, then returns an Outcome. The loop applies the outcome's
database writes and marks the job SUCCEEDED in one fenced transaction.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any, Protocol

import psycopg

from ..config import Config


@dataclass
class Outcome:
    result: dict[str, Any]
    apply: Callable[[psycopg.Connection], None] | None = None


@dataclass
class Context:
    config: Config
    conn: psycopg.Connection
    services: dict[str, Any] = field(default_factory=dict)


class Handler(Protocol):
    def run(self, ctx: Context, payload: dict[str, Any]) -> Outcome: ...

    def on_dead(self, payload: dict[str, Any], error_code: str) -> Callable[[psycopg.Connection], None] | None: ...


REGISTRY: dict[str, Handler] = {}


def register(job_type: str) -> Callable[[type], type]:
    def wrap(cls: type) -> type:
        REGISTRY[job_type] = cls()
        return cls

    return wrap


def load_all() -> dict[str, Handler]:
    # Importing a module registers its handler.
    from . import availability_check, dataset_validate, file_validate, repo_inspect  # noqa: F401

    return REGISTRY
