"""How long the engine thinks, for the tests that keep it to a budget."""

from __future__ import annotations

import time
from collections.abc import Callable


def cpu_seconds(work: Callable[[], object], tries: int = 3) -> float:
    """The quickest of ``tries`` runs of the same work, in this process's own CPU time. A busy
    machine can only make a run slower, and the time it gives to other programs is not counted."""
    runs: list[float] = []
    for _ in range(tries):
        started = time.process_time()
        work()
        runs.append(time.process_time() - started)
    return min(runs)
