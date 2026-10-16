from __future__ import annotations

import uuid
from collections.abc import Mapping, Sequence
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import Match, MatchAction, Room, RoomHand


async def add_room(db: AsyncSession, room: Room) -> None:
    db.add(room)
    await db.flush()


async def open_rooms(db: AsyncSession) -> Sequence[Room]:
    result = await db.execute(select(Room).where(Room.status == "open"))
    return result.scalars().all()


async def close_room(db: AsyncSession, room_id: uuid.UUID) -> None:
    await db.execute(
        update(Room).where(Room.id == room_id).values(status="closed", closed_at=datetime.now(UTC))
    )


async def update_room_config(
    db: AsyncSession, room_id: uuid.UUID, config: Mapping[str, Any]
) -> None:
    await db.execute(update(Room).where(Room.id == room_id).values(config=dict(config)))


async def room_hands(db: AsyncSession, room_id: uuid.UUID) -> dict[str, list[str]]:
    result = await db.execute(select(RoomHand).where(RoomHand.room_id == room_id))
    return {hand.holder: list(hand.cards) for hand in result.scalars().all()}


async def save_room_hands(
    db: AsyncSession, room_id: uuid.UUID, hands: Mapping[str, Sequence[str]]
) -> None:
    for holder, cards in hands.items():
        stmt = insert(RoomHand).values(room_id=room_id, holder=holder, cards=list(cards))
        await db.execute(
            stmt.on_conflict_do_update(
                index_elements=[RoomHand.room_id, RoomHand.holder], set_={"cards": list(cards)}
            )
        )


async def add_match(db: AsyncSession, match: Match) -> None:
    db.add(match)
    await db.flush()


async def get_match(db: AsyncSession, match_id: uuid.UUID) -> Match | None:
    return await db.get(Match, match_id)


async def in_progress_match(db: AsyncSession, room_id: uuid.UUID) -> Match | None:
    result = await db.execute(
        select(Match)
        .where(Match.room_id == room_id, Match.status == "in_progress")
        .order_by(Match.started_at.desc())
        .limit(1)
    )
    return result.scalar_one_or_none()


async def add_action(
    db: AsyncSession, match_id: uuid.UUID, seq: int, actor: str, action: Mapping[str, Any]
) -> None:
    db.add(MatchAction(match_id=match_id, seq=seq, actor=actor, action=dict(action)))
    await db.flush()


async def actions(db: AsyncSession, match_id: uuid.UUID) -> Sequence[MatchAction]:
    result = await db.execute(
        select(MatchAction).where(MatchAction.match_id == match_id).order_by(MatchAction.seq)
    )
    return result.scalars().all()


async def save_analysis(db: AsyncSession, match_id: uuid.UUID, analysis: Mapping[str, Any]) -> None:
    await db.execute(update(Match).where(Match.id == match_id).values(analysis=dict(analysis)))


async def finish_match(
    db: AsyncSession, match_id: uuid.UUID, status: str, result: Mapping[str, Any] | None
) -> None:
    await db.execute(
        update(Match)
        .where(Match.id == match_id)
        .values(status=status, ended_at=datetime.now(UTC), result=dict(result) if result else None)
    )
