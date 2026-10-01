"""The error envelope: {"error": {"<CODE>": {"message": "..."}}} for REST and WebSocket."""

from __future__ import annotations

import logging
import re
from collections.abc import Mapping, Sequence
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.messages import message_for, pick_locale

log = logging.getLogger("curinga.errors")

_STATUS_CODES = {
    400: "BAD_REQUEST",
    401: "UNAUTHENTICATED",
    403: "FORBIDDEN",
    404: "NOT_FOUND",
    405: "METHOD_NOT_ALLOWED",
    429: "RATE_LIMITED",
}

# The 422 message names the offending fields as a hint, but a location part can also be a list
# index, a JSON byte offset or a key the client made up: only identifier-like parts are listed.
_FIELD_PART = re.compile(r"[A-Za-z_][A-Za-z0-9_]{0,63}")
_MAX_FIELDS = 10


class AppError(Exception):
    def __init__(self, code: str, status: int = 400, message: str | None = None) -> None:
        super().__init__(message or code)
        self.code = code
        self.status = status
        self.message = message


def error_body(code: str, message: str) -> dict[str, Any]:
    return {"error": {code: {"message": message}}}


def request_locale(request: Request) -> str:
    return pick_locale(
        request.headers.get("accept-language"), getattr(request.state, "user_locale", None)
    )


def _response(
    request: Request,
    code: str,
    status: int,
    message: str | None = None,
    headers: Mapping[str, str] | None = None,
) -> JSONResponse:
    text = message or message_for(code, request_locale(request))
    return JSONResponse(error_body(code, text), status_code=status, headers=headers)


def _field_name(err: Mapping[str, Any]) -> str | None:
    if err.get("type") == "extra_forbidden":  # the location is a key the client made up
        return None
    parts: list[str] = []
    for part in err.get("loc", ())[1:]:  # loc[0] is the source: body, query, path...
        if isinstance(part, int):  # list index or JSON byte offset
            continue
        if not (isinstance(part, str) and _FIELD_PART.fullmatch(part)):  # e.g. a dict key
            break
        parts.append(part)
    return ".".join(parts) or None


def _field_names(errors: Sequence[Mapping[str, Any]]) -> list[str]:
    return sorted({name for err in errors if (name := _field_name(err))})[:_MAX_FIELDS]


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def _app_error(request: Request, exc: AppError) -> JSONResponse:
        return _response(request, exc.code, exc.status, exc.message)

    @app.exception_handler(RequestValidationError)
    async def _validation(request: Request, exc: RequestValidationError) -> JSONResponse:
        base = message_for("VALIDATION_ERROR", request_locale(request))
        fields = _field_names(exc.errors())
        message = f"{base} ({', '.join(fields)})" if fields else base
        return _response(request, "VALIDATION_ERROR", 422, message)

    @app.exception_handler(StarletteHTTPException)
    async def _http(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        code = _STATUS_CODES.get(
            exc.status_code, "INTERNAL_ERROR" if exc.status_code >= 500 else "BAD_REQUEST"
        )
        return _response(request, code, exc.status_code, headers=exc.headers)

    @app.exception_handler(Exception)
    async def _unhandled(request: Request, exc: Exception) -> JSONResponse:
        log.exception("unhandled error", exc_info=exc)
        return _response(request, "INTERNAL_ERROR", 500)
