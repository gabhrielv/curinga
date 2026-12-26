"""Print the save of a browser whose run is at one of its moments, for the tests of the game with no
server (see ``stage_run`` for the scenes).

    uv run python -m app.scripts.stage_save <scene>
"""

from __future__ import annotations

import asyncio
import sys
import uuid

from app.local.store import MemoryStore
from app.scripts.stage_run import SCENES, begin_at


async def save_at(scene: str) -> str:
    saved: list[str] = []

    async def keep(document: str) -> None:
        saved.append(document)

    store = MemoryStore(None, keep)
    assert await begin_at(store, store.player.id, scene, uuid.uuid4())
    return saved[-1]


def main(argv: list[str]) -> int:
    if len(argv) != 1 or argv[0] not in SCENES:
        scenes = ", ".join(SCENES)
        print(
            f"uso: python -m app.scripts.stage_save <cena>\ncenas: {scenes}",
            file=sys.stderr,
        )
        return 2
    print(asyncio.run(save_at(argv[0])))
    return 0


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main(sys.argv[1:]))
