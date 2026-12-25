"""What was promised for later: it waits for the next fight or shop, acts there once and is gone
(F4 spec §5, §9)."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from typing import Literal

from app.engine.run.deals.base import Term, priced, selling


@dataclass(frozen=True, slots=True, kw_only=True)
class Waiting(Term):
    until: Literal["fight", "shop"]  # a boss is a fight too


_ALL = (
    Waiting(id="two_free", until="fight", fight=priced(last=2, percent=0)),
    Waiting(id="dear_shop", until="shop", shop=selling(percent=20)),
)
WAITING: Mapping[str, Waiting] = {waiting.id: waiting for waiting in _ALL}
