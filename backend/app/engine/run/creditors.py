"""Who I owe: the kind of run (F4 spec §4). A new creditor is one line."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class Creditor:
    id: str
    slots: int | None  # deals held at once; None: as many as I sign
    limit: int
    card_percent: int = 100  # what each card costs


_ALL = (
    Creditor("casa", slots=5, limit=50_000),
    Creditor("banco", slots=3, limit=70_000),
    Creditor("sociedade", slots=7, limit=40_000),
    Creditor("agiota", slots=None, limit=50_000, card_percent=150),
)
CREDITORS: Mapping[str, Creditor] = {creditor.id: creditor for creditor in _ALL}
