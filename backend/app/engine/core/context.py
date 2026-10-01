"""RuleContext: rules ask the context for values; active chaos events transform them."""

from __future__ import annotations

from collections.abc import Sequence
from typing import TYPE_CHECKING, Any, TypeVar

if TYPE_CHECKING:
    from app.engine.events.catalog import ActiveEvent, Catalog

V = TypeVar("V")


class RuleContext:
    def __init__(self, active: Sequence[ActiveEvent], catalog: Catalog) -> None:
        self._active = tuple(active)
        self._catalog = catalog

    def transform(self, point: str, value: V, **info: Any) -> V:
        """Run ``value`` through every active event hooked on ``point``, in activation order."""
        for event in self._active:
            hook = self._catalog.get(event.card_id).hooks.get(point)
            if hook is not None:
                value = hook(value, event, info)
        return value

    def is_active(self, card_id: str) -> bool:
        return any(event.card_id == card_id for event in self._active)

    @property
    def active(self) -> tuple[ActiveEvent, ...]:
        return self._active
