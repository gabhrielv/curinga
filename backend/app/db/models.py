from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class User(Base):
    __tablename__ = "users"
    # The DB holds these whatever path writes the row (API, guest cleanup, scripts):
    __table_args__ = (
        # ASCII word characters only, so no lookalike ("admin" spelled with U+0430) can exist.
        CheckConstraint("username ~ '^[A-Za-z0-9_]{3,20}$'", name="username_format"),
        # Guests have no password and every full account has one.
        CheckConstraint("is_guest = (password_hash IS NULL)", name="guest_password"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    username: Mapped[str] = mapped_column(String(20))
    password_hash: Mapped[str | None] = mapped_column(String(255), default=None)
    is_guest: Mapped[bool] = mapped_column()  # no default: callers must say which kind
    locale: Mapped[str] = mapped_column(String(8), default="pt-BR")
    settings: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    last_seen_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


# Usernames keep the case people typed but are unique ignoring case ("Ana" blocks "ana").
Index("uq_users_username_lower", func.lower(User.username), unique=True)


class UserSession(Base):
    __tablename__ = "sessions"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)  # SHA-256 hex of the token
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    last_used_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    user_agent: Mapped[str] = mapped_column(String(255), default="")


GAMES = "('blackjack', 'poker', 'chess')"


class Room(Base):
    __tablename__ = "rooms"
    __table_args__ = (
        CheckConstraint("status IN ('open', 'closed')", name="status"),
        CheckConstraint(f"game IN {GAMES}", name="game"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)  # SHA-256 hex of the link
    host_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    game: Mapped[str] = mapped_column(String(16))
    config: Mapped[dict[str, Any]] = mapped_column(JSONB)
    status: Mapped[str] = mapped_column(String(16), default="open", index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)


class RoomHand(Base):
    """Projection of each seat identity's chaos hand within a room series. Server-only: other
    players' hands are never revealed."""

    __tablename__ = "room_hands"

    room_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("rooms.id", ondelete="CASCADE"), primary_key=True
    )
    holder: Mapped[str] = mapped_column(String(64), primary_key=True)  # "user:<uuid>" | "bot:<n>"
    cards: Mapped[list[str]] = mapped_column(JSONB, default=list)


class Run(Base):
    """A solo run (F4 spec §10.3): its whole state after its last action, which ``run_actions``
    holds one by one."""

    __tablename__ = "runs"
    __table_args__ = (
        CheckConstraint("status IN ('active', 'won', 'lost', 'abandoned')", name="status"),
        CheckConstraint("octet_length(seed) = 16", name="seed_16_bytes"),
        CheckConstraint("commit ~ '^[0-9a-f]{64}$'", name="commit_hex"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    status: Mapped[str] = mapped_column(String(16), default="active")
    creditor: Mapped[str] = mapped_column(String(16))
    ascension: Mapped[int] = mapped_column(default=0)
    infinite: Mapped[int] = mapped_column(default=0)
    seed: Mapped[bytes] = mapped_column(LargeBinary(16))  # secret until the run ends
    commit: Mapped[str] = mapped_column(String(64))  # published at the start
    run_version: Mapped[int] = mapped_column()  # app.engine.version.RUN_VERSION
    version: Mapped[int] = mapped_column(default=0)  # the last action's seq
    state: Mapped[dict[str, Any]] = mapped_column(JSONB)
    result: Mapped[dict[str, Any] | None] = mapped_column(JSONB, default=None)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)


# One run at a time for each account, whatever writes the row.
Index("uq_runs_active_user", Run.user_id, unique=True, postgresql_where=Run.status == "active")


class RunProgress(Base):
    """What an account has unlocked: the highest Ascensão and Infinito it may choose, the titles it
    won, and each boss it beat, with the hardest level for each creditor."""

    __tablename__ = "run_progress"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    ascension: Mapped[int] = mapped_column(default=0)
    infinite: Mapped[int] = mapped_column(default=0)
    titles: Mapped[list[str]] = mapped_column(JSONB, default=list)
    bosses: Mapped[dict[str, dict[str, int]]] = mapped_column(JSONB, default=dict)


class Match(Base):
    __tablename__ = "matches"
    __table_args__ = (
        CheckConstraint("status IN ('in_progress', 'finished', 'aborted')", name="status"),
        CheckConstraint(f"game IN {GAMES}", name="game"),
        CheckConstraint("octet_length(seed) = 16", name="seed_16_bytes"),
        CheckConstraint("seed_commit ~ '^[0-9a-f]{64}$'", name="seed_commit_hex"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    room_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("rooms.id", ondelete="SET NULL"), index=True, default=None
    )
    run_id: Mapped[uuid.UUID | None] = mapped_column(  # a solo run's fight
        ForeignKey("runs.id", ondelete="SET NULL"), index=True, default=None
    )
    game: Mapped[str] = mapped_column(String(16))
    config: Mapped[dict[str, Any]] = mapped_column(JSONB)
    seed_commit: Mapped[str] = mapped_column(String(64))  # published at the start
    # Secret until the match ends. Never UNIQUE: a violation would print the seed in the log.
    seed: Mapped[bytes] = mapped_column(LargeBinary(16))
    status: Mapped[str] = mapped_column(String(16), default="in_progress", index=True)
    seats: Mapped[list[dict[str, Any]]] = mapped_column(JSONB)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
    result: Mapped[dict[str, Any] | None] = mapped_column(JSONB, default=None)
    # The engine rules the match was played under (app.engine.version); 1 = before F2.
    # Declared last, where migration 0004 adds it, so create_all and the migrations agree.
    rules_version: Mapped[int] = mapped_column(Integer, server_default="1")
    # Chess: the end-of-match review (spec F3 §6.5), written after the match; last, as 0005 adds it.
    analysis: Mapped[dict[str, Any] | None] = mapped_column(JSONB, default=None)


class MatchAction(Base):
    """The event log: every accepted action, in order. ``seq`` is the match version it produced,
    so one version can only ever be written once."""

    __tablename__ = "match_actions"
    __table_args__ = (CheckConstraint("seq >= 1", name="seq_positive"),)

    match_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("matches.id", ondelete="CASCADE"), primary_key=True
    )
    seq: Mapped[int] = mapped_column(primary_key=True)
    actor: Mapped[str] = mapped_column(String(64))  # "user:<uuid>" | "bot" | "system"
    action: Mapped[dict[str, Any]] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class RunLog(Base):
    """The run's own log: every accepted action, in order, and the end of each fight, once."""

    __tablename__ = "run_actions"
    __table_args__ = (
        CheckConstraint("seq >= 1", name="seq_positive"),
        # One settlement for each match, whatever happens around it (nulls never clash).
        UniqueConstraint("match_id"),
    )

    run_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("runs.id", ondelete="CASCADE"), primary_key=True
    )
    seq: Mapped[int] = mapped_column(primary_key=True)
    action: Mapped[dict[str, Any]] = mapped_column(JSONB)
    match_id: Mapped[uuid.UUID | None] = mapped_column(  # the fight that ended with it
        ForeignKey("matches.id", ondelete="SET NULL"), default=None
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
