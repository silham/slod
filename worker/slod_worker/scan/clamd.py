"""Minimal clamd client using the INSTREAM command.

A file is never accepted without a completed scan: if clamd cannot be
reached or returns an error, the job fails (and is retried) instead.
"""

from __future__ import annotations

import socket
import struct
from pathlib import Path
from typing import Protocol

from ..errors import JobError

CHUNK = 64 * 1024


class Scanner(Protocol):
    def scan(self, path: Path) -> str | None:
        """Return the signature name if the file is infected, None if clean. Raise JobError if unsure."""
        ...


class ClamdScanner:
    def __init__(self, host: str, port: int, timeout: float = 300.0) -> None:
        self.host, self.port, self.timeout = host, port, timeout

    def scan(self, path: Path) -> str | None:
        try:
            sock = socket.create_connection((self.host, self.port), timeout=self.timeout)
        except OSError as err:
            raise JobError("scan_unavailable", str(err)) from err
        with sock:
            try:
                sock.sendall(b"zINSTREAM\0")
                with path.open("rb") as f:
                    while chunk := f.read(CHUNK):
                        sock.sendall(struct.pack("!L", len(chunk)) + chunk)
                sock.sendall(struct.pack("!L", 0))
            except OSError:
                # clamd closes the stream early when StreamMaxLength is exceeded; read its reason below.
                pass
            reply = _read_reply(sock)
        return parse_reply(reply)


def _read_reply(sock: socket.socket) -> str:
    data = b""
    try:
        while not data.endswith(b"\0"):
            part = sock.recv(4096)
            if not part:
                break
            data += part
    except OSError as err:
        raise JobError("scan_unavailable", str(err)) from err
    return data.rstrip(b"\0").decode("utf-8", "replace").strip()


def parse_reply(reply: str) -> str | None:
    """``stream: OK`` -> None; ``stream: Sig.Name FOUND`` -> "Sig.Name"; anything else -> JobError."""
    if reply == "stream: OK":
        return None
    if reply.startswith("stream: ") and reply.endswith(" FOUND"):
        return reply[len("stream: ") : -len(" FOUND")] or "unknown"
    if "size limit exceeded" in reply.lower():
        # clamd's StreamMaxLength is below the upload limit: a configuration problem, not the file's fault.
        raise JobError("scan_size_limit", reply, retryable=False)
    raise JobError("scan_unavailable", reply or "empty reply")
