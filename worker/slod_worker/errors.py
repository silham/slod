"""Job failure types.

A *job* fails only on infrastructure problems (database, storage, scanner
unavailable). Expected outcomes such as "repository not found" are results,
written back to the submission with an error code the web app translates.
"""

from __future__ import annotations


class JobError(Exception):
    """Infrastructure failure. Retryable errors are retried with backoff."""

    def __init__(self, code: str, message: str = "", *, retryable: bool = True) -> None:
        super().__init__(message or code)
        self.code = code
        self.retryable = retryable


class OutcomeError(Exception):
    """An expected, user-facing failure: recorded as the job's result, not retried."""

    def __init__(self, code: str, message: str = "") -> None:
        super().__init__(message or code)
        self.code = code
