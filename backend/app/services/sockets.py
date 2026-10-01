"""Open WebSockets per login session, so signing out closes them at once."""

from __future__ import annotations

from typing import Protocol


class Closable(Protocol):
    async def close(self, code: int) -> None: ...


class SessionSockets:
    def __init__(self) -> None:
        self._by_session: dict[str, set[Closable]] = {}

    def add(self, session_key: str, socket: Closable) -> None:
        self._by_session.setdefault(session_key, set()).add(socket)

    def remove(self, session_key: str, socket: Closable) -> None:
        sockets = self._by_session.get(session_key)
        if sockets is not None:
            sockets.discard(socket)
            if not sockets:
                del self._by_session[session_key]

    async def close_session(self, session_key: str, code: int) -> None:
        for socket in list(self._by_session.pop(session_key, set())):
            await socket.close(code)
