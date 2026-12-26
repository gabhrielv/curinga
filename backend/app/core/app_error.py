"""An error the player hears about, and its envelope. Nothing here knows of a web framework: the
services raise it wherever they run (``core/errors.py`` answers a request with it)."""

from __future__ import annotations

from typing import Any


class AppError(Exception):
    def __init__(self, code: str, status: int = 400, message: str | None = None) -> None:
        super().__init__(message or code)
        self.code = code
        self.status = status
        self.message = message


def error_body(code: str, message: str) -> dict[str, Any]:
    return {"error": {code: {"message": message}}}
