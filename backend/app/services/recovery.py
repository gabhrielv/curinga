"""On boot: rebuild open rooms and in-progress matches from the event log."""

from __future__ import annotations

import logging

from app.db.models import Room
from app.db.repositories import rooms as repo
from app.db.repositories import users as users_repo
from app.engine.core.types import EngineError
from app.engine.version import RULES_VERSION
from app.services.games import LogDecodeError
from app.services.matches import MatchService, from_the_log
from app.services.room_config import parse_room_config
from app.services.rooms import RoomService
from app.services.runtime import RoomRuntime
from app.services.verification import initial_state

log = logging.getLogger("curinga.recovery")


async def recover(rooms: RoomService, matches: MatchService) -> int:
    """Returns how many rooms were restored."""
    async with rooms.db.session() as session:
        open_rooms = list(await repo.open_rooms(session))
        restored = 0
        for row in open_rooms:
            host = await users_repo.get_user(session, row.host_id)
            match_row = await repo.in_progress_match(session, row.id)
            if match_row is not None and match_row.rules_version != RULES_VERSION:
                # Old rules would re-simulate a different match: end it instead.
                log.warning("aborting match %s played under old rules", match_row.id)
                await repo.finish_match(session, match_row.id, "aborted", None)
                await session.commit()
                match_row = None
            hands = await repo.room_hands(session, row.id)
            actions = list(await repo.actions(session, match_row.id)) if match_row else []
            room = _rebuild_room(row, host.username if host else "?", hands)
            room.send_timeout = rooms.settings.send_timeout_seconds
            if match_row is not None:
                try:
                    room.match = from_the_log(match_row, *initial_state(match_row), actions)
                except (EngineError, LogDecodeError) as exc:
                    # A log that does not replay (a row tampered with): end this match only,
                    # and bring the room back without it. The error names no stored value.
                    log.warning(
                        "aborting match %s: its log does not replay (%s)",
                        match_row.id,
                        type(exc).__name__,
                    )
                    await repo.finish_match(session, match_row.id, "aborted", None)
                    await session.commit()
                else:
                    for slot in room.match.seats:
                        if slot.kind == "user":
                            room.lobby[slot.lobby_index] = slot
            rooms.registry.add(room)
            restored += 1
    for room in rooms.registry.all():
        match = room.running_match()
        if match is not None:
            for slot in match.seats:
                if slot.user_id is not None:
                    matches.on_disconnect(room, slot.user_id)
            async with room.lock:
                await matches.bring_back(room, match)
        rooms.arm_idle(room)
    log.info("recovered %s rooms", restored)
    return restored


def _rebuild_room(row: Room, host_name: str, hands: dict[str, list[str]]) -> RoomRuntime:
    config = parse_room_config(row.config)
    return RoomRuntime(
        id=row.id,
        token_hash=row.token_hash,
        host_id=row.host_id,
        host_name=host_name,
        config=config,
        lobby=[None] * config.seats,
        hands={holder: tuple(cards) for holder, cards in hands.items()},
    )
