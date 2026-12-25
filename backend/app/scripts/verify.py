"""Re-simulate a finished match or solo run from the database and check its seed (spec §4, F2 §5,
F4 §10.3).

    uv run python -m app.scripts.verify <match or run id>

Exit code 0 when verified, 1 otherwise. Reads the database named by CURINGA_DATABASE_URL.
"""

from __future__ import annotations

import asyncio
import sys
import uuid

from app.core.config import get_settings
from app.db.session import Database
from app.services.run_verification import NO_RUN, RunVerification, verify_run
from app.services.verification import NO_MATCH, Verification, verify_match

NOTHING = "nenhuma partida ou run com este id"


async def verify(db: Database, any_id: uuid.UUID) -> Verification | RunVerification:
    match = await verify_match(db, any_id)
    if match.message != NO_MATCH:
        return match
    run = await verify_run(db, any_id)
    return run if run.message != NO_RUN else Verification(False, NOTHING)


async def run(any_id: uuid.UUID) -> int:
    db = Database(get_settings().database_url)
    try:
        result = await verify(db, any_id)
    finally:
        await db.dispose()
    print(result.message)
    return 0 if result.ok else 1


def main(argv: list[str]) -> int:
    try:
        (raw,) = argv
        any_id = uuid.UUID(raw)
    except ValueError:
        print("uso: python -m app.scripts.verify <id da partida ou da run>", file=sys.stderr)
        return 2
    return asyncio.run(run(any_id))


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
